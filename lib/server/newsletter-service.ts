import crypto from 'node:crypto'
import { createSupabaseAdminClient } from './supabase-admin'
import { ResendEmailSender } from './email-sender'
import {
  isNewsletterLiveSendingEnabled,
  isNewsletterSchedulerEnabled,
} from './feature-flags'
import {
  buildUnifiedCrmCustomersPure,
  loadCrmRawDataset,
  matchesCrmSegmentFilters,
  upsertCustomerMarketingConsent,
  upsertGuestMarketingConsent,
} from './crm-service'
import {
  CRM_BRAND,
  CRM_MARKETING_CONSENT_VERSION,
  DEFAULT_CRM_SEGMENTS,
  sanitizeUtmToken,
  type CrmCustomerListItem,
} from '../crm'
import {
  DEFAULT_NEWSLETTER_PRESETS,
  NEWSLETTER_BRAND,
  ROYAL_REVERIE_DEFAULT_THEME,
  escapeHtml,
  renderNewsletterEmail,
  type NewsletterBlock,
  type NewsletterCampaignStatus,
  type NewsletterSubscriberStatus,
  type NewsletterTheme,
} from '../newsletter'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/newsletter-service must only be used on the server')
}

export class NewsletterServiceError extends Error {
  readonly code: string
  readonly status: number
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface NewsletterSubscriberRow {
  id: string
  brand: string
  email: string
  subscriber_type: 'member' | 'guest'
  user_id: string | null
  status: NewsletterSubscriberStatus
  source: string
  utm_source?: string | null
  utm_medium?: string | null
  utm_campaign?: string | null
  confirm_token_hash?: string | null
  confirm_expires_at?: string | null
  subscribed_at: string
  confirmed_at: string | null
  unsubscribed_at: string | null
  suppression_reason: string | null
  last_reconfirmed_at: string | null
  next_reconfirm_due_at: string | null
  created_at: string
  updated_at: string
}

export interface NewsletterTargetConfig {
  type: 'all_active' | 'crm_segment' | 'tag' | 'product'
  segmentId?: string | null
  tagId?: string | null
  productCategory?: 'digital_ebook' | 'digital_report' | 'digital_bundle' | 'physical' | null
}

export interface EvaluatedRecipient {
  email: string
  customerKey: string | null
  subscriberType: 'member' | 'guest'
  deliverable: boolean
  blockReason: string | null
}

export interface AudienceEvaluationResult {
  totalCandidates: number
  eligibleRecipients: EvaluatedRecipient[]
  excludedCount: number
  exclusionBreakdown: Record<string, number>
}

export function isMissingNewsletterTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  const msg = (err.message || '').toLowerCase()
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  )
}

function getTokenSecret(): string {
  const explicit = (process.env.NEWSLETTER_TOKEN_SECRET || '').trim()
  if (explicit) return explicit
  const fallback = (process.env.SUPABASE_SECRET_KEY || 'dev-newsletter-secret-fallback').trim()
  return crypto.createHash('sha256').update(`bdh-newsletter-token:${fallback}`).digest('hex')
}

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex')
}

export interface SignedNewsletterTokenPayload {
  purpose: 'confirm' | 'unsubscribe'
  email: string
  campaignId?: string | null
  exp: number
}

/**
 * HMAC-SHA256 서명 토큰 발급 (비회원 구독 확인 / 로그인 없는 수신 거부)
 */
export function createSignedNewsletterToken(params: {
  purpose: 'confirm' | 'unsubscribe'
  email: string
  campaignId?: string | null
  ttlSeconds?: number
  nowMs?: number
}): string {
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000)
  const ttl = params.ttlSeconds ?? (params.purpose === 'confirm' ? 86_400 : 180 * 86_400)
  const payload: SignedNewsletterTokenPayload = {
    purpose: params.purpose,
    email: params.email.trim().toLowerCase(),
    campaignId: params.campaignId || null,
    exp: nowSec + ttl,
  }
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(encoded)
    .digest('base64url')
  return `${encoded}.${sig}`
}

/**
 * 서명 및 만료 검증 (조작/만료된 토큰 즉시 거부)
 */
export function verifySignedNewsletterToken(
  token: string,
  expectedPurpose: 'confirm' | 'unsubscribe',
  nowMs: number = Date.now()
): SignedNewsletterTokenPayload | null {
  if (!token || typeof token !== 'string') return null
  const parts = token.trim().split('.')
  if (parts.length !== 2) return null
  const [encoded, sig] = parts
  if (!encoded || !sig) return null

  const expectedSig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(encoded)
    .digest('base64url')

  const a = Buffer.from(sig)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SignedNewsletterTokenPayload
    if (!parsed || parsed.purpose !== expectedPurpose) return null
    if (!parsed.email || !parsed.email.includes('@')) return null
    const nowSec = Math.floor(nowMs / 1000)
    if (typeof parsed.exp !== 'number' || parsed.exp < nowSec) return null
    return {
      purpose: parsed.purpose,
      email: parsed.email.trim().toLowerCase(),
      campaignId: parsed.campaignId || null,
      exp: parsed.exp,
    }
  } catch {
    return null
  }
}

/**
 * 순수 발송 가능 여부 및 대상자 평가 엔진 (MAIL-02, MAIL-05 공통 기준)
 * - 회원과 비회원 레코드는 자동 병합하지 않는다.
 * - 동일 이메일 주소에 대해 수신 거부/반송/스팸신고/탈퇴/이메일변경 미재동의 중 하나라도 있으면
 *   수신 거부 의사가 최우선 적용되어 무조건 발송 차단된다.
 * - 동일 이메일 중복 발송을 제거한다.
 */
