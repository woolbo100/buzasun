import crypto from 'node:crypto'
import { createSupabaseAdminClient } from './supabase-admin'
import {
  AFFILIATE_COOKIE_NAME,
  AFFILIATE_DEFAULT_BRAND,
  DEFAULT_AFFILIATE_SETTINGS,
  calculateOrderAffiliateCommissionPure,
  chooseEffectiveAttributionPure,
  detectSelfReferralPure,
  normalizeReferralCode,
  recalculateCommissionAfterRefundPure,
  resolveLastClickAttributionPure,
  resolvePaymentConfirmTransitionPure,
  type AffiliateCommissionBasis,
  type AffiliateCommissionStatus,
  type AffiliateOrderItemInput,
  type AffiliateProductRuleInput,
  type AffiliateSettingsConfig,
  type AttributionRecord,
} from '../affiliate'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/affiliate-service must only be used on the server')
}

export function isMissingAffiliateTableError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false
  const msg = (err.message || '').toLowerCase()
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  )
}

function getAffiliateSigningSecret(): string {
  const explicit = (process.env.AFFILIATE_TOKEN_SECRET || '').trim()
  if (explicit) return explicit
  const fallback = (process.env.SUPABASE_SECRET_KEY || 'dev-affiliate-secret-fallback').trim()
  return crypto.createHash('sha256').update(`bdh-affiliate-cookie:${fallback}`).digest('hex')
}

export function hashVisitorToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 48)
}

export interface SignedAffiliateCookiePayload {
  b: string // brand
  p: string // partnerId
  c: string // referralCode
  f: number // firstClickedAtMs
  l: number // lastClickedAtMs
  e: number // expiresAtMs
  u?: string // boundUserId (타인 계정 로그인 시 혼입 차단용)
}

export function extractCookieValueFromHeader(
  cookieHeader: string | null | undefined,
  cookieName: string = AFFILIATE_COOKIE_NAME
): string | null {
  if (!cookieHeader) return null
  const pairs = cookieHeader.split(';')
  for (const part of pairs) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const k = part.slice(0, idx).trim()
    if (k === cookieName) {
      const rawVal = part.slice(idx + 1).trim()
      try {
        return decodeURIComponent(rawVal)
      } catch {
        return rawVal
      }
    }
  }
  return null
}

export function buildAffiliateCookieOptions(expiresAtMs: number, nowMs: number = Date.now()) {
  const maxAge = Math.max(60, Math.floor((expiresAtMs - nowMs) / 1000))
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  }
}

/**
 * 위변조 방지 HMAC-SHA256 서명 쿠키 값 생성 (클라이언트 임의 코드 변조 차단)
 */
export function createSignedAffiliateCookieValue(
  record: AttributionRecord,
  brand: string = AFFILIATE_DEFAULT_BRAND
): string {
  const payload: SignedAffiliateCookiePayload = {
    b: brand,
    p: record.partnerId,
    c: record.referralCode,
    f: record.firstClickedAtMs,
    l: record.lastClickedAtMs,
    e: record.expiresAtMs,
    ...(record.boundUserId ? { u: record.boundUserId } : {}),
  }
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = crypto
    .createHmac('sha256', getAffiliateSigningSecret())
    .update(encoded)
    .digest('base64url')
  return `${encoded}.${sig}`
}

/**
 * 서명 및 만료 시각 검증 (위조·만료 쿠키 즉시 무효화)
 */
export function verifySignedAffiliateCookieValue(
  rawCookie: string | null | undefined,
  expectedBrand: string = AFFILIATE_DEFAULT_BRAND,
  nowMs: number = Date.now()
): AttributionRecord | null {
  if (!rawCookie || typeof rawCookie !== 'string') return null
  const parts = rawCookie.trim().split('.')
  if (parts.length !== 2) return null
  const [encoded, sig] = parts
  if (!encoded || !sig) return null

  const expectedSig = crypto
    .createHmac('sha256', getAffiliateSigningSecret())
    .update(encoded)
    .digest('base64url')

  const a = Buffer.from(sig)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SignedAffiliateCookiePayload
    if (!parsed || parsed.b !== expectedBrand) return null
    if (!parsed.p || !parsed.c) return null
    if (typeof parsed.e !== 'number' || parsed.e <= nowMs) return null
    return {
      partnerId: parsed.p,
      referralCode: parsed.c,
      firstClickedAtMs: typeof parsed.f === 'number' ? parsed.f : nowMs,
      lastClickedAtMs: typeof parsed.l === 'number' ? parsed.l : nowMs,
      expiresAtMs: parsed.e,
      boundUserId: typeof parsed.u === 'string' && parsed.u ? parsed.u : null,
    }
  } catch {
    return null
  }
}

/**
 * 브랜드별 추천인 정책 설정 조회 (DB 미적용 시 기본값 안전 폴백)
 */
