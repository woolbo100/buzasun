import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { resolveEffectiveProductPricing } from '@/lib/pricing'
import {
  resolveProductImageUrl,
  translateProductTypeLabel,
} from '@/lib/product-catalog'
import {
  ProductRecommendationValidationError,
  validateAdminRecommendationsInput,
  type ProductRecommendationRow,
} from '@/lib/server/product-recommendations-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

function isMissingMigrationError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  const msg = err.message || ''
  return (
    err.code === '42P01' ||
    err.code === '42703' ||
    msg.includes('does not exist') ||
    msg.includes('Could not find the table')
  )
}

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    const productId = String(params.id || '').trim()
    if (!productId) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_ID', message: '상품 식별자가 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()

    let prodRes = await admin
      .from('products')
      .select('id, name, slug, type, recommendations_enabled')
      .eq('id', productId)
      .maybeSingle()

    let migrationPending = false
    if (isMissingMigrationError(prodRes.error)) {
      migrationPending = true
      const fallback = await admin
        .from('products')
        .select('id, name, slug, type')
        .eq('id', productId)
        .maybeSingle()
      prodRes = {
        ...fallback,
        data: fallback.data ? { ...fallback.data, recommendations_enabled: true } : null,
      } as typeof prodRes
    }

    if (prodRes.error) throw new Error(prodRes.error.message)
    if (!prodRes.data) {
      return NextResponse.json(
        { ok: false, code: 'PRODUCT_NOT_FOUND', message: '상품을 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    const [allRes, recRes] = await Promise.all([
      admin
        .from('products')
        .select(
          'id, slug, product_id, name, type, category, price, sale_price, is_sale_active, sale_start_at, sale_end_at, is_active, in_stock, main_image'
        )
        .neq('id', productId)
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true }),
      migrationPending
        ? Promise.resolve({ data: [], error: null })
        : admin
            .from('product_recommendations')
            .select('id, source_product_id, recommended_product_id, sort_order')
            .eq('source_product_id', productId)
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: true }),
    ])

    if (allRes.error) throw new Error(allRes.error.message)
    if (recRes.error && !isMissingMigrationError(recRes.error)) {
      throw new Error(recRes.error.message)
    }
    if (isMissingMigrationError(recRes.error)) {
      migrationPending = true
    }

    const nowMs = Date.now()
    const availableProducts = (allRes.data || []).map((p: any) => {
      const pricing = resolveEffectiveProductPricing(p, nowMs)
      return {
        id: p.id,
        slug: (p.slug || p.product_id || '').trim(),
        name: (p.name || '').trim(),
        type: p.type,
        typeLabel: translateProductTypeLabel(p.type),
        category: p.category || null,
        is_active: Boolean(p.is_active),
        in_stock: p.in_stock !== false,
        image: resolveProductImageUrl(p),
        base_price: pricing.basePrice,
        effective_price: pricing.effectivePrice,
        is_sale_applied: pricing.isSaleApplied,
        discount_percent: pricing.discountPercent,
      }
    })

    const recommendations = ((recRes.data || []) as ProductRecommendationRow[]).map((r) => ({
      id: r.id,
      recommended_product_id: r.recommended_product_id,
      sort_order: r.sort_order,
    }))

    return NextResponse.json(
      {
        ok: true,
        migrationPending,
        recommendations_enabled: prodRes.data.recommendations_enabled !== false,
        recommendations,
        availableProducts,
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error(
      '[GET /api/admin/products/[id]/recommendations] Error:',
      err instanceof Error ? err.message : 'unknown'
    )
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '추천 상품 설정을 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const productId = String(params.id || '').trim()
    const body = await request.json().catch(() => null)

    let validated
    try {
      validated = validateAdminRecommendationsInput(productId, body)
    } catch (e) {
      if (e instanceof ProductRecommendationValidationError) {
        return NextResponse.json(
          { ok: false, code: e.code, message: e.message },
          { status: e.status, headers: NO_CACHE_HEADERS }
        )
      }
      throw e
    }

    const admin = createSupabaseAdminClient()

    // 기준 상품 존재 여부 확인
    const { data: sourceProduct, error: srcErr } = await admin
      .from('products')
      .select('id')
      .eq('id', productId)
      .maybeSingle()

    if (srcErr) throw new Error(srcErr.message)
    if (!sourceProduct) {
      return NextResponse.json(
        { ok: false, code: 'PRODUCT_NOT_FOUND', message: '기준 상품을 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    // 선택한 추천 상품들이 실제로 DB에 존재하는지 확인
    if (validated.items.length > 0) {
      const targetIds = validated.items.map((i) => i.recommended_product_id)
      const { data: foundTargets, error: targetErr } = await admin
        .from('products')
        .select('id')
        .in('id', targetIds)

      if (targetErr) throw new Error(targetErr.message)
      if ((foundTargets || []).length !== targetIds.length) {
        return NextResponse.json(
          {
            ok: false,
            code: 'TARGET_PRODUCT_NOT_FOUND',
            message: '존재하지 않는 추천 상품이 포함되어 있습니다. 목록을 새로고침 후 다시 시도해 주세요.',
          },
          { status: 400, headers: NO_CACHE_HEADERS }
        )
      }
    }

    // 단일 원자적 트랜잭션 RPC로 추천 노출 여부 갱신 + 기존 매핑 삭제 + 신규 매핑 등록을 안전하게 일괄 처리
    const { error: rpcErr } = await admin.rpc('save_admin_product_recommendations', {
      p_admin_user_id: adminUser.id,
      p_source_product_id: productId,
      p_recommendations_enabled: validated.recommendations_enabled,
      p_items: validated.items,
    })

    if (rpcErr) {
      if (isMissingMigrationError(rpcErr) || (rpcErr.message || '').includes('Could not find the function')) {
        return NextResponse.json(
          {
            ok: false,
            code: 'MIGRATION_REQUIRED',
            message: '추천 상품 DB 마이그레이션(024번)이 아직 적용되지 않았습니다.',
          },
          { status: 503, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(rpcErr.message)
    }

    return NextResponse.json(
      {
        ok: true,
        recommendations_enabled: validated.recommendations_enabled,
        recommendations: validated.items,
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error(
      '[PUT /api/admin/products/[id]/recommendations] Error:',
      err instanceof Error ? err.message : 'unknown'
    )
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '추천 상품 설정 저장 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