export function evaluateNewsletterAudiencePure(params: {
  crmCustomers: CrmCustomerListItem[]
  subscribers: Pick<NewsletterSubscriberRow, 'email' | 'subscriber_type' | 'user_id' | 'status' | 'suppression_reason'>[]
  targetConfig: NewsletterTargetConfig
  customSegments?: Array<{ id: string; filters: Record<string, unknown> }>
  nowMs?: number
}): AudienceEvaluationResult {
  const nowMs = params.nowMs ?? Date.now()
  const breakdown: Record<string, number> = {}
  const bump = (reason: string) => {
    breakdown[reason] = (breakdown[reason] || 0) + 1
  }

  // 1) 이메일 단위 전역 차단(Suppression) 맵 구축 (수신 거부·반송·스팸·탈퇴 최우선)
  const suppressedEmails = new Map<string, string>()
  const subscriberByEmail = new Map<
    string,
    Pick<NewsletterSubscriberRow, 'email' | 'subscriber_type' | 'user_id' | 'status' | 'suppression_reason'>
  >()

  for (const sub of params.subscribers) {
    const email = (sub.email || '').trim().toLowerCase()
    if (!email) continue
    subscriberByEmail.set(email, sub)
    if (sub.status === 'bounced') suppressedEmails.set(email, '반송 차단')
    else if (sub.status === 'complained') suppressedEmails.set(email, '스팸 신고 차단')
    else if (sub.status === 'unsubscribed') suppressedEmails.set(email, '수신 거부')
  }

  for (const c of params.crmCustomers) {
    const email = (c.email || '').trim().toLowerCase()
    if (!email) continue
    if (c.accountStatus === 'withdrawn') {
      suppressedEmails.set(email, '탈퇴 회원')
    } else if (c.marketingConsentStatus === 'withdrawn') {
      suppressedEmails.set(email, 'CRM 수신 철회')
    }
  }

  // 2) 대상 후보 추출
  const target = params.targetConfig || { type: 'all_active' }
  const seenEmails = new Set<string>()
  const eligibleRecipients: EvaluatedRecipient[] = []
  let totalCandidates = 0

  const addCandidate = (
    rawEmail: string,
    customerKey: string | null,
    subscriberType: 'member' | 'guest',
    hasValidConsent: boolean,
    ineligibleReason: string | null
  ) => {
    const email = (rawEmail || '').trim().toLowerCase()
    if (!email || !email.includes('@')) return
    if (seenEmails.has(email)) {
      bump('동일 이메일 중복 제거')
      return
    }
    seenEmails.add(email)
    totalCandidates += 1

    const supReason = suppressedEmails.get(email)
    if (supReason) {
      bump(supReason)
      return
    }
    if (!hasValidConsent) {
      bump(ineligibleReason || '마케팅 수신 미동의')
      return
    }

    eligibleRecipients.push({
      email,
      customerKey,
      subscriberType,
      deliverable: true,
      blockReason: null,
    })
  }

  if (target.type === 'all_active') {
    // 회원(CRM 수신 동의) + 비회원(뉴스레터 확인 완료 활성) 모두 평가
    for (const c of params.crmCustomers) {
      if (!c.isMember) continue
      const reason =
        c.accountStatus === 'withdrawn'
          ? '탈퇴 회원'
          : c.marketingConsentStatus === 'withdrawn'
          ? 'CRM 수신 철회'
          : c.marketingConsentStatus === 'no_history'
          ? '미동의/이메일 변경 재동의 필요'
          : '마케팅 수신 미동의'
      addCandidate(c.email, c.customerKey, 'member', c.marketingEmailEligible, reason)
    }
    for (const sub of params.subscribers) {
      if (sub.subscriber_type !== 'guest') continue
      const isActive = sub.status === 'active'
      const reason =
        sub.status === 'pending_confirmation'
          ? '이메일 확인 대기'
          : sub.status === 'unsubscribed'
          ? '수신 거부'
          : sub.status === 'bounced'
          ? '반송 차단'
          : sub.status === 'complained'
          ? '스팸 신고 차단'
          : '발송 불가'
      addCandidate(sub.email, null, 'guest', isActive, reason)
    }
  } else {
    // CRM 세그먼트 / 태그 / 상품 카테고리 대상 평가
    const allSegments = [
      ...DEFAULT_CRM_SEGMENTS,
      ...(params.customSegments || []).map((s) => ({ id: s.id, filters: s.filters })),
    ]
    const seg =
      target.type === 'crm_segment' && target.segmentId
        ? allSegments.find((s) => s.id === target.segmentId) || null
        : null

    for (const c of params.crmCustomers) {
      let matched = false
      if (target.type === 'crm_segment' && seg) {
        matched = matchesCrmSegmentFilters(c, seg.filters as Parameters<typeof matchesCrmSegmentFilters>[1], nowMs)
      } else if (target.type === 'tag' && target.tagId) {
        matched = c.customTags.some((t) => t.id === target.tagId)
      } else if (target.type === 'product' && target.productCategory) {
        matched = matchesCrmSegmentFilters(c, { productCategory: target.productCategory }, nowMs)
      }
      if (!matched) continue

      const subRow = subscriberByEmail.get((c.email || '').trim().toLowerCase())
      const hasValidConsent = c.isMember
        ? c.marketingEmailEligible
        : subRow?.status === 'active'

      const reason = c.isMember
        ? c.marketingConsentStatus === 'withdrawn'
          ? 'CRM 수신 철회'
          : c.marketingConsentStatus === 'no_history'
          ? '미동의/이메일 변경 재동의 필요'
          : '마케팅 수신 미동의'
        : subRow?.status === 'pending_confirmation'
        ? '이메일 확인 대기'
        : '비회원 마케팅 미동의'

      addCandidate(c.email, c.customerKey, c.isMember ? 'member' : 'guest', hasValidConsent, reason)
    }
  }

  return {
    totalCandidates,
    eligibleRecipients,
    excludedCount: totalCandidates - eligibleRecipients.length,
    exclusionBreakdown: breakdown,
  }
}

/**
 * Resend (Svix) 웹훅 서명 검증 (HMAC-SHA256 + 5분 타임스탬프 리플레이 방어)
 */
export function verifyResendWebhookSignature(params: {
  rawBody: string
  svixId: string | null
  svixTimestamp: string | null
  svixSignature: string | null
  webhookSecret?: string | null
  nowMs?: number
}): boolean {
  const secretRaw = (params.webhookSecret ?? process.env.RESEND_WEBHOOK_SECRET ?? '').trim()
  if (!secretRaw || !params.svixId || !params.svixTimestamp || !params.svixSignature) {
    return false
  }

  const tsSec = Number(params.svixTimestamp)
  if (!Number.isFinite(tsSec)) return false
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000)
  if (Math.abs(nowSec - tsSec) > 300) return false

  const base64Secret = secretRaw.startsWith('whsec_') ? secretRaw.slice(6) : secretRaw
  let keyBytes: Buffer
  try {
    keyBytes = Buffer.from(base64Secret, 'base64')
  } catch {
    return false
  }
  if (keyBytes.length === 0) return false

  const signedContent = `${params.svixId}.${params.svixTimestamp}.${params.rawBody}`
  const expected = crypto.createHmac('sha256', keyBytes).update(signedContent).digest('base64')

  const signatures = params.svixSignature.split(' ').map((s) => s.trim()).filter(Boolean)
  for (const part of signatures) {
    const [ver, val] = part.split(',')
    if (ver !== 'v1' || !val) continue
    const a = Buffer.from(val)
    const b = Buffer.from(expected)
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true
    }
  }
  return false
}

/**
 * 테스트 발송 허용 주소 검증 (관리자 본인 이메일 또는 환경변수 NEWSLETTER_TEST_ALLOWLIST)
 */
