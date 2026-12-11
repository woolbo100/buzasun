import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { createSupabaseAdminClient } from './supabase-admin'
import { isMemberWithdrawalEnabled } from './feature-flags'
import { ResendEmailSender } from './email-sender'
import { renderMemberSecurityNoticeEmail } from './email-templates'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/member-profile-service must only be used on the server')
}

export interface MemberShippingAddress {
  receiverName: string
  receiverPhone: string
  zipcode: string
  address: string
  detailAddress: string
  deliveryNote: string
  updatedAt: string | null
}

export interface MemberProfilePayload {
  id: string
  email: string
  name: string
  phone: string
  role: string
  accountStatus: 'active' | 'withdrawn'
  createdAt: string | null
  updatedAt: string | null
  providers: string[]
  isEmailPasswordUser: boolean
  isSocialOnlyUser: boolean
  hasShippingAddress: boolean
  shippingAddress: MemberShippingAddress
  withdrawalEnabled: boolean
}

export interface WithdrawalBlocker {
  code: 'PENDING_DEPOSIT' | 'PHYSICAL_SHIPPING' | 'REPORT_IN_PROGRESS' | 'ACTIVE_CLAIM'
  label: string
  count: number
}

export interface WithdrawalEligibility {
  canWithdraw: boolean
  withdrawalEnabled: boolean
  blockers: WithdrawalBlocker[]
  hasDigitalPurchases: boolean
}

const FORBIDDEN_PROFILE_KEYS = new Set([
  'id',
  'role',
  'email',
  'account_status',
  'accountStatus',
  'withdrawn_at',
  'withdrawnAt',
  'created_at',
  'createdAt',
])

/**
 * /auth/callback 등에서 사용하는 next 리다이렉트 경로를 엄격하게 검증한다.
 * - 외부 URL(http:, https:, javascript:), 프로토콜 상대 경로(//evil.com),
 *   백슬래시(\), 인코딩된 우회(%2f%2f, %5c), 제어 문자를 모두 차단한다.
 */
export function sanitizeNextRedirectPath(raw: string | null | undefined, fallback = '/mypage'): string {
  if (!raw || typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed) return fallback

  // 제어 문자 차단
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return fallback

  // 반드시 단일 '/'로 시작해야 하며 '//' 또는 '/\' 차단
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback
  }

  // 백슬래시 또는 스킴 패턴 차단
  if (trimmed.includes('\\') || /^\/[a-zA-Z][a-zA-Z0-9+.-]*:/i.test(trimmed)) {
    return fallback
  }

  // 인코딩된 '//' 또는 '\' 우회 시도 차단 (최대 2회 디코딩 검사)
  let decoded = trimmed
  for (let i = 0; i < 2; i++) {
    try {
      const nextDecoded = decodeURIComponent(decoded)
      if (nextDecoded === decoded) break
      decoded = nextDecoded
    } catch {
      return fallback
    }
    if (
      decoded.startsWith('//') ||
      decoded.includes('\\') ||
      /^[a-zA-Z][a-zA-Z0-9+.-]*:/i.test(decoded) ||
      /[\u0000-\u001f\u007f]/.test(decoded)
    ) {
      return fallback
    }
  }

  // URL 파싱으로 최종 origin 이탈 여부 확인
  try {
    const parsed = new URL(trimmed, 'https://baekdohwa.local')
    if (parsed.origin !== 'https://baekdohwa.local') return fallback
    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return fallback
  }
}

