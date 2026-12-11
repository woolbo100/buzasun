import { notFound } from 'next/navigation'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import DynamicPhysicalProductView, {
  type DynamicPhysicalProductRecord,
} from '@/components/shop/DynamicPhysicalProductView'

export const dynamic = 'force-dynamic'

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

  return <DynamicPhysicalProductView product={data as DynamicPhysicalProductRecord} />
}
