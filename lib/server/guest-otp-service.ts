import crypto from 'crypto'
import type { EmailSender } from './email-sender'
import { createSupabaseAdminClient } from './supabase-admin'
import { isMultiFileEnabled } from './feature-flags'
import { listReportFulfillmentsByOrderIds, type ReportFulfillmentRecord } from './report-fulfillment-service'
import {
  determineCustomerClaimEligibility,
  getReturnRoundTripShippingFee,
  isActiveClaimStatus,
  listClaimsByOrderIds,
  sanitizeClaimForCustomer,
  type CustomerClaimEligibility,
  type CustomerClaimSummary,
} from './order-claim-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/guest-otp-service must only be used on the server')
}

export interface GuestOtpConfig {
  ttlSeconds: number
  maxAttempts: number
  cooldownSeconds: number
  maxIssuesPerWindow: number
  maxScopePerWindow: number
  tokenTtlSeconds: number
  hmacSecret: string
}

export class GuestOtpConfigError extends Error {
  readonly code = 'GUEST_OTP_SECRET_NOT_CONFIGURED'
  readonly status = 503
}

export function resolveGuestOtpConfig(overrides: Partial<GuestOtpConfig> = {}): GuestOtpConfig {
  const secret =
    overrides.hmacSecret ||
    process.env.GUEST_OTP_HMAC_SECRET?.trim() ||
    ''

  if (!secret) {
    throw new GuestOtpConfigError('GUEST_OTP_HMAC_SECRET 환경변수가 설정되지 않아 비회원 OTP 인증을 안전하게 차단합니다.')
  }

  return {
    ttlSeconds: overrides.ttlSeconds ?? (Number(process.env.GUEST_OTP_TTL_SECONDS) || 600),
    maxAttempts: overrides.maxAttempts ?? (Number(process.env.GUEST_OTP_MAX_ATTEMPTS) || 5),
    cooldownSeconds: overrides.cooldownSeconds ?? (Number(process.env.GUEST_OTP_COOLDOWN_SECONDS) || 60),
    maxIssuesPerWindow: overrides.maxIssuesPerWindow ?? 5,
    maxScopePerWindow: overrides.maxScopePerWindow ?? 10,
    tokenTtlSeconds: overrides.tokenTtlSeconds ?? 1800,
    hmacSecret: secret,
  }
}

export function normalizeGuestEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function hashWithServerSecret(value: string, secret: string, domain: string): string {
  return crypto.createHmac('sha256', secret).update(`${domain}:${value}`).digest('hex')
}

export function generateNumericOtp(): string {
  return String(crypto.randomInt(100_000, 1_000_000))
}

export function generateOpaqueAccessToken(): string {
  return crypto.randomBytes(32).toString('hex')
}

export interface GuestOrderAdditionalFileView {
  id: string
  display_name: string
  file_ext: string
  file_size_bytes: number | null
  version_no: number
  sort_order: number
}

export interface GuestOrderEntitlementView {
  id: string
  entitlement_type: 'ebook' | 'report'
  status: string
  ebook_id: string | null
  ebook_slug?: string | null
  ebook_title?: string | null
  additional_files?: GuestOrderAdditionalFileView[]
}

export interface GuestOrderView {
  id: string
  merchant_uid: string
  payment_status: string
  order_status: string
  refund_status: string
  refund_amount: number
  refund_reason: string | null
  payment_method: string | null
  shipping_fee?: number
  total_amount: number
  product_name: string | null
  product_title: string | null
  depositor_name: string | null
  bank_name: string | null
  bank_account_number: string | null
  bank_account_holder: string | null
  bank_payment_notice: string | null
  report_status: string | null
  report_review_status?: string | null
  report_file_version?: number | null
  shipping_status?: string | null
  courier?: string | null
  tracking_number?: string | null
  shipped_at?: string | null
  delivered_at?: string | null
  receiver_name?: string | null
  zipcode?: string | null
  address?: string | null
  detail_address?: string | null
  created_at: string
  items: Array<{
    id: string
    product_name: string
    product_type: string
    quantity: number
    line_total: number
    fulfillment_status: string
  }>
  entitlements: GuestOrderEntitlementView[]
  active_claim?: CustomerClaimSummary | null
  latest_claim?: CustomerClaimSummary | null
  claims?: CustomerClaimSummary[]
  claim_eligibility?: CustomerClaimEligibility
  return_round_trip_shipping_fee?: number
}