export function detectAuthProvidersPure(user: {
  app_metadata?: { provider?: string; providers?: string[] } | null
  identities?: Array<{ provider?: string }> | null
}): {
  providers: string[]
  isEmailPasswordUser: boolean
  isSocialOnlyUser: boolean
} {
  const set = new Set<string>()
  if (Array.isArray(user.app_metadata?.providers)) {
    for (const p of user.app_metadata.providers) {
      if (typeof p === 'string' && p.trim()) set.add(p.trim().toLowerCase())
    }
  }
  if (typeof user.app_metadata?.provider === 'string' && user.app_metadata.provider.trim()) {
    set.add(user.app_metadata.provider.trim().toLowerCase())
  }
  if (Array.isArray(user.identities)) {
    for (const id of user.identities) {
      if (typeof id?.provider === 'string' && id.provider.trim()) {
        set.add(id.provider.trim().toLowerCase())
      }
    }
  }
  const providers = Array.from(set)
  const isEmailPasswordUser = providers.length === 0 || providers.includes('email')
  const isSocialOnlyUser = providers.length > 0 && !providers.includes('email')
  return { providers, isEmailPasswordUser, isSocialOnlyUser }
}

export function validateMemberProfilePatch(raw: Record<string, unknown>): {
  ok: true
  data: { name?: string; phone?: string }
} | {
  ok: false
  code: string
  message: string
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, code: 'INVALID_BODY', message: '잘못된 요청 형식입니다.' }
  }

  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_PROFILE_KEYS.has(key)) {
      return {
        ok: false,
        code: 'FORBIDDEN_FIELD',
        message: '이 항목은 회원 정보 수정으로 직접 변경할 수 없습니다.',
      }
    }
  }

  const out: { name?: string; phone?: string } = {}

  if ('name' in raw) {
    const name = typeof raw.name === 'string' ? raw.name.trim() : ''
    if (!name || name.length < 1 || name.length > 50) {
      return { ok: false, code: 'INVALID_NAME', message: '이름은 1자 이상 50자 이하로 입력해 주세요.' }
    }
    out.name = name
  }

  if ('phone' in raw) {
    const phone = typeof raw.phone === 'string' ? raw.phone.trim() : ''
    if (phone.length > 0) {
      const digits = phone.replace(/[^0-9]/g, '')
      if (digits.length < 9 || digits.length > 12) {
        return { ok: false, code: 'INVALID_PHONE', message: '올바른 휴대전화 번호를 입력해 주세요.' }
      }
    }
    out.phone = phone
  }

  if (Object.keys(out).length === 0) {
    return { ok: false, code: 'NO_FIELDS', message: '수정할 항목이 없습니다.' }
  }

  return { ok: true, data: out }
}

export function validateShippingAddressPatch(raw: Record<string, unknown>): {
  ok: true
  data: {
    default_receiver_name: string
    default_receiver_phone: string
    zipcode: string
    address: string
    detail_address: string
    default_delivery_note: string
  }
} | {
  ok: false
  code: string
  message: string
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, code: 'INVALID_BODY', message: '잘못된 배송지 정보입니다.' }
  }

  const receiverName = typeof raw.receiverName === 'string' ? raw.receiverName.trim() : ''
  const receiverPhone = typeof raw.receiverPhone === 'string' ? raw.receiverPhone.trim() : ''
  const zipcode = typeof raw.zipcode === 'string' ? raw.zipcode.trim() : ''
  const address = typeof raw.address === 'string' ? raw.address.trim() : ''
  const detailAddress = typeof raw.detailAddress === 'string' ? raw.detailAddress.trim() : ''
  const deliveryNote = typeof raw.deliveryNote === 'string' ? raw.deliveryNote.trim() : ''

  if (!receiverName || receiverName.length > 50) {
    return { ok: false, code: 'INVALID_RECEIVER_NAME', message: '수령인 이름을 입력해 주세요.' }
  }
  const phoneDigits = receiverPhone.replace(/[^0-9]/g, '')
  if (phoneDigits.length < 9 || phoneDigits.length > 12) {
    return { ok: false, code: 'INVALID_RECEIVER_PHONE', message: '올바른 수령인 연락처를 입력해 주세요.' }
  }
  if (!zipcode || !/^\d{5,6}$/.test(zipcode)) {
    return { ok: false, code: 'INVALID_ZIPCODE', message: '우편번호 검색을 통해 주소를 선택해 주세요.' }
  }
  if (!address || address.length > 200) {
    return { ok: false, code: 'INVALID_ADDRESS', message: '기본 주소를 입력해 주세요.' }
  }
  if (detailAddress.length > 200) {
    return { ok: false, code: 'INVALID_DETAIL_ADDRESS', message: '상세 주소는 200자 이하로 입력해 주세요.' }
  }
  if (deliveryNote.length > 200) {
    return { ok: false, code: 'INVALID_DELIVERY_NOTE', message: '배송 요청사항은 200자 이하로 입력해 주세요.' }
  }

  return {
    ok: true,
    data: {
      default_receiver_name: receiverName,
      default_receiver_phone: receiverPhone,
      zipcode,
      address,
      detail_address: detailAddress,
      default_delivery_note: deliveryNote,
    },
  }
}

