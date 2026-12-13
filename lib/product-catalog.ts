// 클라이언트·서버 공용 상품 카드 메타데이터/경로/기본 이미지 유틸리티

export interface PublicRecommendedProductItem {
  id: string
  slug: string
  name: string
  shortDescription: string
  type: string
  typeLabel: string
  category: string | null
  image: string
  href: string
  basePrice: number
  effectivePrice: number
  isSaleApplied: boolean
  discountPercent: number
}

const DEFAULT_PRODUCT_IMAGE_MAP: Record<string, string> = {
  'baekdohwa-report': '/image/love-code-bg.png',
  'love-report': '/image/love-code-bg.png',
  'abundance-report': '/image/abundance/a3.webp',
  'premium-compatibility-report': '/image/premium_compatibility_v3.png?v=4',
  'reunion-secret': '/image/reunion-secret-thumb.png',
  'reunion-secret-method': '/image/reunion-secret-thumb.png',
  'abundance-secret': '/image/abundance-secret-thumb.png',
  'abundance-secret-guide': '/image/abundance-secret-thumb.png',
  'love-secret': '/image/love-secret-thumb.png',
  'love-secret-ebook': '/image/love-secret-thumb.png',
  'seoncheon-code-bigi': '/image/seoncheon-code-bigi/book-main-mockup.webp',
  'love-reunion-bundle': '/image/love-secret-thumb.png',
  'miss-highlander': '/image/miss/m1.webp',
  'wangbitna-cream': '/image/wangbitna/w7.webp',
  'golden-forever-lady': '/image/golden/m7.webp',
  'premium-bookmark': '/image/pre/p7.webp',
  'pink-lady': '/image/pinklady/p7.webp',
  'pink-lady-secret-ritual': '/image/pinklady/p7.webp',
  dubom: '/image/dubom/m7.webp',
}

export function translateProductTypeLabel(rawType: string | null | undefined): string {
  switch ((rawType || '').trim().toLowerCase()) {
    case 'digital_report':
      return '프리미엄 리포트'
    case 'digital_ebook':
      return '전자책'
    case 'digital_bundle':
    case 'bundle':
      return '전자책 묶음'
    case 'physical':
      return '실물 상품'
    default:
      return '디지털 상품'
  }
}

export function resolveProductDetailHref(product: {
  slug?: string | null
  product_id?: string | null
  type?: string | null
}): string {
  const s = (product.slug || product.product_id || '').trim().toLowerCase()
  if (!s) return '/shop'

  if (
    product.type === 'physical' ||
    [
      'miss-highlander',
      'wangbitna-cream',
      'premium-bookmark',
      'golden-forever-lady',
      'pink-lady',
      'pink-lady-secret-ritual',
      'dubom',
    ].includes(s)
  ) {
    return `/shop/${s === 'pink-lady-secret-ritual' ? 'pink-lady' : s}`
  }

  if (s === 'baekdohwa-report' || s === 'love-report') return '/reports/baekdohwa-report'
  if (s === 'abundance-report') return '/reports/abundance-report'
  if (s === 'premium-compatibility-report') return '/reports/premium-compatibility-report'
  if (s === 'seoncheon-code-bigi') return '/reports/seoncheon-code-bigi'
  if (s === 'love-secret-ebook' || s === 'love-secret') return '/reports/love-secret'
  if (s === 'abundance-secret-guide' || s === 'abundance-secret') return '/reports/abundance-secret'
  if (s === 'reunion-secret-method' || s === 'reunion-secret') return '/reports/reunion-secret'

  return `/reports/${s}`
}

const DIGITAL_PRODUCT_TYPES = new Set([
  'digital_report',
  'digital_ebook',
  'digital_bundle',
  'bundle',
  'digital',
])

/**
 * /shop/[slug]로 잘못 접근한 디지털 상품(리포트·전자책·번들)을
 * 공식 /reports/... 상세페이지로 안전하게 리다이렉트할 대상 URL을 계산한다.
 * - 실물 상품, 비활성 상품, 이미 /shop/이 공식 경로인 상품은 null 반환 (리다이렉트 안 함).
 * - ref, utm_* 등 유효한 쿼리 파라미터를 그대로 보존한다.
 */
export function resolveDigitalShopRedirectTargetPure(params: {
  product: {
    slug?: string | null
    product_id?: string | null
    type?: string | null
    is_active?: boolean | null
  }
  searchParams?: Record<string, string | string[] | undefined>
}): string | null {
  if (params.product.is_active === false) return null
  const normalizedType = String(params.product.type || '').trim().toLowerCase()
  if (normalizedType === 'physical') return null

  const targetPath = resolveProductDetailHref(params.product)
  // 공식 경로가 /reports/...인 디지털 상품만 리다이렉트 (무한 루프 및 잘못된 경로 차단)
  if (!targetPath.startsWith('/reports/')) return null
  if (normalizedType && !DIGITAL_PRODUCT_TYPES.has(normalizedType)) return null

  const qs = new URLSearchParams()
  if (params.searchParams) {
    for (const [k, v] of Object.entries(params.searchParams)) {
      if (!k || v === undefined) continue
      if (Array.isArray(v)) {
        for (const item of v) {
          if (typeof item === 'string') qs.append(k, item)
        }
      } else if (typeof v === 'string') {
        qs.set(k, v)
      }
    }
  }

  const queryString = qs.toString()
  return queryString ? `${targetPath}?${queryString}` : targetPath
}

export function resolveProductImageUrl(product: {
  main_image?: string | null
  slug?: string | null
  product_id?: string | null
  name?: string | null
}): string {
  const mainImg = typeof product.main_image === 'string' ? product.main_image.trim() : ''
  if (mainImg) return mainImg

  const slug = (product.slug || product.product_id || '').trim().toLowerCase()
  if (slug && DEFAULT_PRODUCT_IMAGE_MAP[slug]) {
    return DEFAULT_PRODUCT_IMAGE_MAP[slug]
  }
  if (slug.includes('compatibility') || (product.name || '').includes('궁합')) {
    return '/image/premium_compatibility_v3.png?v=4'
  }
  return '/image/love-code-bg.png'
}
