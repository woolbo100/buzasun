export const AFFILIATE_DEFAULT_BRAND = 'baekdohwa'
export const AFFILIATE_COOKIE_NAME = 'bdh_ref'

/**
 * 브랜드별 공식 사이트 도메인 설정 (향후 자명스쿨 등 멀티 브랜드 재사용 구조).
 * - 추천 링크는 현재 접속 주소나 *.vercel.app 배포 주소가 아닌 공식 도메인 기준으로 생성한다.
 */
export const AFFILIATE_BRAND_OFFICIAL_SITE_URLS: Record<string, string> = {
  baekdohwa: 'https://www.baekdohwa.com',
}

export function resolveAffiliateOfficialSiteUrl(params?: {
  brand?: string
  configuredSiteUrl?: string | null
}): string {
  const brand = params?.brand || AFFILIATE_DEFAULT_BRAND
  const fallback =
    AFFILIATE_BRAND_OFFICIAL_SITE_URLS[brand] ||
    AFFILIATE_BRAND_OFFICIAL_SITE_URLS[AFFILIATE_DEFAULT_BRAND]

  const candidate = String(params?.configuredSiteUrl || '').trim()
  if (!candidate) return fallback

  try {
    const parsed = new URL(candidate)
    const host = parsed.hostname.toLowerCase()
    // Vercel 기본 배포 도메인이나 로컬 개발 주소는 공식 홍보 링크 도메인으로 사용하지 않음
    if (
      host.endsWith('.vercel.app') ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:')
    ) {
      return fallback
    }
    return parsed.origin
  } catch {
    return fallback
  }
}

export type AffiliatePartnerStatus = 'active' | 'paused' | 'ended'
export type AffiliateChannelType =
  | 'instagram'
  | 'youtube'
  | 'blog'
  | 'threads'
  | 'tiktok'
  | 'community'
  | 'other'

/**
 * 세무 유형:
 * - pending_review: 관리자 확인 전 미확정 (3.3% 일괄 강제 금지)
 * - individual_withholding: 개인 원천징수 (관리자가 확인한 세율 bps 적용, 예: 330 = 3.3%)
 * - business_vat_included: 사업자 세금계산서 (확정 수수료에 부가세 포함)
 * - business_vat_separate: 사업자 세금계산서 (확정 수수료에 부가세 별도 가산)
 * - tax_exempt: 비과세/원천징수 미적용
 */
export type AffiliateTaxType =
  | 'pending_review'
  | 'individual_withholding'
  | 'business_vat_included'
  | 'business_vat_separate'
  | 'tax_exempt'

export type AffiliateCommissionBasis = 'net_paid_product' | 'ex_vat_supply'

export type AffiliateCommissionStatus =
  | 'tracked_unpaid'
  | 'pending_hold'
  | 'eligible'
  | 'approved'
  | 'paid'
  | 'cancelled'
  | 'adjusted'

export type AffiliateSettlementStatus =
  | 'draft'
  | 'approved'
  | 'paid'
  | 'carried_over'
  | 'cancelled'

export const AFFILIATE_PARTNER_STATUS_LABELS: Record<AffiliatePartnerStatus, string> = {
  active: '활성',
  paused: '중지',
  ended: '종료',
}

export const AFFILIATE_CHANNEL_LABELS: Record<AffiliateChannelType, string> = {
  instagram: '인스타그램',
  youtube: '유튜브',
  blog: '블로그',
  threads: '스레드',
  tiktok: '틱톡',
  community: '커뮤니티/카페',
  other: '기타',
}

export const AFFILIATE_TAX_TYPE_LABELS: Record<AffiliateTaxType, string> = {
  pending_review: '세무 확인 대기',
  individual_withholding: '개인 (관리자 지정 원천징수)',
  business_vat_included: '사업자 (부가세 포함)',
  business_vat_separate: '사업자 (부가세 별도)',
  tax_exempt: '원천징수 미적용',
}

export const AFFILIATE_COMMISSION_STATUS_LABELS: Record<AffiliateCommissionStatus, string> = {
  tracked_unpaid: '결제 대기',
  pending_hold: '정산 보류',
  eligible: '정산 가능',
  approved: '정산 승인',
  paid: '지급 완료',
  cancelled: '취소',
  adjusted: '조정됨',
}

export const AFFILIATE_SETTLEMENT_STATUS_LABELS: Record<AffiliateSettlementStatus, string> = {
  draft: '정산 대기',
  approved: '정산 승인',
  paid: '지급 완료',
  carried_over: '최소금액 미달 이월',
  cancelled: '취소',
}