export interface GuestOtpRepo {
  issueOtp(params: {
    merchantUid: string
    normalizedEmail: string
    ipHash: string
    otpHash: string
    ttlSeconds: number
    cooldownSeconds: number
    maxIssuesPerWindow: number
    maxScopePerWindow: number
  }): Promise<{ allowed: boolean; should_send: boolean; reason?: string; merchant_uid?: string; email?: string }>
  invalidatePendingOtp?(params: { merchantUid: string; normalizedEmail: string; otpHash: string }): Promise<void>
  verifyOtp(params: {
    merchantUid: string
    normalizedEmail: string
    ipHash: string
    otpHash: string
    accessTokenHash: string
    maxAttempts: number
    tokenTtlSeconds: number
    maxScopePerWindow?: number
  }): Promise<{ verified: boolean; reason?: string; order_id?: string; merchant_uid?: string }>
  fetchGuestOrderByTokenHash(params: {
    merchantUid: string
    accessTokenHash: string
  }): Promise<GuestOrderView | null>
  claimGuestOrderToMember(params: {
    merchantUid: string
    accessTokenHash: string
    userId: string
  }): Promise<{ claimed: boolean; order_id: string; updated_entitlements?: number; idempotent?: boolean }>
}

export class SupabaseGuestOtpRepo implements GuestOtpRepo {
  private readonly admin = createSupabaseAdminClient()

  async issueOtp(params: {
    merchantUid: string
    normalizedEmail: string
    ipHash: string
    otpHash: string
    ttlSeconds: number
    cooldownSeconds: number
    maxIssuesPerWindow: number
    maxScopePerWindow: number
  }) {
    const { data, error } = await this.admin.rpc('issue_guest_order_otp', {
      p_merchant_uid: params.merchantUid,
      p_normalized_email: params.normalizedEmail,
      p_ip_hash: params.ipHash,
      p_otp_hash: params.otpHash,
      p_ttl_seconds: params.ttlSeconds,
      p_cooldown_seconds: params.cooldownSeconds,
      p_max_issues_per_window: params.maxIssuesPerWindow,
      p_max_scope_per_window: params.maxScopePerWindow,
    })
    if (error) throw new Error(error.message)
    return data as { allowed: boolean; should_send: boolean; reason?: string; merchant_uid?: string; email?: string }
  }

  async invalidatePendingOtp(params: { merchantUid: string; normalizedEmail: string; otpHash: string }) {
    const { error } = await this.admin.rpc('invalidate_pending_guest_otp', {
      p_merchant_uid: params.merchantUid,
      p_normalized_email: params.normalizedEmail,
      p_otp_hash: params.otpHash,
    })
    if (error) throw new Error(error.message)
  }

  async verifyOtp(params: {
    merchantUid: string
    normalizedEmail: string
    ipHash: string
    otpHash: string
    accessTokenHash: string
    maxAttempts: number
    tokenTtlSeconds: number
    maxScopePerWindow?: number
  }) {
    const { data, error } = await this.admin.rpc('verify_guest_order_otp', {
      p_merchant_uid: params.merchantUid,
      p_normalized_email: params.normalizedEmail,
      p_ip_hash: params.ipHash,
      p_otp_hash: params.otpHash,
      p_access_token_hash: params.accessTokenHash,
      p_max_attempts: params.maxAttempts,
      p_token_ttl_seconds: params.tokenTtlSeconds,
      p_max_scope_per_window: params.maxScopePerWindow ?? 15,
    })
    if (error) throw new Error(error.message)
    return data as { verified: boolean; reason?: string; order_id?: string; merchant_uid?: string }
  }

