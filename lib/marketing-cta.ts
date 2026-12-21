import { resolveProductDetailHref, resolveProductImageUrl } from './product-catalog'
import { DEFAULT_OG_IMAGE, SITE_URL } from './seo'

export type ContentCtaType =
  | 'product'
  | 'lumora_test'
  | 'internal_page'
  | 'external_url'
  | 'none'

export interface ContentCtaInput {
  enabled?: boolean
  type?: ContentCtaType | string | null
  title?: string | null
  description?: string | null
  buttonLabel?: string | null
  target?: string | null
  trackingId?: string | null
  imageUrl?: string | null
  productLabel?: string | null
}

export interface ResolvedContentCta {
  type: Exclude<ContentCtaType, 'none'>
  title: string
  description: string | null
  buttonLabel: string
  href: string
  isExternal: boolean
  trackingId: string
  source: 'post' | 'category_default'
  productSlug?: string | null
  imageUrl?: string | null
  productLabel?: string | null
}

export interface ActiveProductCtaRecord {
  id: string
  product_id?: string | null
  slug?: string | null
  name?: string | null
  type?: string | null
  main_image?: string | null
  is_active: boolean
}

const VALID_CTA_TYPES = new Set<ContentCtaType>([
  'product',
  'lumora_test',
  'internal_page',
  'external_url',
  'none',
])

const APPROVED_LUMORA_HOSTS = new Set(['www.lumoracode.kr', 'lumoracode.kr'])
const OFFICIAL_BAEKDOHWA_HOSTS = new Set(['www.baekdohwa.com', 'baekdohwa.com'])

/**
 * Markdown 링크 및 CTA URL의 위험 스킴(javascript:, data:, vbscript: 등)을 차단한다.
 */
export function sanitizeSafeHrefPure(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null
  // 제어 문자·공백 우회 제거
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (!cleaned) return null

  // 프로토콜 상대 URL(//evil.com) 차단
  if (cleaned.startsWith('//')) return null

  // 안전한 내부 경로 및 앵커 허용
  if (cleaned.startsWith('/') || cleaned.startsWith('#')) {
    return cleaned
  }

  try {
    const parsed = new URL(cleaned)
    const proto = parsed.protocol.toLowerCase()
    if (proto === 'https:' || proto === 'http:' || proto === 'mailto:') {
      return parsed.toString()
    }
    return null
  } catch {
    return null
  }
}

/**
 * Markdown 본문 이미지 URL 보안 검증 (내부 /image/... 또는 https://만 허용).
 */
export function sanitizeSafeImageSrcPure(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (!cleaned || cleaned.startsWith('//')) return null

  if (cleaned.startsWith('/')) {
    return cleaned
  }

  try {
    const parsed = new URL(cleaned)
    if (parsed.protocol.toLowerCase() === 'https:') {
      return parsed.toString()
    }
    return null
  } catch {
    return null
  }
}

/**
 * 외부 링크 여부 판별 (백도화 공식 도메인이 아닌 http/https 링크는 외부 링크로 분류)
 */
export function isExternalHrefPure(href: string): boolean {
  if (href.startsWith('/') || href.startsWith('#')) return false
  try {
    const parsed = new URL(href)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return !OFFICIAL_BAEKDOHWA_HOSTS.has(parsed.hostname.toLowerCase())
  } catch {
    return false
  }
}

/**
 * 공유용 공식 도메인 URL 생성 (개인정보 및 불필요한 추적 파라미터 제외)
 */