export async function loadAffiliateSettings(
  brand: string = AFFILIATE_DEFAULT_BRAND
): Promise<{ settings: AffiliateSettingsConfig; migrationPending: boolean }> {
  try {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('affiliate_settings')
      .select('*')
      .eq('brand', brand)
      .maybeSingle()

    if (error) {
      if (isMissingAffiliateTableError(error)) {
        return { settings: { ...DEFAULT_AFFILIATE_SETTINGS, brand }, migrationPending: true }
      }
      return { settings: { ...DEFAULT_AFFILIATE_SETTINGS, brand }, migrationPending: false }
    }

    if (!data) {
      return { settings: { ...DEFAULT_AFFILIATE_SETTINGS, brand }, migrationPending: false }
    }

    const envFlag = (process.env.AFFILIATE_ENABLED || '').trim().toLowerCase()
    const enabledByEnv = envFlag === 'true' || envFlag === '1'
    const enabledByDb = Boolean(data.enabled)

    return {
      settings: {
        brand,
        enabled: enabledByEnv || enabledByDb,
        defaultCommissionRateBps: Number(data.default_commission_rate_bps ?? 3000),
        commissionBasis: (data.commission_basis === 'ex_vat_supply'
          ? 'ex_vat_supply'
          : 'net_paid_product') as AffiliateCommissionBasis,
        attributionWindowDays: Number(data.attribution_window_days ?? 30),
        settlementHoldDays: Number(data.settlement_hold_days ?? 30),
        minPayoutAmount: Number(data.min_payout_amount ?? 10000),
        payoutDayOfMonth: Number(data.payout_day_of_month ?? 15),
      },
      migrationPending: false,
    }
  } catch {
    return { settings: { ...DEFAULT_AFFILIATE_SETTINGS, brand }, migrationPending: false }
  }
}

const CLICK_DEDUP_WINDOW_MS = 10 * 60_000 // 동일 방문자·동일 파트너 10분 내 중복 클릭 로그 방지

export type AffiliateSyncEventType =
  | 'order_prepared'
  | 'payment_confirmed'
  | 'refund_reconcile'
  | 'unpaid_cancelled'
  | 'claim_hold'
  | 'user_attribution_sync'

/**
 * 추천인 비차단 훅 실패 내역 기록 (단순 try/catch로 오류를 숨기지 않고 안전 재처리 큐에 보존).
 * - 기록 자체가 실패하더라도 정상적인 결제·주문·환불 흐름을 절대 방해하지 않는다.
 */
export async function recordAffiliateSyncFailureSafe(params: {
  brand?: string
  eventType: AffiliateSyncEventType
  orderId?: string | null
  merchantUid?: string | null
  idempotencyKey: string
  payload: Record<string, unknown>
  errorCode: string
  errorMessage: string
}): Promise<void> {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  const safeMsg = String(params.errorMessage || 'unknown').slice(0, 500)
  console.error(
    `[affiliate-sync-failure] type=${params.eventType} orderId=${params.orderId || '-'} code=${params.errorCode} msg=${safeMsg}`
  )
  try {
    const admin = createSupabaseAdminClient()
    const nowIso = new Date().toISOString()
    const nextRetryIso = new Date(Date.now() + 60_000).toISOString()
    const { data: existing } = await admin
      .from('affiliate_sync_events')
      .select('id, attempt_count, status')
      .eq('brand', brand)
      .eq('idempotency_key', params.idempotencyKey)
      .maybeSingle()

    if (existing?.id) {
      if (existing.status === 'resolved') return
      await admin
        .from('affiliate_sync_events')
        .update({
          attempt_count: Number(existing.attempt_count || 0) + 1,
          last_error_code: params.errorCode.slice(0, 80),
          last_error_message: safeMsg,
          status: 'pending',
          next_retry_at: nextRetryIso,
          updated_at: nowIso,
        })
        .eq('id', existing.id)
      return
    }

    await admin.from('affiliate_sync_events').insert({
      brand,
      event_type: params.eventType,
      order_id: params.orderId || null,
      merchant_uid: params.merchantUid || null,
      idempotency_key: params.idempotencyKey,
      payload: params.payload,
      status: 'pending',
      attempt_count: 1,
      last_error_code: params.errorCode.slice(0, 80),
      last_error_message: safeMsg,
      next_retry_at: nextRetryIso,
      created_at: nowIso,
      updated_at: nowIso,
    })
  } catch (logErr) {
    console.error(
      '[affiliate-sync-failure] failed to persist failure event:',
      logErr instanceof Error ? logErr.message : 'unknown'
    )
  }
}

/**
 * 추천 링크 클릭 추적 (Last Click · 30일, 유효한 active 파트너만 인정, 중복 클릭 로그 방지)
 */