  async fetchGuestOrderByTokenHash(params: { merchantUid: string; accessTokenHash: string }): Promise<GuestOrderView | null> {
    const nowIso = new Date().toISOString()
    const { data: verif, error: verifErr } = await this.admin
      .from('guest_order_verifications')
      .select('id, order_id')
      .eq('access_token_hash', params.accessTokenHash)
      .not('verified_at', 'is', null)
      .is('used_at', null)
      .gt('access_token_expires_at', nowIso)
      .maybeSingle()

    if (verifErr) throw new Error(verifErr.message)
    if (!verif) return null

    const baseSelect = `
        id, merchant_uid, payment_status, order_status, refund_status, refund_amount, refund_reason,
        payment_method, shipping_fee, total_amount, product_name, product_title, depositor_name,
        bank_name, bank_account, account_holder, bank_payment_notice,
        report_status, report_review_status, report_file_version, created_at,
        order_items ( id, product_name, product_type, quantity, line_total, fulfillment_status ),
        user_entitlements ( id, entitlement_type, status, ebook_id )
      `
    const shippingSelect = `
        id, merchant_uid, payment_status, order_status, refund_status, refund_amount, refund_reason,
        payment_method, shipping_fee, total_amount, product_name, product_title, depositor_name,
        bank_name, bank_account, account_holder, bank_payment_notice,
        report_status, report_review_status, report_file_version,
        shipping_status, courier, tracking_number, shipped_at, delivered_at,
        receiver_name, zipcode, address, detail_address, created_at,
        order_items ( id, product_name, product_type, quantity, line_total, fulfillment_status ),
        user_entitlements ( id, entitlement_type, status, ebook_id )
      `

    let { data: order, error: orderErr } = await this.admin
      .from('orders')
      .select(shippingSelect)
      .eq('id', verif.order_id)
      .eq('merchant_uid', params.merchantUid)
      .is('user_id', null)
      .maybeSingle()

    if (orderErr && orderErr.message.includes('does not exist')) {
      const fallbackRes = await this.admin
        .from('orders')
        .select(baseSelect)
        .eq('id', verif.order_id)
        .eq('merchant_uid', params.merchantUid)
        .is('user_id', null)
        .maybeSingle()
      order = fallbackRes.data as typeof order
      orderErr = fallbackRes.error
    }

    if (orderErr) throw new Error(orderErr.message)
    if (!order) return null

    const isPaidActive =
      order.payment_status === '결제완료' &&
      ['paid', 'preparing', 'shipped', 'delivered'].includes(order.order_status) &&
      order.refund_status === 'none'

    const rawEntitlements = (Array.isArray(order.user_entitlements) ? order.user_entitlements : []) as Array<{
      id: string
      entitlement_type: 'ebook' | 'report'
      status: string
      ebook_id: string | null
    }>

    const activeEntitlements = isPaidActive ? rawEntitlements.filter((e) => e.status === 'active') : []

    const ebookIds = Array.from(
      new Set(
        activeEntitlements
          .filter((e) => e.entitlement_type === 'ebook' && e.ebook_id)
          .map((e) => e.ebook_id as string)
      )
    )
    const ebookTitleMap = new Map<string, string>()
    const ebookAssetsMap = new Map<string, GuestOrderAdditionalFileView[]>()
    let reportAssets: GuestOrderAdditionalFileView[] = []

    const hasReportEntitlement = activeEntitlements.some((e) => e.entitlement_type === 'report')
    const isReportApproved = order.report_review_status === 'approved' && (order.report_file_version || 0) > 0

    const multiFileOn = isMultiFileEnabled()
    const [ebookRowsRes, ebookAssetsRes, reportAssetsRes, claimsMap, dlCountRes, returnRoundTripShippingFee, fulfillmentsMap] =
      await Promise.all([
        ebookIds.length > 0
          ? this.admin.from('ebooks').select('id, title').in('id', ebookIds)
          : Promise.resolve({ data: [] as any[], error: null }),
        multiFileOn && ebookIds.length > 0
          ? this.admin
              .from('delivery_assets')
              .select('id, ebook_id, display_name, file_ext, file_size_bytes, current_version_no, sort_order')
              .eq('owner_type', 'ebook')
              .eq('is_active', true)
              .in('ebook_id', ebookIds)
              .order('sort_order', { ascending: true })
              .order('created_at', { ascending: true })
          : Promise.resolve({ data: [] as any[], error: null }),
        multiFileOn && hasReportEntitlement
          ? this.admin
              .from('delivery_assets')
              .select('id, fulfillment_id, display_name, file_ext, file_size_bytes, current_version_no, sort_order')
              .eq('owner_type', 'report')
              .eq('order_id', order.id)
              .eq('is_active', true)
              .order('sort_order', { ascending: true })
              .order('created_at', { ascending: true })
          : Promise.resolve({ data: [] as any[], error: null }),
        listClaimsByOrderIds([String(order.id)]),
        this.admin
          .from('download_link_logs')
          .select('id', { count: 'exact', head: true })
          .eq('order_id', order.id)
          .eq('status', 'issued'),
        getReturnRoundTripShippingFee(),
        hasReportEntitlement ? listReportFulfillmentsByOrderIds([String(order.id)]) : Promise.resolve(new Map()),
      ])

    const orderClaims = (claimsMap.get(String(order.id)) || []).map(sanitizeClaimForCustomer)
    const activeClaim = orderClaims.find((c) => isActiveClaimStatus(c.status)) || null
    const latestClaim = orderClaims[0] || null
    const claimEligibility = determineCustomerClaimEligibility(
      {
        ...(order as any),
        id: String(order.id),
        order_items: (Array.isArray(order.order_items) ? order.order_items : []) as any[],
        download_link_issued_count: dlCountRes.count ?? 0,
      },
      activeClaim ? { id: activeClaim.id, status: activeClaim.status } : null
    )

    for (const eb of ebookRowsRes.data || []) {
      if (eb?.id && eb?.title) {
        ebookTitleMap.set(eb.id, eb.title)
      }
    }

    if (!ebookAssetsRes.error) {
      for (const a of ebookAssetsRes.data || []) {
        if (!a?.ebook_id) continue
        const list = ebookAssetsMap.get(a.ebook_id) || []
        list.push({
          id: a.id,
          display_name: a.display_name,
          file_ext: a.file_ext,
          file_size_bytes: a.file_size_bytes,
          version_no: a.current_version_no,
          sort_order: a.sort_order,
        })
        ebookAssetsMap.set(a.ebook_id, list)
      }
    }

    if (!reportAssetsRes.error) {
      reportAssets = (reportAssetsRes.data || []).map((a: any) => ({
        id: a.id,
        fulfillment_id: a.fulfillment_id ?? null,
        display_name: a.display_name,
        file_ext: a.file_ext,
        file_size_bytes: a.file_size_bytes,
        version_no: a.current_version_no,
        sort_order: a.sort_order,
      }))
    }

    const orderFulfillments: ReportFulfillmentRecord[] = fulfillmentsMap.get(String(order.id)) || []
    const enrichedEntitlements: GuestOrderEntitlementView[] = activeEntitlements.map((e) => {
      if (e.entitlement_type === 'ebook') {
        return {
          ...e,
          ebook_title: e.ebook_id ? ebookTitleMap.get(e.ebook_id) ?? null : null,
          additional_files: e.ebook_id ? ebookAssetsMap.get(e.ebook_id) || [] : [],
        }
      }
      const entItemId = (e as { order_item_id?: string | null }).order_item_id ?? null
      const matchedF =
        (entItemId ? orderFulfillments.find((f: ReportFulfillmentRecord) => f.order_item_id === entItemId) : null) ||
        (orderFulfillments.length === 1 ? orderFulfillments[0] : null)
      const fApproved = matchedF ? matchedF.review_status === 'approved' && matchedF.file_version > 0 : isReportApproved
      const scopedAssets = matchedF
        ? reportAssets.filter((a: any) => !a.fulfillment_id || a.fulfillment_id === matchedF.id)
        : reportAssets
      return {
        ...e,
        ebook_title: matchedF?.product_name ?? null,
        fulfillment_id: matchedF?.id ?? null,
        report_status: matchedF?.report_status ?? order.report_status,
        report_review_status: matchedF?.review_status ?? order.report_review_status,
        report_file_version: matchedF?.file_version ?? order.report_file_version,
        additional_files: fApproved ? scopedAssets : [],
      } as GuestOrderEntitlementView
    })

    return {
      id: order.id,
      merchant_uid: order.merchant_uid,
      payment_status: order.payment_status,
      order_status: order.order_status,
      refund_status: order.refund_status,
      refund_amount: order.refund_amount,
      refund_reason: order.refund_reason,
      payment_method: order.payment_method,
      shipping_fee: order.shipping_fee ?? 0,
      total_amount: order.total_amount,
      product_name: order.product_name,
      product_title: order.product_title,
      depositor_name: order.depositor_name,
      bank_name: order.bank_name,
      bank_account_number: (order as any).bank_account ?? null,
      bank_account_holder: (order as any).account_holder ?? null,
      bank_payment_notice: order.bank_payment_notice,
      report_status: order.report_status,
      report_review_status: order.report_review_status,
      report_file_version: order.report_file_version,
      shipping_status: (order as any).shipping_status ?? null,
      courier: (order as any).courier ?? null,
      tracking_number: (order as any).tracking_number ?? null,
      shipped_at: (order as any).shipped_at ?? null,
      delivered_at: (order as any).delivered_at ?? null,
      receiver_name: (order as any).receiver_name ?? null,
      zipcode: (order as any).zipcode ?? null,
      address: (order as any).address ?? null,
      detail_address: (order as any).detail_address ?? null,
      created_at: order.created_at,
      items: (Array.isArray(order.order_items) ? order.order_items : []) as GuestOrderView['items'],
      entitlements: enrichedEntitlements,
      active_claim: activeClaim,
      latest_claim: latestClaim,
      claims: orderClaims,
      claim_eligibility: claimEligibility,
      return_round_trip_shipping_fee: returnRoundTripShippingFee,
    }
  }

