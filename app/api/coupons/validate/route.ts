import { NextResponse } from 'next/server'
import { createSupabaseAdminClient, getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { checkSharedInquiryRateLimit } from '@/lib/server/inquiry-rate-limit'
import { calculateShippingFee, resolveEffectiveProductPricing } from '@/lib/pricing'
import { getShippingPolicy } from '@/lib/server/shipping-policy-repo'
import {
  listProductOptionsByProductIds,
  resolveProductOptionChoice,
  ProductOptionAddonError,
} from '@/lib/server/product-options-addons-service'
import {
  evaluateCouponForCheckout,
  CouponServiceError,
} from '@/lib/server/coupons-service'
import type { CouponDiscountItemInput } from '@/lib/coupon'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface ValidateItemPayload {
  productId?: string
  bundleProductId?: string
  quantity?: number
  optionId?: string | null
  optionName?: string | null
  isAddon?: boolean
  parentProductId?: string | null
}

/**
 * 결제 페이지 쿠폰 검증 및 할인액 미리보기 API
 * - 클라이언트가 보낸 가격을 신뢰하지 않고 서버 DB의 상품가·기간할인가·옵션·추가구매·배송비를 직접 계산
 * - 무차별 쿠폰 코드 입력 방지를 위해 IP 기준 분당 15회 제한 적용
 * - 비회원 요청에는 내부 쿠폰 목록이나 발급 설정을 노출하지 않음
 */
export async function POST(request: Request) {
  const forwardedFor = request.headers.get('x-forwarded-for') || 'unknown'
  const clientIp = forwardedFor.split(',')[0].trim() || 'unknown'
  const rl = await checkSharedInquiryRateLimit('coupon_validate_ip', clientIp, 15, 60)
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, code: 'RATE_LIMITED', message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' },
      { status: 429, headers: { ...NO_CACHE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
    )
  }

  let body: Record<string, unknown>
  try {
    const parsed = await request.json()
    if (!parsed || typeof parsed !== 'object') throw new Error('invalid')
    body = parsed as Record<string, unknown>
  } catch {
    return NextResponse.json(
      { ok: false, code: 'INVALID_JSON', message: '요청 형식이 올바르지 않습니다.' },
      { status: 400, headers: NO_CACHE_HEADERS }
    )
  }

  try {
    const authenticatedUser = await getAuthenticatedServerUser(request)
    const buyerType: 'member' | 'guest' =
      body.buyerType === 'member' && authenticatedUser ? 'member' : 'guest'
    const couponCode = typeof body.couponCode === 'string' ? body.couponCode.trim() : null
    const userCouponId = typeof body.userCouponId === 'string' ? body.userCouponId.trim() : null
    const rawItems = Array.isArray(body.items) ? (body.items as ValidateItemPayload[]) : []

    if (rawItems.length === 0 || rawItems.length > 50) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_ITEMS', message: '쿠폰을 적용할 상품 정보가 필요합니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const discountItems: CouponDiscountItemInput[] = []
    let originalSubtotal = 0
    let productSaleDiscount = 0
    let subtotalAmount = 0
    let physicalSubtotal = 0
    let hasPhysical = false

    for (const rawItem of rawItems) {
      const identifier =
        (typeof rawItem.bundleProductId === 'string' && rawItem.bundleProductId.trim()) ||
        (typeof rawItem.productId === 'string' && rawItem.productId.trim()) ||
        ''
      const qty = Math.max(1, Math.min(99, Math.trunc(Number(rawItem.quantity || 1))))
      if (!identifier) continue

      let prodQuery = admin
        .from('products')
        .select('id, product_id, slug, name, price, sale_price, is_sale_active, sale_start_at, sale_end_at, type, is_active, options')
      if (UUID_REGEX.test(identifier)) {
        prodQuery = prodQuery.eq('id', identifier)
      } else {
        prodQuery = prodQuery.or(`product_id.eq.${identifier},slug.eq.${identifier}`)
      }
      const { data: prod, error: prodErr } = await prodQuery.limit(1).maybeSingle()
      if (prodErr || !prod || !prod.is_active) {
        return NextResponse.json(
          { ok: false, code: 'PRODUCT_UNAVAILABLE', message: '판매 중이 아닌 상품이 포함되어 쿠폰을 적용할 수 없습니다.' },
          { status: 400, headers: NO_CACHE_HEADERS }
        )
      }

      const pricing = resolveEffectiveProductPricing(prod)
      const isAddon = Boolean(rawItem.isAddon)
      let baseUnitPrice = pricing.effectivePrice

      if (isAddon && rawItem.parentProductId) {
        const parentId = String(rawItem.parentProductId).trim()
        let parentProdId = parentId
        if (!UUID_REGEX.test(parentId)) {
          const { data: pRow } = await admin
            .from('products')
            .select('id')
            .or(`product_id.eq.${parentId},slug.eq.${parentId}`)
            .limit(1)
            .maybeSingle()
          if (pRow?.id) parentProdId = pRow.id
        }
        const { data: addonRow } = await admin
          .from('product_addons')
          .select('addon_price')
          .eq('base_product_id', parentProdId)
          .eq('addon_product_id', prod.id)
          .eq('is_active', true)
          .maybeSingle()
        if (addonRow && typeof addonRow.addon_price === 'number') {
          baseUnitPrice = addonRow.addon_price
        }
      }

      let optionDelta = 0
      try {
        const optMap = await listProductOptionsByProductIds([prod.id])
        const opts = optMap.get(prod.id) || []
        const resolved = resolveProductOptionChoice({
          productName: prod.name,
          productId: prod.id,
          productOptions: opts,
          legacyJsonbOptions: prod.options,
          selectedOptionId: rawItem.optionId ?? null,
          selectedOptionName: rawItem.optionName ?? null,
          quantity: qty,
        })
        optionDelta = resolved.optionPriceDelta
      } catch (err) {
        if (err instanceof ProductOptionAddonError) {
          // 옵션 미선택 시에도 미리보기 금액은 기본가로 계산하되 추가 금액은 0 처리
          optionDelta = 0
        }
      }

      const { count: bundleCount } = await admin
        .from('product_bundle_items')
        .select('id', { count: 'exact', head: true })
        .eq('bundle_product_id', prod.id)

      const isBundle =
        prod.type === 'bundle' ||
        prod.type === 'digital_bundle' ||
        (bundleCount ?? 0) > 0 ||
        Boolean(rawItem.bundleProductId)

      const unitPrice = baseUnitPrice + optionDelta
      const lineTotal = unitPrice * qty
      const originalLine = (pricing.basePrice + optionDelta) * qty

      originalSubtotal += originalLine
      if (pricing.isSaleApplied && !isAddon) {
        productSaleDiscount += Math.max(0, originalLine - lineTotal)
      }
      subtotalAmount += lineTotal
      if (prod.type === 'physical') {
        hasPhysical = true
        physicalSubtotal += lineTotal
      }

      discountItems.push({
        productId: prod.id,
        productName: prod.name,
        productType: prod.type,
        lineTotal,
        isSaleApplied: pricing.isSaleApplied,
        isBundle,
        isAddon,
      })
    }

    let shippingFee = 0
    if (hasPhysical) {
      const policy = await getShippingPolicy()
      shippingFee = calculateShippingFee(physicalSubtotal, policy)
    }

    const serverIsTest =
      process.env.PORTONE_TEST_MODE === 'true' ||
      process.env.NEXT_PUBLIC_PAYMENT_TEST_MODE === 'true'

    const evaluated = await evaluateCouponForCheckout({
      buyerType,
      userId: buyerType === 'member' ? authenticatedUser!.id : null,
      couponCode,
      userCouponId,
      items: discountItems,
      subtotalAmount,
      shippingFee,
      serverIsTest,
    })

    return NextResponse.json(
      {
        ok: true,
        applied: {
          couponId: evaluated.couponId,
          userCouponId: evaluated.userCouponId,
          couponName: evaluated.couponName,
          couponCode: evaluated.couponCode,
          discountType: evaluated.discountType,
          discountValue: evaluated.discountValue,
          maxDiscountAmount: evaluated.maxDiscountAmount,
          eligibleSubtotal: evaluated.eligibleSubtotal,
          discountAmount: evaluated.discountAmount,
          originalSubtotal,
          productSaleDiscount,
          subtotalAmount,
          shippingFee,
          finalTotalAmount: evaluated.finalTotalAmount,
          itemAllocations: evaluated.itemAllocations,
        },
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof CouponServiceError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[POST /api/coupons/validate] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '쿠폰 확인 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