export interface AffiliateSettingsConfig {
  brand: string
  enabled: boolean
  defaultCommissionRateBps: number // 3000 = 30.00%
  commissionBasis: AffiliateCommissionBasis
  attributionWindowDays: number // 기본 30일
  settlementHoldDays: number // 기본 30일
  minPayoutAmount: number // 기본 10,000원
  payoutDayOfMonth: number // 기본 15일
}

export const DEFAULT_AFFILIATE_SETTINGS: AffiliateSettingsConfig = {
  brand: AFFILIATE_DEFAULT_BRAND,
  enabled: false,
  defaultCommissionRateBps: 3000,
  commissionBasis: 'net_paid_product', // 부가세 포함 고객 실결제 상품 금액 기준 (PG 수수료 판매자 부담)
  attributionWindowDays: 30,
  settlementHoldDays: 30,
  minPayoutAmount: 10000,
  payoutDayOfMonth: 15,
}

export function formatBpsToPercent(bps: number): string {
  const pct = bps / 100
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(2)}%`
}

export function normalizeReferralCode(raw: string | null | undefined): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32)
  return cleaned.length >= 3 ? cleaned : ''
}

export function generateReferralCode(prefix = 'BDH'): string {
  const cleanPrefix =
    prefix
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6) || 'BDH'
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let suffix = ''
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)]
  }
  return `${cleanPrefix}${suffix}`
}

export function buildAffiliateReferralUrl(params: {
  brand?: string
  siteUrl?: string
  path?: string
  referralCode: string
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
}): string {
  const base = resolveAffiliateOfficialSiteUrl({
    brand: params.brand,
    configuredSiteUrl: params.siteUrl,
  }).replace(/\/+$/, '')
  const rawPath = (params.path || '/').trim()
  const safePath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`
  const url = new URL(`${base}${safePath}`)
  url.searchParams.set('ref', normalizeReferralCode(params.referralCode))
  if (params.utmSource?.trim()) url.searchParams.set('utm_source', params.utmSource.trim().slice(0, 60))
  if (params.utmMedium?.trim()) url.searchParams.set('utm_medium', params.utmMedium.trim().slice(0, 60))
  if (params.utmCampaign?.trim()) url.searchParams.set('utm_campaign', params.utmCampaign.trim().slice(0, 60))
  return url.toString()
}

export interface AttributionRecord {
  partnerId: string
  referralCode: string
  firstClickedAtMs: number
  lastClickedAtMs: number
  expiresAtMs: number
  boundUserId?: string | null
}

/**
 * Last Click(마지막 유효 추천 링크) + 30일 귀속 판별 순수 함수.
 */
export function resolveLastClickAttributionPure(params: {
  existing: AttributionRecord | null
  incomingValidPartner: { partnerId: string; referralCode: string } | null
  attributionWindowDays: number
  nowMs: number
}): AttributionRecord | null {
  const windowMs = Math.max(1, params.attributionWindowDays) * 86_400_000

  if (params.incomingValidPartner) {
    const firstMs =
      params.existing &&
      params.existing.partnerId === params.incomingValidPartner.partnerId &&
      params.existing.expiresAtMs > params.nowMs
        ? params.existing.firstClickedAtMs
        : params.nowMs
    return {
      partnerId: params.incomingValidPartner.partnerId,
      referralCode: params.incomingValidPartner.referralCode,
      firstClickedAtMs: firstMs,
      lastClickedAtMs: params.nowMs,
      expiresAtMs: params.nowMs + windowMs,
    }
  }

  if (params.existing && params.existing.expiresAtMs > params.nowMs) {
    return params.existing
  }

  return null
}

/**
 * 쿠키 귀속과 회원 서버 귀속 중 유효한 최종 추천 정보를 판별한다.
 * - 타인 계정(boundUserId)에 이미 바인딩된 쿠키는 다른 계정이나 비회원 세션에서 절대 혼입되지 않도록 차단한다.
 * - 쿠키와 회원 서버 귀속이 모두 유효하면 마지막 유효 클릭 시각(lastClickedAtMs)이 더 최신인 쪽을 선택한다.
 */