export async function recordAffiliateClick(params: {
  rawReferralCode: string
  existingCookieValue?: string | null
  currentUserId?: string | null
  landingPath?: string
  utmSource?: string | null
  utmMedium?: string | null
  utmCampaign?: string | null
  referrerHost?: string | null
  visitorSeed?: string
  brand?: string
  nowMs?: number
}): Promise<{
  tracked: boolean
  deduplicatedClick?: boolean
  signedCookieValue: string | null
  expiresAtMs: number | null
  referralCode?: string | null
}> {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  const nowMs = params.nowMs ?? Date.now()

  try {
    const { settings, migrationPending } = await loadAffiliateSettings(brand)
    if (migrationPending || !settings.enabled) {
      return { tracked: false, signedCookieValue: null, expiresAtMs: null }
    }

    const code = normalizeReferralCode(params.rawReferralCode)
    if (!code) {
      return { tracked: false, signedCookieValue: null, expiresAtMs: null }
    }

    const admin = createSupabaseAdminClient()
    const { data: partner, error } = await admin
      .from('affiliate_partners')
      .select('id, referral_code, status')
      .eq('brand', brand)
      .eq('referral_code', code)
      .maybeSingle()

    if (error || !partner || partner.status !== 'active') {
      return { tracked: false, signedCookieValue: null, expiresAtMs: null }
    }

    const rawExisting = verifySignedAffiliateCookieValue(params.existingCookieValue, brand, nowMs)
    // 타인 계정에 바인딩된 기존 쿠키는 새 클릭의 firstClickedAt 승계에 사용하지 않음
    const existing =
      rawExisting &&
      (!rawExisting.boundUserId || rawExisting.boundUserId === (params.currentUserId || null))
        ? rawExisting
        : null

    const nextBase = resolveLastClickAttributionPure({
      existing,
      incomingValidPartner: { partnerId: partner.id, referralCode: partner.referral_code },
      attributionWindowDays: settings.attributionWindowDays,
      nowMs,
    })

    if (!nextBase) {
      return { tracked: false, signedCookieValue: null, expiresAtMs: null }
    }

    const nextRecord: AttributionRecord = {
      ...nextBase,
      boundUserId: params.currentUserId || null,
    }

    const signedCookieValue = createSignedAffiliateCookieValue(nextRecord, brand)
    const visitorTokenHash = hashVisitorToken(params.visitorSeed || signedCookieValue)

    // 최근 10분 내 동일 방문자·동일 파트너 중복 클릭 로그 적재 방지
    const dedupSinceIso = new Date(nowMs - CLICK_DEDUP_WINDOW_MS).toISOString()
    const { data: recentClick } = await admin
      .from('affiliate_clicks')
      .select('id')
      .eq('brand', brand)
      .eq('partner_id', partner.id)
      .eq('visitor_token_hash', visitorTokenHash)
      .gte('clicked_at', dedupSinceIso)
      .limit(1)
      .maybeSingle()

    let deduplicatedClick = Boolean(recentClick?.id)
    if (!deduplicatedClick) {
      const { error: clickErr } = await admin.from('affiliate_clicks').insert({
        brand,
        partner_id: partner.id,
        referral_code: partner.referral_code,
        visitor_token_hash: visitorTokenHash,
        landing_path: (params.landingPath || '/').slice(0, 200),
        utm_source: params.utmSource ? params.utmSource.slice(0, 60) : null,
        utm_medium: params.utmMedium ? params.utmMedium.slice(0, 60) : null,
        utm_campaign: params.utmCampaign ? params.utmCampaign.slice(0, 80) : null,
        referrer_host: params.referrerHost ? params.referrerHost.slice(0, 80) : null,
        clicked_at: new Date(nowMs).toISOString(),
      })
      if (clickErr) {
        console.error('[recordAffiliateClick] insert error:', clickErr.message)
      }
    }

    return {
      tracked: true,
      deduplicatedClick,
      signedCookieValue,
      expiresAtMs: nextRecord.expiresAtMs,
      referralCode: partner.referral_code,
    }
  } catch (err) {
    console.error('[recordAffiliateClick] unexpected error:', err instanceof Error ? err.message : 'unknown')
    return { tracked: false, signedCookieValue: null, expiresAtMs: null }
  }
}

/**
 * 로그인·회원가입 시 쿠키의 추천 정보를 회원 서버 귀속 테이블에 연동 (만료일 임의 연장 금지!)
 * - 타인 계정(boundUserId) 쿠키 혼입 차단
 * - 성공 시 현재 계정에 바인딩된 서명 쿠키 값을 반환하여 브라우저 쿠키를 안전하게 갱신할 수 있도록 지원
 */
export async function syncAffiliateAttributionForUser(params: {
  userId: string
  rawCookieValue?: string | null
  brand?: string
  nowMs?: number
}): Promise<{
  synced: boolean
  rejectedOtherUserCookie?: boolean
  signedCookieValue?: string | null
  expiresAtMs?: number | null
  referralCode?: string | null
}> {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  const nowMs = params.nowMs ?? Date.now()
  try {
    const { settings, migrationPending } = await loadAffiliateSettings(brand)
    if (migrationPending || !settings.enabled) return { synced: false }

    const cookieAttr = verifySignedAffiliateCookieValue(params.rawCookieValue, brand, nowMs)
    const admin = createSupabaseAdminClient()
    const { data: existingRow } = await admin
      .from('affiliate_user_attributions')
      .select('id, partner_id, referral_code, first_clicked_at, last_clicked_at, expires_at')
      .eq('brand', brand)
      .eq('user_id', params.userId)
      .maybeSingle()

    const userAttr: AttributionRecord | null =
      existingRow && Date.parse(existingRow.expires_at) > nowMs
        ? {
            partnerId: existingRow.partner_id,
            referralCode: existingRow.referral_code,
            firstClickedAtMs: Date.parse(existingRow.first_clicked_at),
            lastClickedAtMs: Date.parse(existingRow.last_clicked_at),
            expiresAtMs: Date.parse(existingRow.expires_at),
            boundUserId: params.userId,
          }
        : null

    const { chosen, cookieRejectedForOtherUser } = chooseEffectiveAttributionPure({
      cookieAttr,
      userAttr,
      currentUserId: params.userId,
      nowMs,
    })

    if (cookieRejectedForOtherUser && !userAttr) {
      return { synced: false, rejectedOtherUserCookie: true }
    }
    if (!chosen) {
      return { synced: false, rejectedOtherUserCookie: cookieRejectedForOtherUser }
    }

    // 쿠키가 서버 기존 귀속보다 더 최신 클릭인 경우에만 서버 귀속 테이블 갱신 (만료일 임의 연장 금지)
    const shouldUpsertServer =
      !userAttr || chosen.lastClickedAtMs > userAttr.lastClickedAtMs

    if (shouldUpsertServer) {
      const { error: upsertErr } = await admin.from('affiliate_user_attributions').upsert(
        {
          brand,
          user_id: params.userId,
          partner_id: chosen.partnerId,
          referral_code: chosen.referralCode,
          first_clicked_at: new Date(chosen.firstClickedAtMs).toISOString(),
          last_clicked_at: new Date(chosen.lastClickedAtMs).toISOString(),
          expires_at: new Date(chosen.expiresAtMs).toISOString(), // 기존 만료일 그대로 보존 (연장 금지)
          updated_at: new Date(nowMs).toISOString(),
        },
        { onConflict: 'brand,user_id' }
      )
      if (upsertErr) {
        await recordAffiliateSyncFailureSafe({
          brand,
          eventType: 'user_attribution_sync',
          idempotencyKey: `user_sync:${params.userId}:${chosen.partnerId}:${chosen.lastClickedAtMs}`,
          payload: {
            userId: params.userId,
            chosen,
            brand,
          },
          errorCode: upsertErr.code || 'UPSERT_ERROR',
          errorMessage: upsertErr.message,
        })
        return { synced: false }
      }
    }

    const boundRecord: AttributionRecord = {
      ...chosen,
      boundUserId: params.userId,
    }

    return {
      synced: true,
      rejectedOtherUserCookie: cookieRejectedForOtherUser,
      signedCookieValue: createSignedAffiliateCookieValue(boundRecord, brand),
      expiresAtMs: boundRecord.expiresAtMs,
      referralCode: boundRecord.referralCode,
    }
  } catch (err) {
    await recordAffiliateSyncFailureSafe({
      brand,
      eventType: 'user_attribution_sync',
      idempotencyKey: `user_sync_err:${params.userId}:${Math.floor(nowMs / 60_000)}`,
      payload: { userId: params.userId, brand },
      errorCode: 'UNEXPECTED_ERROR',
      errorMessage: err instanceof Error ? err.message : 'unknown',
    })
    return { synced: false }
  }
}