export function buildCanonicalShareUrlPure(path: string, siteUrl: string = SITE_URL): string {
  const base = siteUrl.replace(/\/+$/, '')
  const cleanPath = (path || '/').split('?')[0].split('#')[0].trim()
  const safePath = cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`
  return `${base}${safePath}`
}

/**
 * 카카오톡 공유 등에서 사용할 공식 도메인 기반 절대 이미지 URL 생성.
 * - 상대 경로(/image/...)는 공식 도메인(https://www.baekdohwa.com)을 붙여 절대 URL로 변환한다.
 * - 위험 프로토콜(javascript:, data:, http:)이나 빈 값은 기본 대표 이미지(DEFAULT_OG_IMAGE)로 안전 폴백한다.
 * - Vercel 임시 배포 주소(*.vercel.app)나 baekdohwa.com 계열은 공식 도메인으로 정규화하고 쿼리/해시를 제거한다.
 */
export function buildCanonicalAssetUrlPure(
  imagePath?: string | null,
  siteUrl: string = SITE_URL,
  fallbackPath: string = DEFAULT_OG_IMAGE
): string {
  const base = siteUrl.replace(/\/+$/, '')
  const normalizeRelative = (raw: string): string => {
    const clean = raw.split('?')[0].split('#')[0].trim()
    const withSlash = clean.startsWith('/') ? clean : `/${clean}`
    const safeSegments = withSlash
      .split('/')
      .map((seg) => {
        if (!seg) return ''
        try {
          return encodeURIComponent(decodeURIComponent(seg))
        } catch {
          return encodeURIComponent(seg)
        }
      })
      .join('/')
    return `${base}${safeSegments}`
  }

  const trimmed = String(imagePath || '').trim()
  if (!trimmed) {
    return normalizeRelative(fallbackPath)
  }

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return normalizeRelative(trimmed)
  }

  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') {
      return normalizeRelative(fallbackPath)
    }
    const host = parsed.hostname.toLowerCase()
    if (
      host === 'baekdohwa.com' ||
      host === 'www.baekdohwa.com' ||
      host.endsWith('.vercel.app')
    ) {
      return normalizeRelative(parsed.pathname || fallbackPath)
    }
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return normalizeRelative(fallbackPath)
  }
}

export interface KakaoFeedSharePayload {
  objectType: 'feed'
  content: {
    title: string
    description: string
    imageUrl: string
    link: {
      mobileWebUrl: string
      webUrl: string
    }
  }
  buttons: Array<{
    title: string
    link: {
      mobileWebUrl: string
      webUrl: string
    }
  }>
}

/**
 * 카카오 JavaScript SDK v2 피드형 공유 카드 페이로드 생성 순수 함수.
 * - 공식 도메인 URL 및 절대 이미지 URL을 보장하고 ?ref, ?utm, 개인정보 쿼리를 제거한다.
 * - 비록 게시글뿐 아니라 향후 리포트·전자책·실물 상품 상세페이지에서도 재사용할 수 있다.
 */
export function buildKakaoFeedSharePayloadPure(params: {
  path: string
  title: string
  description?: string | null
  imageUrl?: string | null
  buttonLabel?: string | null
  siteUrl?: string
}): KakaoFeedSharePayload {
  const siteUrl = params.siteUrl || SITE_URL
  const canonicalUrl = buildCanonicalShareUrlPure(params.path, siteUrl)
  const absoluteImageUrl = buildCanonicalAssetUrlPure(params.imageUrl, siteUrl)

  const cleanTitle = String(params.title || '').replace(/\s+/g, ' ').trim().slice(0, 100) || '백도화 매력학당'
  const cleanDescription =
    String(params.description || '').replace(/\s+/g, ' ').trim().slice(0, 200) ||
    '백도화 매력학당의 깊이 있는 기록을 확인해 보세요.'
  const cleanButtonLabel =
    String(params.buttonLabel || '콘텐츠 보기').replace(/\s+/g, ' ').trim().slice(0, 20) ||
    '콘텐츠 보기'

  return {
    objectType: 'feed',
    content: {
      title: cleanTitle,
      description: cleanDescription,
      imageUrl: absoluteImageUrl,
      link: {
        mobileWebUrl: canonicalUrl,
        webUrl: canonicalUrl,
      },
    },
    buttons: [
      {
        title: cleanButtonLabel,
        link: {
          mobileWebUrl: canonicalUrl,
          webUrl: canonicalUrl,
        },
      },
    ],
  }
}

/**
 * 게시글 개별 CTA > 카테고리 기본 CTA > 미지정(null) 우선순위 해석 순수 함수.
 * - 게시글에서 enabled === false 또는 type === 'none'이면 카테고리 기본값도 표시하지 않는다.
 * - 상품 CTA는 activeProducts 중 실제 활성(is_active === true) 상품만 허용하며,
 *   resolveProductDetailHref로 공식 상세페이지 경로를 생성한다.
 * - CTA가 미지정이면 임의 상품이나 가상 CTA를 절대 생성하지 않고 null을 반환한다.
 */
export function resolveEffectiveContentCtaPure(params: {
  contentSlug: string
  category: string
  postCta?: ContentCtaInput | null
  categoryDefaultCta?: ContentCtaInput | null
  activeProducts?: ActiveProductCtaRecord[]
}): ResolvedContentCta | null {
  const { postCta, categoryDefaultCta } = params

  // 1) 게시글에서 명시적으로 CTA를 비활성화한 경우 카테고리 기본값도 차단
  if (postCta && (postCta.enabled === false || postCta.type === 'none')) {
    return null
  }

  // 2) 우선순위 결정: 게시글 개별 지정 > 카테고리 기본값 > 미지정
  const hasPostCta = Boolean(
    postCta &&
      postCta.type &&
      postCta.type !== 'none' &&
      String(postCta.target || '').trim()
  )
  const hasCategoryCta = Boolean(
    categoryDefaultCta &&
      categoryDefaultCta.enabled !== false &&
      categoryDefaultCta.type &&
      categoryDefaultCta.type !== 'none' &&
      String(categoryDefaultCta.target || '').trim()
  )

  const chosen = hasPostCta ? postCta! : hasCategoryCta ? categoryDefaultCta! : null
  const source: 'post' | 'category_default' = hasPostCta ? 'post' : 'category_default'
  if (!chosen) return null

  const rawType = String(chosen.type || '').trim() as ContentCtaType
  if (!VALID_CTA_TYPES.has(rawType) || rawType === 'none') return null

  const rawTarget = String(chosen.target || '').trim()
  if (!rawTarget) return null

  const title = String(chosen.title || '').trim()
  const buttonLabel = String(chosen.buttonLabel || '').trim()
  if (!title || !buttonLabel) return null

  const description = chosen.description ? String(chosen.description).trim() : null
  const trackingId =
    String(chosen.trackingId || '').trim() ||
    `${source}:${params.category}:${params.contentSlug}:${rawType}`

  // 유형별 목적지 검증 및 URL 생성
  if (rawType === 'product') {
    const targetLower = rawTarget.toLowerCase()
    const targetHref = resolveProductDetailHref({ slug: rawTarget })
    const matched = (params.activeProducts || []).find((p) => {
      if (p.is_active !== true) return false
      const slug = String(p.slug || '').trim().toLowerCase()
      const pid = String(p.product_id || '').trim().toLowerCase()
      const id = String(p.id || '').trim().toLowerCase()
      if (slug === targetLower || pid === targetLower || id === targetLower) return true
      // 공식 상세페이지 경로 별칭(예: love-secret ↔ love-secret-ebook) 호환 매칭
      const candidateHref = resolveProductDetailHref({
        slug: p.slug,
        product_id: p.product_id,
        type: p.type,
      })
      return candidateHref === targetHref
    })

    // 비활성 상품이거나 존재하지 않는 상품은 CTA 미표시
    if (!matched) return null

    const officialHref = resolveProductDetailHref({
      slug: matched.slug,
      product_id: matched.product_id,
      type: matched.type,
    })

    const resolvedImageUrl =
      sanitizeSafeImageSrcPure(chosen.imageUrl) ||
      resolveProductImageUrl({
        main_image: matched.main_image,
        slug: matched.slug,
        product_id: matched.product_id,
        name: matched.name,
      })

    return {
      type: 'product',
      title,
      description,
      buttonLabel,
      href: officialHref,
      isExternal: false,
      trackingId,
      source,
      productSlug: matched.slug || matched.product_id || null,
      imageUrl: resolvedImageUrl,
      productLabel: chosen.productLabel ? String(chosen.productLabel).trim() : matched.name || null,
    }
  }

  if (rawType === 'internal_page') {
    const safeHref = sanitizeSafeHrefPure(rawTarget)
    if (!safeHref || !safeHref.startsWith('/')) return null
    return {
      type: 'internal_page',
      title,
      description,
      buttonLabel,
      href: safeHref,
      isExternal: false,
      trackingId,
      source,
    }
  }

  if (rawType === 'lumora_test') {
    const safeHref = sanitizeSafeHrefPure(rawTarget)
    if (!safeHref) return null
    try {
      const parsed = new URL(safeHref)
      if (parsed.protocol !== 'https:' || !APPROVED_LUMORA_HOSTS.has(parsed.hostname.toLowerCase())) {
        return null
      }
      return {
        type: 'lumora_test',
        title,
        description,
        buttonLabel,
        href: parsed.toString(),
        isExternal: true,
        trackingId,
        source,
      }
    } catch {
      return null
    }
  }

  if (rawType === 'external_url') {
    const safeHref = sanitizeSafeHrefPure(rawTarget)
    if (!safeHref) return null
    try {
      const parsed = new URL(safeHref)
      if (parsed.protocol !== 'https:') return null
      return {
        type: 'external_url',
        title,
        description,
        buttonLabel,
        href: parsed.toString(),
        isExternal: isExternalHrefPure(parsed.toString()),
        trackingId,
        source,
      }
    } catch {
      return null
    }
  }

  return null
}