export function evaluateWithdrawalEligibilityPure(params: {
  pendingDepositCount: number
  physicalShippingCount: number
  reportInProgressCount: number
  activeClaimCount: number
  hasDigitalPurchases: boolean
  withdrawalEnabled: boolean
}): WithdrawalEligibility {
  const blockers: WithdrawalBlocker[] = []

  if (params.pendingDepositCount > 0) {
    blockers.push({
      code: 'PENDING_DEPOSIT',
      label: '무통장 입금 확인 대기 중인 주문이 있습니다.',
      count: params.pendingDepositCount,
    })
  }
  if (params.physicalShippingCount > 0) {
    blockers.push({
      code: 'PHYSICAL_SHIPPING',
      label: '배송 준비 또는 배송 중인 실물 상품 주문이 있습니다.',
      count: params.physicalShippingCount,
    })
  }
  if (params.reportInProgressCount > 0) {
    blockers.push({
      code: 'REPORT_IN_PROGRESS',
      label: '제작 또는 검수 진행 중인 맞춤형 리포트가 있습니다.',
      count: params.reportInProgressCount,
    })
  }
  if (params.activeClaimCount > 0) {
    blockers.push({
      code: 'ACTIVE_CLAIM',
      label: '진행 중인 취소·반품·환불 신청이 있습니다.',
      count: params.activeClaimCount,
    })
  }

  return {
    canWithdraw: blockers.length === 0,
    withdrawalEnabled: params.withdrawalEnabled,
    blockers,
    hasDigitalPurchases: params.hasDigitalPurchases,
  }
}

export async function isAccountWithdrawn(userId: string): Promise<boolean> {
  const admin = createSupabaseAdminClient()
  const { data } = await admin
    .from('profiles')
    .select('account_status')
    .eq('id', userId)
    .maybeSingle()
  return data?.account_status === 'withdrawn'
}

export async function getMemberProfileForUser(userId: string): Promise<{
  ok: true
  profile: MemberProfilePayload
} | {
  ok: false
  status: number
  code: string
  message: string
}> {
  const admin = createSupabaseAdminClient()
  const [{ data: authRes, error: authErr }, { data: profileRow, error: profErr }] = await Promise.all([
    admin.auth.admin.getUserById(userId),
    admin.from('profiles').select('*').eq('id', userId).maybeSingle(),
  ])

  if (authErr || !authRes?.user) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', message: '회원 인증 정보를 확인할 수 없습니다.' }
  }
  if (profErr) {
    throw new Error(`Failed to fetch profile: ${profErr.message}`)
  }
  if (profileRow?.account_status === 'withdrawn') {
    return { ok: false, status: 403, code: 'ACCOUNT_WITHDRAWN', message: '탈퇴 처리된 계정입니다.' }
  }

  const authUser = authRes.user
  const providerInfo = detectAuthProvidersPure(authUser as any)

  // 인증 완료된 Auth 이메일과 profiles.email이 다르면 자동 동기화 + 보안 알림(비차단)
  const verifiedAuthEmail = (authUser.email || '').trim().toLowerCase()
  const storedProfileEmail = (profileRow?.email || '').trim().toLowerCase()
  if (verifiedAuthEmail && authUser.email_confirmed_at && storedProfileEmail && verifiedAuthEmail !== storedProfileEmail) {
    await syncVerifiedAuthEmailToProfile({
      userId,
      previousEmail: storedProfileEmail,
      verifiedNewEmail: verifiedAuthEmail,
    })
  }

  const zipcode = (profileRow?.zipcode || '').trim()
  const address = (profileRow?.address || '').trim()
  const hasShippingAddress = Boolean(zipcode && address)

  return {
    ok: true,
    profile: {
      id: userId,
      email: authUser.email || profileRow?.email || '',
      name: profileRow?.name || (authUser.user_metadata?.name as string) || '',
      phone: profileRow?.phone || '',
      role: profileRow?.role || 'user',
      accountStatus: profileRow?.account_status === 'withdrawn' ? 'withdrawn' : 'active',
      createdAt: profileRow?.created_at || authUser.created_at || null,
      updatedAt: profileRow?.updated_at || null,
      providers: providerInfo.providers,
      isEmailPasswordUser: providerInfo.isEmailPasswordUser,
      isSocialOnlyUser: providerInfo.isSocialOnlyUser,
      hasShippingAddress,
      shippingAddress: {
        receiverName: profileRow?.default_receiver_name || '',
        receiverPhone: profileRow?.default_receiver_phone || '',
        zipcode,
        address,
        detailAddress: profileRow?.detail_address || '',
        deliveryNote: profileRow?.default_delivery_note || '',
        updatedAt: profileRow?.shipping_address_updated_at || null,
      },
      withdrawalEnabled: isMemberWithdrawalEnabled(),
    },
  }
}