export function chooseEffectiveAttributionPure(params: {
  cookieAttr: AttributionRecord | null
  userAttr: AttributionRecord | null
  currentUserId?: string | null
  nowMs: number
}): {
  chosen: AttributionRecord | null
  cookieRejectedForOtherUser: boolean
} {
  let cookieRejectedForOtherUser = false
  let validCookie: AttributionRecord | null = null

  if (params.cookieAttr && params.cookieAttr.expiresAtMs > params.nowMs) {
    const bound = params.cookieAttr.boundUserId || null
    const current = params.currentUserId || null
    if (bound && bound !== current) {
      // 타인 계정에 이미 귀속된 쿠키는 현재 세션(비회원 또는 다른 계정)으로 혼입 금지
      cookieRejectedForOtherUser = true
    } else {
      validCookie = params.cookieAttr
    }
  }

  const validUser =
    params.userAttr && params.userAttr.expiresAtMs > params.nowMs ? params.userAttr : null

  if (validCookie && validUser) {
    return {
      chosen:
        validCookie.lastClickedAtMs >= validUser.lastClickedAtMs ? validCookie : validUser,
      cookieRejectedForOtherUser,
    }
  }

  return {
    chosen: validCookie || validUser,
    cookieRejectedForOtherUser,
  }
}

function normalizePhoneDigits(raw: string | null | undefined): string {
  return String(raw || '').replace(/\D/g, '')
}

/**
 * 자기 추천 및 부정 사용 사전 판별 (이메일 · 회원 ID · 연락처 일치 차단)
 */
export function detectSelfReferralPure(params: {
  partner: {
    linkedUserId?: string | null
    contactEmail?: string | null
    contactPhone?: string | null
  }
  buyer: {
    userId?: string | null
    email?: string | null
    phone?: string | null
  }
}): { blocked: boolean; reason: string | null } {
  if (
    params.partner.linkedUserId &&
    params.buyer.userId &&
    params.partner.linkedUserId === params.buyer.userId
  ) {
    return { blocked: true, reason: '파트너 본인 계정 구매 차단' }
  }

  const pEmail = (params.partner.contactEmail || '').trim().toLowerCase()
  const bEmail = (params.buyer.email || '').trim().toLowerCase()
  if (pEmail && bEmail && pEmail === bEmail) {
    return { blocked: true, reason: '파트너 등록 이메일과 동일 주소 구매 차단' }
  }

  const pPhone = normalizePhoneDigits(params.partner.contactPhone)
  const bPhone = normalizePhoneDigits(params.buyer.phone)
  if (pPhone.length >= 9 && bPhone.length >= 9 && pPhone === bPhone) {
    return { blocked: true, reason: '파트너 등록 연락처와 동일 번호 구매 차단' }
  }

  return { blocked: false, reason: null }
}

export interface AffiliateProductRuleInput {
  partnerId: string | null
  productId: string
  isExcluded: boolean
  commissionRateBps: number | null
}

export interface AffiliateOrderItemInput {
  productId: string
  productName: string
  productType?: string | null
  lineTotal: number
}

export interface AffiliateItemCommissionSnapshot {
  productId: string
  productName: string
  lineTotal: number
  allocatedDiscount: number
  netItemAmount: number
  commissionableBase: number
  isExcluded: boolean
  appliedRateBps: number
  commissionAmount: number
}

export interface AffiliateOrderCommissionResult {
  orderSubtotalAmount: number
  orderDiscountAmount: number
  orderShippingFee: number
  eligibleProductAmount: number
  netCommissionableAmount: number
  commissionAmount: number
  appliedRateSummary: AffiliateItemCommissionSnapshot[]
}

/**
 * 주문 상품별 실결제 금액·쿠폰 할인 안분(원 단위 오차 방지)·배송비 제외·제외 상품·차등 수수료율 계산 순수 엔진.
 * 우선순위: 파트너 전용 상품 규칙 > 브랜드 전체 상품 규칙 > 파트너 기본 요율 > 브랜드 기본 요율
 */
