import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { createBrandMetadata, DEFAULT_OG_IMAGE } from '@/lib/seo'
import JsonLd from '@/components/seo/JsonLd'
import { buildBreadcrumbJsonLd, buildProductJsonLd } from '@/lib/jsonld'
import DynamicPhysicalProductView, {
  type DynamicPhysicalProductRecord,
} from '@/components/shop/DynamicPhysicalProductView'

export const dynamic = 'force-dynamic'

export async function generateMetadata({
  params,
}: {
  params: { slug: string }
}): Promise<Metadata> {
  const cleanSlug = decodeURIComponent(String(params?.slug || '')).trim()
  if (!cleanSlug) {
    return { title: '비밀상점 | 백도화 매력학당' }
  }

  try {
    const admin = createSupabaseAdminClient()
    const { data } = await admin
      .from('products')
      .select('slug, product_id, name, short_description, description, main_image, is_active')
      .or(`slug.eq.${cleanSlug},product_id.eq.${cleanSlug}`)
      .limit(1)
      .maybeSingle()

    if (!data) {
      return { title: '상품을 찾을 수 없습니다 | 백도화 매력학당' }
    }

    const description =
      String(data.short_description || data.description || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 155) || `${data.name} - 백도화 매력학당 비밀상점 공식 상품입니다.`

    return {
      ...createBrandMetadata({
        title: `${data.name} | 백도화 비밀상점`,
        description,
        path: `/shop/${encodeURIComponent(data.slug || cleanSlug)}`,
        image: data.main_image || DEFAULT_OG_IMAGE,
      }),
      ...(data.is_active === false ? { robots: { index: false, follow: false } } : {}),
    }
  } catch {
    return { title: '비밀상점 | 백도화 매력학당' }
  }
}

export default async function DynamicShopProductPage({
  params,
}: {
  params: { slug: string }
}) {
  const cleanSlug = decodeURIComponent(String(params?.slug || '')).trim()
  if (!cleanSlug) {
    notFound()
  }

  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('products')
    .select(
      'id, slug, product_id, name, type, category, price, sale_price, is_sale_active, sale_start_at, sale_end_at, short_description, description, main_image, gallery_images, is_active, in_stock, options, requires_shipping'
    )
    .or(`slug.eq.${cleanSlug},product_id.eq.${cleanSlug}`)
    .limit(1)
    .maybeSingle()

  if (error || !data) {
    notFound()
  }

  const product = data as DynamicPhysicalProductRecord
  const isActive = product.is_active !== false
  const effectivePrice =
    product.is_sale_active && typeof product.sale_price === 'number' && product.sale_price > 0
      ? product.sale_price
      : Number(product.price || 0)
  const productPath = `/shop/${encodeURIComponent(product.slug || cleanSlug)}`
  const productDesc =
    String(product.short_description || product.description || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200) || `${product.name} - 백도화 매력학당 비밀상점 공식 상품입니다.`

  return (
    <>
      {isActive && effectivePrice > 0 && (
        <>
          <JsonLd
            data={buildProductJsonLd({
              name: product.name,
              description: productDesc,
              path: productPath,
              image: product.main_image,
              price: effectivePrice,
              inStock: product.in_stock !== false,
              sku: product.product_id || product.slug,
            })}
          />
          <JsonLd
            data={buildBreadcrumbJsonLd([
              { name: '홈', path: '/' },
              { name: '비밀상점', path: '/shop' },
              { name: product.name, path: productPath },
            ])}
          />
        </>
      )}
      <DynamicPhysicalProductView product={product} />
    </>
  )
}
