import type { Metadata } from 'next'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { createBrandMetadata, DEFAULT_OG_IMAGE } from '@/lib/seo'
import DbProductJsonLd from '@/components/seo/DbProductJsonLd'

export async function generateMetadata({
  params,
}: {
  params: { slug: string }
}): Promise<Metadata> {
  const cleanSlug = decodeURIComponent(String(params?.slug || '')).trim()
  if (!cleanSlug) {
    return { title: '선천코드 리포트 | 백도화 매력학당' }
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
      return {
        title: '선천코드 리포트 | 백도화 매력학당',
        alternates: { canonical: `/reports/${encodeURIComponent(cleanSlug)}` },
      }
    }

    const description =
      String(data.short_description || data.description || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 155) || `${data.name} - 백도화 매력학당 공식 리포트입니다.`

    return {
      ...createBrandMetadata({
        title: `${data.name} | 백도화 매력학당`,
        description,
        path: `/reports/${encodeURIComponent(data.slug || cleanSlug)}`,
        image: data.main_image || DEFAULT_OG_IMAGE,
      }),
      ...(data.is_active === false ? { robots: { index: false, follow: false } } : {}),
    }
  } catch {
    return {
      title: '선천코드 리포트 | 백도화 매력학당',
      alternates: { canonical: `/reports/${encodeURIComponent(cleanSlug)}` },
    }
  }
}

export default function DynamicReportLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: { slug: string }
}) {
  const cleanSlug = decodeURIComponent(String(params?.slug || '')).trim()
  return (
    <>
      <DbProductJsonLd
        slug={cleanSlug}
        sectionName="선천코드 리포트"
        sectionPath="/reports"
        path={`/reports/${encodeURIComponent(cleanSlug)}`}
      />
      {children}
    </>
  )
}