  async claimGuestOrderToMember(params: { merchantUid: string; accessTokenHash: string; userId: string }) {
    const { data, error } = await this.admin.rpc('claim_guest_order_to_member', {
      p_merchant_uid: params.merchantUid,
      p_access_token_hash: params.accessTokenHash,
      p_user_id: params.userId,
    })
    if (error) throw new Error(error.message)
    return data as { claimed: boolean; order_id: string; updated_entitlements?: number; idempotent?: boolean }
  }
}

export const MASKED_OTP_REQUEST_MESSAGE =
  '입력하신 주문번호와 이메일 정보가 일치하면 인증번호가 발송됩니다. 메일함을 확인해 주세요.'

export async function requestGuestOrderOtpService(
  params: { merchantUid: string; email: string; clientIp: string },
  deps: { repo?: GuestOtpRepo; emailSender: EmailSender; config?: GuestOtpConfig }
): Promise<{
  httpStatus: number
  ok: boolean
  code: string
  message: string
  cooldownSeconds?: number
  ttlSeconds?: number
}> {
  const merchantUid = params.merchantUid?.trim()
  const normalizedEmail = normalizeGuestEmail(params.email || '')
  if (!merchantUid || !normalizedEmail || !normalizedEmail.includes('@')) {
    return {
      httpStatus: 400,
      ok: false,
      code: 'INVALID_INPUT',
      message: '주문번호와 올바른 이메일 주소를 모두 입력해 주세요.',
    }
  }

  const config = deps.config ?? resolveGuestOtpConfig()
  const repo = deps.repo ?? new SupabaseGuestOtpRepo()
  const otpCode = generateNumericOtp()
  const otpHash = hashWithServerSecret(otpCode, config.hmacSecret, `otp:${merchantUid}:${normalizedEmail}`)
  const ipHash = hashWithServerSecret(params.clientIp || 'unknown', config.hmacSecret, 'ip')

  const issued = await repo.issueOtp({
    merchantUid,
    normalizedEmail,
    ipHash,
    otpHash,
    ttlSeconds: config.ttlSeconds,
    cooldownSeconds: config.cooldownSeconds,
    maxIssuesPerWindow: config.maxIssuesPerWindow,
    maxScopePerWindow: config.maxScopePerWindow,
  })

  if (!issued.allowed) {
    return {
      httpStatus: 429,
      ok: false,
      code: issued.reason || 'RATE_LIMITED',
      message: '요청 횟수가 제한을 초과했거나 재발송 대기 시간입니다. 잠시 후 다시 시도해 주세요.',
      cooldownSeconds: config.cooldownSeconds,
      ttlSeconds: config.ttlSeconds,
    }
  }

  if (issued.should_send) {
    const sendResult = await deps.emailSender.sendGuestOtpEmail({
      toEmail: normalizedEmail,
      merchantUid,
      otpCode,
      ttlMinutes: Math.max(1, Math.round(config.ttlSeconds / 60)),
    })

    if (!sendResult.sent) {
      if (repo.invalidatePendingOtp) {
        await repo.invalidatePendingOtp({ merchantUid, normalizedEmail, otpHash }).catch(() => {})
      }
      return {
        httpStatus: 503,
        ok: false,
        code: sendResult.reason || 'EMAIL_SEND_FAILED',
        message: '인증번호 이메일 발송 설정이 완료되지 않았거나 일시적인 발송 오류가 발생했습니다.',
      }
    }
  }

  // 주문 존재 여부 및 이메일 일치 여부를 외부에 노출하지 않는 동일 응답
  return {
    httpStatus: 200,
    ok: true,
    code: 'OTP_REQUEST_ACCEPTED',
    message: MASKED_OTP_REQUEST_MESSAGE,
    cooldownSeconds: config.cooldownSeconds,
    ttlSeconds: config.ttlSeconds,
  }
}

