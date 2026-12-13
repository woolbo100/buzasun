import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import JsonLd from '@/components/seo/JsonLd'
import { buildBreadcrumbJsonLd, buildProductJsonLd } from '@/lib/jsonld'

export default async function DbProductJsonLd({
  slug,
  sectionName,
  sectionPath,
  path,
  fallbackName,
  fallbackDescription,
  fallbackImage,
}: {
  slug: string
  sectionName: string
  sectionPath: string
  path: string
  fallbackName?: string
  fallbackDescription?: string
  fallbackImage?: string
}) {
  const cleanSlug = decodeURIComponent(String(slug || '')).trim()
  if (!cleanSlug) return null

  try {
    const admin = createSupabaseAdminClient()
    const { data } = await admin
      .from('products')
      .select(
        'slug, product_id, name, short_description, description, main_image, price, sale_price, is_sale_active, is_active, in_stock',
      )
      .or(`slug.eq.${cleanSlug},product_id.eq.${cleanSlug}`)
      .limit(1)
      .maybeSingle()

    if (!data || data.is_active === false) return null

    const effectivePrice =
      data.is_sale_active && typeof data.sale_price === 'number' && data.sale_price > 0
        ? data.sale_price
        : Number(data.price || 0)

    if (effectivePrice <= 0) return null

    const name = String(data.name || fallbackName || cleanSlug)
    const description =
      String(data.short_description || data.description || fallbackDescription || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200) || `${name} - 백도화 매력학당 공식 상품입니다.`

    return (
      <>
        <JsonLd
          data={buildProductJsonLd({
            name,
            description,
            path,
            image: data.main_image || fallbackImage,
            price: effectivePrice,
            inStock: data.in_stock !== false,
            sku: data.product_id || data.slug,
          })}
        />
        <JsonLd
          data={buildBreadcrumbJsonLd([
            { name: '홈', path: '/' },
            { name: sectionName, path: sectionPath },
            { name, path },
          ])}
        />
      </>
    )
  } catch {
    return null
  }
}