export function calculateOrderAffiliateCommissionPure(params: {
  items: AffiliateOrderItemInput[]
  orderDiscountAmount: number
  orderShippingFee: number
  partnerId: string
  partnerDefaultRateBps: number | null
  settings: Pick<AffiliateSettingsConfig, 'defaultCommissionRateBps' | 'commissionBasis'>
  productRules: AffiliateProductRuleInput[]
}): AffiliateOrderCommissionResult {
  const safeDiscount = Math.max(0, Math.floor(params.orderDiscountAmount || 0))
  const safeShipping = Math.max(0, Math.floor(params.orderShippingFee || 0))
  const orderSubtotalAmount = params.items.reduce(
    (sum, it) => sum + Math.max(0, Math.floor(it.lineTotal || 0)),
    0
  )

  const partnerRuleMap = new Map<string, AffiliateProductRuleInput>()
  const globalRuleMap = new Map<string, AffiliateProductRuleInput>()
  for (const r of params.productRules) {
    if (r.partnerId === params.partnerId) {
      partnerRuleMap.set(r.productId, r)
    } else if (r.partnerId === null) {
      globalRuleMap.set(r.productId, r)
    }
  }

  const fallbackRateBps =
    typeof params.partnerDefaultRateBps === 'number'
      ? params.partnerDefaultRateBps
      : params.settings.defaultCommissionRateBps

  // 최대 잔여법(Largest Remainder)으로 쿠폰 할인 원 단위 오차 없이 공정 안분
  const effectiveDiscount = Math.min(orderSubtotalAmount, safeDiscount)
  const allocations: number[] = new Array(params.items.length).fill(0)
  if (effectiveDiscount > 0 && orderSubtotalAmount > 0) {
    const exactParts = params.items.map((it, idx) => {
      const line = Math.max(0, Math.floor(it.lineTotal || 0))
      const exact = (effectiveDiscount * line) / orderSubtotalAmount
      const floorVal = Math.min(line, Math.floor(exact))
      return { idx, line, floorVal, remainder: exact - floorVal }
    })
    let remaining = effectiveDiscount - exactParts.reduce((s, p) => s + p.floorVal, 0)
    for (const p of exactParts) allocations[p.idx] = p.floorVal
    const byRemainder = [...exactParts].sort((a, b) => b.remainder - a.remainder)
    for (const p of byRemainder) {
      if (remaining <= 0) break
      if (allocations[p.idx] < p.line) {
        allocations[p.idx] += 1
        remaining -= 1
      }
    }
  }

  const snapshots: AffiliateItemCommissionSnapshot[] = params.items.map((item, idx) => {
    const lineTotal = Math.max(0, Math.floor(item.lineTotal || 0))
    const allocatedDiscount = allocations[idx] || 0
    const netItemAmount = Math.max(0, lineTotal - allocatedDiscount)
    const rule = partnerRuleMap.get(item.productId) || globalRuleMap.get(item.productId) || null
    const isExcluded = Boolean(rule?.isExcluded)
    const appliedRateBps = isExcluded
      ? 0
      : typeof rule?.commissionRateBps === 'number'
      ? rule.commissionRateBps
      : fallbackRateBps

    const commissionableBase = isExcluded
      ? 0
      : params.settings.commissionBasis === 'ex_vat_supply'
      ? Math.round(netItemAmount / 1.1)
      : netItemAmount

    const commissionAmount = isExcluded
      ? 0
      : Math.floor((commissionableBase * appliedRateBps) / 10000)

    return {
      productId: item.productId,
      productName: item.productName,
      lineTotal,
      allocatedDiscount,
      netItemAmount,
      commissionableBase,
      isExcluded,
      appliedRateBps,
      commissionAmount,
    }
  })

  const eligibleProductAmount = snapshots
    .filter((s) => !s.isExcluded)
    .reduce((sum, s) => sum + s.netItemAmount, 0)
  const netCommissionableAmount = snapshots.reduce((sum, s) => sum + s.commissionableBase, 0)
  const commissionAmount = snapshots.reduce((sum, s) => sum + s.commissionAmount, 0)

  return {
    orderSubtotalAmount,
    orderDiscountAmount: effectiveDiscount,
    orderShippingFee: safeShipping,
    eligibleProductAmount,
    netCommissionableAmount,
    commissionAmount,
    appliedRateSummary: snapshots,
  }
}

/**
 * 전액 환불 · 부분 환불 · 지급 완료 후 환불(Clawback) 수수료 재계산 순수 함수.
 */