export function isApprovedNewsletterTestRecipient(targetEmail: string, adminEmail: string | null | undefined): boolean {
  const target = (targetEmail || '').trim().toLowerCase()
  if (!target || !target.includes('@')) return false
  const allowed = new Set<string>()
  if (adminEmail && adminEmail.includes('@')) {
    allowed.add(adminEmail.trim().toLowerCase())
  }
  const envList = (process.env.NEWSLETTER_TEST_ALLOWLIST || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.includes('@'))
  for (const e of envList) allowed.add(e)
  return allowed.has(target)
}

function addTwoYearsIso(fromDate: Date): string {
  const d = new Date(fromDate.getTime())
  d.setUTCFullYear(d.getUTCFullYear() + 2)
  return d.toISOString()
}

/**
 * 신규 구독 완료 시 백도화 브랜드 디자인의 환영 이메일을 1회 자동 발송한다.
 * - 구독 완료 사실을 알리는 기본 안내 메일 (상품 홍보/구매 유도 문구 제외)
 * - 발송 실패 시에도 완료된 구독 상태는 유지하며, 성공/실패 결과를 반환해 액션 로그에 기록한다.
 */
async function sendNewsletterWelcomeEmail(params: {
  email: string
  originUrl?: string
  nowMs: number
  nowIso: string
}): Promise<{
  sent: boolean
  providerMessageId: string | null
  errorCode: string | null
}> {
  const cleanEmail = params.email.trim().toLowerCase()
  const baseUrl = (params.originUrl || 'https://www.baekdohwa.com').replace(/\/+$/, '')
  const homeUrl = 'https://www.baekdohwa.com'
  const unsubToken = createSignedNewsletterToken({
    purpose: 'unsubscribe',
    email: cleanEmail,
    ttlSeconds: 180 * 86_400,
    nowMs: params.nowMs,
  })
  const unsubscribeUrl = `${baseUrl}/newsletter/unsubscribe?token=${encodeURIComponent(unsubToken)}`
  const subject = '백도화의 비밀편지 구독을 환영합니다.'

  const html = `<!DOCTYPE html><html lang="ko"><body style="margin:0;padding:24px;background:#F3ECE2;font-family:'Apple SD Gothic Neo','Malgun Gothic',sans-serif;">
    <table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#FFFDF8;border:1px solid #E5D8C6;border-radius:16px;overflow:hidden;">
      <tr><td style="background:#2B1322;padding:26px 24px;text-align:center;border-bottom:2px solid #C7A97A;">
        <div style="font-size:11px;letter-spacing:3px;color:#C7A97A;font-weight:700;">${escapeHtml(NEWSLETTER_BRAND.enBadge)}</div>
        <div style="font-size:20px;font-weight:700;color:#F8EFE3;margin-top:6px;">${escapeHtml(NEWSLETTER_BRAND.koName)}</div>
      </td></tr>
      <tr><td style="padding:34px 28px 28px 28px;color:#3F2D34;font-size:15px;line-height:1.9;">
        <p style="margin:0 0 18px 0;font-weight:700;font-size:17px;color:#2E1523;">백도화의 비밀편지에 오신 것을 환영합니다.</p>
        <p style="margin:0 0 16px 0;">나를 이해하고, 사랑의 방향을 다시 쓰는 여정.</p>
        <p style="margin:0 0 24px 0;">앞으로 당신의 마음에 작은 영감과 따뜻한 이야기를 전해드리겠습니다.</p>
        <p style="margin:0;font-weight:700;color:#2E1523;">백도화 드림</p>
      </td></tr>
      <tr><td style="padding:20px 28px 26px 28px;background:#FAF5EC;border-top:1px solid #E5D8C6;text-align:center;">
        <div style="margin-bottom:14px;font-size:13px;">
          <a href="${escapeHtml(homeUrl)}" style="color:#6E2334;font-weight:700;text-decoration:underline;margin-right:16px;">백도화 홈페이지 바로가기</a>
          <a href="${escapeHtml(unsubscribeUrl)}" style="color:#7A666E;text-decoration:underline;">수신 거부하기</a>
        </div>
        <p style="margin:0 0 6px 0;font-size:11px;color:#7A666E;line-height:1.6;">본 메일은 백도화의 비밀편지 구독 신청이 완료되어 발송된 안내 메일입니다.</p>
        <p style="margin:0;font-size:11px;color:#8D7B82;line-height:1.6;">${escapeHtml(NEWSLETTER_BRAND.senderOrgInfo)}</p>
      </td></tr>
    </table>
  </body></html>`

  const text = [
    '백도화의 비밀편지에 오신 것을 환영합니다.',
    '',
    '나를 이해하고, 사랑의 방향을 다시 쓰는 여정.',
    '',
    '앞으로 당신의 마음에 작은 영감과 따뜻한 이야기를 전해드리겠습니다.',
    '',
    '백도화 드림',
    '',
    '---',
    `백도화 홈페이지 바로가기: ${homeUrl}`,
    `수신 거부하기: ${unsubscribeUrl}`,
    '본 메일은 백도화의 비밀편지 구독 신청이 완료되어 발송된 안내 메일입니다.',
    NEWSLETTER_BRAND.senderOrgInfo,
  ].join('\n')

  try {
    const sender = new ResendEmailSender()
    const dayKey = params.nowIso.slice(0, 10)
    const idempotencyKey = `nl_welcome_${hashToken(`${cleanEmail}:${dayKey}`).slice(0, 24)}`
    const sendRes = await sender.sendTransactionalEmail({
      toEmail: cleanEmail,
      subject,
      html,
      text,
      idempotencyKey,
    })
    return {
      sent: Boolean(sendRes.sent),
      providerMessageId: sendRes.providerMessageId || null,
      errorCode: sendRes.errorCode || null,
    }
  } catch (err) {
    return {
      sent: false,
      providerMessageId: null,
      errorCode: err instanceof Error ? err.message.slice(0, 80) : 'WELCOME_MAIL_ERROR',
    }
  }
}

/**
 * 뉴스레터 구독 신청 처리 (회원·비회원 분리 처리)
 */