export async function updateMemberProfileForUser(
  userId: string,
  rawBody: Record<string, unknown>
): Promise<
  | { ok: true; profile: MemberProfilePayload }
  | { ok: false; status: number; code: string; message: string }
> {
  if (await isAccountWithdrawn(userId)) {
    return { ok: false, status: 403, code: 'ACCOUNT_WITHDRAWN', message: '탈퇴 처리된 계정입니다.' }
  }

  const validated = validateMemberProfilePatch(rawBody)
  if (!validated.ok && 'code' in validated) {
    return { ok: false, status: 400, code: validated.code, message: validated.message }
  }
  if (!validated.ok) {
    return { ok: false, status: 400, code: 'INVALID_BODY', message: '잘못된 요청입니다.' }
  }

  const admin = createSupabaseAdminClient()
  const updatePayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  }
  if (validated.data.name !== undefined) updatePayload.name = validated.data.name
  if (validated.data.phone !== undefined) updatePayload.phone = validated.data.phone

  const { error } = await admin.from('profiles').update(updatePayload).eq('id', userId)
  if (error) {
    throw new Error(`Failed to update profile: ${error.message}`)
  }

  return getMemberProfileForUser(userId)
}

export async function updateMemberShippingAddressForUser(
  userId: string,
  rawAddress: Record<string, unknown>
): Promise<
  | { ok: true; profile: MemberProfilePayload }
  | { ok: false; status: number; code: string; message: string }
