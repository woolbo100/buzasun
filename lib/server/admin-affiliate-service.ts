import {
  AFFILIATE_DEFAULT_BRAND,
  AFFILIATE_SETTLEMENT_STATUS_LABELS,
  AFFILIATE_TAX_TYPE_LABELS,
  calculatePartnerMonthlySettlementPure,
  generateReferralCode,
  normalizeReferralCode,
  verifyOrdersBeforePayoutPure,
  type AffiliateChannelType,
  type AffiliateCommissionBasis,
  type AffiliatePartnerStatus,
  type AffiliateSettlementStatus,
  type AffiliateSettingsConfig,
  type AffiliateTaxType,
} from '../affiliate'
import { sanitizeCsvCell } from '../crm'
import { resolveProductDetailHref } from '../product-catalog'
import {
  confirmAffiliateCommissionOnPaidOrder,
  isMissingAffiliateTableError,
  loadAffiliateSettings,
  reconcileAffiliateCommissionOnRefund,
  retryFailedAffiliateSyncEvents,
} from './affiliate-service'
import { createSupabaseAdminClient } from './supabase-admin'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/admin-affiliate-service must only be used on the server')
}

export class AdminAffiliateError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const VALID_CHANNELS = new Set<AffiliateChannelType>([
  'instagram',
  'youtube',
  'blog',
  'threads',
  'tiktok',
  'community',
  'other',
])

const VALID_PARTNER_STATUSES = new Set<AffiliatePartnerStatus>(['active', 'paused', 'ended'])

const VALID_TAX_TYPES = new Set<AffiliateTaxType>([
  'pending_review',
  'individual_withholding',
  'business_vat_included',
  'business_vat_separate',
  'tax_exempt',
])

/**
 * 계좌번호 원문이 DB에 절대 저장되지 않도록 서버에서 강제 마스킹한다.
 * - 이미 마스킹된 값(예: ****1234)도 안전하게 정규화한다.
 */
export function maskAccountNumberStrictPure(raw: string | null | undefined): string | null {
  const cleaned = String(raw || '').trim()
  if (!cleaned) return null
  // 이미 마스킹 처리된 문자열(* 포함)은 기존 마스킹 형태를 안전하게 보존한다.
  if (cleaned.includes('*')) {
    return cleaned.slice(0, 32)
  }
  const digits = cleaned.replace(/[^0-9]/g, '')
  if (digits.length === 0) {
    return cleaned.slice(0, 24)
  }
  if (digits.length <= 4) {
    return `****-${digits}`
  }
  const last4 = digits.slice(-4)
  const prefix = digits.length >= 8 ? `${digits.slice(0, 3)}-` : ''
  return `${prefix}****-${last4}`
}

/**
 * 추천 코드 수정 가능 여부 판별 순수 함수.
 * - 클릭·회원 귀속·추천 주문/수수료 이력이 모두 0건일 때만 수정을 허용한다.
 */
export function canEditPartnerReferralCodePure(counts: {
  clickCount: number
  userAttributionCount: number
  orderCommissionCount: number
}): { allowed: boolean; reason: string | null } {
  const parts: string[] = []
  if (counts.clickCount > 0) parts.push(`추천 클릭 ${counts.clickCount}건`)
  if (counts.userAttributionCount > 0) parts.push(`회원 귀속 ${counts.userAttributionCount}건`)
  if (counts.orderCommissionCount > 0) parts.push(`추천 주문·수수료 ${counts.orderCommissionCount}건`)

  if (parts.length > 0) {
    return {
      allowed: false,
      reason: `이미 ${parts.join(', ')} 이력이 있어 기존 홍보 링크 보호를 위해 추천 코드를 수정할 수 없습니다.`,
    }
  }
  return { allowed: true, reason: null }
}

/**
 * 직전 월(YYYY-MM) 계산 순수 함수
 */
export function getPreviousMonthKeyPure(settlementMonth: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(settlementMonth)
  if (!m) return ''
  let year = Number(m[1])
  let month = Number(m[2]) - 1
  if (month < 1) {
    month = 12
    year -= 1
  }
  return `${year}-${String(month).padStart(2, '0')}`
}

/**
 * 정산 CSV 생성 (개인정보 최소 노출 + 수식 삽입 방지)
 */
export function buildAffiliateSettlementsCsvPure(
  rows: Array<{
    settlement_month: string
    partner_name: string
    referral_code: string
    tax_type_snapshot: string
    gross_commission_amount: number
    adjustment_amount: number
    carryover_in_amount: number
    withholding_tax_amount: number
    vat_amount: number
    net_payable_amount: number
    carryover_out_amount: number
    payout_bank_name: string | null
    payout_account_holder: string | null
    payout_account_number_masked: string | null
    status: string
    paid_at: string | null
    tax_document_verified: boolean
  }>
): string {
  const headers = [
    '정산월',
    '파트너명',
    '추천코드',
    '세무유형',
    '확정수수료(원)',
    '환불조정(원)',
    '전월이월(원)',
    '원천징수(원)',
    '부가세(원)',
    '실지급액(원)',
    '차월이월(원)',
    '은행명',
    '예금주',
    '마스킹계좌',
    '상태',
    '지급일시',
    '증빙확인',
  ]

  const lines = [headers.map((h) => sanitizeCsvCell(h)).join(',')]
  for (const r of rows) {
    const taxLabel =
      AFFILIATE_TAX_TYPE_LABELS[r.tax_type_snapshot as AffiliateTaxType] || r.tax_type_snapshot
    const statusLabel =
      AFFILIATE_SETTLEMENT_STATUS_LABELS[r.status as AffiliateSettlementStatus] || r.status
    const cols = [
      r.settlement_month,
      r.partner_name,
      r.referral_code,
      taxLabel,
      String(r.gross_commission_amount),
      String(r.adjustment_amount),
      String(r.carryover_in_amount),
      String(r.withholding_tax_amount),
      String(r.vat_amount),
      String(r.net_payable_amount),
      String(r.carryover_out_amount),
      r.payout_bank_name || '',
      r.payout_account_holder || '',
      r.payout_account_number_masked || '',
      statusLabel,
      r.paid_at || '',
      r.tax_document_verified ? '확인완료' : '미확인',
    ]
    lines.push(cols.map((c) => sanitizeCsvCell(c)).join(','))
  }
  return `\uFEFF${lines.join('\n')}`
}