export async function requestNewsletterSubscription(params: {
  email: string
  user?: { id: string; email?: string | null } | null
  source: string
  utmSource?: string | null
  utmMedium?: string | null
  utmCampaign?: string | null
  originUrl?: string
}): Promise<{
  mode:
    | 'member_activated'
    | 'member_already_subscribed'
    | 'guest_activated'
    | 'guest_confirmation_sent'
    | 'guest_already_subscribed'
    | 'member_login_required'
  message: string
  migrationPending?: boolean
}> {
  const welcomeMessage =
    '백도화의 비밀편지 구독을 환영합니다.\n당신의 마음에 작은 영감과 따뜻한 이야기를 전해드리겠습니다.'
  const cleanEmail = (params.email || '').trim().toLowerCase()
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new NewsletterServiceError(400, 'INVALID_EMAIL', '올바른 이메일 주소를 입력해 주세요.')
  }

  const admin = createSupabaseAdminClient()
  const now = new Date()
  const nowIso = now.toISOString()
  const nextReconfirmIso = addTwoYearsIso(now)
  const utmSource = sanitizeUtmToken(params.utmSource, 60)
  const utmMedium = sanitizeUtmToken(params.utmMedium, 60)
  const utmCampaign = sanitizeUtmToken(params.utmCampaign, 80)

  // 1) 로그인 회원 구독 처리 (기존 CRM 동의 RPC 재사용)
  if (params.user && params.user.id) {
    const memberEmail = (params.user.email || cleanEmail).trim().toLowerCase()

    // 이미 활성 구독 중인지 확인
    const existingConsent = await admin
      .from('crm_marketing_consents')
      .select('status, email')
      .eq('brand', CRM_BRAND)
      .eq('customer_key', `member:${params.user.id}`)
      .eq('channel', 'email')
      .maybeSingle()

    if (
      !existingConsent.error &&
      existingConsent.data?.status === 'agreed' &&
      (existingConsent.data.email || '').toLowerCase() === memberEmail
    ) {
      // 뉴스레터 구독 테이블에도 활성 동기화 (없을 경우에만)
      const subRes = await admin
        .from('newsletter_subscribers')
        .select('status')
        .eq('brand', CRM_BRAND)
        .eq('email', memberEmail)
        .maybeSingle()

      if (!subRes.error && subRes.data?.status === 'active') {
        return {
          mode: 'member_already_subscribed',
          message: '이미 백도화의 비밀편지를 구독 중인 이메일입니다.',
        }
      }
    }

    const consentResult = await upsertCustomerMarketingConsent({
      userId: params.user.id,
      email: memberEmail,
      agreed: true,
      source: `newsletter_${params.source}`,
    })
    if (consentResult.migrationPending) {
      return {
        mode: 'member_activated',
        message: '구독 설정 준비 중입니다. 잠시 후 다시 시도해 주세요.',
        migrationPending: true,
      }
    }

    const { error: subErr } = await admin.from('newsletter_subscribers').upsert(
      {
        brand: CRM_BRAND,
        email: memberEmail,
        subscriber_type: 'member',
        user_id: params.user.id,
        status: 'active',
        source: params.source,
        utm_source: utmSource,
        utm_medium: utmMedium,
        utm_campaign: utmCampaign,
        subscribed_at: nowIso,
        confirmed_at: nowIso,
        unsubscribed_at: null,
        suppression_reason: null,
        last_reconfirmed_at: nowIso,
        next_reconfirm_due_at: nextReconfirmIso,
        updated_at: nowIso,
      },
      { onConflict: 'brand,email' }
    )
    if (subErr && !isMissingNewsletterTableError(subErr)) {
      throw new NewsletterServiceError(500, 'DB_ERROR', '구독 상태 저장 중 오류가 발생했습니다.')
    }

    const welcomeRes = await sendNewsletterWelcomeEmail({
      email: memberEmail,
      originUrl: params.originUrl,
      nowMs: now.getTime(),
      nowIso,
    })

    await admin
      .from('newsletter_action_logs')
      .insert({
        brand: CRM_BRAND,
        action_type: 'subscribe_confirmed',
        email: memberEmail,
        actor_user_id: params.user.id,
        detail: {
          source: params.source,
          subscriber_type: 'member',
          consentVersion: CRM_MARKETING_CONSENT_VERSION,
          agreedAt: nowIso,
          welcomeMailSent: welcomeRes.sent,
          welcomeMailMessageId: welcomeRes.providerMessageId,
          welcomeMailErrorCode: welcomeRes.errorCode,
        },
      })
      .then(() => null, () => null)

    return {
      mode: 'member_activated',
      message: welcomeMessage,
    }
  }

  // 2) 비로그인 구독 처리 (회원·비회원 절차 통일, 회원 여부 외부 비노출, 기존 회원 계정 정보·동의 무단 변경 차단)
  const existingProfile = await admin
    .from('profiles')
    .select('id, account_status')
    .ilike('email', cleanEmail)
    .limit(1)
    .maybeSingle()

  const matchedMemberId = !existingProfile.error && existingProfile.data?.id ? String(existingProfile.data.id) : null
  const isMatchedMemberWithdrawn =
    !existingProfile.error && existingProfile.data?.account_status === 'withdrawn'

  if (isMatchedMemberWithdrawn) {
    throw new NewsletterServiceError(
      400,
      'EMAIL_SUPPRESSED',
      '수신 제한 상태의 이메일 주소입니다. 고객센터로 문의해 주세요.'
    )
  }

  if (matchedMemberId) {
    const memberConsent = await admin
      .from('crm_marketing_consents')
      .select('status, email')
      .eq('brand', CRM_BRAND)
      .eq('customer_key', `member:${matchedMemberId}`)
      .eq('channel', 'email')
      .maybeSingle()

    if (!memberConsent.error && memberConsent.data) {
      if (memberConsent.data.status === 'withdrawn') {
        throw new NewsletterServiceError(
          400,
          'EMAIL_UNSUBSCRIBED',
          '이전에 수신 거부하신 이메일 주소입니다. 재구독이 필요하시면 고객센터로 문의해 주세요.'
        )
      }
      if (
        memberConsent.data.status === 'agreed' &&
        (memberConsent.data.email || '').toLowerCase() === cleanEmail
      ) {
        return {
          mode: 'guest_already_subscribed',
          message: '이미 백도화의 비밀편지를 구독 중인 이메일입니다.',
        }
      }
    }
  }

  const existingSub = await admin
    .from('newsletter_subscribers')
    .select('id, status')
    .eq('brand', CRM_BRAND)
    .eq('email', cleanEmail)
    .maybeSingle()

  if (existingSub.error) {
    if (isMissingNewsletterTableError(existingSub.error)) {
      return {
        mode: 'guest_confirmation_sent',
        message: '뉴스레터 시스템 준비 중입니다. 잠시 후 다시 이용해 주세요.',
        migrationPending: true,
      }
    }
    throw new NewsletterServiceError(500, 'DB_ERROR', '구독 상태 조회 중 오류가 발생했습니다.')
  }

  if (existingSub.data?.status === 'active') {
    return {
      mode: 'guest_already_subscribed',
      message: '이미 백도화의 비밀편지를 구독 중인 이메일입니다.',
    }
  }
  if (existingSub.data?.status === 'bounced' || existingSub.data?.status === 'complained') {
    throw new NewsletterServiceError(
      400,
      'EMAIL_SUPPRESSED',
      '수신 제한 상태의 이메일 주소입니다. 고객센터로 문의해 주세요.'
    )
  }
  if (existingSub.data?.status === 'unsubscribed') {
    throw new NewsletterServiceError(
      400,
      'EMAIL_UNSUBSCRIBED',
      '이전에 수신 거부하신 이메일 주소입니다. 재구독이 필요하시면 고객센터로 문의해 주세요.'
    )
  }

  // 기본값: 단일 구독(Single Opt-in). 향후 Double Opt-in이 필요하면 NEWSLETTER_DOUBLE_OPT_IN_ENABLED=true로 전환 가능.
  const requireDoubleOptIn =
    (process.env.NEWSLETTER_DOUBLE_OPT_IN_ENABLED || '').trim().toLowerCase() === 'true'

  if (!requireDoubleOptIn) {
    const { error: activateErr } = await admin.from('newsletter_subscribers').upsert(
      {
        brand: CRM_BRAND,
        email: cleanEmail,
        subscriber_type: 'guest',
        user_id: null,
        status: 'active',
        source: params.source,
        utm_source: utmSource,
        utm_medium: utmMedium,
        utm_campaign: utmCampaign,
        confirm_token_hash: null,
        confirm_expires_at: null,
        subscribed_at: nowIso,
        confirmed_at: nowIso,
        unsubscribed_at: null,
        suppression_reason: null,
        last_reconfirmed_at: nowIso,
        next_reconfirm_due_at: nextReconfirmIso,
        updated_at: nowIso,
      },
      { onConflict: 'brand,email' }
    )
    if (activateErr) {
      throw new NewsletterServiceError(500, 'DB_ERROR', '구독 신청 저장 중 오류가 발생했습니다.')
    }

    // 순수 비회원인 경우에만 guest:<email> CRM 동의를 기록 (기존 회원은 계정 동의 무단 변경 및 CRM 중복 생성 방지)
    if (!matchedMemberId) {
      await upsertGuestMarketingConsent({
        email: cleanEmail,
        agreed: true,
        source: `newsletter_${params.source}`,
        consentVersion: CRM_MARKETING_CONSENT_VERSION,
      }).catch(() => null)
    }

    const welcomeRes = await sendNewsletterWelcomeEmail({
      email: cleanEmail,
      originUrl: params.originUrl,
      nowMs: now.getTime(),
      nowIso,
    })

    await admin
      .from('newsletter_action_logs')
      .insert({
        brand: CRM_BRAND,
        action_type: 'subscribe_confirmed',
        email: cleanEmail,
        detail: {
          source: params.source,
          subscriber_type: 'guest',
          optInMode: 'single_opt_in',
          consentVersion: CRM_MARKETING_CONSENT_VERSION,
          agreedAt: nowIso,
          welcomeMailSent: welcomeRes.sent,
          welcomeMailMessageId: welcomeRes.providerMessageId,
          welcomeMailErrorCode: welcomeRes.errorCode,
        },
      })
      .then(() => null, () => null)

    return {
      mode: 'guest_activated',
      message: welcomeMessage,
    }
  }

  // (보존) 이중 구독 확인(Double Opt-in) 경로: 비회원 이메일 소유 확인 토큰 생성 (24시간 유효)
  const token = createSignedNewsletterToken({
    purpose: 'confirm',
    email: cleanEmail,
    ttlSeconds: 86_400,
    nowMs: now.getTime(),
  })
  const tokenHash = hashToken(token)
  const expiresAt = new Date(now.getTime() + 86_400 * 1000).toISOString()

  const { error: upsertErr } = await admin.from('newsletter_subscribers').upsert(
    {
      brand: CRM_BRAND,
      email: cleanEmail,
      subscriber_type: 'guest',
      user_id: null,
      status: 'pending_confirmation',
      source: params.source,
      utm_source: utmSource,
      utm_medium: utmMedium,
      utm_campaign: utmCampaign,
      confirm_token_hash: tokenHash,
      confirm_expires_at: expiresAt,
      subscribed_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: 'brand,email' }
  )
  if (upsertErr) {
    throw new NewsletterServiceError(500, 'DB_ERROR', '구독 신청 저장 중 오류가 발생했습니다.')
  }

  const baseUrl = (params.originUrl || 'https://www.baekdohwa.com').replace(/\/+$/, '')
  const confirmUrl = `${baseUrl}/newsletter/confirm?token=${encodeURIComponent(token)}`

  // 소유 확인 안내 이메일 발송 (광고성 이메일이 아닌 신청 확인 메일)
  const sender = new ResendEmailSender()
  const sendRes = await sender.sendTransactionalEmail({
    toEmail: cleanEmail,
    subject: '[백도화의 비밀편지] 이메일 구독 신청을 확인해 주세요',
    html: `<!DOCTYPE html><html lang="ko"><body style="margin:0;padding:24px;background:#F3ECE2;font-family:'Apple SD Gothic Neo','Malgun Gothic',sans-serif;">
      <table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#FFFDF8;border:1px solid #E5D8C6;border-radius:16px;overflow:hidden;">
        <tr><td style="background:#2B1322;padding:24px;text-align:center;border-bottom:2px solid #C7A97A;">
          <div style="font-size:11px;letter-spacing:3px;color:#C7A97A;font-weight:700;">BAEKDOHWA LETTER</div>
          <div style="font-size:19px;font-weight:700;color:#F8EFE3;margin-top:6px;">백도화의 비밀편지</div>
        </td></tr>
        <tr><td style="padding:28px 26px;color:#3F2D34;font-size:14px;line-height:1.8;">
          <p style="margin:0 0 12px 0;font-weight:700;font-size:16px;color:#2E1523;">비밀편지 구독 신청을 확인해 주세요.</p>
          <p style="margin:0 0 18px 0;">아래 버튼을 클릭하시면 이메일 소유 확인이 완료되며, 백도화의 비밀편지 구독이 활성화됩니다. 본인이 신청하지 않으셨다면 이 메일을 무시하셔도 구독되지 않습니다.</p>
          <div style="text-align:center;margin:24px 0;">
            <a href="${escapeHtml(confirmUrl)}" style="display:inline-block;padding:13px 28px;background:#6E2334;color:#FAF5EC;text-decoration:none;font-weight:700;border-radius:10px;border:1px solid #C7A97A;">비밀편지 구독 확인하기</a>
          </div>
          <p style="margin:0;font-size:12px;color:#7A666E;">이 확인 링크는 24시간 동안 유효합니다.</p>
        </td></tr>
      </table>
    </body></html>`,
    text: `백도화의 비밀편지 구독 신청 확인\n\n아래 링크를 클릭하시면 구독이 완료됩니다 (24시간 유효):\n${confirmUrl}\n\n본인이 신청하지 않으셨다면 이 메일을 무시해 주세요.`,
    idempotencyKey: `nl_confirm_${tokenHash.slice(0, 28)}`,
  })

  await admin
    .from('newsletter_action_logs')
    .insert({
      brand: CRM_BRAND,
      action_type: 'subscribe_requested',
      email: cleanEmail,
      detail: { source: params.source, confirmMailSent: sendRes.sent, errorCode: sendRes.errorCode || null },
    })
    .then(() => null, () => null)

  return {
    mode: 'guest_confirmation_sent',
    message: '입력하신 이메일로 구독 확인 편지를 보내드렸습니다. 메일함에서 확인 버튼을 누르시면 구독이 완료됩니다.',
  }
}