> {
  if (await isAccountWithdrawn(userId)) {
    return { ok: false, status: 403, code: 'ACCOUNT_WITHDRAWN', message: '탈퇴 처리된 계정입니다.' }
  }

  const validated = validateShippingAddressPatch(rawAddress)
  if (!validated.ok && 'code' in validated) {
    return { ok: false, status: 400, code: validated.code, message: validated.message }
  }
  if (!validated.ok) {
    return { ok: false, status: 400, code: 'INVALID_BODY', message: '잘못된 배송지 정보입니다.' }
  }

  const admin = createSupabaseAdminClient()
  const nowIso = new Date().toISOString()
  const { error } = await admin
    .from('profiles')
    .update({
      ...validated.data,
      shipping_address_updated_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', userId)

  if (error) {
    throw new Error(`Failed to update shipping address: ${error.message}`)
  }

  return getMemberProfileForUser(userId)
}

export async function deleteMemberShippingAddressForUser(
  userId: string
): Promise<
  | { ok: true; profile: MemberProfilePayload }
  | { ok: false; status: number; code: string; message: string }
> {
  if (await isAccountWithdrawn(userId)) {
    return { ok: false, status: 403, code: 'ACCOUNT_WITHDRAWN', message: '탈퇴 처리된 계정입니다.' }
  }

  const admin = createSupabaseAdminClient()
  const nowIso = new Date().toISOString()
  // 배송지 컬럼만 초기화하며 회원 이름(name)과 일반 연락처(phone)는 유지한다.
  const { error } = await admin
    .from('profiles')
    .update({
      default_receiver_name: null,
      default_receiver_phone: null,
      zipcode: null,
      address: null,
      detail_address: null,
      default_delivery_note: null,
      shipping_address_updated_at: null,
      updated_at: nowIso,
    })
    .eq('id', userId)

  if (error) {
    throw new Error(`Failed to delete shipping address: ${error.message}`)
  }

  return getMemberProfileForUser(userId)
}

async function enqueueAndSendMemberSecurityEmailSafe(params: {
  userId: string
  kind: 'member_email_changed' | 'member_password_changed' | 'member_withdrawn'
  recipientEmail: string
  idempotencyKey: string
  previousEmail?: string | null
  newEmail?: string | null
}): Promise<{ sent: boolean; deduplicated: boolean }> {
  try {
    const recipient = params.recipientEmail.trim().toLowerCase()
    if (!recipient || !recipient.includes('@')) {
      return { sent: false, deduplicated: false }
    }

    const admin = createSupabaseAdminClient()
    const { data: existing } = await admin
      .from('email_outbox')
      .select('id, status')
      .eq('idempotency_key', params.idempotencyKey)
      .maybeSingle()

    if (existing) {
      return { sent: existing.status === 'accepted_by_provider', deduplicated: true }
    }

    const { data: inserted, error: insErr } = await admin
      .from('email_outbox')
      .insert({
        user_id: params.userId,
        order_id: null,
        email_type: params.kind,
        recipient_email: recipient,
        status: 'pending',
        idempotency_key: params.idempotencyKey,
      })
      .select('id')
      .maybeSingle()

    if (insErr || !inserted?.id) {
      return { sent: false, deduplicated: false }
    }

    const rendered = renderMemberSecurityNoticeEmail({
      kind: params.kind,
      recipientEmail: recipient,
      previousEmail: params.previousEmail,
      newEmail: params.newEmail,
      occurredAt: new Date().toISOString(),
    })

    const sender = new ResendEmailSender()
    const sendRes = await sender.sendTransactionalEmail({
      toEmail: recipient,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: params.idempotencyKey,
    })

    const nextStatus = sendRes.sent
      ? 'accepted_by_provider'
      : sendRes.errorCode === 'EMAIL_PROVIDER_NOT_CONFIGURED'
      ? 'provider_unconfigured'
      : sendRes.isPermanentFailure
      ? 'failed_permanent'
      : 'retry_waiting'

    await admin
      .from('email_outbox')
      .update({
        status: nextStatus,
        provider_message_id: sendRes.providerMessageId ?? null,
        error_code: sendRes.sent ? null : sendRes.errorCode || 'send_failed',
        error_message: sendRes.sent ? null : sendRes.errorMessage || sendRes.errorCode || 'send_failed',
        sent_at: sendRes.sent ? new Date().toISOString() : null,
        attempt_count: 1,
      })
      .eq('id', inserted.id)

    return { sent: sendRes.sent, deduplicated: false }
  } catch (err) {
    console.error('[member-security-email] non-blocking error:', {
      userId: params.userId,
      kind: params.kind,
      message: err instanceof Error ? err.message.slice(0, 120) : 'unknown',
    })
    return { sent: false, deduplicated: false }
  }
}

/**
 * Auth에서 이메일 인증이 완료된 경우에만 profiles.email을 동기화하고 보안 알림을 발송한다.
 * (클라이언트 임의 호출로 변경 불가 — 반드시 서버가 auth.users와 profiles를 직접 대조)
 */
export async function syncVerifiedAuthEmailToProfile(params: {
  userId: string
  previousEmail: string
  verifiedNewEmail: string
}): Promise<void> {
  const admin = createSupabaseAdminClient()
  const nowIso = new Date().toISOString()

  await admin
    .from('profiles')
    .update({ email: params.verifiedNewEmail, updated_at: nowIso })
    .eq('id', params.userId)

  const changeKeyBase = `member_email_changed:${params.userId}:${params.previousEmail}->${params.verifiedNewEmail}`
  // 기존 이메일과 신규 이메일 양쪽에 보안 알림 발송 (중복 방지 키 포함)
  await Promise.all([
    enqueueAndSendMemberSecurityEmailSafe({
      userId: params.userId,
      kind: 'member_email_changed',
      recipientEmail: params.previousEmail,
      idempotencyKey: `${changeKeyBase}:old`,
      previousEmail: params.previousEmail,
      newEmail: params.verifiedNewEmail,
    }),
    enqueueAndSendMemberSecurityEmailSafe({
      userId: params.userId,
      kind: 'member_email_changed',
      recipientEmail: params.verifiedNewEmail,
      idempotencyKey: `${changeKeyBase}:new`,
      previousEmail: params.previousEmail,
      newEmail: params.verifiedNewEmail,
    }),
  ])
}

export const RECOVERY_COOKIE_NAME = 'bdh_pw_recovery'
const RECOVERY_TTL_MS = 15 * 60 * 1000 // 15분

function getRecoveryHmacSecret(): string {
  return (
    process.env.GUEST_OTP_HMAC_SECRET ||
    process.env.SUPABASE_SECRET_KEY ||
    'dev-fallback-recovery-secret'
  )
}

export function createSignedRecoveryToken(userId: string, nowMs = Date.now()): string {
  const exp = nowMs + RECOVERY_TTL_MS
  const payload = `${userId}.${exp}`
  const sig = crypto.createHmac('sha256', getRecoveryHmacSecret()).update(payload).digest('hex')
  return `${payload}.${sig}`
}

export function verifySignedRecoveryToken(
  token: string | null | undefined,
  expectedUserId: string,
  nowMs = Date.now()
): boolean {
  if (!token || !expectedUserId) return false
  const parts = token.split('.')
  if (parts.length !== 3) return false
  const [uid, expStr, sig] = parts
  if (uid !== expectedUserId) return false
  const exp = Number(expStr)
  if (!Number.isFinite(exp) || exp < nowMs) return false
  const expectedSig = crypto
    .createHmac('sha256', getRecoveryHmacSecret())
    .update(`${uid}.${expStr}`)
    .digest('hex')
  if (sig.length !== expectedSig.length) return false
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))
}