/**
 * [비차단 훅 1] 주문 생성(prepare / bank-transfer) 시 추천 귀속 및 수수료 스냅샷 저장 (tracked_unpaid).
 * - 어떠한 오류가 발생해도 정상 주문 생성을 절대 방해하지 않으며, 실패 시 재처리 큐에 기록한다.
 */
export async function attachAffiliateToPreparedOrder(params: {
  orderId: string
  merchantUid?: string | null
  isTestOrder: boolean
  buyerType: 'member' | 'guest'
  userId?: string | null
  buyerEmail?: string | null
  buyerPhone?: string | null
  rawCookieValue?: string | null
  items: AffiliateOrderItemInput[]
  orderDiscountAmount: number
  orderShippingFee: number
  brand?: string
  nowMs?: number
  skipFailureQueue?: boolean
}): Promise<{ attached: boolean; blockedSelfReferral?: boolean }> {
  if (params.isTestOrder) return { attached: false }
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  const nowMs = params.nowMs ?? Date.now()

  try {
    const { settings, migrationPending } = await loadAffiliateSettings(brand)
    if (migrationPending || !settings.enabled) return { attached: false }

    const admin = createSupabaseAdminClient()

    // 1) 쿠키 귀속과 회원 서버 귀속 중 더 최신(Last Click) 유효 추천 선택 (타인 쿠키 차단)
    const cookieAttr = verifySignedAffiliateCookieValue(params.rawCookieValue, brand, nowMs)
    let userAttr: AttributionRecord | null = null
    if (params.userId) {
      const { data: uRow } = await admin
        .from('affiliate_user_attributions')
        .select('partner_id, referral_code, first_clicked_at, last_clicked_at, expires_at')
        .eq('brand', brand)
        .eq('user_id', params.userId)
        .maybeSingle()
      if (uRow && Date.parse(uRow.expires_at) > nowMs) {
        userAttr = {
          partnerId: uRow.partner_id,
          referralCode: uRow.referral_code,
          firstClickedAtMs: Date.parse(uRow.first_clicked_at),
          lastClickedAtMs: Date.parse(uRow.last_clicked_at),
          expiresAtMs: Date.parse(uRow.expires_at),
          boundUserId: params.userId,
        }
      }
    }

    const { chosen } = chooseEffectiveAttributionPure({
      cookieAttr,
      userAttr,
      currentUserId: params.userId || null,
      nowMs,
    })
    if (!chosen) return { attached: false }

    // 2) 파트너 활성 상태 확인 (종료·중지 파트너는 신규 귀속 불가)
    const { data: partner, error: partnerErr } = await admin
      .from('affiliate_partners')
      .select('id, referral_code, status, default_commission_rate_bps, linked_user_id, contact_email, contact_phone')
      .eq('brand', brand)
      .eq('id', chosen.partnerId)
      .maybeSingle()

    if (partnerErr) throw new Error(`partner_lookup_failed:${partnerErr.message}`)
    if (!partner || partner.status !== 'active') return { attached: false }

    // 3) 자기 추천 차단 검사
    const selfCheck = detectSelfReferralPure({
      partner: {
        linkedUserId: partner.linked_user_id,
        contactEmail: partner.contact_email,
        contactPhone: partner.contact_phone,
      },
      buyer: {
        userId: params.userId,
        email: params.buyerEmail,
        phone: params.buyerPhone,
      },
    })

    // 4) 상품별 수수료 규칙 조회 및 스냅샷 계산
    const { data: ruleRows, error: ruleErr } = await admin
      .from('affiliate_partner_product_rules')
      .select('partner_id, product_id, is_excluded, commission_rate_bps')
      .eq('brand', brand)

    if (ruleErr) throw new Error(`product_rules_lookup_failed:${ruleErr.message}`)

    const productRules: AffiliateProductRuleInput[] = (ruleRows || []).map((r: any) => ({
      partnerId: r.partner_id || null,
      productId: String(r.product_id),
      isExcluded: Boolean(r.is_excluded),
      commissionRateBps:
        typeof r.commission_rate_bps === 'number' ? r.commission_rate_bps : null,
    }))

    const calc = calculateOrderAffiliateCommissionPure({
      items: params.items,
      orderDiscountAmount: params.orderDiscountAmount,
      orderShippingFee: params.orderShippingFee,
      partnerId: partner.id,
      partnerDefaultRateBps:
        typeof partner.default_commission_rate_bps === 'number'
          ? partner.default_commission_rate_bps
          : null,
      settings,
      productRules,
    })

    const initialCommission = selfCheck.blocked ? 0 : calc.commissionAmount

    const { error: insertErr } = await admin.from('affiliate_order_commissions').insert({
      brand,
      order_id: params.orderId,
      merchant_uid: params.merchantUid || null,
      partner_id: partner.id,
      referral_code_snapshot: partner.referral_code,
      buyer_type: params.buyerType,
      is_self_referral_blocked: selfCheck.blocked,
      self_referral_reason: selfCheck.reason,
      commission_basis_snapshot: settings.commissionBasis,
      policy_snapshot: {
        defaultCommissionRateBps: settings.defaultCommissionRateBps,
        commissionBasis: settings.commissionBasis,
        attributionWindowDays: settings.attributionWindowDays,
        settlementHoldDays: settings.settlementHoldDays,
        minPayoutAmount: settings.minPayoutAmount,
        payoutDayOfMonth: settings.payoutDayOfMonth,
      },
      order_subtotal_amount: calc.orderSubtotalAmount,
      order_discount_amount: calc.orderDiscountAmount,
      order_shipping_fee: calc.orderShippingFee,
      eligible_product_amount: selfCheck.blocked ? 0 : calc.eligibleProductAmount,
      refunded_eligible_amount: 0,
      cumulative_refunded_amount: 0,
      net_commissionable_amount: selfCheck.blocked ? 0 : calc.netCommissionableAmount,
      applied_rate_summary: calc.appliedRateSummary,
      original_commission_amount: initialCommission,
      commission_amount: initialCommission,
      is_dispute_hold: false,
      status: selfCheck.blocked ? 'cancelled' : 'tracked_unpaid',
    })

    if (insertErr && insertErr.code !== '23505') {
      throw new Error(`commission_insert_failed:${insertErr.message}`)
    }

    return { attached: true, blockedSelfReferral: selfCheck.blocked }
  } catch (err) {
    if (!params.skipFailureQueue) {
      await recordAffiliateSyncFailureSafe({
        brand,
        eventType: 'order_prepared',
        orderId: params.orderId,
        merchantUid: params.merchantUid || null,
        idempotencyKey: `order_prepared:${params.orderId}`,
        payload: {
          orderId: params.orderId,
          merchantUid: params.merchantUid || null,
          isTestOrder: params.isTestOrder,
          buyerType: params.buyerType,
          userId: params.userId || null,
          buyerEmail: params.buyerEmail || null,
          buyerPhone: params.buyerPhone || null,
          rawCookieValue: params.rawCookieValue || null,
          items: params.items,
          orderDiscountAmount: params.orderDiscountAmount,
          orderShippingFee: params.orderShippingFee,
          brand,
          capturedAtMs: nowMs,
        },
        errorCode: 'ORDER_PREPARE_HOOK_FAILED',
        errorMessage: err instanceof Error ? err.message : 'unknown',
      })
    }
    return { attached: false }
  }
}