export async function verifyGuestOrderOtpService(
  params: { merchantUid: string; email: string; otpCode: string; clientIp?: string },
  deps: { repo?: GuestOtpRepo; config?: GuestOtpConfig } = {}
): Promise<{ httpStatus: number; ok: boolean; code: string; message: string; accessToken?: string; expiresInSeconds?: number }> {
  const merchantUid = params.merchantUid?.trim()
  const normalizedEmail = normalizeGuestEmail(params.email || '')
  const otpCode = params.otpCode?.trim()

  if (!merchantUid || !normalizedEmail || !/^\d{6}$/.test(otpCode || '')) {
    return {
      httpStatus: 400,
      ok: false,
      code: 'INVALID_OTP_INPUT',
      message: '주문번호, 이메일, 6자리 인증번호를 정확히 입력해 주세요.',
    }
  }

  const config = deps.config ?? resolveGuestOtpConfig()
  const repo = deps.repo ?? new SupabaseGuestOtpRepo()
  const otpHash = hashWithServerSecret(otpCode, config.hmacSecret, `otp:${merchantUid}:${normalizedEmail}`)
  const ipHash = hashWithServerSecret(params.clientIp || 'unknown', config.hmacSecret, 'ip')
  const accessToken = generateOpaqueAccessToken()
  const accessTokenHash = hashWithServerSecret(accessToken, config.hmacSecret, 'guest_access')

  const result = await repo.verifyOtp({
    merchantUid,
    normalizedEmail,
    ipHash,
    otpHash,
    accessTokenHash,
    maxAttempts: config.maxAttempts,
    tokenTtlSeconds: config.tokenTtlSeconds,
    maxScopePerWindow: Math.max(config.maxScopePerWindow, 15),
  })

  if (!result.verified) {
    const isLocked =
      result.reason === 'LOCKED' ||
      result.reason === 'MAX_ATTEMPTS' ||
      result.reason === 'IP_VERIFY_RATE_LIMITED' ||
      result.reason === 'EMAIL_VERIFY_RATE_LIMITED'
    return {
      httpStatus: isLocked ? 429 : 400,
      ok: false,
      code: result.reason || 'INVALID_OR_EXPIRED',
      message: isLocked
        ? '인증 시도 횟수를 초과하여 일시적으로 잠겼습니다. 잠시 후 다시 시도해 주세요.'
        : '인증번호가 올바르지 않거나 만료되었습니다.',
    }
  }

  return {
    httpStatus: 200,
    ok: true,
    code: 'OTP_VERIFIED',
    message: '인증이 완료되었습니다.',
    accessToken,
    expiresInSeconds: config.tokenTtlSeconds,
  }
}

