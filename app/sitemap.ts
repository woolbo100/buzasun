import { MetadataRoute } from 'next'
import { getIndexableBicheopPosts } from '@/lib/bicheop'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { SITE_URL } from '@/lib/seo'

export const revalidate = 3600

const staticPublicRoutes: ReadonlyArray<{
  path: string
  changeFrequency: NonNullable<MetadataRoute.Sitemap[number]['changeFrequency']>
  priority: number
}> = [
  { path: '/', changeFrequency: 'weekly', priority: 1 },
  { path: '/about', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/reports', changeFrequency: 'weekly', priority: 0.9 },
  { path: '/reports/baekdohwa-report', changeFrequency: 'weekly', priority: 0.9 },
  { path: '/reports/abundance-report', changeFrequency: 'weekly', priority: 0.9 },
  { path: '/reports/premium-compatibility-report', changeFrequency: 'weekly', priority: 0.9 },
  { path: '/reports/seoncheon-code-bigi', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/reports/abundance-secret', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/reports/love-secret', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/reports/reunion-secret', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/ebooks', changeFrequency: 'weekly', priority: 0.9 },
  { path: '/shop', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/shop/dubom', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/shop/golden-forever-lady', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/shop/miss-highlander', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/shop/pink-lady', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/shop/premium-bookmark', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/shop/wangbitna-cream', changeFrequency: 'weekly', priority: 0.8 },
  { path: '/counseling', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/birok', changeFrequency: 'weekly', priority: 0.9 },
  { path: '/birok/love', changeFrequency: 'weekly', priority: 0.7 },
  { path: '/birok/reunion', changeFrequency: 'weekly', priority: 0.7 },
  { path: '/birok/abundance', changeFrequency: 'weekly', priority: 0.7 },
  { path: '/birok/charm', changeFrequency: 'weekly', priority: 0.7 },
  { path: '/birok/mind', changeFrequency: 'weekly', priority: 0.7 },
  { path: '/faq', changeFrequency: 'monthly', priority: 0.7 },
  { path: '/contact', changeFrequency: 'monthly', priority: 0.6 },
  { path: '/support', changeFrequency: 'monthly', priority: 0.6 },
]

async function getActiveProductRoutes(): Promise<MetadataRoute.Sitemap> {
  try {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('products')
      .select('slug, product_id, type, is_active, updated_at')
      .eq('is_active', true)

    if (error || !data) return []

    const routes: MetadataRoute.Sitemap = []
    for (const item of data) {
      const slug = String(item.slug || item.product_id || '').trim()
      if (!slug) continue
      const isDigital =
        item.type === 'digital_report' ||
        item.type === 'digital_ebook' ||
        item.type === 'digital_bundle'
      const prefix = isDigital ? '/reports/' : '/shop/'
      routes.push({
        url: new URL(`${prefix}${encodeURIComponent(slug)}`, SITE_URL).toString(),
        lastModified: item.updated_at ? new Date(item.updated_at) : new Date(),
        changeFrequency: 'weekly',
        priority: 0.8,
      })
    }
    return routes
  } catch {
    return []
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date()
  const seen = new Set<string>()
  const entries: MetadataRoute.Sitemap = []

  const pushUnique = (item: MetadataRoute.Sitemap[number]) => {
    if (seen.has(item.url)) return
    seen.add(item.url)
    entries.push(item)
  }

  for (const route of staticPublicRoutes) {
    pushUnique({
      url: new URL(route.path, SITE_URL).toString(),
      changeFrequency: route.changeFrequency,
      priority: route.priority,
    })
  }

  for (const post of getIndexableBicheopPosts()) {
    const modDate = post.updatedAt || post.date
    pushUnique({
      url: new URL(`/birok/${encodeURIComponent(post.slug)}`, SITE_URL).toString(),
      ...(modDate ? { lastModified: new Date(modDate) } : {}),
      changeFrequency: 'monthly',
      priority: 0.7,
    })
  }

  const productRoutes = await getActiveProductRoutes()
  for (const product of productRoutes) {
    pushUnique(product)
  }

  return entries
}
