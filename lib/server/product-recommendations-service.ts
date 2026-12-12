import { resolveEffectiveProductPricing, type ShippingPolicy } from '../pricing'
import {
  resolveProductDetailHref,
  resolveProductImageUrl,
  translateProductTypeLabel,
  type PublicRecommendedProductItem,
} from '../product-catalog'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/product-recommendations-service must only be used on the server')
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface RecommendationProductSnapshot {
  id: string
  slug: string | null
  product_id: string | null
  name: string
  short_description?: string | null
  description?: string | null
  type: string
  category?: string | null
  price: number
  sale_price?: number | null
  is_sale_active?: boolean | null
  sale_start_at?: string | null
  sale_end_at?: string | null
  is_active: boolean
  in_stock?: boolean | null
  main_image?: string | null
}

export interface ProductRecommendationRow {
  id: string
  source_product_id: string
  recommended_product_id: string
  sort_order: number
}

export interface ValidatedRecommendationInput {
  recommendations_enabled: boolean
  items: Array<{
    recommended_product_id: string
    sort_order: number
  }>
}

export class ProductRecommendationValidationError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/**
 * 관리자 추천 상품 저장 입력값 검증
 * - 자기 자신 추천 차단
 * - 동일 상품 중복 선택 차단
 * - 노출 순서 정규화 (10, 20, 30... 또는 정수 오름차순)
 */
export function validateAdminRecommendationsInput(
  sourceProductId: string,
  body: unknown
): ValidatedRecommendationInput {
  const cleanSourceId = String(sourceProductId || '').trim()
  if (!UUID_REGEX.test(cleanSourceId)) {
    throw new ProductRecommendationValidationError(
      400,
      'INVALID_SOURCE_PRODUCT_ID',
      '기준 상품 식별자가 올바르지 않습니다.'
    )
  }

  if (!body || typeof body !== 'object') {
    throw new ProductRecommendationValidationError(
      400,
      'INVALID_BODY',
      '요청 데이터가 올바르지 않습니다.'
    )
  }

  const input = body as Record<string, unknown>
  const enabled =
    input.recommendations_enabled === undefined
      ? true
      : Boolean(input.recommendations_enabled)

  const rawItems = Array.isArray(input.items) ? input.items : []
  if (rawItems.length > 20) {
    throw new ProductRecommendationValidationError(
      400,
      'TOO_MANY_RECOMMENDATIONS',
      '추천 상품은 최대 20개까지 등록할 수 있습니다.'
    )
  }

  const seen = new Set<string>()
  const normalized: Array<{ recommended_product_id: string; sort_order: number }> = []

  for (let i = 0; i < rawItems.length; i++) {
    const entry = rawItems[i]
    if (!entry || typeof entry !== 'object') {
      throw new ProductRecommendationValidationError(
        400,
        'INVALID_ITEM',
        '추천 상품 항목 형식이 올바르지 않습니다.'
      )
    }
    const rec = entry as Record<string, unknown>
    const targetId = String(rec.recommended_product_id || '').trim()

    if (!UUID_REGEX.test(targetId)) {
      throw new ProductRecommendationValidationError(
        400,
        'INVALID_TARGET_PRODUCT_ID',
        '선택한 추천 상품 식별자가 올바르지 않습니다.'
      )
    }

    if (targetId === cleanSourceId) {
      throw new ProductRecommendationValidationError(
        400,
        'SELF_RECOMMENDATION_NOT_ALLOWED',
        '현재 상품 자기 자신은 추천 상품으로 등록할 수 없습니다.'
      )
    }

    if (seen.has(targetId)) {
      throw new ProductRecommendationValidationError(
        400,
        'DUPLICATE_RECOMMENDATION',
        '동일한 상품을 중복으로 추천 상품에 등록할 수 없습니다.'
      )
    }
    seen.add(targetId)

    const rawSort = Number(rec.sort_order)
    const sortOrder =
      Number.isInteger(rawSort) && rawSort >= 0 && rawSort <= 100000
        ? rawSort
        : (i + 1) * 10

    normalized.push({
      recommended_product_id: targetId,
      sort_order: sortOrder,
    })
  }

  normalized.sort((a, b) => a.sort_order - b.sort_order)

  return {
    recommendations_enabled: enabled,
    items: normalized.map((item, idx) => ({
      recommended_product_id: item.recommended_product_id,
      sort_order: (idx + 1) * 10,
    })),
  }
}