/**
 * 비회원 이메일 확인 토큰 처리
 */
export async function confirmGuestNewsletterSubscription(token: string): Promise<{
  ok: boolean
  code: string
  message: string
}> {
  const payload = verifySignedNewsletterToken(token, 'confirm')
  if (!payload) {
    return {
      ok: false,
      code: 'INVALID_OR_EXPIRED_TOKEN',
      message: '확인 링크가 만료되었거나 올바르지 않습니다. 다시 구독을 신청해 주세요.',
    }
  }

  const admin = createSupabaseAdminClient()
  const tokenHash = hashToken(token)
  const { data: sub, error } = await admin
    .from('newsletter_subscribers')
    .select('id, status, confirm_token_hash, confirm_expires_at')
    .eq('brand', CRM_BRAND)
    .eq('email', payload.email)
    .maybeSingle()

  if (error || !sub) {
    return {
      ok: false,
      code: 'SUBSCRIBER_NOT_FOUND',
      message: '구독 신청 내역을 찾을 수 없습니다.',
    }
  }

  if (sub.status === 'active') {
    return {
      ok: true,
      code: 'ALREADY_CONFIRMED',
      message: '이미 백도화의 비밀편지 구독 확인이 완료되었습니다.',
    }
  }

  if (sub.confirm_token_hash !== tokenHash) {
    return {
      ok: false,
      code: 'TOKEN_MISMATCH',
      message: '최신 확인 링크가 아니거나 이미 사용된 링크입니다.',
    }
  }

  const now = new Date()
  const nowIso = now.toISOString()
  const { error: updErr } = await admin
    .from('newsletter_subscribers')
    .update({
      status: 'active',
      confirmed_at: nowIso,
      unsubscribed_at: null,
      suppression_reason: null,
      confirm_token_hash: null,
      confirm_expires_at: null,
      last_reconfirmed_at: nowIso,
      next_reconfirm_due_at: addTwoYearsIso(now),
      updated_at: nowIso,
    })
    .eq('id', sub.id)

  if (updErr) {
    return {
      ok: false,
      code: 'UPDATE_FAILED',
      message: '구독 확인 처리 중 오류가 발생했습니다.',
    }
  }

  await upsertGuestMarketingConsent({
    email: payload.email,
    agreed: true,
    source: 'newsletter_double_opt_in',
    consentVersion: CRM_MARKETING_CONSENT_VERSION,
  }).catch(() => null)

  await admin
    .from('newsletter_action_logs')
    .insert({
      brand: CRM_BRAND,
      action_type: 'subscribe_confirmed',
      email: payload.email,
      detail: { subscriber_type: 'guest' },
    })
    .then(() => null, () => null)

  return {
    ok: true,
    code: 'CONFIRMED',
    message: '이메일 확인이 완료되어 백도화의 비밀편지 구독이 활성화되었습니다.',
  }
}