export function recalculateCommissionAfterRefundPure(params: {
  currentStatus: AffiliateCommissionStatus
  eligibleProductAmount: number
  originalCommissionAmount: number
  totalOrderPaidProductAmount: number
  cumulativeRefundedAmount: number
  alreadyClawbackedAmount?: number
}): {
  nextStatus: AffiliateCommissionStatus
  refundedEligibleAmount: number
  nextCommissionAmount: number
  clawbackAdjustmentAmount: number
} {
  const safeEligible = Math.max(0, Math.floor(params.eligibleProductAmount))
  const safeOrigComm = Math.max(0, Math.floor(params.originalCommissionAmount))
  const safePaidProd = Math.max(0, Math.floor(params.totalOrderPaidProductAmount))
  const safeRefund = Math.max(0, Math.floor(params.cumulativeRefundedAmount))
  const alreadyClawbackAbs = Math.max(0, Math.abs(Math.floor(params.alreadyClawbackedAmount ?? 0)))

  if (safeEligible === 0 || safeOrigComm === 0 || safePaidProd === 0) {
    return {
      nextStatus: params.currentStatus === 'paid' ? 'paid' : 'cancelled',
      refundedEligibleAmount: 0,
      nextCommissionAmount: 0,
      clawbackAdjustmentAmount: 0,
    }
  }

  const isFullRefund = safeRefund >= safePaidProd
  const refundedEligibleAmount = isFullRefund
    ? safeEligible
    : Math.min(safeEligible, Math.round((safeEligible * safeRefund) / safePaidProd))

  const remainingRatio = Math.max(0, (safeEligible - refundedEligibleAmount) / safeEligible)
  const recomputedCommission = isFullRefund ? 0 : Math.floor(safeOrigComm * remainingRatio)

  if (params.currentStatus === 'paid') {
    const totalTargetClawback = Math.min(0, recomputedCommission - safeOrigComm)
    const remainingIncrementalClawback = totalTargetClawback + alreadyClawbackAbs
    return {
      nextStatus: 'paid',
      refundedEligibleAmount,
      nextCommissionAmount: safeOrigComm,
      clawbackAdjustmentAmount:
        remainingIncrementalClawback < 0 ? remainingIncrementalClawback : 0,
    }
  }

  return {
    nextStatus: isFullRefund ? 'cancelled' : 'adjusted',
    refundedEligibleAmount,
    nextCommissionAmount: recomputedCommission,
    clawbackAdjustmentAmount: 0,
  }
}

/**
 * 결제 완료 이벤트 도착 시 수수료 상태 전이 판별 (결제 완료와 환불 이벤트 순서 역전 대응).
 */
export function resolvePaymentConfirmTransitionPure(params: {
  currentStatus: AffiliateCommissionStatus
  isSelfReferralBlocked: boolean
  commissionAmount: number
  cumulativeRefundedAmount: number
  alreadyHasPaidAt: boolean
}): {
  shouldUpdate: boolean
  nextStatus: AffiliateCommissionStatus
} {
  if (params.isSelfReferralBlocked) {
    return { shouldUpdate: false, nextStatus: params.currentStatus }
  }
  if (params.currentStatus === 'cancelled') {
    // 환불/취소가 먼저 도착해 이미 전액 취소된 경우 절대 pending_hold로 되돌리지 않는다.
    return { shouldUpdate: false, nextStatus: 'cancelled' }
  }
  if (['pending_hold', 'eligible', 'approved', 'paid'].includes(params.currentStatus)) {
    return { shouldUpdate: false, nextStatus: params.currentStatus }
  }
  if (params.currentStatus === 'adjusted') {
    // 부분 환불이 결제 완료보다 먼저 반영된 경우: 잔여 수수료가 있으면 보류기간을 부여하며 paid_at을 기록한다.
    if (params.alreadyHasPaidAt) {
      return { shouldUpdate: false, nextStatus: 'adjusted' }
    }
    return {
      shouldUpdate: true,
      nextStatus: params.commissionAmount > 0 ? 'adjusted' : 'cancelled',
    }
  }
  // tracked_unpaid 정상 전이
  return {
    shouldUpdate: true,
    nextStatus: params.commissionAmount > 0 ? 'pending_hold' : 'cancelled',
  }
}

/**
 * 월별 파트너 정산 계산 (세무 유형별 원천징수/부가세 포함·별도 + 최소 지급액 10,000원 이월 + 음수 잔액 이월)
 * - 3.3%를 모든 개인에게 일괄 강제하지 않고, 관리자가 확인·설정한 taxType 및 withholdingRateBps를 적용한다.
 */