/**
 * 서버 측에서 실제 비밀번호 변경을 수행하고, 변경이 실제로 성공한 경우에만 보안 알림 이메일을 발송한다.
 * - mode='change': 현재 비밀번호를 서버에서 직접 재인증(signInWithPassword)한 뒤 변경
 * - mode='recovery': /auth/callback?type=recovery 에서 발급된 HttpOnly 서명 쿠키가 본인(userId)과 일치하고 만료되지 않은 경우에만 변경
 */
export async function changeMemberPasswordOnServer(params: {
  userId: string
  userEmail: string
  mode: 'change' | 'recovery'
  currentPassword?: string
  newPassword: string
  recoveryCookieValue?: string | null
}): Promise<
  | { ok: true; noticeSent: boolean }
  | { ok: false; status: number; code: string; message: string }
> {
  if (await isAccountWithdrawn(params.userId)) {
    return { ok: false, status: 403, code: 'ACCOUNT_WITHDRAWN', message: '탈퇴 처리된 계정입니다.' }
  }

  const newPw = typeof params.newPassword === 'string' ? params.newPassword : ''
  if (newPw.length < 8 || newPw.length > 128) {
    return { ok: false, status: 400, code: 'INVALID_PASSWORD', message: '새 비밀번호는 8자 이상 128자 이하로 입력해 주세요.' }
  }

  const admin = createSupabaseAdminClient()
  const { data: authRes, error: authErr } = await admin.auth.admin.getUserById(params.userId)
  if (authErr || !authRes?.user) {
    return { ok: false, status: 401, code: 'UNAUTHORIZED', message: '회원 정보를 확인할 수 없습니다.' }
  }

  const providerInfo = detectAuthProvidersPure(authRes.user as any)
  if (providerInfo.isSocialOnlyUser) {
    return {
      ok: false,
      status: 400,
      code: 'SOCIAL_ONLY_ACCOUNT',
      message: '소셜 로그인 전용 계정은 비밀번호를 변경할 수 없습니다.',
    }
  }

  if (params.mode === 'recovery') {
    if (!verifySignedRecoveryToken(params.recoveryCookieValue, params.userId)) {
      return {
        ok: false,
        status: 403,
        code: 'RECOVERY_SESSION_REQUIRED',
        message: '유효한 비밀번호 재설정 인증 링크를 통해서만 변경할 수 있습니다. 비밀번호 찾기를 다시 진행해 주세요.',
      }
    }
  } else {
    const curPw = typeof params.currentPassword === 'string' ? params.currentPassword : ''
    if (!curPw) {
      return { ok: false, status: 400, code: 'CURRENT_PASSWORD_REQUIRED', message: '현재 비밀번호를 입력해 주세요.' }
    }
    if (curPw === newPw) {
      return { ok: false, status: 400, code: 'SAME_PASSWORD', message: '기존 비밀번호와 다른 새 비밀번호를 입력해 주세요.' }
    }

    const anonClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    )
    const { error: reauthErr } = await anonClient.auth.signInWithPassword({
      email: authRes.user.email || params.userEmail,
      password: curPw,
    })
    if (reauthErr) {
      return { ok: false, status: 401, code: 'INVALID_CURRENT_PASSWORD', message: '현재 비밀번호가 일치하지 않습니다.' }
    }
  }

  // 실제 비밀번호 변경 (서버 admin API)
  const { error: updateErr } = await admin.auth.admin.updateUserById(params.userId, {
    password: newPw,
  })
  if (updateErr) {
    return { ok: false, status: 400, code: 'PASSWORD_UPDATE_FAILED', message: '비밀번호 변경에 실패했습니다. 잠시 후 다시 시도해 주세요.' }
  }

  // 실제 비밀번호 변경이 서버에서 확정된 직후에만 보안 알림 발송 (5분 멱등 키로 중복 방지)
  const noticeRes = await sendVerifiedPasswordChangedNotice(params.userId)
  return { ok: true, noticeSent: noticeRes.sent }
}