/**
 * 로그인 없는 무료 수신 거부 처리 (CRM 철회 + 뉴스레터 차단 + 예약 대기 수신자 즉시 제외)
 * - 응답에 고객 이메일 주소 등 개인정보를 절대 반환하지 않는다.
 */
export async function processNewsletterUnsubscribe(token: string): Promise<{
  ok: boolean
  code: string
  message: string
}> {
  const payload = verifySignedNewsletterToken(token, 'unsubscribe')
  if (!payload) {
    return {
      ok: false,
      code: 'INVALID_OR_EXPIRED_TOKEN',
      message: '수신 거부 링크가 유효하지 않거나 만료되었습니다.',
    }
  }

  const admin = createSupabaseAdminClient()
  const nowIso = new Date().toISOString()

  // 1) 뉴스레터 구독 테이블 수신 거부 반영 (없어도 차단 레코드로 기록해 재발송 방지)
  const existingSub = await admin
    .from('newsletter_subscribers')
    .select('id, user_id, subscriber_type')
    .eq('brand', CRM_BRAND)
    .eq('email', payload.email)
    .maybeSingle()

  if (!existingSub.error) {
    if (existingSub.data) {
      await admin
        .from('newsletter_subscribers')
        .update({
          status: 'unsubscribed',
          unsubscribed_at: nowIso,
          suppression_reason: '고객 직접 수신 거부',
          updated_at: nowIso,
        })
        .eq('id', existingSub.data.id)
    } else {
      await admin.from('newsletter_subscribers').insert({
        brand: CRM_BRAND,
        email: payload.email,
        subscriber_type: 'guest',
        status: 'unsubscribed',
        source: 'unsubscribe_link',
        unsubscribed_at: nowIso,
        suppression_reason: '고객 직접 수신 거부',
        updated_at: nowIso,
      })
    }
  }

  // 2) 동일 이메일의 회원 계정이 있으면 CRM 마케팅 수신 동의도 즉시 철회 연동
  const profRes = await admin
    .from('profiles')
    .select('id')
    .ilike('email', payload.email)
    .limit(1)
    .maybeSingle()

  if (!profRes.error && profRes.data?.id) {
    await upsertCustomerMarketingConsent({
      userId: profRes.data.id,
      email: payload.email,
      agreed: false,
      source: 'newsletter_unsubscribe_link',
    }).catch(() => null)
  }

  // 비회원 키(guest:<email>) CRM 수신 동의도 즉시 철회 연동
  await upsertGuestMarketingConsent({
    email: payload.email,
    agreed: false,
    source: 'newsletter_unsubscribe_link',
  }).catch(() => null)

  // 3) 아직 발송 전(queued)인 예약 캠페인 수신자에서도 즉시 제외
  await admin
    .from('newsletter_campaign_recipients')
    .update({
      status: 'skipped_unsubscribed',
      unsubscribed_at: nowIso,
      updated_at: nowIso,
    })
    .eq('brand', CRM_BRAND)
    .eq('email', payload.email)
    .eq('status', 'queued')

  // 4) 특정 캠페인 링크에서 해지한 경우 해당 캠페인 해지 기록 반영
  if (payload.campaignId) {
    await admin
      .from('newsletter_campaign_recipients')
      .update({
        unsubscribed_at: nowIso,
        updated_at: nowIso,
      })
      .eq('campaign_id', payload.campaignId)
      .eq('email', payload.email)
  }

  await admin
    .from('newsletter_action_logs')
    .insert({
      brand: CRM_BRAND,
      action_type: 'unsubscribed',
      email: payload.email,
      campaign_id: payload.campaignId || null,
      detail: { method: 'one_click_link' },
    })
    .then(() => null, () => null)

  return {
    ok: true,
    code: 'UNSUBSCRIBED',
    message: '백도화의 비밀편지 이메일 수신 거부가 즉시 처리되었습니다. 앞으로 광고성 이메일이 발송되지 않습니다.',
  }
}