export async function getGuestOrderWithTokenService(
  params: { merchantUid: string; accessToken: string },
  deps: { repo?: GuestOtpRepo; config?: GuestOtpConfig } = {}
): Promise<{ httpStatus: number; ok: boolean; code: string; message?: string; order?: GuestOrderView }> {
  const merchantUid = params.merchantUid?.trim()
  const accessToken = params.accessToken?.trim()
  if (!merchantUid || !accessToken) {
    return { httpStatus: 400, ok: false, code: 'MISSING_TOKEN', message: '주문번호와 접근 토큰이 필요합니다.' }
  }

  const config = deps.config ?? resolveGuestOtpConfig()
  const repo = deps.repo ?? new SupabaseGuestOtpRepo()
  const accessTokenHash = hashWithServerSecret(accessToken, config.hmacSecret, 'guest_access')
  const order = await repo.fetchGuestOrderByTokenHash({ merchantUid, accessTokenHash })

  if (!order) {
    return {
      httpStatus: 401,
      ok: false,
      code: 'INVALID_OR_EXPIRED_TOKEN',
      message: '유효하지 않거나 만료된 접근 권한입니다. 다시 이메일 인증을 진행해 주세요.',
    }
  }

  return {
    httpStatus: 200,
    ok: true,
    code: 'OK',
    order,
  }
}

export async function claimGuestOrderToMemberService(
  params: { merchantUid: string; accessToken: string; userId: string },
  deps: { repo?: GuestOtpRepo; config?: GuestOtpConfig } = {}
) {
  const merchantUid = params.merchantUid?.trim()
  const accessToken = params.accessToken?.trim()
  const userId = params.userId?.trim()
  if (!merchantUid || !accessToken || !userId) {
    return { httpStatus: 400, ok: false, code: 'INVALID_INPUT', message: '회원 세션과 비회원 인증 정보가 모두 필요합니다.' }
  }

  const config = deps.config ?? resolveGuestOtpConfig()
  const repo = deps.repo ?? new SupabaseGuestOtpRepo()
  const accessTokenHash = hashWithServerSecret(accessToken, config.hmacSecret, 'guest_access')
  const res = await repo.claimGuestOrderToMember({ merchantUid, accessTokenHash, userId })
  return { httpStatus: 200, ok: true, code: 'CLAIMED', result: res }
}