/**
 * 비밀번호 변경 완료 후 서버에서 인증된 본인 계정 이메일로만 보안 알림을 발송한다.
 * (클라이언트가 발송 대상을 임의 지정할 수 없으며, 5분 단위 멱등 키로 중복 발송을 차단)
 */
export async function sendVerifiedPasswordChangedNotice(userId: string): Promise<{ sent: boolean; deduplicated: boolean }> {
  const admin = createSupabaseAdminClient()
  const { data: authRes } = await admin.auth.admin.getUserById(userId)
  const email = authRes?.user?.email
  if (!email) return { sent: false, deduplicated: false }

  const bucket5Min = Math.floor(Date.now() / (5 * 60 * 1000))
  return enqueueAndSendMemberSecurityEmailSafe({
    userId,
    kind: 'member_password_changed',
    recipientEmail: email,
    idempotencyKey: `member_password_changed:${userId}:${bucket5Min}`,
  })
}

export async function checkMemberWithdrawalEligibility(userId: string): Promise<WithdrawalEligibility> {
  const admin = createSupabaseAdminClient()
  const [{ data: orders }, { data: claims }, { data: entitlements }] = await Promise.all([
    admin
      .from('orders')
      .select('id, order_status, payment_status, shipping_status, report_status, report_review_status, is_legacy')
      .eq('user_id', userId)
      .eq('is_legacy', false),
    admin
      .from('order_claim_requests')
      .select('id, status')
      .eq('requester_user_id', userId)
      .in('status', ['requested', 'approved', 'return_requested']),
    admin
      .from('user_entitlements')
      .select('id')
      .eq('user_id', userId)
      .eq('status', 'active')
      .limit(1),
  ])

  const orderRows = orders || []
  let pendingDepositCount = 0
  let physicalShippingCount = 0
  let reportInProgressCount = 0

  for (const o of orderRows) {
    if (o.order_status === 'pending_deposit') {
      pendingDepositCount++
    }
    if (o.shipping_status === 'preparing' || o.shipping_status === 'shipped') {
      physicalShippingCount++
    }
    const isPaid = o.order_status === 'paid' || o.payment_status === '결제완료'
    if (
      isPaid &&
      (o.report_review_status === 'writing' ||
        o.report_review_status === 'pending_review' ||
        o.report_status === '작성중')
    ) {
      reportInProgressCount++
    }
  }

  return evaluateWithdrawalEligibilityPure({
    pendingDepositCount,
    physicalShippingCount,
    reportInProgressCount,
    activeClaimCount: (claims || []).length,
    hasDigitalPurchases: (entitlements || []).length > 0,
    withdrawalEnabled: isMemberWithdrawalEnabled(),
  })
}