/**
 * 관리자 뉴스레터 통합 대시보드·구독자·캠페인·템플릿·상품 데이터 조회
 */
export async function loadAdminNewsletterOverview() {
  const admin = createSupabaseAdminClient()

  const [crmRaw, subsRes, campaignsRes, templatesRes, productsRes] = await Promise.all([
    loadCrmRawDataset(),
    admin
      .from('newsletter_subscribers')
      .select('*')
      .eq('brand', CRM_BRAND)
      .order('created_at', { ascending: false })
      .limit(2000),
    admin
      .from('newsletter_campaigns')
      .select('*')
      .eq('brand', CRM_BRAND)
      .order('created_at', { ascending: false })
      .limit(100),
    admin
      .from('newsletter_templates')
      .select('*')
      .eq('brand', CRM_BRAND)
      .order('created_at', { ascending: false })
      .limit(100),
    admin
      .from('products')
      .select('id, name, slug, price, discount_price, is_discount_active, thumbnail_url, product_type, is_active')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(100),
  ])

  const migrationPending = isMissingNewsletterTableError(subsRes.error)
  const subscribers = migrationPending ? [] : ((subsRes.data || []) as NewsletterSubscriberRow[])
  const campaigns = migrationPending ? [] : (campaignsRes.data || [])
  const customTemplates = migrationPending ? [] : (templatesRes.data || [])

  const crmCustomers = buildUnifiedCrmCustomersPure(crmRaw)
  const audience = evaluateNewsletterAudiencePure({
    crmCustomers,
    subscribers,
    targetConfig: { type: 'all_active' },
    customSegments: crmRaw.customSegments.map((s) => ({
      id: s.id,
      filters: s.filters as Record<string, unknown>,
    })),
  })

  // 통합 구독자 리스트 (회원 CRM 동의 + 비회원 구독자, 중복 없이 표시하되 회원/비회원 구분 유지)
  const subByEmail = new Map<string, NewsletterSubscriberRow>(
    subscribers.map((s) => [s.email.toLowerCase(), s])
  )
  const mergedSubscribers: Array<{
    email: string
    subscriberType: 'member' | 'guest'
    subscribedAt: string | null
    confirmedAt: string | null
    consentStatus: string
    unsubscribedAt: string | null
    source: string
    deliverable: boolean
    blockReason: string | null
    nextReconfirmDueAt: string | null
  }> = []

  const shownEmails = new Set<string>()
  for (const sub of subscribers) {
    const email = sub.email.toLowerCase()
    shownEmails.add(email)
    const crmMatch = crmCustomers.find((c) => c.isMember && c.email.toLowerCase() === email)
    let deliverable = sub.status === 'active'
    let blockReason = sub.suppression_reason || null
    if (sub.status === 'pending_confirmation') blockReason = '이메일 확인 대기'
    if (sub.status === 'unsubscribed') blockReason = '수신 철회'
    if (sub.status === 'bounced') blockReason = '반송 차단'
    if (sub.status === 'complained') blockReason = '스팸 신고 차단'
    if (crmMatch && !crmMatch.marketingEmailEligible) {
      deliverable = false
      blockReason =
        crmMatch.accountStatus === 'withdrawn'
          ? '탈퇴 회원'
          : crmMatch.marketingConsentStatus === 'withdrawn'
          ? 'CRM 수신 철회'
          : 'CRM 미동의/재동의 필요'
    }

    mergedSubscribers.push({
      email,
      subscriberType: sub.subscriber_type,
      subscribedAt: sub.subscribed_at,
      confirmedAt: sub.confirmed_at,
      consentStatus: sub.status,
      unsubscribedAt: sub.unsubscribed_at,
      source: sub.source,
      deliverable,
      blockReason,
      nextReconfirmDueAt: sub.next_reconfirm_due_at,
    })
  }

  for (const c of crmCustomers) {
    if (!c.isMember || !c.email) continue
    const email = c.email.toLowerCase()
    if (shownEmails.has(email)) continue
    if (c.marketingConsentStatus === 'no_history') continue
    shownEmails.add(email)
    mergedSubscribers.push({
      email,
      subscriberType: 'member',
      subscribedAt: c.marketingConsentUpdatedAt || c.registeredAt,
      confirmedAt: c.marketingConsentStatus === 'agreed' ? c.marketingConsentUpdatedAt : null,
      consentStatus: c.marketingConsentStatus === 'agreed' ? 'active' : c.marketingConsentStatus,
      unsubscribedAt: c.marketingConsentStatus === 'withdrawn' ? c.marketingConsentUpdatedAt : null,
      source: 'crm_member',
      deliverable: c.marketingEmailEligible,
      blockReason: c.marketingEmailEligible ? null : 'CRM 수신 철회/미동의',
      nextReconfirmDueAt: null,
    })
  }

  const thirtyDaysAgoMs = Date.now() - 30 * 86_400_000
  const activeCount = mergedSubscribers.filter((s) => s.consentStatus === 'active').length
  const new30dCount = mergedSubscribers.filter(
    (s) => s.subscribedAt && Date.parse(s.subscribedAt) >= thirtyDaysAgoMs
  ).length
  const unsubCount = mergedSubscribers.filter(
    (s) => s.consentStatus === 'unsubscribed' || s.consentStatus === 'withdrawn'
  ).length

  let sentCampaignCount = 0
  let totalSent = 0
  let totalFailed = 0
  let totalBounced = 0
  let totalComplained = 0
  for (const cp of campaigns) {
    if (cp.status === 'sent') sentCampaignCount += 1
    totalSent += Number(cp.sent_count || 0)
    totalFailed += Number(cp.failed_count || 0)
    totalBounced += Number(cp.bounced_count || 0)
    totalComplained += Number(cp.complained_count || 0)
  }

  const webhookConfigured = Boolean((process.env.RESEND_WEBHOOK_SECRET || '').trim())
  const resendConfigured = Boolean(
    (process.env.RESEND_API_KEY || '').trim() && (process.env.EMAIL_FROM || '').trim()
  )

  return {
    migrationPending,
    switches: {
      liveSendingEnabled: isNewsletterLiveSendingEnabled(),
      schedulerEnabled: isNewsletterSchedulerEnabled(),
      promotionalCouponEmailEnabled: false,
      resendConfigured,
      webhookConfigured,
    },
    dashboard: {
      totalSubscribers: mergedSubscribers.length,
      activeSubscribers: activeCount,
      newSubscribers30d: new30dCount,
      unsubscribedCount: unsubCount,
      deliverableCount: audience.eligibleRecipients.length,
      sentCampaignCount,
      totalSentCount: totalSent,
      totalFailedCount: totalFailed,
      totalBouncedCount: totalBounced,
      totalComplainedCount: totalComplained,
    },
    subscribers: mergedSubscribers,
    campaigns,
    presets: DEFAULT_NEWSLETTER_PRESETS,
    customTemplates,
    segments: [
      ...DEFAULT_CRM_SEGMENTS.map((s) => ({ id: s.id, name: s.name, isSystem: true })),
      ...crmRaw.customSegments.map((s) => ({ id: s.id, name: s.name, isSystem: false })),
    ],
    tags: crmRaw.tags,
    products: (productsRes.data || []).map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      price: Number(p.is_discount_active && p.discount_price ? p.discount_price : p.price || 0),
      thumbnailUrl: p.thumbnail_url || '',
      productType: p.product_type || 'digital_ebook',
    })),
    subByEmailSize: subByEmail.size,
  }
}

