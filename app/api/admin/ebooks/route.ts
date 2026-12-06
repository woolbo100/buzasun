import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import { handleAdminEbookBundleError } from '@/lib/server/admin-ebook-bundle-repo'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const admin = createSupabaseAdminClient()

    const [
      { data: ebookProducts, error: prodErr },
      { data: ebooks, error: ebookErr },
      { data: versions, error: verErr },
      { data: bundleProducts, error: bundleProdErr },
      { data: bundleItems, error: bundleItemErr },
    ] = await Promise.all([
      admin
        .from('products')
        .select('id, slug, product_id, name, type, price, is_active, main_image, sort_order')
        .eq('type', 'digital_ebook')
        .order('sort_order', { ascending: true }),
      admin
        .from('ebooks')
        .select('id, slug, product_id, title, version, storage_bucket, storage_path, file_size_bytes, file_sha256, uploaded_at, uploaded_by, is_active')
        .order('created_at', { ascending: true }),
      admin
        .from('ebook_file_versions')
        .select('id, ebook_id, version, storage_bucket, storage_path, file_size_bytes, file_sha256, uploaded_by, uploaded_at, note')
        .order('uploaded_at', { ascending: false }),
      admin
        .from('products')
        .select('id, slug, product_id, name, type, category, price, short_description, description, main_image, payment_name, is_active, sort_order')
        .in('type', ['bundle', 'digital_bundle'])
        .order('sort_order', { ascending: true }),
      admin
        .from('product_bundle_items')
        .select('id, bundle_product_id, ebook_id, created_at'),
    ])

    if (prodErr) throw new Error(prodErr.message)
    if (ebookErr) throw new Error(ebookErr.message)
    if (verErr) throw new Error(verErr.message)
    if (bundleProdErr) throw new Error(bundleProdErr.message)
    if (bundleItemErr) throw new Error(bundleItemErr.message)

    const ebookByProductId = new Map<string, any>()
    for (const eb of ebooks || []) {
      if (eb.product_id && !ebookByProductId.has(eb.product_id)) {
        ebookByProductId.set(eb.product_id, eb)
      }
    }

    const versionsByEbookId = new Map<string, any[]>()
    for (const ver of versions || []) {
      const list = versionsByEbookId.get(ver.ebook_id) || []
      list.push(ver)
      versionsByEbookId.set(ver.ebook_id, list)
    }

    const ebookCatalog = (ebookProducts || []).map((prod) => {
      const ebook = ebookByProductId.get(prod.id) || null
      return {
        product: prod,
        ebook,
        hasPdf: Boolean(ebook?.storage_path && String(ebook.storage_path).trim()),
        versions: ebook ? versionsByEbookId.get(ebook.id) || [] : [],
      }
    })

    const bundleItemsByProductId = new Map<string, string[]>()
    for (const item of bundleItems || []) {
      const list = bundleItemsByProductId.get(item.bundle_product_id) || []
      list.push(item.ebook_id)
      bundleItemsByProductId.set(item.bundle_product_id, list)
    }

    const bundles = (bundleProducts || []).map((prod) => ({
      product: prod,
      ebookIds: bundleItemsByProductId.get(prod.id) || [],
    }))

    console.info('[GET /api/admin/ebooks]', {
      ebookProducts: ebookProducts?.length ?? 0,
      ebooks: ebooks?.length ?? 0,
      versions: versions?.length ?? 0,
    })

    return NextResponse.json(
      {
        ebooks: ebookCatalog,
        bundles,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
          Pragma: 'no-cache',
        },
      }
    )
  } catch (err) {
    return handleAdminEbookBundleError(err)
  }
}