/**
 * 안전 소프트 탈퇴 실행.
 * - MEMBER_WITHDRAWAL_ENABLED=true가 아닌 경우 실행을 차단한다.
 * - 진행 중 거래가 있으면 차단한다.
 * - auth.users 하드 삭제를 절대 수행하지 않으며, profiles 개인정보 익명화 + account_status='withdrawn' + Auth 로그인 차단으로 거래 기록을 보존한다.
 */
export async function executeSafeSoftWithdrawal(userId: string): Promise<
  | { ok: true }
  | { ok: false; status: number; code: string; message: string; blockers?: WithdrawalBlocker[] }
> {
  if (!isMemberWithdrawalEnabled()) {
    return {
      ok: false,
      status: 403,
      code: 'WITHDRAWAL_NOT_ENABLED',
      message: '현재 회원 탈퇴 정책 확정 및 안전 점검 중입니다. 탈퇴가 필요하시면 백도화 고객센터로 문의해 주세요.',
    }
  }

  const eligibility = await checkMemberWithdrawalEligibility(userId)
  if (!eligibility.canWithdraw) {
    return {
      ok: false,
      status: 409,
      code: 'ONGOING_ORDERS_EXIST',
      message: '진행 중인 주문·배송·리포트 제작 또는 환불 신청이 완료된 후 탈퇴하실 수 있습니다.',
      blockers: eligibility.blockers,
    }
  }

  const admin = createSupabaseAdminClient()
  const { data: authRes } = await admin.auth.admin.getUserById(userId)
  const originalEmail = authRes?.user?.email || null

  const nowIso = new Date().toISOString()
  const { error: profErr } = await admin
    .from('profiles')
    .update({
      name: '탈퇴 회원',
      phone: null,
      avatar_url: null,
      default_receiver_name: null,
      default_receiver_phone: null,
      zipcode: null,
      address: null,
      detail_address: null,
      default_delivery_note: null,
      shipping_address_updated_at: null,
      account_status: 'withdrawn',
      withdrawn_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', userId)

  if (profErr) {
    throw new Error(`Failed to withdraw profile: ${profErr.message}`)
  }

  // Auth 하드 삭제 대신 장기 로그인 차단(ban)으로 기존 orders / user_entitlements 연쇄 삭제 방지
  await admin.auth.admin.updateUserById(userId, {
    ban_duration: '876000h', // ~100년 로그인 차단
  })

  if (originalEmail) {
    await enqueueAndSendMemberSecurityEmailSafe({
      userId,
      kind: 'member_withdrawn',
      recipientEmail: originalEmail,
      idempotencyKey: `member_withdrawn:${userId}`,
    })
  }

  return { ok: true }
}