/**
 * Resend 웹훅 이벤트 멱등성 처리 (반송·스팸 자동 차단 및 캠페인 성과 집계)
 */
export async function processResendWebhookEvent(params: {
  providerEventId: string
  eventType: string
  data: Record<string, unknown>
}): Promise<{ duplicate: boolean; processed: boolean }> {
  const admin = createSupabaseAdminClient()
  const providerMessageId =
    typeof params.data.email_id === 'string'
      ? params.data.email_id
      : typeof params.data.id === 'string'
      ? params.data.id
      : null

  const toList = Array.isArray(params.data.to) ? params.data.to : []
  const recipientEmail =
    typeof toList[0] === 'string' ? toList[0].trim().toLowerCase() : null

  // 1) 캠페인 수신자 매칭
  let recipientRow: { id: string; campaign_id: string; email: string } | null = null
  if (providerMessageId) {
    const { data } = await admin
      .from('newsletter_campaign_recipients')
      .select('id, campaign_id, email')
      .eq('provider_message_id', providerMessageId)
      .maybeSingle()
    if (data) recipientRow = data
  }

  // 2) 이벤트 멱등성 기록 (UNIQUE(provider, provider_event_id))
  const { error: insertErr } = await admin.from('newsletter_email_events').insert({
    brand: CRM_BRAND,
    provider: 'resend',
    provider_event_id: params.providerEventId,
    provider_message_id: providerMessageId,
    campaign_id: recipientRow?.campaign_id || null,
    recipient_email: recipientEmail || recipientRow?.email || null,
    event_type: params.eventType,
    payload: params.data,
    occurred_at: new Date().toISOString(),
  })

  if (insertErr) {
    if (insertErr.code === '23505') {
      return { duplicate: true, processed: false }
    }
    if (isMissingNewsletterTableError(insertErr)) {
      return { duplicate: false, processed: false }
    }
    throw new Error(insertErr.message)
  }

  const nowIso = new Date().toISOString()
  const targetEmail = recipientEmail || recipientRow?.email || null

  // 3) 반송 / 스팸 신고 시 즉시 발송 차단(Suppression) 적용
  if ((params.eventType === 'email.bounced' || params.eventType === 'email.complained') && targetEmail) {
    const newStatus: NewsletterSubscriberStatus =
      params.eventType === 'email.complained' ? 'complained' : 'bounced'
    const reason = params.eventType === 'email.complained' ? 'Resend 스팸 신고 수신' : 'Resend 반송 수신'
    await admin.from('newsletter_subscribers').upsert(
      {
        brand: CRM_BRAND,
        email: targetEmail,
        subscriber_type: 'guest',
        status: newStatus,
        source: 'webhook_suppression',
        suppression_reason: reason,
        updated_at: nowIso,
      },
      { onConflict: 'brand,email' }
    )
    await admin
      .from('newsletter_action_logs')
      .insert({
        brand: CRM_BRAND,
        action_type: 'suppression_applied',
        email: targetEmail,
        campaign_id: recipientRow?.campaign_id || null,
        detail: { eventType: params.eventType, reason },
      })
      .then(() => null, () => null)
  }

  // 4) 수신자 상태 업데이트
  if (recipientRow) {
    const patch: Record<string, unknown> = { updated_at: nowIso }
    if (params.eventType === 'email.delivered') {
      patch.status = 'delivered'
      patch.delivered_at = nowIso
    } else if (params.eventType === 'email.bounced') {
      patch.status = 'bounced'
    } else if (params.eventType === 'email.complained') {
      patch.status = 'complained'
    } else if (params.eventType === 'email.opened') {
      patch.opened_at = nowIso
    } else if (params.eventType === 'email.clicked') {
      patch.clicked_at = nowIso
    }
    await admin.from('newsletter_campaign_recipients').update(patch).eq('id', recipientRow.id)
  }

  return { duplicate: false, processed: true }
}

export function buildCampaignPreview(params: {
  subject: string
  preheader?: string
  senderName?: string
  theme?: Partial<NewsletterTheme>
  blocks: NewsletterBlock[]
  utmCampaign?: string
}) {
  return renderNewsletterEmail({
    subject: params.subject,
    preheader: params.preheader,
    senderName: params.senderName || NEWSLETTER_BRAND.senderNameDefault,
    theme: { ...ROYAL_REVERIE_DEFAULT_THEME, ...(params.theme || {}) },
    blocks: params.blocks,
    utmCampaign: params.utmCampaign,
    unsubscribeUrl: 'https://www.baekdohwa.com/newsletter/unsubscribe?preview=1',
    isAdvertisement: true,
  })
}

export function normalizeCampaignStatus(raw: unknown): NewsletterCampaignStatus {
  if (
    raw === 'draft' ||
    raw === 'scheduled' ||
    raw === 'sending' ||
    raw === 'paused' ||
    raw === 'sent' ||
    raw === 'cancelled'
  ) {
    return raw
  }
  return 'draft'
}
