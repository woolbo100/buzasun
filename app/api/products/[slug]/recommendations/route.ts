import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { getShippingPolicy } from '@/lib/server/shipping-policy-repo'
import {
  buildPublicRecommendedProducts,
  type ProductRecommendationRow,
  type RecommendationProductSnapshot,
} from '@/lib/server/product-recommendations-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// 상세페이지 URL 경로 슬러그 -> 실제 DB products.slug 별칭 매핑
const SLUG_ALIASES: Record<string, string[]> = {
  'love-secret': ['love-secret-ebook', 'love-secret'],
  'abundance-secret': ['abundance-secret-guide', 'abundance-secret'],
  'reunion-secret': ['reunion-secret-method', 'reunion-secret'],
  'love-report': ['baekdohwa-report', 'love-report'],
  'pink-lady': ['pink-lady', 'pink-lady-secret-ritual'],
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

export async function GET(_request: Request, { params }: { params: { slug: string } }) {
  try {
    const rawSlug = decodeURIComponent(String(params?.slug || '')).trim()
    if (!rawSlug) {
      return NextResponse.json({ ok: true, enabled: false, items: [] }, { status: 200, headers: NO_CACHE_HEADERS })
    }

    const admin = createSupabaseAdminClient()
    const cleanLower = rawSlug.toLowerCase()
    const candidateSlugs = SLUG_ALIASES[cleanLower] || [rawSlug]

    let sourceProduct: { id: string; recommendations_enabled?: boolean | null } | null = null

    if (UUID_REGEX.test(rawSlug)) {
      const res = await admin
        .from('products')
        .select('id, recommendations_enabled')
        .eq('id', rawSlug)
        .maybeSingle()
      if (isMissingMigrationError(res.error)) {
        return NextResponse.json({ ok: true, enabled: false, items: [] }, { status: 200, headers: NO_CACHE_HEADERS })
      }
      if (res.error) throw new Error(res.error.message)
      sourceProduct = res.data
    }

    if (!sourceProduct) {
      const res = await admin
        .from('products')
        .select('id, slug, product_id, recommendations_enabled')
        .in('slug', candidateSlugs)
        .limit(1)
        .maybeSingle()
      if (isMissingMigrationError(res.error)) {
        return NextResponse.json({ ok: true, enabled: false, items: [] }, { status: 200, headers: NO_CACHE_HEADERS })
      }
      if (res.error) throw new Error(res.error.message)
      sourceProduct = res.data
    }

    if (!sourceProduct) {
      const res = await admin
        .from('products')
        .select('id, slug, product_id, recommendations_enabled')
        .in('product_id', candidateSlugs)
        .limit(1)
        .maybeSingle()
      if (isMissingMigrationError(res.error)) {
        return NextResponse.json({ ok: true, enabled: false, items: [] }, { status: 200, headers: NO_CACHE_HEADERS })
      }
      if (res.error) throw new Error(res.error.message)
      sourceProduct = res.data
    }

    if (!sourceProduct || sourceProduct.recommendations_enabled === false) {
      return NextResponse.json({ ok: true, enabled: false, items: [] }, { status: 200, headers: NO_CACHE_HEADERS })
    }

    const { data: recRows, error: recErr } = await admin
      .from('product_recommendations')
      .select('id, source_product_id, recommended_product_id, sort_order')
      .eq('source_product_id', sourceProduct.id)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(20)

    if (isMissingMigrationError(recErr)) {
      return NextResponse.json({ ok: true, enabled: false, items: [] }, { status: 200, headers: NO_CACHE_HEADERS })
    }
    if (recErr) throw new Error(recErr.message)

    const rows = (recRows || []) as ProductRecommendationRow[]
    if (rows.length === 0) {
      return NextResponse.json({ ok: true, enabled: true, items: [] }, { status: 200, headers: NO_CACHE_HEADERS })
    }

    const targetIds = Array.from(new Set(rows.map((r) => r.recommended_product_id)))

    const [productsRes, ebooksRes, bundleRes, shippingPolicy] = await Promise.all([
      admin
        .from('products')
        .select(
          'id, slug, product_id, name, short_description, description, type, category, price, sale_price, is_sale_active, sale_start_at, sale_end_at, is_active, in_stock, main_image'
        )
        .in('id', targetIds),
      admin
        .from('ebooks')
        .select('product_id')
        .in('product_id', targetIds)
        .eq('is_active', true),
      admin
        .from('product_bundle_items')
        .select('bundle_product_id, ebooks ( id, is_active )')
        .in('bundle_product_id', targetIds),
      getShippingPolicy(),
    ])

    if (productsRes.error) throw new Error(productsRes.error.message)
    if (ebooksRes.error) throw new Error(ebooksRes.error.message)
    if (bundleRes.error) throw new Error(bundleRes.error.message)

    const productsById = new Map<string, RecommendationProductSnapshot>()
    for (const p of (productsRes.data || []) as RecommendationProductSnapshot[]) {
      productsById.set(p.id, p)
    }

    const activeEbookProductIds = new Set<string>(
      (ebooksRes.data || [])
        .map((e: { product_id?: string | null }) => e.product_id)
        .filter((id): id is string => Boolean(id))
    )

    const bundleGrouped = new Map<string, boolean[]>()
    for (const b of (bundleRes.data || []) as Array<{ bundle_product_id: string; ebooks: unknown }>) {
      const list = bundleGrouped.get(b.bundle_product_id) || []
      const ebArr = Array.isArray(b.ebooks) ? b.ebooks : b.ebooks ? [b.ebooks] : []
      for (const eb of ebArr as Array<{ is_active?: boolean }>) {
        list.push(Boolean(eb?.is_active))
      }
      bundleGrouped.set(b.bundle_product_id, list)
    }
    const readyBundleProductIds = new Set<string>()
    for (const [bundleId, flags] of bundleGrouped.entries()) {
      if (flags.length > 0 && flags.every(Boolean)) {
        readyBundleProductIds.add(bundleId)
      }
    }

    const items = buildPublicRecommendedProducts(
      sourceProduct.id,
      true,
      rows,
      productsById,
      {
        shippingPolicy,
        activeEbookProductIds,
        readyBundleProductIds,
        nowMs: Date.now(),
      }
    )

    return NextResponse.json(
      { ok: true, enabled: true, items },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error(
      '[GET /api/products/[slug]/recommendations] Error:',
      err instanceof Error ? err.message : 'unknown'
    )
    return NextResponse.json(
      { ok: false, enabled: false, items: [] },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