export function calculatePartnerMonthlySettlementPure(params: {
  grossCommissionAmount: number
  adjustmentAmount: number // 음수(지급 후 환불 차감) 또는 양수
  carryoverInAmount: number // 전월 미달 이월금 또는 음수 차감 잔액 이월
  minPayoutAmount: number
  taxType: AffiliateTaxType
  withholdingRateBps?: number | null // individual_withholding일 때 관리자 지정 세율 (예: 330 = 3.3%)
  businessVatRateBps?: number // 기본 1000 = 10%
}): {
  netBeforeTaxAmount: number
  withholdingTaxAmount: number
  vatAmount: number
  netPayableAmount: number
  status: AffiliateSettlementStatus
  carryoverOutAmount: number
  requiresTaxReview: boolean
} {
  const netBeforeTaxAmount =
    Math.floor(params.grossCommissionAmount) +
    Math.floor(params.adjustmentAmount) +
    Math.floor(params.carryoverInAmount)

  // 최소 지급액 미달 또는 음수 잔액 -> 다음 달로 전액 이월 (차감 부족 잔액도 음수로 이월 보존)
  if (netBeforeTaxAmount < params.minPayoutAmount) {
    return {
      netBeforeTaxAmount,
      withholdingTaxAmount: 0,
      vatAmount: 0,
      netPayableAmount: 0,
      status: 'carried_over',
      carryoverOutAmount: netBeforeTaxAmount,
      requiresTaxReview: params.taxType === 'pending_review',
    }
  }

  const vatRateBps = typeof params.businessVatRateBps === 'number' ? params.businessVatRateBps : 1000
  let withholdingTaxAmount = 0
  let vatAmount = 0
  let netPayableAmount = netBeforeTaxAmount

  if (params.taxType === 'individual_withholding') {
    const rateBps = Math.max(0, Math.floor(params.withholdingRateBps ?? 0))
    // 10원 단위 절사
    withholdingTaxAmount = Math.floor(((netBeforeTaxAmount * rateBps) / 10000) / 10) * 10
    netPayableAmount = Math.max(0, netBeforeTaxAmount - withholdingTaxAmount)
  } else if (params.taxType === 'business_vat_included') {
    // 확정 수수료에 부가세 포함 (예: 110,000원 -> 공급가 100,000 + 부가세 10,000, 실지급액 110,000)
    const supply = Math.round((netBeforeTaxAmount * 10000) / (10000 + vatRateBps))
    vatAmount = Math.max(0, netBeforeTaxAmount - supply)
    netPayableAmount = netBeforeTaxAmount
  } else if (params.taxType === 'business_vat_separate') {
    // 확정 수수료에 부가세 별도 가산 (예: 100,000원 + 부가세 10,000 = 실지급액 110,000)
    vatAmount = Math.floor((netBeforeTaxAmount * vatRateBps) / 10000)
    netPayableAmount = netBeforeTaxAmount + vatAmount
  }

  return {
    netBeforeTaxAmount,
    withholdingTaxAmount,
    vatAmount,
    netPayableAmount,
    status: 'draft',
    carryoverOutAmount: 0,
    requiresTaxReview: params.taxType === 'pending_review',
  }
}

/**
 * 지급 직전 환불·분쟁·취소 상태 재검증 순수 함수.
 * - 지급 승인/완료 직전에 대상 주문들의 최신 상태를 재확인해 위험 주문이 하나라도 있으면 지급을 보류한다.
 */
export function verifyOrdersBeforePayoutPure(orders: Array<{
  orderId: string
  paymentStatus: string
  refundStatus?: string | null
  hasOpenClaim?: boolean
  holdUntilAtMs: number
}>, nowMs: number): {
  safeToPay: boolean
  blockedOrders: Array<{ orderId: string; reason: string }>
} {
  const blockedOrders: Array<{ orderId: string; reason: string }> = []
  for (const o of orders) {
    if (o.paymentStatus !== '결제완료') {
      blockedOrders.push({ orderId: o.orderId, reason: `결제 상태 변경(${o.paymentStatus})` })
      continue
    }
    if (
      o.refundStatus &&
      ['requested', 'partial_requested', 'completed', 'refunded', 'partial_refunded', 'partial_review_required'].includes(
        o.refundStatus
      )
    ) {
      blockedOrders.push({ orderId: o.orderId, reason: `환불 진행 또는 완료(${o.refundStatus})` })
      continue
    }
    if (o.hasOpenClaim) {
      blockedOrders.push({ orderId: o.orderId, reason: '반품·분쟁 클레임 진행 중' })
      continue
    }
    if (o.holdUntilAtMs > nowMs) {
      blockedOrders.push({ orderId: o.orderId, reason: '정산 보류기간(30일) 미경과' })
    }
  }
  return {
    safeToPay: blockedOrders.length === 0,
    blockedOrders,
  }
}
