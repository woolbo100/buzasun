/**
 * 쿠폰 공통 타입, 상수, 라벨 및 순수 포맷/계산 헬퍼 (클라이언트·서버 공용)
 */

export type CouponDiscountType = 'fixed' | 'percent'
export type CouponIssueType = 'code' | 'signup_auto' | 'first_purchase' | 'repurchase' | 'direct'
export type CouponTargetAudience = 'member' | 'all'
export type CouponApplyScope = 'all' | 'products' | 'product_types'
export type CouponValidityType = 'fixed_period' | 'days_after_issue'
export type UserCouponStatus = 'available' | 'reserved' | 'used' | 'expired' | 'revoked'
export type CouponRedemptionStatus = 'reserved' | 'used' | 'released' | 'restored'

export const COUPON_ISSUE_TYPE_LABELS: Record<CouponIssueType, string> = {
  code: '쿠폰 코드 입력',
  signup_auto: '신규 회원가입 자동 발급',
  first_purchase: '첫 구매 전용',
  repurchase: '재구매 고객 전용',
  direct: '특정 회원 직접 발급',
}

export const COUPON_TARGET_AUDIENCE_LABELS: Record<CouponTargetAudience, string> = {
  member: '회원 전용',
  all: '회원 · 비회원 공용',
}

export const COUPON_APPLY_SCOPE_LABELS: Record<CouponApplyScope, string> = {
  all: '전체 상품',
  products: '특정 상품 선택',
  product_types: '상품 유형별',
}

export const COUPON_PRODUCT_TYPE_OPTIONS = [
  { value: 'digital_report', label: '프리미엄 리포트' },
  { value: 'digital_ebook', label: '전자책' },
  { value: 'bundle', label: '전자책 묶음 상품' },
  { value: 'physical', label: '실물 상품' },
] as const

export const USER_COUPON_STATUS_LABELS: Record<UserCouponStatus, string> = {
  available: '사용 가능',
  reserved: '결제 대기',
  used: '사용 완료',
  expired: '기간 만료',
  revoked: '사용 중지',
}

export function normalizeCouponCode(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return ''
  return raw.trim().toUpperCase().replace(/\s+/g, '')
}

export function generateRandomCouponCode(prefix = 'BDH'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let body = ''
  for (let i = 0; i < 8; i++) {
    body += chars[Math.floor(Math.random() * chars.length)]
  }
  return `${prefix}-${body.slice(0, 4)}-${body.slice(4, 8)}`
}

export function formatCouponBenefit(
  discountType: CouponDiscountType,
  discountValue: number,
  maxDiscountAmount?: number | null
): string {
  if (discountType === 'fixed') {
    return `${Math.max(0, Math.trunc(discountValue)).toLocaleString()}원 할인`
  }
  const base = `${Math.max(0, Math.trunc(discountValue))}% 할인`
  if (maxDiscountAmount && maxDiscountAmount > 0) {
    return `${base} (최대 ${Math.trunc(maxDiscountAmount).toLocaleString()}원)`
  }
  return base
}

