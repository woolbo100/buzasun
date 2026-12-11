import { NextResponse } from 'next/server'
import { getPublicProductPurchaseConfig } from '@/lib/server/product-options-addons-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  Pragma: 'no-cache',
}

/**
 * STEP 03 상세페이지 및 고객 구매 영역 공용 설정 조회 API
 * - 기본 상품 현재 판매가, 활성 옵션 목록, 활성 추가 구매 목록(각 추가 상품 자체의 옵션 포함)
 */
export async function GET(_request: Request, { params }: { params: { slug: string } }) {
  try {
    const slug = decodeURIComponent(String(params.slug || '')).trim()
    if (!slug) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_SLUG', message: '상품 식별자가 필요합니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const config = await getPublicProductPurchaseConfig(slug)
    if (!config) {
      return NextResponse.json(
        { ok: false, code: 'PRODUCT_NOT_FOUND', message: '상품을 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    return NextResponse.json({ ok: true, ...config }, { headers: NO_CACHE_HEADERS })
  } catch (err) {
    console.error('[GET /api/products/[slug]/purchase-config] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '상품 구매 설정을 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
