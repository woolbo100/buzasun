import { BRAND_ICON, DEFAULT_OG_IMAGE, SITE_NAME, SITE_URL } from '@/lib/seo'
import type { BicheopPost } from '@/lib/bicheop'

export const ORG_ID = `${SITE_URL}/#organization`
export const WEBSITE_ID = `${SITE_URL}/#website`

function toAbsoluteUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return `${SITE_URL}${DEFAULT_OG_IMAGE}`
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl
  return `${SITE_URL}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`
}

export function buildBrandGraphJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': ORG_ID,
        name: SITE_NAME,
        alternateName: '백도화',
        url: SITE_URL,
        description:
          '선천코드 분석을 바탕으로 연애·관계·풍요 솔루션을 제안하는 백도화 매력학당입니다.',
        logo: {
          '@type': 'ImageObject',
          url: toAbsoluteUrl(BRAND_ICON),
        },
        email: 'buzasun@naver.com',
        sameAs: ['https://pf.kakao.com/_CxdfxgG'],
      },
      {
        '@type': 'WebSite',
        '@id': WEBSITE_ID,
        url: SITE_URL,
        name: SITE_NAME,
        inLanguage: 'ko-KR',
        publisher: { '@id': ORG_ID },
      },
    ],
  }
}

export function buildBreadcrumbJsonLd(
  items: ReadonlyArray<{ name: string; path: string }>,
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: toAbsoluteUrl(item.path),
    })),
  }
}

export function buildProductJsonLd(params: {
  name: string
  description: string
  path: string
  image?: string | null
  price: number
  inStock: boolean
  sku?: string | null
}) {
  const url = toAbsoluteUrl(params.path)
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${url}#product`,
    name: params.name,
    description: params.description,
    image: [toAbsoluteUrl(params.image || DEFAULT_OG_IMAGE)],
    url,
    ...(params.sku ? { sku: params.sku } : {}),
    brand: { '@id': ORG_ID },
    offers: {
      '@type': 'Offer',
      url,
      priceCurrency: 'KRW',
      price: Math.max(0, Math.round(params.price)),
      availability: params.inStock
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      seller: { '@id': ORG_ID },
    },
  }
}

export function buildBlogPostingJsonLd(post: BicheopPost) {
  const url = `${SITE_URL}/birok/${encodeURIComponent(post.slug)}`
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    '@id': `${url}#article`,
    headline: post.seoTitle || post.title,
    description: post.seoDescription || post.excerpt,
    image: [toAbsoluteUrl(post.thumbnail || DEFAULT_OG_IMAGE)],
    url,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': url,
    },
    inLanguage: 'ko-KR',
    ...(post.tags && post.tags.length > 0 ? { keywords: post.tags } : {}),
    ...(post.date ? { datePublished: post.date } : {}),
    ...(post.updatedAt || post.date ? { dateModified: post.updatedAt || post.date } : {}),
    author: { '@id': ORG_ID },
    publisher: { '@id': ORG_ID },
  }
}

export function buildFaqPageJsonLd(
  faqs: ReadonlyArray<{ q: string; a: string }>,
) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${SITE_URL}/faq#faq`,
    inLanguage: 'ko-KR',
    mainEntity: faqs.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  }
}
