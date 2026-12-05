import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { resolveEffectiveProductPricing, type ShippingPolicy } from '@/lib/pricing'
import { getShippingPolicy } from '@/lib/server/shipping-policy-repo'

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

  let res = await queryProduct(colsWithSale)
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

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null)
    const productIds = Array.isArray(body?.productIds) ? body.productIds : []
    if (productIds.length === 0 || productIds.length > 30) {
      return NextResponse.json(
        { ok: false, available: false, reasonCode: 'INVALID_ITEMS', reasonMessage: '확인할 상품 목록이 올바르지 않습니다.' },
        { status: 400 }
      )
    }

    const shippingPolicy = await getShippingPolicy()
    const items = await Promise.all(
      productIds.map((id: unknown) => checkSingleProductAvailability(typeof id === 'string' ? id : '', shippingPolicy))
    )
    const firstBlocked = items.find((item) => !item.available)
    const reportCount = items.filter((item) => item.product?.type === 'digital_report').length
    const hasMultipleReports = reportCount > 1

    const available = !firstBlocked && !hasMultipleReports
    const reasonCode = firstBlocked?.reasonCode || (hasMultipleReports ? 'MULTIPLE_REPORTS_NOT_SUPPORTED' : null)
    const reasonMessage =
      firstBlocked?.reasonMessage ||
      (hasMultipleReports ? '맞춤형 리포트는 주문당 1종만 구매하실 수 있습니다.' : null)

    return NextResponse.json(
      {
        ok: true,
        available,
        reasonCode,
        reasonMessage,
        items,
        shippingPolicy,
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
