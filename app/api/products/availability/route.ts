import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { resolveEffectiveProductPricing, type ShippingPolicy } from '@/lib/pricing'
import { getShippingPolicy } from '@/lib/server/shipping-policy-repo'
import { isMultiReportPurchaseActive } from '@/lib/server/report-fulfillment-service'
import {
  listProductAddonsByBaseIds,
  listProductOptionsByProductIds,
  ProductOptionAddonError,
  resolveProductOptionChoice,
  type ProductAddonRecord,
  type ProductOptionRecord,
} from '@/lib/server/product-options-addons-service'

export const dynamic = 'force-dynamic'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface ProductAvailabilityView {
  id: string
  slug: string | null
  product_id: string | null
  name: string
  type: string
  price: number
  sale_price?: number | null
  is_sale_active?: boolean | null
  sale_start_at?: string | null
  sale_end_at?: string | null
  is_active: boolean
  options: unknown
  requires_shipping: boolean
  requires_partner_info?: boolean | null
  category: string | null
  main_image: string | null
}

async function checkSingleProductAvailability(identifier: string, shippingPolicy: ShippingPolicy) {
  const cleanId = identifier.trim()
  if (!cleanId) {
    return {
      ok: false,
      available: false,
      reasonCode: 'MISSING_PRODUCT_ID',
      reasonMessage: '상품 정보가 올바르지 않습니다.',
      product: null,
    }
  }

  const admin = createSupabaseAdminClient()
  let product: ProductAvailabilityView | null = null
  const colsWithPartner =
    'id, slug, product_id, name, type, price, sale_price, is_sale_active, sale_start_at, sale_end_at, is_active, options, requires_shipping, requires_partner_info, category, main_image'
  const colsWithSale =
    'id, slug, product_id, name, type, price, sale_price, is_sale_active, sale_start_at, sale_end_at, is_active, options, requires_shipping, category, main_image'
  const colsBase =
    'id, slug, product_id, name, type, price, is_active, options, requires_shipping, category, main_image'

  const queryProduct = async (cols: string) => {
    if (UUID_REGEX.test(cleanId)) {
      const { data, error } = await admin.from('products').select(cols).eq('id', cleanId).maybeSingle()
      if (error) return { data: null, error }
      if (data) return { data, error: null }
    }
    return await admin
      .from('products')
      .select(cols)
      .or(`slug.eq.${cleanId},product_id.eq.${cleanId}`)
      .limit(1)
      .maybeSingle()
  }

  let res = await queryProduct(colsWithPartner)
  if (res.error && res.error.message.includes('does not exist')) {
    res = await queryProduct(colsWithSale)
  }
  if (res.error && res.error.message.includes('does not exist')) {
    res = await queryProduct(colsBase)
  }
  if (res.error) throw new Error(res.error.message)
  if (res.data) product = res.data as unknown as ProductAvailabilityView

  if (!product) {
    return {
      ok: true,
      available: false,
      reasonCode: 'PRODUCT_NOT_FOUND',
      reasonMessage: '판매 중인 상품을 찾을 수 없습니다.',
      product: null,
    }
  }

  const pricing = resolveEffectiveProductPricing(product)
  const sanitizedProduct = {
    id: product.id,
    slug: product.slug,
    product_id: product.product_id?.trim() || product.slug,
    name: product.name.trim(),
    type: product.type,
    base_price: pricing.basePrice,
    price: pricing.effectivePrice,
    sale_price: pricing.salePrice,
    is_sale_active: pricing.isSaleApplied,
    sale_status: pricing.saleStatus,
    discount_percent: pricing.discountPercent,
    sale_start_at: pricing.saleStartAt,
    sale_end_at: pricing.saleEndAt,
    is_active: Boolean(product.is_active),
    options: Array.isArray(product.options) ? product.options : [],
    requires_shipping: Boolean(product.requires_shipping),
    requires_partner_info: Boolean(product.requires_partner_info),
    category: product.category,
    main_image: product.main_image,
  }

  if (!sanitizedProduct.is_active) {
    return {
      ok: true,
      available: false,
      reasonCode: 'PRODUCT_INACTIVE',
      reasonMessage: '현재 판매 중지된 상품입니다.',
      product: sanitizedProduct,
    }
  }

  if (!Number.isInteger(sanitizedProduct.price) || sanitizedProduct.price <= 0) {
    return {
      ok: true,
      available: false,
      reasonCode: 'INVALID_PRODUCT_PRICE',
      reasonMessage: '상품 가격 정보가 올바르지 않아 구매할 수 없습니다.',
      product: sanitizedProduct,
    }
  }

  if (sanitizedProduct.type === 'physical' && !shippingPolicy.physicalSalesEnabled) {
    return {
      ok: true,
      available: false,
      reasonCode: 'PHYSICAL_SALES_DISABLED',
      reasonMessage: '현재 실물 상품 판매가 준비 중입니다. (현재는 디지털 상품만 주문 가능합니다.)',
      product: sanitizedProduct,
    }
  }

  if (sanitizedProduct.type === 'bundle' || sanitizedProduct.type === 'digital_bundle') {
    const { data: bundleRows, error: bundleErr } = await admin
      .from('product_bundle_items')
      .select('ebooks ( id, is_active )')
      .eq('bundle_product_id', sanitizedProduct.id)
    if (bundleErr) throw new Error(bundleErr.message)

    const ebooks = (bundleRows || []).flatMap((r: { ebooks: unknown }) =>
      Array.isArray(r.ebooks) ? r.ebooks : r.ebooks ? [r.ebooks] : []
    ) as Array<{ id: string; is_active: boolean }>

    if (ebooks.length === 0 || ebooks.some((e) => !e.is_active)) {
      return {
        ok: true,
        available: false,
        reasonCode: 'BUNDLE_NOT_CONFIGURED',
        reasonMessage: '상품 구성 준비 중인 번들 상품으로 현재 구매하실 수 없습니다.',
        product: sanitizedProduct,
      }
    }
  } else if (sanitizedProduct.type === 'digital_ebook') {
    const { data: ebookRow, error: ebookErr } = await admin
      .from('ebooks')
      .select('id')
      .eq('product_id', sanitizedProduct.id)
      .eq('is_active', true)
      .limit(1)
      .maybeSingle()
    if (ebookErr) throw new Error(ebookErr.message)

    if (!ebookRow) {
      return {
        ok: true,
        available: false,
        reasonCode: 'EBOOK_NOT_CONFIGURED',
        reasonMessage: '현재 전자책 파일 등록 준비 중인 상품으로 아직 구매하실 수 없습니다.',
        product: sanitizedProduct,
      }
    }
  }

  return {
    ok: true,
    available: true,
    reasonCode: null,
    reasonMessage: null,
    product: sanitizedProduct,
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const productId = searchParams.get('productId') || ''
    const shippingPolicy = await getShippingPolicy()
    const result = await checkSingleProductAvailability(productId, shippingPolicy)
    return NextResponse.json(
      { ...result, shippingPolicy },
      {
        status: result.ok ? 200 : 400,
        headers: { 'Cache-Control': 'no-store' },
      }
    )
  } catch (err) {
    console.error('[GET /api/products/availability] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, available: false, reasonCode: 'INTERNAL_ERROR', reasonMessage: '상품 판매 가능 여부를 확인하지 못했습니다.' },
      { status: 500 }
    )
  }
}

