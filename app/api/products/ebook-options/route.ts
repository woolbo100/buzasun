import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import {
  getEbookPurchaseOptions,
  type BundleMappingRecord,
  type EbookFileMappingRecord,
  type EbookOptionProductRecord,
  type EbookOptionsRepo,
} from '@/lib/server/ebook-options-service'

export const dynamic = 'force-dynamic'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const productId = (searchParams.get('productId') || '').trim()
    if (!productId) {
      return NextResponse.json(
        { ok: false, message: '상품 ID가 필요합니다.', options: [] },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      )
    }

    const admin = createSupabaseAdminClient()
    const repo: EbookOptionsRepo = {
      async findProductByIdentifier(identifier: string) {
        const colsWithSale = 'id, slug, product_id, name, type, price, sale_price, is_sale_active, sale_start_at, sale_end_at, is_active, main_image'
        const colsBase = 'id, slug, product_id, name, type, price, is_active, main_image'
        const q = async (cols: string) => {
          if (UUID_REGEX.test(identifier)) {
            const { data, error } = await admin.from('products').select(cols).eq('id', identifier).maybeSingle()
            if (error) return { data: null, error }
            if (data) return { data, error: null }
          }
          return await admin
            .from('products')
            .select(cols)
            .or(`slug.eq.${identifier},product_id.eq.${identifier}`)
            .limit(1)
            .maybeSingle()
        }
        let res = await q(colsWithSale)
        if (res.error && res.error.message.includes('does not exist')) res = await q(colsBase)
        if (res.error) throw new Error(res.error.message)
        return (res.data as unknown as EbookOptionProductRecord | null) ?? null
      },

      async listAllEbookAndBundleProducts() {
        const colsWithSale = 'id, slug, product_id, name, type, price, sale_price, is_sale_active, sale_start_at, sale_end_at, is_active, main_image'
        const colsBase = 'id, slug, product_id, name, type, price, is_active, main_image'
        const run = async (cols: string) =>
          await admin
            .from('products')
            .select(cols)
            .in('type', ['digital_ebook', 'bundle', 'digital_bundle'])
            .order('sort_order', { ascending: true })

        let res = await run(colsWithSale)
        if (res.error && res.error.message.includes('does not exist')) {
          res = await run(colsBase)
        }
        if (res.error) throw new Error(res.error.message)
        return (res.data ?? []) as unknown as EbookOptionProductRecord[]
      },

      async listAllEbooks() {
        const { data, error } = await admin
          .from('ebooks')
          .select('id, slug, product_id, title, is_active')
        if (error) throw new Error(error.message)
        return (data ?? []) as EbookFileMappingRecord[]
      },

      async listAllBundleMappings() {
        const { data, error } = await admin
          .from('product_bundle_items')
          .select('bundle_product_id, ebook_id')
        if (error) throw new Error(error.message)
        return (data ?? []) as BundleMappingRecord[]
      },
    }

    const result = await getEbookPurchaseOptions(repo, productId)
    return NextResponse.json(result, {
      status: result.ok ? 200 : 404,
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (err) {
    console.error('[GET /api/products/ebook-options] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, message: '상품 옵션 정보를 불러오지 못했습니다.', options: [] },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    )
  }
}