export interface ProductSellabilityContext {
  shippingPolicy: ShippingPolicy
  activeEbookProductIds: Set<string>
  readyBundleProductIds: Set<string>
  nowMs?: number
}

/**
 * 기존 사이트 판매 가능 상품 노출 정책과 일치하는 실시간 노출 판별
 * - is_active = false 제외
 * - in_stock = false(품절) 제외
 * - 유효 판매가 <= 0 제외
 * - 실물 상품은 physicalSalesEnabled === true 일 때만 노출
 * - 전자책은 활성 ebooks 레코드가 있을 때만 노출
 * - 전자책 묶음은 모든 구성 전자책이 활성 상태일 때만 노출
 */
export function isProductEligibleForRecommendation(
  product: RecommendationProductSnapshot,
  ctx: ProductSellabilityContext
): boolean {
  if (!product.is_active) return false
  if (product.in_stock === false) return false

  const pricing = resolveEffectiveProductPricing(product, ctx.nowMs ?? Date.now())
  if (!Number.isInteger(pricing.effectivePrice) || pricing.effectivePrice <= 0) {
    return false
  }

  const pType = (product.type || '').trim().toLowerCase()
  if (pType === 'physical' && !ctx.shippingPolicy.physicalSalesEnabled) {
    return false
  }
  if (pType === 'digital_ebook' && !ctx.activeEbookProductIds.has(product.id)) {
    return false
  }
  if (
    (pType === 'digital_bundle' || pType === 'bundle') &&
    !ctx.readyBundleProductIds.has(product.id)
  ) {
    return false
  }

  return true
}

/**
 * 공개 상품 상세페이지용 추천 상품 목록 변환
 * - 비활성·품절·판매불가·자기 자신·중복 상품 자동 제외
 * - sort_order 오름차순 유지
 * - 실시간 상품명·이미지·할인가·상세경로 반영 (내부 관리자 정보 미포함)
 */
export function buildPublicRecommendedProducts(
  sourceProductId: string,
  recommendationsEnabled: boolean,
  rows: ProductRecommendationRow[],
  productsById: Map<string, RecommendationProductSnapshot>,
  ctx: ProductSellabilityContext
): PublicRecommendedProductItem[] {
  if (!recommendationsEnabled || rows.length === 0) return []

  const sorted = [...rows].sort((a, b) => a.sort_order - b.sort_order)
  const seen = new Set<string>()
  const result: PublicRecommendedProductItem[] = []
  const nowMs = ctx.nowMs ?? Date.now()

  for (const row of sorted) {
    const targetId = row.recommended_product_id
    if (!targetId || targetId === sourceProductId || seen.has(targetId)) continue
    seen.add(targetId)

    const prod = productsById.get(targetId)
    if (!prod) continue
    if (!isProductEligibleForRecommendation(prod, ctx)) continue

    const pricing = resolveEffectiveProductPricing(prod, nowMs)
    const slug = (prod.slug || prod.product_id || '').trim()

    result.push({
      id: prod.id,
      slug,
      name: (prod.name || '').trim(),
      shortDescription: (prod.short_description || prod.description || '').trim(),
      type: prod.type,
      typeLabel: translateProductTypeLabel(prod.type),
      category: prod.category || null,
      image: resolveProductImageUrl(prod),
      href: resolveProductDetailHref(prod),
      basePrice: pricing.basePrice,
      effectivePrice: pricing.effectivePrice,
      isSaleApplied: pricing.isSaleApplied,
      discountPercent: pricing.discountPercent,
    })
  }

  return result
}