export function formatKstDateShort(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

export function formatKstDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export interface CouponDiscountItemInput {
  productId: string
  productName: string
  productType: string
  lineTotal: number
  isSaleApplied: boolean
  isBundle: boolean
  isAddon: boolean
}

export interface CouponItemAllocation {
  productId: string
  productName: string
  lineTotal: number
  allocatedDiscount: number
}

export interface CouponDiscountPolicy {
  discountType: CouponDiscountType
  discountValue: number
  maxDiscountAmount: number | null
  minOrderAmount: number
  applyScope: CouponApplyScope
  applicableProductIds: string[]
  applicableProductTypes: string[]
  allowSaleOverlap: boolean
  allowBundle: boolean
  allowAddon: boolean
}

export interface CouponCalculationResult {
  eligible: boolean
  reasonCode?: string
  reasonMessage?: string
  eligibleSubtotal: number
  discountAmount: number
  finalTotalAmount: number
  itemAllocations: CouponItemAllocation[]
}

export interface MyCouponViewItem {
  userCouponId: string
  couponId: string
  name: string
  code: string | null
  description: string | null
  discountType: CouponDiscountType
  discountValue: number
  maxDiscountAmount: number | null
  minOrderAmount: number
  applyScope: CouponApplyScope
  applicableProductNames: string[]
  applicableProductTypes: string[]
  allowSaleOverlap: boolean
  allowBundle: boolean
  allowAddon: boolean
  issueType: CouponIssueType
  issueSource: string
  status: UserCouponStatus
  issuedAt: string
  startsAt: string | null
  expiresAt: string | null
  usedAt: string | null
}

/**
 * 서버 기준 쿠폰 할인액 및 상품별 할인 배분 계산 (순수 함수 — 단위 테스트 및 서버 공용)
 * - 배송비에는 쿠폰 할인을 적용하지 않음
 * - 원화 정률 할인 반올림 기준: 원 단위 절사(Math.floor)
 * - 최종 결제금액이 0원 이하가 되면 ZERO_TOTAL_NOT_SUPPORTED로 차단
 */
export function calculateCouponDiscount(params: {
  policy: CouponDiscountPolicy
  items: CouponDiscountItemInput[]
  subtotalAmount: number
  shippingFee: number
}): CouponCalculationResult {
  const { policy, items, subtotalAmount, shippingFee } = params

  if (!Array.isArray(items) || items.length === 0) {
    return {
      eligible: false,
      reasonCode: 'NO_ITEMS',
      reasonMessage: '쿠폰을 적용할 주문 상품이 없습니다.',
      eligibleSubtotal: 0,
      discountAmount: 0,
      finalTotalAmount: subtotalAmount + shippingFee,
      itemAllocations: [],
    }
  }

  let blockedBySaleOverlap = false
  let blockedByBundle = false
  let blockedByAddon = false
  let blockedByScope = false

  const eligibleItems: CouponDiscountItemInput[] = []

  for (const item of items) {
    if (item.lineTotal <= 0) continue

    if (item.isAddon && !policy.allowAddon) {
      blockedByAddon = true
      continue
    }
    if (item.isBundle && !policy.allowBundle) {
      blockedByBundle = true
      continue
    }
    if (item.isSaleApplied && !policy.allowSaleOverlap) {
      blockedBySaleOverlap = true
      continue
    }

    let inScope = true
    if (policy.applyScope === 'products') {
      inScope = policy.applicableProductIds.includes(item.productId)
    } else if (policy.applyScope === 'product_types') {
      const effectiveType = item.isBundle ? 'bundle' : item.productType
      inScope =
        policy.applicableProductTypes.includes(effectiveType) ||
        policy.applicableProductTypes.includes(item.productType)
    }

    if (!inScope) {
      blockedByScope = true
      continue
    }

    eligibleItems.push(item)
  }

  if (eligibleItems.length === 0) {
    if (blockedBySaleOverlap && !blockedByScope && !blockedByBundle && !blockedByAddon) {
      return {
        eligible: false,
        reasonCode: 'SALE_OVERLAP_NOT_ALLOWED',
        reasonMessage: '할인 상품에는 중복 적용할 수 없습니다.',
        eligibleSubtotal: 0,
        discountAmount: 0,
        finalTotalAmount: subtotalAmount + shippingFee,
        itemAllocations: [],
      }
    }
    if (blockedByBundle && !blockedByScope && !blockedByAddon) {
      return {
        eligible: false,
        reasonCode: 'BUNDLE_NOT_ALLOWED',
        reasonMessage: '묶음 상품에는 적용할 수 없는 쿠폰입니다.',
        eligibleSubtotal: 0,
        discountAmount: 0,
        finalTotalAmount: subtotalAmount + shippingFee,
        itemAllocations: [],
      }
    }
    if (blockedByAddon && !blockedByScope) {
      return {
        eligible: false,
        reasonCode: 'ADDON_NOT_ALLOWED',
        reasonMessage: '추가 구매 상품에는 적용할 수 없는 쿠폰입니다.',
        eligibleSubtotal: 0,
        discountAmount: 0,
        finalTotalAmount: subtotalAmount + shippingFee,
        itemAllocations: [],
      }
    }
    return {
      eligible: false,
      reasonCode: 'PRODUCT_NOT_ELIGIBLE',
      reasonMessage: '해당 상품에는 적용할 수 없는 쿠폰입니다.',
      eligibleSubtotal: 0,
      discountAmount: 0,
      finalTotalAmount: subtotalAmount + shippingFee,
      itemAllocations: [],
    }
  }

  const eligibleSubtotal = eligibleItems.reduce((sum, it) => sum + Math.max(0, Math.trunc(it.lineTotal)), 0)

  if (policy.minOrderAmount > 0 && eligibleSubtotal < policy.minOrderAmount) {
    return {
      eligible: false,
      reasonCode: 'MIN_ORDER_NOT_MET',
      reasonMessage: `최소 구매 금액(${policy.minOrderAmount.toLocaleString()}원)을 충족하지 않았습니다.`,
      eligibleSubtotal,
      discountAmount: 0,
      finalTotalAmount: subtotalAmount + shippingFee,
      itemAllocations: [],
    }
  }

  let rawDiscount = 0
  if (policy.discountType === 'fixed') {
    rawDiscount = Math.max(0, Math.trunc(policy.discountValue))
  } else {
    // 정률 할인: 원 단위 절사(Math.floor)
    rawDiscount = Math.floor((eligibleSubtotal * Math.max(0, Math.trunc(policy.discountValue))) / 100)
    if (policy.maxDiscountAmount && policy.maxDiscountAmount > 0) {
      rawDiscount = Math.min(rawDiscount, Math.trunc(policy.maxDiscountAmount))
    }
  }

  // 적용 상품 금액보다 큰 할인 금지 (배송비에는 할인 적용 금지)
  const discountAmount = Math.min(eligibleSubtotal, Math.max(0, rawDiscount))

  if (discountAmount <= 0) {
    return {
      eligible: false,
      reasonCode: 'ZERO_DISCOUNT',
      reasonMessage: '적용 가능한 할인 금액이 없습니다.',
      eligibleSubtotal,
      discountAmount: 0,
      finalTotalAmount: subtotalAmount + shippingFee,
      itemAllocations: [],
    }
  }

  const finalTotalAmount = subtotalAmount + shippingFee - discountAmount
  if (finalTotalAmount <= 0) {
    return {
      eligible: false,
      reasonCode: 'ZERO_TOTAL_NOT_SUPPORTED',
      reasonMessage: '최종 결제금액이 0원이 되는 무료 주문은 현재 지원되지 않아 이 쿠폰을 적용할 수 없습니다.',
      eligibleSubtotal,
      discountAmount: 0,
      finalTotalAmount: subtotalAmount + shippingFee,
      itemAllocations: [],
    }
  }

  // 적용 상품별 비례 할인 배분 (합계가 정확히 discountAmount가 되도록 마지막 상품에 잔여 원 보정)
  let allocatedSum = 0
  const itemAllocations: CouponItemAllocation[] = eligibleItems.map((item, idx) => {
    const isLast = idx === eligibleItems.length - 1
    let allocated = 0
    if (isLast) {
      allocated = Math.max(0, discountAmount - allocatedSum)
    } else {
      allocated = Math.floor((discountAmount * item.lineTotal) / eligibleSubtotal)
      allocated = Math.min(allocated, item.lineTotal)
      allocatedSum += allocated
    }
    return {
      productId: item.productId,
      productName: item.productName,
      lineTotal: item.lineTotal,
      allocatedDiscount: allocated,
    }
  })

  return {
    eligible: true,
    eligibleSubtotal,
    discountAmount,
    finalTotalAmount,
    itemAllocations,
  }
}