export async function getAdminAffiliateOverview(params?: {
  brand?: string
  periodDays?: number | null
  partnerId?: string | null
}) {
  const brand = params?.brand || AFFILIATE_DEFAULT_BRAND
  const { settings, migrationPending } = await loadAffiliateSettings(brand)

  const admin = createSupabaseAdminClient()
  const { data: productsData } = await admin
    .from('products')
    .select('id, product_id, slug, name, type, price, is_active')
    .eq('is_active', true)
    .order('created_at', { ascending: false })
    .limit(100)

  const products = (productsData || []).map((p: any) => ({
    id: String(p.product_id || p.id).trim(),
    dbId: String(p.id),
    slug: String(p.slug || '').trim(),
    name: String(p.name || '').trim(),
    type: String(p.type || '').trim(),
    price: Number(p.price || 0),
    detailPath: resolveProductDetailHref({
      slug: p.slug,
      product_id: p.product_id,
      type: p.type,
    }),
  }))

  const emptyResult = {
    brand,
    migrationPending,
    settings,
    products,
    dashboard: {
      totalPartners: 0,
      activePartners: 0,
      totalClicks: 0,
      attributedOrders: 0,
      conversionRatePercent: 0,
      attributedSalesAmount: 0,
      pendingHoldCommission: 0,
      eligibleCommission: 0,
      paidCommission: 0,
      refundAdjustmentAmount: 0,
    },
    partnerStats: [] as Array<Record<string, unknown>>,
    partners: [] as Array<Record<string, unknown>>,
    productRules: [] as Array<Record<string, unknown>>,
    commissions: [] as Array<Record<string, unknown>>,
    settlements: [] as Array<Record<string, unknown>>,
    adjustments: [] as Array<Record<string, unknown>>,
    syncEvents: [] as Array<Record<string, unknown>>,
  }

  if (migrationPending) {
    return emptyResult
  }

  const sinceIso =
    params?.periodDays && params.periodDays > 0
      ? new Date(Date.now() - params.periodDays * 86_400_000).toISOString()
      : null

  const [
    partnersRes,
    rulesRes,
    clicksRes,
    userAttrRes,
    commissionsRes,
    settlementsRes,
    adjustmentsRes,
    syncEventsRes,
  ] = await Promise.all([
      admin
        .from('affiliate_partners')
        .select('*')
        .eq('brand', brand)
        .order('created_at', { ascending: false }),
      admin
        .from('affiliate_partner_product_rules')
        .select('*')
        .eq('brand', brand)
        .order('created_at', { ascending: false }),
      (() => {
        let q = admin
          .from('affiliate_clicks')
          .select('id, partner_id, referral_code, clicked_at')
          .eq('brand', brand)
        if (sinceIso) q = q.gte('clicked_at', sinceIso)
        if (params?.partnerId) q = q.eq('partner_id', params.partnerId)
        return q.order('clicked_at', { ascending: false }).limit(5000)
      })(),
      admin
        .from('affiliate_user_attributions')
        .select('partner_id')
        .eq('brand', brand)
        .limit(5000),
      (() => {
        let q = admin
          .from('affiliate_order_commissions')
          .select('*')
          .eq('brand', brand)
        if (sinceIso) q = q.gte('created_at', sinceIso)
        if (params?.partnerId) q = q.eq('partner_id', params.partnerId)
        return q.order('created_at', { ascending: false }).limit(1000)
      })(),
      admin
        .from('affiliate_settlements')
        .select('*')
        .eq('brand', brand)
        .order('settlement_month', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(500),
      admin
        .from('affiliate_commission_adjustments')
        .select('*')
        .eq('brand', brand)
        .order('created_at', { ascending: false })
        .limit(500),
      admin
        .from('affiliate_sync_events')
        .select('*')
        .eq('brand', brand)
        .order('created_at', { ascending: false })
        .limit(200),
    ])

  if (
    isMissingAffiliateTableError(partnersRes.error) ||
    isMissingAffiliateTableError(commissionsRes.error)
  ) {
    return { ...emptyResult, migrationPending: true }
  }

  const partners = (partnersRes.data || []) as Array<Record<string, any>>
  const productRules = (rulesRes.data || []) as Array<Record<string, any>>
  const clicks = (clicksRes.data || []) as Array<Record<string, any>>
  const userAttrs = (userAttrRes.data || []) as Array<Record<string, any>>
  const commissions = (commissionsRes.data || []) as Array<Record<string, any>>

  // 파트너별 전체 기간 이력 여부 조회 (기간 필터와 무관하게 추천 코드 수정 가능 여부를 정확히 판별)
  const [allClickPartnerRes, allCommPartnerRes] = await Promise.all([
    sinceIso
      ? admin.from('affiliate_clicks').select('partner_id').eq('brand', brand).limit(5000)
      : Promise.resolve({ data: clicks }),
    sinceIso
      ? admin.from('affiliate_order_commissions').select('partner_id').eq('brand', brand).limit(5000)
      : Promise.resolve({ data: commissions }),
  ])

  const totalClicksByPartner = new Map<string, number>()
  for (const r of (allClickPartnerRes.data || []) as Array<{ partner_id?: string }>) {
    if (!r.partner_id) continue
    totalClicksByPartner.set(r.partner_id, (totalClicksByPartner.get(r.partner_id) || 0) + 1)
  }
  const totalUserAttrByPartner = new Map<string, number>()
  for (const r of userAttrs) {
    if (!r.partner_id) continue
    totalUserAttrByPartner.set(String(r.partner_id), (totalUserAttrByPartner.get(String(r.partner_id)) || 0) + 1)
  }
  const totalCommsByPartner = new Map<string, number>()
  for (const r of (allCommPartnerRes.data || []) as Array<{ partner_id?: string }>) {
    if (!r.partner_id) continue
    totalCommsByPartner.set(r.partner_id, (totalCommsByPartner.get(r.partner_id) || 0) + 1)
  }

  const enrichedPartners = partners.map((p) => {
    const pid = String(p.id)
    const check = canEditPartnerReferralCodePure({
      clickCount: totalClicksByPartner.get(pid) || 0,
      userAttributionCount: totalUserAttrByPartner.get(pid) || 0,
      orderCommissionCount: totalCommsByPartner.get(pid) || 0,
    })
    return {
      ...p,
      can_edit_referral_code: check.allowed,
      referral_code_lock_reason: check.reason,
    }
  })
  const settlements = (settlementsRes.data || []) as Array<Record<string, any>>
  const adjustments = (adjustmentsRes.data || []) as Array<Record<string, any>>
  const syncEvents = isMissingAffiliateTableError(syncEventsRes.error)
    ? []
    : ((syncEventsRes.data || []) as Array<Record<string, any>>)

  // 주문 상세 보강 (결제수단, 결제상태, 환불상태, 상품명)
  const orderIds = Array.from(new Set(commissions.map((c) => String(c.order_id)).filter(Boolean)))
  const orderMap = new Map<string, Record<string, any>>()
  if (orderIds.length > 0) {
    const { data: orderRows } = await admin
      .from('orders')
      .select('id, merchant_uid, product_name, payment_method, payment_status, order_status, refund_status, refund_amount, total_amount, created_at')
      .in('id', orderIds)
    for (const o of orderRows || []) {
      orderMap.set(String((o as any).id), o as Record<string, any>)
    }
  }

  const partnerMap = new Map<string, Record<string, any>>()
  for (const p of partners) partnerMap.set(String(p.id), p)

  const clicksByPartner = new Map<string, number>()
  for (const c of clicks) {
    const pid = String(c.partner_id)
    clicksByPartner.set(pid, (clicksByPartner.get(pid) || 0) + 1)
  }

  const statsByPartner = new Map<
    string,
    {
      partnerId: string
      partnerName: string
      referralCode: string
      status: string
      clicks: number
      orders: number
      salesAmount: number
      pendingHoldCommission: number
      eligibleCommission: number
      paidCommission: number
    }
  >()
  for (const p of partners) {
    statsByPartner.set(String(p.id), {
      partnerId: String(p.id),
      partnerName: String(p.name),
      referralCode: String(p.referral_code),
      status: String(p.status),
      clicks: clicksByPartner.get(String(p.id)) || 0,
      orders: 0,
      salesAmount: 0,
      pendingHoldCommission: 0,
      eligibleCommission: 0,
      paidCommission: 0,
    })
  }

  let attributedOrders = 0
  let attributedSalesAmount = 0
  let pendingHoldCommission = 0
  let eligibleCommission = 0
  let paidCommission = 0
  let refundAdjustmentAmount = 0

  const enrichedCommissions = commissions.map((c) => {
    const ord = orderMap.get(String(c.order_id)) || null
    const partner = partnerMap.get(String(c.partner_id)) || null
    const isPaidLifecycle = ['pending_hold', 'eligible', 'approved', 'paid', 'adjusted'].includes(
      String(c.status)
    )
    const commAmt = Number(c.commission_amount || 0)
    const origAmt = Number(c.original_commission_amount || commAmt)
    const netEligibleSales = Math.max(
      0,
      Number(c.eligible_product_amount || 0) - Number(c.refunded_eligible_amount || 0)
    )

    if (isPaidLifecycle && !c.is_self_referral_blocked) {
      attributedOrders += 1
      attributedSalesAmount += netEligibleSales
      const st = statsByPartner.get(String(c.partner_id))
      if (st) {
        st.orders += 1
        st.salesAmount += netEligibleSales
        if (c.status === 'pending_hold' || c.status === 'adjusted') {
          st.pendingHoldCommission += commAmt
        } else if (c.status === 'eligible' || c.status === 'approved') {
          st.eligibleCommission += commAmt
        } else if (c.status === 'paid') {
          st.paidCommission += commAmt
        }
      }
    }

    if (c.status === 'pending_hold' || c.status === 'adjusted') {
      pendingHoldCommission += commAmt
    } else if (c.status === 'eligible' || c.status === 'approved') {
      eligibleCommission += commAmt
    } else if (c.status === 'paid') {
      paidCommission += commAmt
    }

    if (origAmt > commAmt && !c.is_self_referral_blocked) {
      refundAdjustmentAmount -= origAmt - commAmt
    }

    return {
      ...c,
      partner_name: partner?.name || '(알 수 없음)',
      order_product_name: ord?.product_name || '-',
      order_payment_method: ord?.payment_method || '-',
      order_payment_status: ord?.payment_status || '-',
      order_refund_status: ord?.refund_status || null,
      order_refund_amount: Number(ord?.refund_amount || c.cumulative_refunded_amount || 0),
    }
  })

  for (const adj of adjustments) {
    const amt = Number(adj.amount || 0)
    if (amt < 0) refundAdjustmentAmount += amt
  }

  const enrichedSettlements = settlements.map((s) => {
    const partner = partnerMap.get(String(s.partner_id)) || null
    return {
      ...s,
      partner_name: partner?.name || '(알 수 없음)',
      referral_code: partner?.referral_code || '-',
      payout_bank_name: partner?.payout_bank_name || null,
      payout_account_holder: partner?.payout_account_holder || null,
      payout_account_number_masked: partner?.payout_account_number_masked || null,
    }
  })

  const totalClicks = clicks.length
  const conversionRatePercent =
    totalClicks > 0 ? Number(((attributedOrders / totalClicks) * 100).toFixed(2)) : 0

  return {
    brand,
    migrationPending: false,
    settings,
    products,
    dashboard: {
      totalPartners: partners.length,
      activePartners: partners.filter((p) => p.status === 'active').length,
      totalClicks,
      attributedOrders,
      conversionRatePercent,
      attributedSalesAmount,
      pendingHoldCommission,
      eligibleCommission,
      paidCommission,
      refundAdjustmentAmount,
    },
    partnerStats: Array.from(statsByPartner.values()).sort((a, b) => b.salesAmount - a.salesAmount),
    partners: enrichedPartners,
    productRules,
    commissions: enrichedCommissions,
    settlements: enrichedSettlements,
    adjustments,
    syncEvents,
  }
}

export async function createAffiliatePartner(params: {
  adminUserId: string
  brand?: string
  name: string
  channelType?: string
  channelUrl?: string | null
  contactEmail?: string | null
  contactPhone?: string | null
  referralCode?: string | null
  status?: string
  defaultCommissionRateBps?: number | null
  taxType?: string
  withholdingRateBps?: number | null
  businessVatRateBps?: number
  payoutBankName?: string | null
  payoutAccountHolder?: string | null
  payoutAccountNumber?: string | null
  adminMemo?: string | null
}) {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  const name = String(params.name || '').trim()
  if (!name || name.length > 80) {
    throw new AdminAffiliateError(400, 'INVALID_NAME', '파트너명은 1~80자로 입력해 주세요.')
  }

  const channelType = (
    VALID_CHANNELS.has(params.channelType as AffiliateChannelType) ? params.channelType : 'instagram'
  ) as AffiliateChannelType
  const status = (
    VALID_PARTNER_STATUSES.has(params.status as AffiliatePartnerStatus) ? params.status : 'active'
  ) as AffiliatePartnerStatus
  const taxType = (
    VALID_TAX_TYPES.has(params.taxType as AffiliateTaxType) ? params.taxType : 'pending_review'
  ) as AffiliateTaxType

  const rawCodeInput = String(params.referralCode || '').trim()
  let code = ''
  if (rawCodeInput) {
    const upper = rawCodeInput.toUpperCase()
    if (!/^[A-Z0-9_-]{3,32}$/.test(upper)) {
      throw new AdminAffiliateError(
        400,
        'INVALID_REFERRAL_CODE',
        '추천 코드는 영문·숫자·하이픈(-)·언더바(_) 조합 3~32자로 입력해 주세요.'
      )
    }
    code = normalizeReferralCode(upper)
  } else {
    code = generateReferralCode('BDH')
  }

  const defaultRate =
    params.defaultCommissionRateBps === null || params.defaultCommissionRateBps === undefined
      ? null
      : Math.max(0, Math.min(10000, Math.floor(Number(params.defaultCommissionRateBps))))

  const withholdingRate =
    params.withholdingRateBps === null || params.withholdingRateBps === undefined
      ? null
      : Math.max(0, Math.min(5000, Math.floor(Number(params.withholdingRateBps))))

  const vatRate =
    typeof params.businessVatRateBps === 'number'
      ? Math.max(0, Math.min(3000, Math.floor(params.businessVatRateBps)))
      : 1000

  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('affiliate_partners')
    .insert({
      brand,
      name,
      channel_type: channelType,
      channel_url: params.channelUrl ? String(params.channelUrl).trim().slice(0, 300) : null,
      contact_email: params.contactEmail ? String(params.contactEmail).trim().slice(0, 120) : null,
      contact_phone: params.contactPhone ? String(params.contactPhone).trim().slice(0, 40) : null,
      referral_code: code,
      status,
      default_commission_rate_bps: defaultRate,
      tax_type: taxType,
      withholding_rate_bps: withholdingRate,
      business_vat_rate_bps: vatRate,
      payout_bank_name: params.payoutBankName ? String(params.payoutBankName).trim().slice(0, 40) : null,
      payout_account_holder: params.payoutAccountHolder
        ? String(params.payoutAccountHolder).trim().slice(0, 60)
        : null,
      payout_account_number_masked: maskAccountNumberStrictPure(params.payoutAccountNumber),
      admin_memo: params.adminMemo ? String(params.adminMemo).trim().slice(0, 1000) : null,
      created_by: params.adminUserId,
      updated_by: params.adminUserId,
    })
    .select('*')
    .single()

  if (error) {
    if (error.code === '23505') {
      throw new AdminAffiliateError(409, 'DUPLICATE_REFERRAL_CODE', '이미 사용 중인 추천인 코드입니다.')
    }
    throw new AdminAffiliateError(500, 'PARTNER_CREATE_FAILED', error.message)
  }

  return data
}

export async function updateAffiliatePartner(params: {
  id: string
  adminUserId: string
  brand?: string
  patch: Record<string, unknown>
}) {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  const p = params.patch
  const updates: Record<string, unknown> = {
    updated_by: params.adminUserId,
    updated_at: new Date().toISOString(),
  }

  if (typeof p.name === 'string') {
    const clean = p.name.trim()
    if (!clean || clean.length > 80) {
      throw new AdminAffiliateError(400, 'INVALID_NAME', '파트너명은 1~80자로 입력해 주세요.')
    }
    updates.name = clean
  }
  if (typeof p.channelType === 'string' && VALID_CHANNELS.has(p.channelType as AffiliateChannelType)) {
    updates.channel_type = p.channelType
  }
  if (p.channelUrl !== undefined) {
    updates.channel_url = p.channelUrl ? String(p.channelUrl).trim().slice(0, 300) : null
  }
  if (p.contactEmail !== undefined) {
    updates.contact_email = p.contactEmail ? String(p.contactEmail).trim().slice(0, 120) : null
  }
  if (p.contactPhone !== undefined) {
    updates.contact_phone = p.contactPhone ? String(p.contactPhone).trim().slice(0, 40) : null
  }
  if (typeof p.status === 'string' && VALID_PARTNER_STATUSES.has(p.status as AffiliatePartnerStatus)) {
    updates.status = p.status
  }
  if (p.defaultCommissionRateBps !== undefined) {
    updates.default_commission_rate_bps =
      p.defaultCommissionRateBps === null || p.defaultCommissionRateBps === ''
        ? null
        : Math.max(0, Math.min(10000, Math.floor(Number(p.defaultCommissionRateBps))))
  }
  if (typeof p.taxType === 'string' && VALID_TAX_TYPES.has(p.taxType as AffiliateTaxType)) {
    updates.tax_type = p.taxType
  }
  if (p.withholdingRateBps !== undefined) {
    updates.withholding_rate_bps =
      p.withholdingRateBps === null || p.withholdingRateBps === ''
        ? null
        : Math.max(0, Math.min(5000, Math.floor(Number(p.withholdingRateBps))))
  }
  if (p.businessVatRateBps !== undefined && p.businessVatRateBps !== null) {
    updates.business_vat_rate_bps = Math.max(0, Math.min(3000, Math.floor(Number(p.businessVatRateBps))))
  }
  if (p.payoutBankName !== undefined) {
    updates.payout_bank_name = p.payoutBankName ? String(p.payoutBankName).trim().slice(0, 40) : null
  }
  if (p.payoutAccountHolder !== undefined) {
    updates.payout_account_holder = p.payoutAccountHolder
      ? String(p.payoutAccountHolder).trim().slice(0, 60)
      : null
  }
  // 계좌번호: 변경할 새 번호를 입력한 경우에만 마스킹 후 갱신 (빈 값 전송 시 기존 마스킹 계좌 보존)
  if (p.clearPayoutAccount === true) {
    updates.payout_account_number_masked = null
  } else if (typeof p.payoutAccountNumber === 'string' && p.payoutAccountNumber.trim()) {
    updates.payout_account_number_masked = maskAccountNumberStrictPure(p.payoutAccountNumber)
  }
  if (p.adminMemo !== undefined) {
    updates.admin_memo = p.adminMemo ? String(p.adminMemo).trim().slice(0, 1000) : null
  }

  const admin = createSupabaseAdminClient()

  // 추천 코드 변경 요청이 있는 경우: 형식 검증 + 클릭·회원귀속·주문 이력 0건 여부를 서버에서 직접 검증
  if (typeof p.referralCode === 'string' && p.referralCode.trim()) {
    const requestedUpper = p.referralCode.trim().toUpperCase()
    if (!/^[A-Z0-9_-]{3,32}$/.test(requestedUpper)) {
      throw new AdminAffiliateError(
        400,
        'INVALID_REFERRAL_CODE',
        '추천 코드는 영문·숫자·하이픈(-)·언더바(_) 조합 3~32자로 입력해 주세요.'
      )
    }

    const { data: currentPartner, error: curErr } = await admin
      .from('affiliate_partners')
      .select('id, referral_code')
      .eq('brand', brand)
      .eq('id', params.id)
      .maybeSingle()

    if (curErr || !currentPartner) {
      throw new AdminAffiliateError(404, 'PARTNER_NOT_FOUND', '파트너 정보를 찾을 수 없습니다.')
    }

    if (currentPartner.referral_code !== requestedUpper) {
      const [{ count: clickCount }, { count: userAttrCount }, { count: commCount }] =
        await Promise.all([
          admin
            .from('affiliate_clicks')
            .select('id', { count: 'exact', head: true })
            .eq('brand', brand)
            .eq('partner_id', params.id),
          admin
            .from('affiliate_user_attributions')
            .select('id', { count: 'exact', head: true })
            .eq('brand', brand)
            .eq('partner_id', params.id),
          admin
            .from('affiliate_order_commissions')
            .select('id', { count: 'exact', head: true })
            .eq('brand', brand)
            .eq('partner_id', params.id),
        ])

      const policyCheck = canEditPartnerReferralCodePure({
        clickCount: clickCount || 0,
        userAttributionCount: userAttrCount || 0,
        orderCommissionCount: commCount || 0,
      })
      if (!policyCheck.allowed) {
        throw new AdminAffiliateError(
          409,
          'REFERRAL_CODE_LOCKED',
          policyCheck.reason || '관련 이력이 있어 추천 코드를 수정할 수 없습니다.'
        )
      }

      updates.referral_code = normalizeReferralCode(requestedUpper)
    }
  }

  const { data, error } = await admin
    .from('affiliate_partners')
    .update(updates)
    .eq('brand', brand)
    .eq('id', params.id)
    .select('*')
    .single()

  if (error) {
    if (error.code === '23505') {
      throw new AdminAffiliateError(409, 'DUPLICATE_REFERRAL_CODE', '이미 사용 중인 추천인 코드입니다.')
    }
    throw new AdminAffiliateError(500, 'PARTNER_UPDATE_FAILED', error.message)
  }
  return data
}

export async function deleteOrEndAffiliatePartner(params: {
  id: string
  adminUserId: string
  brand?: string
}) {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  const admin = createSupabaseAdminClient()

  // 기존 주문 또는 정산 기록이 있으면 물리 삭제를 차단하고 종료(ended) 처리
  const [{ count: commCount }, { count: settCount }] = await Promise.all([
    admin
      .from('affiliate_order_commissions')
      .select('id', { count: 'exact', head: true })
      .eq('brand', brand)
      .eq('partner_id', params.id),
    admin
      .from('affiliate_settlements')
      .select('id', { count: 'exact', head: true })
      .eq('brand', brand)
      .eq('partner_id', params.id),
  ])

  if ((commCount || 0) > 0 || (settCount || 0) > 0) {
    const { data, error } = await admin
      .from('affiliate_partners')
      .update({
        status: 'ended',
        updated_by: params.adminUserId,
        updated_at: new Date().toISOString(),
      })
      .eq('brand', brand)
      .eq('id', params.id)
      .select('*')
      .single()
    if (error) throw new AdminAffiliateError(500, 'PARTNER_END_FAILED', error.message)
    return {
      action: 'ended' as const,
      partner: data,
      message: '기존 주문 또는 정산 이력이 있어 물리 삭제 대신 종료(ended) 상태로 전환했습니다.',
    }
  }

  const { error } = await admin
    .from('affiliate_partners')
    .delete()
    .eq('brand', brand)
    .eq('id', params.id)
  if (error) throw new AdminAffiliateError(500, 'PARTNER_DELETE_FAILED', error.message)
  return { action: 'deleted' as const, message: '이력이 없는 파트너를 삭제했습니다.' }
}

export async function upsertAffiliateProductRule(params: {
  brand?: string
  partnerId?: string | null
  productId: string
  isExcluded: boolean
  commissionRateBps?: number | null
}) {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  const productId = String(params.productId || '').trim()
  if (!productId) {
    throw new AdminAffiliateError(400, 'INVALID_PRODUCT', '상품을 선택해 주세요.')
  }
  const partnerId = params.partnerId ? String(params.partnerId).trim() : null
  const rateBps = params.isExcluded
    ? null
    : params.commissionRateBps === null || params.commissionRateBps === undefined
    ? null
    : Math.max(0, Math.min(10000, Math.floor(Number(params.commissionRateBps))))

  const admin = createSupabaseAdminClient()
  // partner_id가 NULL일 수 있으므로 기존 행을 안전하게 조회 후 update 또는 insert
  let existingQuery = admin
    .from('affiliate_partner_product_rules')
    .select('id')
    .eq('brand', brand)
    .eq('product_id', productId)
  existingQuery = partnerId ? existingQuery.eq('partner_id', partnerId) : existingQuery.is('partner_id', null)

  const { data: existing } = await existingQuery.maybeSingle()
  const nowIso = new Date().toISOString()

  if (existing?.id) {
    const { data, error } = await admin
      .from('affiliate_partner_product_rules')
      .update({
        is_excluded: Boolean(params.isExcluded),
        commission_rate_bps: rateBps,
        updated_at: nowIso,
      })
      .eq('id', existing.id)
      .select('*')
      .single()
    if (error) throw new AdminAffiliateError(500, 'RULE_UPDATE_FAILED', error.message)
    return data
  }

  const { data, error } = await admin
    .from('affiliate_partner_product_rules')
    .insert({
      brand,
      partner_id: partnerId,
      product_id: productId,
      is_excluded: Boolean(params.isExcluded),
      commission_rate_bps: rateBps,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select('*')
    .single()

  if (error) throw new AdminAffiliateError(500, 'RULE_CREATE_FAILED', error.message)
  return data
}

export async function deleteAffiliateProductRule(id: string, brand: string = AFFILIATE_DEFAULT_BRAND) {
  const admin = createSupabaseAdminClient()
  const { error } = await admin
    .from('affiliate_partner_product_rules')
    .delete()
    .eq('brand', brand)
    .eq('id', id)
  if (error) throw new AdminAffiliateError(500, 'RULE_DELETE_FAILED', error.message)
  return { deleted: true }
}

/**
 * 월별 파트너 정산서 생성 (중복 생성·중복 정산·중복 이월·중복 차감 원천 방지)
 */
export async function generateMonthlyAffiliateSettlements(params: {
  settlementMonth: string
  adminUserId: string
  brand?: string
}) {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  if (!/^\d{4}-\d{2}$/.test(params.settlementMonth)) {
    throw new AdminAffiliateError(400, 'INVALID_MONTH', '정산월 형식은 YYYY-MM 이어야 합니다.')
  }

  const { settings, migrationPending } = await loadAffiliateSettings(brand)
  if (migrationPending) {
    throw new AdminAffiliateError(503, 'MIGRATION_PENDING', '033번 추천인 DB 마이그레이션이 필요합니다.')
  }

  const admin = createSupabaseAdminClient()
  const nowIso = new Date().toISOString()

  // 1) 보류기간(30일)이 경과하고 분쟁 보류 중이 아닌 주문을 정산 가능(eligible)으로 승격
  await admin
    .from('affiliate_order_commissions')
    .update({ status: 'eligible', updated_at: nowIso })
    .eq('brand', brand)
    .in('status', ['pending_hold', 'adjusted'])
    .eq('is_dispute_hold', false)
    .lte('hold_until_at', nowIso)
    .gt('commission_amount', 0)

  const prevMonth = getPreviousMonthKeyPure(params.settlementMonth)

  const [partnersRes, existingSettRes, prevSettRes, eligibleCommRes, unappliedAdjRes] =
    await Promise.all([
      admin.from('affiliate_partners').select('*').eq('brand', brand),
      admin
        .from('affiliate_settlements')
        .select('partner_id')
        .eq('brand', brand)
        .eq('settlement_month', params.settlementMonth),
      prevMonth
        ? admin
            .from('affiliate_settlements')
            .select('partner_id, carryover_out_amount')
            .eq('brand', brand)
            .eq('settlement_month', prevMonth)
        : Promise.resolve({ data: [] }),
      admin
        .from('affiliate_order_commissions')
        .select('id, partner_id, commission_amount')
        .eq('brand', brand)
        .eq('status', 'eligible')
        .eq('is_dispute_hold', false)
        .is('settlement_id', null),
      admin
        .from('affiliate_commission_adjustments')
        .select('id, partner_id, amount')
        .eq('brand', brand)
        .is('applied_settlement_id', null)
        .eq('recovery_status', 'pending_offset'),
    ])

  const existingPartnerIds = new Set(
    ((existingSettRes.data || []) as Array<{ partner_id: string }>).map((r) => r.partner_id)
  )
  const prevCarryoverMap = new Map<string, number>()
  for (const r of (prevSettRes.data || []) as Array<{ partner_id: string; carryover_out_amount: number }>) {
    prevCarryoverMap.set(r.partner_id, Number(r.carryover_out_amount || 0))
  }

  const commByPartner = new Map<string, Array<{ id: string; commission_amount: number }>>()
  for (const c of (eligibleCommRes.data || []) as Array<{ id: string; partner_id: string; commission_amount: number }>) {
    const arr = commByPartner.get(c.partner_id) || []
    arr.push({ id: c.id, commission_amount: Number(c.commission_amount || 0) })
    commByPartner.set(c.partner_id, arr)
  }

  const adjByPartner = new Map<string, Array<{ id: string; amount: number }>>()
  for (const a of (unappliedAdjRes.data || []) as Array<{ id: string; partner_id: string; amount: number }>) {
    const arr = adjByPartner.get(a.partner_id) || []
    arr.push({ id: a.id, amount: Number(a.amount || 0) })
    adjByPartner.set(a.partner_id, arr)
  }

  let createdCount = 0
  let skippedExistingCount = 0

  for (const partner of (partnersRes.data || []) as Array<Record<string, any>>) {
    const pid = String(partner.id)
    if (existingPartnerIds.has(pid)) {
      skippedExistingCount += 1
      continue
    }

    const pComms = commByPartner.get(pid) || []
    const pAdjs = adjByPartner.get(pid) || []
    const carryoverIn = prevCarryoverMap.get(pid) || 0

    if (pComms.length === 0 && pAdjs.length === 0 && carryoverIn === 0) {
      continue
    }

    const grossCommission = pComms.reduce((s, c) => s + c.commission_amount, 0)
    const adjustmentAmount = pAdjs.reduce((s, a) => s + a.amount, 0)

    const calc = calculatePartnerMonthlySettlementPure({
      grossCommissionAmount: grossCommission,
      adjustmentAmount,
      carryoverInAmount: carryoverIn,
      minPayoutAmount: settings.minPayoutAmount,
      taxType: (partner.tax_type || 'pending_review') as AffiliateTaxType,
      withholdingRateBps:
        typeof partner.withholding_rate_bps === 'number' ? partner.withholding_rate_bps : null,
      businessVatRateBps: Number(partner.business_vat_rate_bps ?? 1000),
    })

    const { data: insertedSett, error: insErr } = await admin
      .from('affiliate_settlements')
      .insert({
        brand,
        partner_id: pid,
        settlement_month: params.settlementMonth,
        gross_commission_amount: grossCommission,
        adjustment_amount: adjustmentAmount,
        carryover_in_amount: carryoverIn,
        net_before_tax_amount: calc.netBeforeTaxAmount,
        tax_type_snapshot: partner.tax_type || 'pending_review',
        withholding_rate_bps_snapshot: Number(partner.withholding_rate_bps ?? 0),
        withholding_tax_amount: calc.withholdingTaxAmount,
        vat_amount: calc.vatAmount,
        net_payable_amount: calc.netPayableAmount,
        carryover_out_amount: calc.carryoverOutAmount,
        status: calc.status,
      })
      .select('id')
      .single()

    if (insErr || !insertedSett?.id) {
      if (insErr?.code === '23505') {
        skippedExistingCount += 1
        continue
      }
      throw new AdminAffiliateError(500, 'SETTLEMENT_CREATE_FAILED', insErr?.message || '정산서 생성 실패')
    }

    const settId = insertedSett.id
    if (pComms.length > 0) {
      await admin
        .from('affiliate_order_commissions')
        .update({ settlement_id: settId, updated_at: nowIso })
        .in(
          'id',
          pComms.map((c) => c.id)
        )
        .is('settlement_id', null)
    }

    if (pAdjs.length > 0) {
      await admin
        .from('affiliate_commission_adjustments')
        .update({ applied_settlement_id: settId, recovery_status: 'offset_applied' })
        .in(
          'id',
          pAdjs.map((a) => a.id)
        )
        .is('applied_settlement_id', null)
    }

    createdCount += 1
  }

  return {
    settlementMonth: params.settlementMonth,
    createdCount,
    skippedExistingCount,
  }
}

/**
 * 정산 승인 또는 지급 완료 처리 (지급 직전 환불·분쟁·보류기간 재검증 + 세무 미확정 차단)
 */
export async function updateAffiliateSettlementStatus(params: {
  settlementId: string
  action: 'approve' | 'mark_paid'
  adminUserId: string
  taxDocumentVerified?: boolean
  taxDocumentType?: string | null
  taxDocumentNote?: string | null
  payoutMemo?: string | null
  brand?: string
}) {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  const admin = createSupabaseAdminClient()

  const { data: sett, error: settErr } = await admin
    .from('affiliate_settlements')
    .select('*')
    .eq('brand', brand)
    .eq('id', params.settlementId)
    .maybeSingle()

  if (settErr || !sett) {
    throw new AdminAffiliateError(404, 'SETTLEMENT_NOT_FOUND', '정산서를 찾을 수 없습니다.')
  }

  if (sett.status === 'paid') {
    throw new AdminAffiliateError(409, 'IMMUTABLE_PAID_SETTLEMENT', '이미 지급 완료된 정산서는 수정할 수 없습니다.')
  }
  if (sett.status === 'carried_over' || sett.status === 'cancelled') {
    throw new AdminAffiliateError(409, 'INVALID_SETTLEMENT_STATUS', '이월 또는 취소된 정산서는 승인/지급할 수 없습니다.')
  }

  // 세무 유형 미확정 파트너는 지급 승인 전 반드시 세무 유형 확인 필요
  if (sett.tax_type_snapshot === 'pending_review') {
    throw new AdminAffiliateError(
      422,
      'TAX_REVIEW_REQUIRED',
      '세무 유형이 미확정(pending_review) 상태입니다. 파트너 세무 유형을 확정한 뒤 승인해 주세요.'
    )
  }

  if (params.action === 'approve' && sett.status !== 'draft') {
    throw new AdminAffiliateError(409, 'NOT_DRAFT', '정산 대기(draft) 상태에서만 승인할 수 있습니다.')
  }
  if (params.action === 'mark_paid' && sett.status !== 'approved') {
    throw new AdminAffiliateError(409, 'NOT_APPROVED', '관리자 승인(approved) 이후에만 지급 완료 처리할 수 있습니다.')
  }

  // 지급 직전 대상 주문 환불·분쟁·취소·보류기간 재검증
  const { data: linkedComms } = await admin
    .from('affiliate_order_commissions')
    .select('id, order_id, hold_until_at, is_dispute_hold')
    .eq('brand', brand)
    .eq('settlement_id', sett.id)

  const orderIds = ((linkedComms || []) as Array<{ order_id: string }>).map((c) => c.order_id)
  if (orderIds.length > 0) {
    const [{ data: ordersData }, { data: openClaimsData }] = await Promise.all([
      admin.from('orders').select('id, payment_status, refund_status').in('id', orderIds),
      admin
        .from('order_claim_requests')
        .select('order_id')
        .in('order_id', orderIds)
        .in('status', ['requested', 'return_requested', 'approved', 'return_received']),
    ])

    const orderById = new Map<string, any>()
    for (const o of ordersData || []) orderById.set(String((o as any).id), o)
    const openClaimSet = new Set(
      ((openClaimsData || []) as Array<{ order_id: string }>).map((c) => c.order_id)
    )

    const verifyRes = verifyOrdersBeforePayoutPure(
      ((linkedComms || []) as Array<any>).map((c) => {
        const o = orderById.get(String(c.order_id))
        return {
          orderId: String(c.order_id),
          paymentStatus: String(o?.payment_status || '알수없음'),
          refundStatus: o?.refund_status || null,
          hasOpenClaim: Boolean(c.is_dispute_hold) || openClaimSet.has(String(c.order_id)),
          holdUntilAtMs: c.hold_until_at ? Date.parse(c.hold_until_at) : 0,
        }
      }),
      Date.now()
    )

    if (!verifyRes.safeToPay) {
      const reasons = verifyRes.blockedOrders
        .slice(0, 3)
        .map((b) => `${b.orderId.slice(0, 8)}:${b.reason}`)
        .join(', ')
      throw new AdminAffiliateError(
        409,
        'PAYOUT_PRECHECK_BLOCKED',
        `지급 직전 재검증에서 위험 주문이 감지되어 보류되었습니다 (${reasons}).`
      )
    }
  }

  const nowIso = new Date().toISOString()
  if (params.action === 'approve') {
    const { data: updated, error: updErr } = await admin
      .from('affiliate_settlements')
      .update({
        status: 'approved',
        approved_by: params.adminUserId,
        approved_at: nowIso,
        tax_document_verified:
          typeof params.taxDocumentVerified === 'boolean'
            ? params.taxDocumentVerified
            : Boolean(sett.tax_document_verified),
        tax_document_type:
          params.taxDocumentType !== undefined ? params.taxDocumentType : sett.tax_document_type,
        tax_document_note:
          params.taxDocumentNote !== undefined ? params.taxDocumentNote : sett.tax_document_note,
        updated_at: nowIso,
      })
      .eq('id', sett.id)
      .eq('status', 'draft')
      .select('*')
      .single()

    if (updErr) throw new AdminAffiliateError(500, 'SETTLEMENT_APPROVE_FAILED', updErr.message)

    await admin
      .from('affiliate_order_commissions')
      .update({ status: 'approved', updated_at: nowIso })
      .eq('settlement_id', sett.id)
      .eq('status', 'eligible')

    return updated
  }

  // mark_paid
  const { data: paidSett, error: paidErr } = await admin
    .from('affiliate_settlements')
    .update({
      status: 'paid',
      paid_by: params.adminUserId,
      paid_at: nowIso,
      tax_document_verified:
        typeof params.taxDocumentVerified === 'boolean'
          ? params.taxDocumentVerified
          : Boolean(sett.tax_document_verified),
      tax_document_type:
        params.taxDocumentType !== undefined ? params.taxDocumentType : sett.tax_document_type,
      tax_document_note:
        params.taxDocumentNote !== undefined ? params.taxDocumentNote : sett.tax_document_note,
      payout_memo: params.payoutMemo ? String(params.payoutMemo).trim().slice(0, 300) : sett.payout_memo,
      updated_at: nowIso,
    })
    .eq('id', sett.id)
    .eq('status', 'approved')
    .select('*')
    .single()

  if (paidErr) throw new AdminAffiliateError(500, 'SETTLEMENT_PAY_FAILED', paidErr.message)

  await admin
    .from('affiliate_order_commissions')
    .update({ status: 'paid', updated_at: nowIso })
    .eq('settlement_id', sett.id)
    .in('status', ['eligible', 'approved'])

  return paidSett
}

/**
 * 추천인 전역 정책 설정 수정 (향후 주문부터 적용, 기존 주문 스냅샷 절대 미변경)
 */
export async function updateAffiliateSettings(params: {
  adminUserId: string
  brand?: string
  patch: Partial<AffiliateSettingsConfig>
}) {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  const p = params.patch
  const updates: Record<string, unknown> = {
    updated_by: params.adminUserId,
    updated_at: new Date().toISOString(),
  }

  if (typeof p.enabled === 'boolean') updates.enabled = p.enabled
  if (typeof p.defaultCommissionRateBps === 'number') {
    updates.default_commission_rate_bps = Math.max(0, Math.min(10000, Math.floor(p.defaultCommissionRateBps)))
  }
  if (p.commissionBasis === 'net_paid_product' || p.commissionBasis === 'ex_vat_supply') {
    updates.commission_basis = p.commissionBasis as AffiliateCommissionBasis
  }
  if (typeof p.attributionWindowDays === 'number') {
    updates.attribution_window_days = Math.max(1, Math.min(365, Math.floor(p.attributionWindowDays)))
  }
  if (typeof p.settlementHoldDays === 'number') {
    updates.settlement_hold_days = Math.max(0, Math.min(180, Math.floor(p.settlementHoldDays)))
  }
  if (typeof p.minPayoutAmount === 'number') {
    updates.min_payout_amount = Math.max(0, Math.floor(p.minPayoutAmount))
  }
  if (typeof p.payoutDayOfMonth === 'number') {
    updates.payout_day_of_month = Math.max(1, Math.min(28, Math.floor(p.payoutDayOfMonth)))
  }

  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('affiliate_settings')
    .update(updates)
    .eq('brand', brand)
    .select('*')
    .single()

  if (error) {
    throw new AdminAffiliateError(500, 'SETTINGS_UPDATE_FAILED', error.message)
  }
  return data
}

/**
 * 전체 DB 장애 등으로 실패 이벤트 기록마저 유실된 경우를 대비한 관리자 수동 대사 + 실패 큐 재처리
 */
export async function runAdminAffiliateRetryAndReconcile(params: {
  adminUserId: string
  brand?: string
  limit?: number
}) {
  const brand = params.brand || AFFILIATE_DEFAULT_BRAND
  const retrySummary = await retryFailedAffiliateSyncEvents({
    brand,
    limit: params.limit ?? 30,
  })

  // 최근 추천 수수료 행과 실제 orders 상태를 대사하여 누락된 결제 확정/환불 조정을 보정
  const admin = createSupabaseAdminClient()
  const { data: comms } = await admin
    .from('affiliate_order_commissions')
    .select('order_id, status, cumulative_refunded_amount')
    .eq('brand', brand)
    .in('status', ['tracked_unpaid', 'pending_hold', 'eligible', 'approved', 'paid', 'adjusted'])
    .order('created_at', { ascending: false })
    .limit(100)

  let reconciledPaid = 0
  let reconciledRefund = 0

  const orderIds = ((comms || []) as Array<{ order_id: string }>).map((c) => c.order_id)
  if (orderIds.length > 0) {
    const { data: orders } = await admin
      .from('orders')
      .select('id, payment_status, refund_amount, is_test, updated_at')
      .in('id', orderIds)
    const orderById = new Map<string, any>()
    for (const o of orders || []) orderById.set(String((o as any).id), o)

    for (const c of (comms || []) as Array<any>) {
      const o = orderById.get(String(c.order_id))
      if (!o || o.is_test) continue

      if (c.status === 'tracked_unpaid' && o.payment_status === '결제완료') {
        const res = await confirmAffiliateCommissionOnPaidOrder({
          orderId: c.order_id,
          isTestOrder: false,
          paidAtIso: o.updated_at || undefined,
          brand,
        })
        if (res.confirmed) reconciledPaid += 1
      }

      const dbRefundAmt = Number(o.refund_amount || 0)
      if (dbRefundAmt > Number(c.cumulative_refunded_amount || 0)) {
        const res = await reconcileAffiliateCommissionOnRefund({
          orderId: c.order_id,
          cumulativeRefundedAmount: dbRefundAmt,
          reason: '관리자 수동 주문 대사 환불 보정',
          actorUserId: params.adminUserId,
          brand,
        })
        if (res.reconciled) reconciledRefund += 1
      }
    }
  }

  return {
    retrySummary,
    reconciledPaid,
    reconciledRefund,
  }
}