interface AvailabilityCartItemInput {
  productId: string
  quantity: number
  optionId: string | null
  optionName: string | null
  isAddon: boolean
  parentProductId: string | null
  addonId: string | null
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null)
    const rawCartItems = Array.isArray(body?.cartItems) ? body.cartItems : null
    const productIds = Array.isArray(body?.productIds) ? body.productIds : []

    const normalizedInputs: AvailabilityCartItemInput[] = rawCartItems
      ? rawCartItems.map((entry: Record<string, unknown>) => ({
          productId: typeof entry?.productId === 'string' ? entry.productId.trim() : '',
          quantity: Math.max(1, Math.min(99, Number.isInteger(Number(entry?.quantity)) ? Number(entry.quantity) : 1)),
          optionId: typeof entry?.optionId === 'string' && entry.optionId.trim() ? entry.optionId.trim() : null,
          optionName: typeof entry?.optionName === 'string' && entry.optionName.trim() ? entry.optionName.trim() : null,
          isAddon: Boolean(entry?.isAddon),
          parentProductId:
            typeof entry?.parentProductId === 'string' && entry.parentProductId.trim()
              ? entry.parentProductId.trim()
              : null,
          addonId: typeof entry?.addonId === 'string' && entry.addonId.trim() ? entry.addonId.trim() : null,
        }))
      : productIds.map((id: unknown) => ({
          productId: typeof id === 'string' ? id.trim() : '',
          quantity: 1,
          optionId: null,
          optionName: null,
          isAddon: false,
          parentProductId: null,
          addonId: null,
        }))

    if (normalizedInputs.length === 0 || normalizedInputs.length > 30) {
      return NextResponse.json(
        { ok: false, available: false, reasonCode: 'INVALID_ITEMS', reasonMessage: '확인할 상품 목록이 올바르지 않습니다.' },
        { status: 400 }
      )
    }

    const shippingPolicy = await getShippingPolicy()
    const baseResults = await Promise.all(
      normalizedInputs.map((entry) => checkSingleProductAvailability(entry.productId, shippingPolicy))
    )

    // 옵션·추가 구매 가격 및 상태 재검증 (rawCartItems가 전달된 경우)
    const resolvedProductIds = Array.from(
      new Set(baseResults.map((r) => r.product?.id).filter((id): id is string => Boolean(id)))
    )
    const baseNonAddonIds = new Set<string>()
    const baseNonAddonIdentifiers = new Map<string, string>()
    baseResults.forEach((res, idx) => {
      if (!normalizedInputs[idx].isAddon && res.product?.id) {
        baseNonAddonIds.add(res.product.id)
        baseNonAddonIdentifiers.set(res.product.id, res.product.id)
        if (res.product.slug) baseNonAddonIdentifiers.set(res.product.slug, res.product.id)
        if (res.product.product_id) baseNonAddonIdentifiers.set(res.product.product_id, res.product.id)
      }
    })

    const [optionsMap, addonsMap]: [Map<string, ProductOptionRecord[]>, Map<string, ProductAddonRecord[]>] = rawCartItems
      ? await Promise.all([
          listProductOptionsByProductIds(resolvedProductIds),
          listProductAddonsByBaseIds(Array.from(baseNonAddonIds)),
        ])
      : [new Map<string, ProductOptionRecord[]>(), new Map<string, ProductAddonRecord[]>()]

    const addonCumulativeQty = new Map<string, number>()

    const items = baseResults.map((baseRes, idx) => {
      const input = normalizedInputs[idx]
      const prod = baseRes.product
      if (!rawCartItems || !prod) {
        return {
          ...baseRes,
          resolvedUnitPrice: prod?.price ?? null,
          optionPriceDelta: 0,
          isAddon: input.isAddon,
          addonId: input.addonId,
          originalUnitPrice: prod?.price ?? null,
        }
      }

      if (!baseRes.available) {
        return {
          ...baseRes,
          resolvedUnitPrice: prod.price,
          optionPriceDelta: 0,
          isAddon: input.isAddon,
          addonId: input.addonId,
          originalUnitPrice: prod.price,
        }
      }

      let baseUnitPrice = prod.price
      let resolvedAddonId: string | null = null

      if (input.isAddon) {
        const resolvedParentId = input.parentProductId
          ? baseNonAddonIdentifiers.get(input.parentProductId) ?? null
          : null
        if (!resolvedParentId || resolvedParentId === prod.id) {
          return {
            ...baseRes,
            available: false,
            reasonCode: 'ADDON_REQUIRES_BASE_PRODUCT',
            reasonMessage: `${prod.name} 상품은 기본 상품과 함께 추가 구매해야 합니다.`,
            resolvedUnitPrice: prod.price,
            optionPriceDelta: 0,
            isAddon: true,
            addonId: input.addonId,
            originalUnitPrice: prod.price,
          }
        }

        const parentAddons = addonsMap.get(resolvedParentId) ?? []
        const matchedAddon = parentAddons.find((a) => a.addon_product_id === prod.id && a.is_active)
        if (!matchedAddon) {
          return {
            ...baseRes,
            available: false,
            reasonCode: 'ADDON_NOT_AVAILABLE',
            reasonMessage: `${prod.name} 상품은 현재 추가 구매가 비활성화되었거나 연결이 해제되었습니다.`,
            resolvedUnitPrice: prod.price,
            optionPriceDelta: 0,
            isAddon: true,
            addonId: input.addonId,
            originalUnitPrice: prod.price,
          }
        }
        if (input.addonId && input.addonId !== matchedAddon.id) {
          return {
            ...baseRes,
            available: false,
            reasonCode: 'ADDON_ID_MISMATCH',
            reasonMessage: `${prod.name} 추가 구매 설정이 변경되었습니다. 장바구니에서 다시 담아 주세요.`,
            resolvedUnitPrice: matchedAddon.addon_price,
            optionPriceDelta: 0,
            isAddon: true,
            addonId: matchedAddon.id,
            originalUnitPrice: prod.price,
          }
        }

        const qtyKey = `${resolvedParentId}:${prod.id}`
        const nextQty = (addonCumulativeQty.get(qtyKey) ?? 0) + input.quantity
        addonCumulativeQty.set(qtyKey, nextQty)
        if (nextQty > matchedAddon.max_quantity) {
          return {
            ...baseRes,
            available: false,
            reasonCode: 'ADDON_MAX_QUANTITY_EXCEEDED',
            reasonMessage: `${prod.name} 추가 구매는 최대 ${matchedAddon.max_quantity}개까지 선택할 수 있습니다.`,
            resolvedUnitPrice: matchedAddon.addon_price,
            optionPriceDelta: 0,
            isAddon: true,
            addonId: matchedAddon.id,
            originalUnitPrice: prod.price,
          }
        }

        baseUnitPrice = matchedAddon.addon_price
        resolvedAddonId = matchedAddon.id
      }

      // 옵션 검증 (기본 상품 및 추가 구매 상품 자체 옵션 모두 검증)
      const productOptions = optionsMap.get(prod.id) ?? []
      try {
        const resolvedOption = resolveProductOptionChoice({
          productName: prod.name,
          productId: prod.id,
          productOptions,
          legacyJsonbOptions: prod.options,
          selectedOptionId: input.optionId,
          selectedOptionName: input.optionName,
          quantity: input.quantity,
        })

        return {
          ...baseRes,
          resolvedUnitPrice: baseUnitPrice + resolvedOption.optionPriceDelta,
          optionPriceDelta: resolvedOption.optionPriceDelta,
          resolvedOptionId: resolvedOption.optionId,
          resolvedOptionName: resolvedOption.optionName,
          isAddon: input.isAddon,
          addonId: resolvedAddonId,
          originalUnitPrice: prod.price,
        }
      } catch (optErr) {
        const message =
          optErr instanceof ProductOptionAddonError
            ? optErr.message
            : `${prod.name} 상품의 옵션을 확인할 수 없습니다.`
        const code = optErr instanceof ProductOptionAddonError ? optErr.code : 'INVALID_PRODUCT_OPTION'
        return {
          ...baseRes,
          available: false,
          reasonCode: code,
          reasonMessage: message,
          resolvedUnitPrice: baseUnitPrice,
          optionPriceDelta: 0,
          isAddon: input.isAddon,
          addonId: resolvedAddonId,
          originalUnitPrice: prod.price,
        }
      }
    })

    const firstBlocked = items.find((item) => !item.available)
    const reportItems = items.filter((item) => item.product?.type === 'digital_report')
    const reportCount = reportItems.length
    const multiReportEnabled = await isMultiReportPurchaseActive()
    const seenReportIds = new Set<string>()
    let hasDuplicateReport = false
    for (const r of reportItems) {
      if (r.product?.id) {
        if (seenReportIds.has(r.product.id)) {
          hasDuplicateReport = true
          break
        }
        seenReportIds.add(r.product.id)
      }
    }
    const hasDisallowedMultipleReports = reportCount > 1 && !multiReportEnabled

    const available = !firstBlocked && !hasDuplicateReport && !hasDisallowedMultipleReports
    const reasonCode =
      firstBlocked?.reasonCode ||
      (hasDuplicateReport
        ? 'DUPLICATE_REPORT_IN_ORDER'
        : hasDisallowedMultipleReports
        ? 'MULTIPLE_REPORTS_NOT_SUPPORTED'
        : null)
    const reasonMessage =
      firstBlocked?.reasonMessage ||
      (hasDuplicateReport
        ? '동일한 리포트는 한 주문에 중복 선택할 수 없습니다. 다른 분의 리포트는 별도로 주문해 주세요.'
        : hasDisallowedMultipleReports
        ? '맞춤형 리포트는 주문당 1종만 구매하실 수 있습니다.'
        : null)

    return NextResponse.json(
      {
        ok: true,
        available,
        reasonCode,
        reasonMessage,
        items,
        shippingPolicy,
        multiReportEnabled,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (err) {
    console.error('[POST /api/products/availability] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, available: false, reasonCode: 'INTERNAL_ERROR', reasonMessage: '장바구니 상품 확인 중 오류가 발생했습니다.' },
      { status: 500 }
    )
  }
}