/**
 * [비차단 훅 2] 카드결제 승인 또는 무통장 입금확인 완료 시 수수료 확정 및 30일 보류(pending_hold) 전환.
 * - 결제 완료와 환불 이벤트의 순서가 바뀌어도 정확한 상태를 유지한다.
 */
export async function confirmAffiliateCommissionOnPaidOrder(params: {
  orderId: string
  isTestOrder?: boolean
  paidAtIso?: string
  brand?: string
  skipFailureQueue?: boolean
}): Promise<{ confirmed: boolean }> {
  if (params.isTestOrder) return { confirmed: false }
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  try {
    const { settings, migrationPending } = await loadAffiliateSettings(brand)
    if (migrationPending) return { confirmed: false }

    const admin = createSupabaseAdminClient()
    const { data: row, error: fetchErr } = await admin
      .from('affiliate_order_commissions')
      .select(
        'id, status, is_self_referral_blocked, commission_amount, cumulative_refunded_amount, paid_at, policy_snapshot'
      )
      .eq('brand', brand)
      .eq('order_id', params.orderId)
      .maybeSingle()

    if (fetchErr) throw new Error(`commission_fetch_failed:${fetchErr.message}`)
    if (!row) return { confirmed: false }

    const transition = resolvePaymentConfirmTransitionPure({
      currentStatus: row.status as AffiliateCommissionStatus,
      isSelfReferralBlocked: Boolean(row.is_self_referral_blocked),
      commissionAmount: Number(row.commission_amount || 0),
      cumulativeRefundedAmount: Number(row.cumulative_refunded_amount || 0),
      alreadyHasPaidAt: Boolean(row.paid_at),
    })

    if (!transition.shouldUpdate) {
      return { confirmed: false }
    }

    const paidMs = params.paidAtIso ? Date.parse(params.paidAtIso) : Date.now()
    const safePaidMs = Number.isFinite(paidMs) ? paidMs : Date.now()
    const snapshotHoldDays =
      typeof (row.policy_snapshot as Record<string, unknown> | null)?.settlementHoldDays === 'number'
        ? Number((row.policy_snapshot as Record<string, unknown>).settlementHoldDays)
        : settings.settlementHoldDays
    const holdUntilIso = new Date(
      safePaidMs + Math.max(0, snapshotHoldDays) * 86_400_000
    ).toISOString()

    const { error: updErr } = await admin
      .from('affiliate_order_commissions')
      .update({
        status: transition.nextStatus,
        paid_at: new Date(safePaidMs).toISOString(),
        hold_until_at: holdUntilIso,
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id)
      .eq('status', row.status)

    if (updErr) throw new Error(`commission_confirm_update_failed:${updErr.message}`)
    return { confirmed: true }
  } catch (err) {
    if (!params.skipFailureQueue) {
      await recordAffiliateSyncFailureSafe({
        brand,
        eventType: 'payment_confirmed',
        orderId: params.orderId,
        idempotencyKey: `payment_confirmed:${params.orderId}`,
        payload: {
          orderId: params.orderId,
          isTestOrder: Boolean(params.isTestOrder),
          paidAtIso: params.paidAtIso || new Date().toISOString(),
          brand,
        },
        errorCode: 'PAYMENT_CONFIRM_HOOK_FAILED',
        errorMessage: err instanceof Error ? err.message : 'unknown',
      })
    }
    return { confirmed: false }
  }
}

/**
 * [비차단 훅 2-B] 미입금 주문 취소 시 정산 제외(cancelled) 처리.
 */
export async function cancelAffiliateCommissionOnUnpaidOrder(params: {
  orderId: string
  brand?: string
  skipFailureQueue?: boolean
}): Promise<{ cancelled: boolean }> {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  try {
    const { migrationPending } = await loadAffiliateSettings(brand)
    if (migrationPending) return { cancelled: false }

    const admin = createSupabaseAdminClient()
    const { data: row, error: fetchErr } = await admin
      .from('affiliate_order_commissions')
      .select('id, status')
      .eq('brand', brand)
      .eq('order_id', params.orderId)
      .maybeSingle()

    if (fetchErr) throw new Error(`unpaid_cancel_fetch_failed:${fetchErr.message}`)
    if (!row || row.status !== 'tracked_unpaid') return { cancelled: false }

    const { error: updErr } = await admin
      .from('affiliate_order_commissions')
      .update({
        status: 'cancelled',
        commission_amount: 0,
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id)
      .eq('status', 'tracked_unpaid')

    if (updErr) throw new Error(`unpaid_cancel_update_failed:${updErr.message}`)
    return { cancelled: true }
  } catch (err) {
    if (!params.skipFailureQueue) {
      await recordAffiliateSyncFailureSafe({
        brand,
        eventType: 'unpaid_cancelled',
        orderId: params.orderId,
        idempotencyKey: `unpaid_cancelled:${params.orderId}`,
        payload: { orderId: params.orderId, brand },
        errorCode: 'UNPAID_CANCEL_HOOK_FAILED',
        errorMessage: err instanceof Error ? err.message : 'unknown',
      })
    }
    return { cancelled: false }
  }
}

/**
 * [비차단 훅 3] 주문 취소·전액 환불·부분 환불 발생 시 수수료 취소/재계산 또는 지급 후 차기 정산 차감 원장 생성.
 * - 반복 부분 환불 시 원래 확정 수수료(original_commission_amount)와 기차감 원장 합계를 검증해 중복 차감을 방지한다.
 */
export async function reconcileAffiliateCommissionOnRefund(params: {
  orderId: string
  cumulativeRefundedAmount: number
  reason?: string
  actorUserId?: string | null
  brand?: string
  skipFailureQueue?: boolean
}): Promise<{ reconciled: boolean; clawbackCreated?: boolean }> {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  try {
    const { migrationPending } = await loadAffiliateSettings(brand)
    if (migrationPending) return { reconciled: false }

    const admin = createSupabaseAdminClient()
    const { data: row, error: fetchErr } = await admin
      .from('affiliate_order_commissions')
      .select('*')
      .eq('brand', brand)
      .eq('order_id', params.orderId)
      .maybeSingle()

    if (fetchErr) throw new Error(`refund_commission_fetch_failed:${fetchErr.message}`)
    if (!row || row.is_self_referral_blocked || row.status === 'cancelled') {
      return { reconciled: false }
    }

    const prevCumulative = Math.max(0, Number(row.cumulative_refunded_amount || 0))
    const effectiveCumulativeRefund = Math.max(
      prevCumulative,
      Math.max(0, Math.floor(params.cumulativeRefundedAmount || 0))
    )

    const totalOrderPaidProductAmount = Math.max(
      0,
      Number(row.order_subtotal_amount || 0) - Number(row.order_discount_amount || 0)
    )

    // 반복 부분 환불 시에도 원래 확정 수수료(original_commission_amount) 기준으로 정확히 재계산
    const originalCommissionAmount =
      Number(row.original_commission_amount || 0) > 0
        ? Number(row.original_commission_amount)
        : Number(row.commission_amount || 0)

    // 지급 완료 건의 경우 이미 생성된 음수 조정 원장 합계를 조회하여 증분만 차감 (중복 차감 방지)
    let alreadyClawbackedAmount = 0
    if (row.status === 'paid') {
      const { data: existingAdjustments, error: adjFetchErr } = await admin
        .from('affiliate_commission_adjustments')
        .select('amount')
        .eq('brand', brand)
        .eq('order_id', params.orderId)
        .in('adjustment_type', ['post_payout_full_refund', 'post_payout_partial_refund'])

      if (adjFetchErr) throw new Error(`existing_adjustments_fetch_failed:${adjFetchErr.message}`)
      alreadyClawbackedAmount = (existingAdjustments || []).reduce(
        (sum: number, item: { amount?: number | null }) => sum + Number(item.amount || 0),
        0
      )
    }

    const calc = recalculateCommissionAfterRefundPure({
      currentStatus: row.status as AffiliateCommissionStatus,
      eligibleProductAmount: Number(row.eligible_product_amount || 0),
      originalCommissionAmount,
      totalOrderPaidProductAmount,
      cumulativeRefundedAmount: effectiveCumulativeRefund,
      alreadyClawbackedAmount,
    })

    const nowIso = new Date().toISOString()
    let clawbackCreated = false

    if (row.status === 'paid') {
      if (calc.clawbackAdjustmentAmount < 0) {
        const adjustmentType =
          calc.refundedEligibleAmount >= Number(row.eligible_product_amount || 0)
            ? 'post_payout_full_refund'
            : 'post_payout_partial_refund'
        const idempotencyKey = `clawback:${params.orderId}:${adjustmentType}:cum${effectiveCumulativeRefund}:delta${calc.clawbackAdjustmentAmount}`

        const { error: adjErr } = await admin.from('affiliate_commission_adjustments').insert({
          brand,
          partner_id: row.partner_id,
          origin_commission_id: row.id,
          order_id: params.orderId,
          idempotency_key: idempotencyKey,
          adjustment_type: adjustmentType,
          amount: calc.clawbackAdjustmentAmount,
          reason: params.reason || '지급 완료 후 주문 환불에 따른 차기 정산 차감',
          recovery_status: 'pending_offset',
          actor_user_id: params.actorUserId || null,
        })
        if (adjErr && adjErr.code !== '23505') {
          throw new Error(`clawback_insert_failed:${adjErr.message}`)
        }
        clawbackCreated = !adjErr
      }

      const { error: updPaidErr } = await admin
        .from('affiliate_order_commissions')
        .update({
          refunded_eligible_amount: calc.refundedEligibleAmount,
          cumulative_refunded_amount: effectiveCumulativeRefund,
          updated_at: nowIso,
        })
        .eq('id', row.id)
      if (updPaidErr) throw new Error(`paid_refund_update_failed:${updPaidErr.message}`)
    } else {
      const { error: updErr } = await admin
        .from('affiliate_order_commissions')
        .update({
          status: calc.nextStatus,
          refunded_eligible_amount: calc.refundedEligibleAmount,
          cumulative_refunded_amount: effectiveCumulativeRefund,
          commission_amount: calc.nextCommissionAmount,
          updated_at: nowIso,
        })
        .eq('id', row.id)
      if (updErr) throw new Error(`refund_commission_update_failed:${updErr.message}`)
    }

    return { reconciled: true, clawbackCreated }
  } catch (err) {
    if (!params.skipFailureQueue) {
      await recordAffiliateSyncFailureSafe({
        brand,
        eventType: 'refund_reconcile',
        orderId: params.orderId,
        idempotencyKey: `refund_reconcile:${params.orderId}:cum${Math.floor(params.cumulativeRefundedAmount || 0)}`,
        payload: {
          orderId: params.orderId,
          cumulativeRefundedAmount: Math.floor(params.cumulativeRefundedAmount || 0),
          reason: params.reason || null,
          actorUserId: params.actorUserId || null,
          brand,
        },
        errorCode: 'REFUND_RECONCILE_HOOK_FAILED',
        errorMessage: err instanceof Error ? err.message : 'unknown',
      })
    }
    return { reconciled: false }
  }
}

/**
 * [비차단 훅 4] 환불·반품 분쟁(클레임) 진행 중 정산 보류 설정/해제.
 */
export async function setAffiliateDisputeHold(params: {
  orderId: string
  hold: boolean
  reason?: string | null
  brand?: string
  skipFailureQueue?: boolean
}): Promise<{ updated: boolean }> {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  try {
    const { migrationPending } = await loadAffiliateSettings(brand)
    if (migrationPending) return { updated: false }

    const admin = createSupabaseAdminClient()
    const { data: row, error: fetchErr } = await admin
      .from('affiliate_order_commissions')
      .select('id, status')
      .eq('brand', brand)
      .eq('order_id', params.orderId)
      .maybeSingle()

    if (fetchErr) throw new Error(`dispute_hold_fetch_failed:${fetchErr.message}`)
    if (!row || row.status === 'paid' || row.status === 'cancelled') {
      return { updated: false }
    }

    const { error: updErr } = await admin
      .from('affiliate_order_commissions')
      .update({
        is_dispute_hold: params.hold,
        dispute_hold_reason: params.hold ? (params.reason || '환불·반품 분쟁 진행 중').slice(0, 200) : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id)

    if (updErr) throw new Error(`dispute_hold_update_failed:${updErr.message}`)
    return { updated: true }
  } catch (err) {
    if (!params.skipFailureQueue) {
      await recordAffiliateSyncFailureSafe({
        brand,
        eventType: 'claim_hold',
        orderId: params.orderId,
        idempotencyKey: `claim_hold:${params.orderId}:${params.hold ? 'on' : 'off'}`,
        payload: {
          orderId: params.orderId,
          hold: params.hold,
          reason: params.reason || null,
          brand,
        },
        errorCode: 'CLAIM_HOLD_HOOK_FAILED',
        errorMessage: err instanceof Error ? err.message : 'unknown',
      })
    }
    return { updated: false }
  }
}

/**
 * 기록된 실패 이벤트(affiliate_sync_events)를 당시 스냅샷 기준으로 안전하게 재처리한다.
 */
export async function retryFailedAffiliateSyncEvents(params?: {
  brand?: string
  limit?: number
}): Promise<{ processed: number; resolved: number; failed: number; abandoned: number }> {
  const brand = params?.brand || AFFILIATE_DEFAULT_BRAND
  const limit = Math.max(1, Math.min(50, Math.floor(params?.limit ?? 20)))
  const { migrationPending } = await loadAffiliateSettings(brand)
  if (migrationPending) {
    return { processed: 0, resolved: 0, failed: 0, abandoned: 0 }
  }

  const admin = createSupabaseAdminClient()
  const nowIso = new Date().toISOString()
  const { data: events, error } = await admin
    .from('affiliate_sync_events')
    .select('*')
    .eq('brand', brand)
    .in('status', ['pending', 'retrying'])
    .lte('next_retry_at', nowIso)
    .order('created_at', { ascending: true })
    .limit(limit)

  if (error || !events || events.length === 0) {
    return { processed: 0, resolved: 0, failed: 0, abandoned: 0 }
  }

  let resolved = 0
  let failed = 0
  let abandoned = 0

  for (const ev of events) {
    const payload = (ev.payload || {}) as Record<string, unknown>
    let ok = false
    let errMsg = ''

    try {
      if (ev.event_type === 'order_prepared') {
        const res = await attachAffiliateToPreparedOrder({
          orderId: String(payload.orderId || ev.order_id || ''),
          merchantUid: typeof payload.merchantUid === 'string' ? payload.merchantUid : null,
          isTestOrder: Boolean(payload.isTestOrder),
          buyerType: payload.buyerType === 'member' ? 'member' : 'guest',
          userId: typeof payload.userId === 'string' ? payload.userId : null,
          buyerEmail: typeof payload.buyerEmail === 'string' ? payload.buyerEmail : null,
          buyerPhone: typeof payload.buyerPhone === 'string' ? payload.buyerPhone : null,
          rawCookieValue: typeof payload.rawCookieValue === 'string' ? payload.rawCookieValue : null,
          items: Array.isArray(payload.items) ? (payload.items as AffiliateOrderItemInput[]) : [],
          orderDiscountAmount: Number(payload.orderDiscountAmount || 0),
          orderShippingFee: Number(payload.orderShippingFee || 0),
          brand,
          nowMs: typeof payload.capturedAtMs === 'number' ? payload.capturedAtMs : Date.now(),
          skipFailureQueue: true,
        })
        ok = res.attached
      } else if (ev.event_type === 'payment_confirmed') {
        await confirmAffiliateCommissionOnPaidOrder({
          orderId: String(payload.orderId || ev.order_id || ''),
          isTestOrder: Boolean(payload.isTestOrder),
          paidAtIso: typeof payload.paidAtIso === 'string' ? payload.paidAtIso : undefined,
          brand,
          skipFailureQueue: true,
        })
        ok = true
      } else if (ev.event_type === 'refund_reconcile') {
        await reconcileAffiliateCommissionOnRefund({
          orderId: String(payload.orderId || ev.order_id || ''),
          cumulativeRefundedAmount: Number(payload.cumulativeRefundedAmount || 0),
          reason: typeof payload.reason === 'string' ? payload.reason : undefined,
          actorUserId: typeof payload.actorUserId === 'string' ? payload.actorUserId : null,
          brand,
          skipFailureQueue: true,
        })
        ok = true
      } else if (ev.event_type === 'unpaid_cancelled') {
        await cancelAffiliateCommissionOnUnpaidOrder({
          orderId: String(payload.orderId || ev.order_id || ''),
          brand,
          skipFailureQueue: true,
        })
        ok = true
      } else if (ev.event_type === 'claim_hold') {
        await setAffiliateDisputeHold({
          orderId: String(payload.orderId || ev.order_id || ''),
          hold: Boolean(payload.hold),
          reason: typeof payload.reason === 'string' ? payload.reason : null,
          brand,
          skipFailureQueue: true,
        })
        ok = true
      } else if (ev.event_type === 'user_attribution_sync') {
        if (payload.userId && payload.chosen) {
          const chosen = payload.chosen as AttributionRecord
          const { error: upErr } = await admin.from('affiliate_user_attributions').upsert(
            {
              brand,
              user_id: String(payload.userId),
              partner_id: chosen.partnerId,
              referral_code: chosen.referralCode,
              first_clicked_at: new Date(chosen.firstClickedAtMs).toISOString(),
              last_clicked_at: new Date(chosen.lastClickedAtMs).toISOString(),
              expires_at: new Date(chosen.expiresAtMs).toISOString(),
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'brand,user_id' }
          )
          if (upErr) throw new Error(upErr.message)
          ok = true
        }
      }
    } catch (retryErr) {
      ok = false
      errMsg = retryErr instanceof Error ? retryErr.message : 'retry_failed'
    }

    const nextAttempts = Number(ev.attempt_count || 0) + 1
    if (ok) {
      resolved += 1
      await admin
        .from('affiliate_sync_events')
        .update({
          status: 'resolved',
          attempt_count: nextAttempts,
          resolved_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', ev.id)
    } else if (nextAttempts >= 5) {
      abandoned += 1
      await admin
        .from('affiliate_sync_events')
        .update({
          status: 'abandoned',
          attempt_count: nextAttempts,
          last_error_message: errMsg || ev.last_error_message,
          updated_at: new Date().toISOString(),
        })
        .eq('id', ev.id)
    } else {
      failed += 1
      const backoffMs = Math.min(30 * 60_000, Math.pow(2, nextAttempts) * 60_000)
      await admin
        .from('affiliate_sync_events')
        .update({
          status: 'retrying',
          attempt_count: nextAttempts,
          last_error_message: errMsg || ev.last_error_message,
          next_retry_at: new Date(Date.now() + backoffMs).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', ev.id)
    }
  }

  return { processed: events.length, resolved, failed, abandoned }
}
