export type SaleStatus = 'none' | 'scheduled' | 'active' | 'ended'

export interface ProductSalePricingFields {
  price: number
  sale_price?: number | null
  is_sale_active?: boolean | null
  sale_start_at?: string | null
  sale_end_at?: string | null
}

export interface EffectiveProductPricing {
  basePrice: number
  salePrice: number | null
  effectivePrice: number
  isSaleApplied: boolean
  saleStatus: SaleStatus
  discountPercent: number
  saleStartAt: string | null
  saleEndAt: string | null
}

/**
 * 기본 판매가격(products.price)과 할인 설정(sale_price, is_sale_active, sale_start_at, sale_end_at)을
 * 기준으로 현재 시각 기준 유효 판매가격과 할인 상태를 일관되게 계산한다.
 * 서버와 프런트엔드 모두 동일한 규칙을 사용한다.
 */
export function resolveEffectiveProductPricing(
  product: ProductSalePricingFields,
  nowMs: number = Date.now()
): EffectiveProductPricing {
  const basePrice = Math.max(0, Math.trunc(Number(product.price || 0)))
  const rawSale = product.sale_price
  const validSalePrice =
    typeof rawSale === 'number' &&
    Number.isInteger(rawSale) &&
    rawSale > 0 &&
    rawSale < basePrice
      ? rawSale
      : null

  const saleStartAt =
    typeof product.sale_start_at === 'string' && product.sale_start_at.trim()
      ? product.sale_start_at.trim()
      : null
  const saleEndAt =
    typeof product.sale_end_at === 'string' && product.sale_end_at.trim()
      ? product.sale_end_at.trim()
      : null

  const startMs = saleStartAt ? Date.parse(saleStartAt) : null
  const endMs = saleEndAt ? Date.parse(saleEndAt) : null

  const isFlagOn = Boolean(product.is_sale_active)
  if (!isFlagOn || validSalePrice === null) {
    return {
      basePrice,
      salePrice: validSalePrice,
      effectivePrice: basePrice,
      isSaleApplied: false,
      saleStatus: 'none',
      discountPercent: 0,
      saleStartAt,
      saleEndAt,
    }
  }

  if (startMs !== null && Number.isFinite(startMs) && nowMs < startMs) {
    return {
      basePrice,
      salePrice: validSalePrice,
      effectivePrice: basePrice,
      isSaleApplied: false,
      saleStatus: 'scheduled',
      discountPercent: 0,
      saleStartAt,
      saleEndAt,
    }
  }

  if (endMs !== null && Number.isFinite(endMs) && nowMs >= endMs) {
    return {
      basePrice,
      salePrice: validSalePrice,
      effectivePrice: basePrice,
      isSaleApplied: false,
      saleStatus: 'ended',
      discountPercent: 0,
      saleStartAt,
      saleEndAt,
    }
  }

  const discountPercent =
    basePrice > 0 ? Math.max(1, Math.round(((basePrice - validSalePrice) / basePrice) * 100)) : 0

  return {
    basePrice,
    salePrice: validSalePrice,
    effectivePrice: validSalePrice,
    isSaleApplied: true,
    saleStatus: 'active',
    discountPercent,
    saleStartAt,
    saleEndAt,
  }
}

/**
 * ISO timestamp 문자열을 관리자 화면의 한국 시간(KST) datetime-local 입력값(YYYY-MM-DDTHH:mm)으로 변환한다.
 */
export function isoToKstDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const kstMs = ms + 9 * 60 * 60 * 1000
  return new Date(kstMs).toISOString().slice(0, 16)
}

/**
 * 관리자 화면의 한국 시간(KST) datetime-local 입력값(YYYY-MM-DDTHH:mm)을 timezone-aware ISO(+09:00) 문자열로 변환한다.
 */
export function kstDateTimeLocalToIso(localVal: string | null | undefined): string | null {
  const clean = typeof localVal === 'string' ? localVal.trim() : ''
  if (!clean) return null
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(clean)) return null
  const isoWithOffset = `${clean}:00+09:00`
  const ms = Date.parse(isoWithOffset)
  if (!Number.isFinite(ms)) return null
  return new Date(ms).toISOString()
}

export interface ShippingPolicy {
  physicalSalesEnabled: boolean
  shippingBaseFee: number
  freeShippingThreshold: number
  freeShippingEnabled: boolean
  shippingNotice: string | null
}

export const DEFAULT_SHIPPING_POLICY: ShippingPolicy = {
  physicalSalesEnabled: false,
  shippingBaseFee: 3000,
  freeShippingThreshold: 50000,
  freeShippingEnabled: true,
  shippingNotice: null,
}

/**
 * 실물 상품이 포함된 주문에서 전체 상품 합계(실물+디지털 할인 적용 후 합계, orderSubtotal)를 기준으로
 * 주문당 배송비(0원 또는 기본 배송비)를 계산한다.
 * 디지털 상품만 포함된 주문은 호출 측에서 배송비 0원으로 처리한다.
 * PostgreSQL prepare_order_v2()와 동일한 규칙을 따른다.
 */
export function calculateShippingFee(
  orderSubtotal: number,
  policy: Pick<ShippingPolicy, 'shippingBaseFee' | 'freeShippingThreshold' | 'freeShippingEnabled'>
): number {
  const subtotal = Math.trunc(Number(orderSubtotal || 0))
  if (!Number.isFinite(subtotal) || subtotal <= 0) {
    return 0
  }

  const baseFee = Math.max(0, Math.trunc(Number(policy.shippingBaseFee ?? DEFAULT_SHIPPING_POLICY.shippingBaseFee)))
  const threshold = Math.max(0, Math.trunc(Number(policy.freeShippingThreshold ?? DEFAULT_SHIPPING_POLICY.freeShippingThreshold)))
  const freeEnabled = policy.freeShippingEnabled !== false

  if (freeEnabled && subtotal >= threshold) {
    return 0
  }

  return baseFee
}

/**
 * 실물 상품 상세페이지 등에서 현재 판매가와 배송 정책을 기준으로 배송비 안내 문구를 생성한다.
 */
export function formatPhysicalShippingLabel(
  physicalAmount: number,
  policy: Pick<ShippingPolicy, 'shippingBaseFee' | 'freeShippingThreshold' | 'freeShippingEnabled'>
): string {
  const fee = calculateShippingFee(physicalAmount, policy)
  if (fee === 0) {
    return '무료 배송'
  }
  const threshold = Math.max(0, Math.trunc(Number(policy.freeShippingThreshold ?? DEFAULT_SHIPPING_POLICY.freeShippingThreshold)))
  if (policy.freeShippingEnabled !== false && threshold > 0) {
    return `배송비 ${fee.toLocaleString()}원 (${threshold.toLocaleString()}원 이상 무료배송)`
  }
  return `배송비 ${fee.toLocaleString()}원`
}

/**
 * 향후 관리자 쿠폰 기능(정액/정률, 기간, 최소금액, 상품/번들 적용, 행사 중복, 회원별 제한) 연동을 위한 확장 계약.
 * 현재 단계에서는 계산 파이프라인 연결 자리만 정의하며 별도 쿠폰 로직을 실행하지 않는다.
 */
export interface CouponEligibilitySpec {
  discountType: 'fixed' | 'percent'
  discountValue: number
  validFrom: string | null
  validUntil: string | null
  minOrderAmount: number
  targetProductIds: string[] | null
  allowBundleProducts: boolean
  stackableWithSale: boolean
  maxUsesPerUser: number | null
}
