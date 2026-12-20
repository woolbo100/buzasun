/**
 * STEP 01-B 개인정보 보호 및 외부 전송 허용 목록(Allowlist) 모듈
 * - 민감한 상품 slug(연애·재회·사주·궁합 등)는 외부 플랫폼 전용 중립 코드로 치환한다.
 * - 민감정보가 포함될 수 있는 페이지에서는 Meta Pixel 로딩 자체를 차단한다.
 * - URL·쿼리스트링에서 생년월일·상담·응답·이메일·전화번호를 제거한다.
 */

export const SENSITIVE_PIXEL_BLOCKED_PREFIXES = [
  '/admin',
  '/mypage',
  '/counseling',
  '/orders/guest',
  '/checkout/fail',
  '/auth',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/newsletter',
] as const

/**
 * 민감한 개인 특성(연애·재회·사주·궁합 등)을 외부 광고 플랫폼에 직접 드러내지 않기 위한
 * 중립적 외부 상품 식별자 매핑 테이블.
 */
export const NEUTRAL_EXTERNAL_PRODUCT_MAP: Record<string, string> = {
  'baekdohwa-report': 'BDH-RPT-001',
  'love-report': 'BDH-RPT-001',
  'abundance-report': 'BDH-RPT-002',
  'premium-compatibility-report': 'BDH-RPT-003',
  'seoncheon-code-bigi': 'BDH-EBK-001',
  'love-secret': 'BDH-EBK-002',
  'love-secret-ebook': 'BDH-EBK-002',
  'abundance-secret': 'BDH-EBK-003',
  'abundance-secret-guide': 'BDH-EBK-003',
  'reunion-secret': 'BDH-EBK-004',
  'reunion-secret-method': 'BDH-EBK-004',
  'love-reunion-bundle': 'BDH-BND-001',
  'miss-highlander': 'BDH-PHY-001',
  'wangbitna-cream': 'BDH-PHY-002',
  'golden-forever-lady': 'BDH-PHY-003',
  'premium-bookmark': 'BDH-PHY-004',
  'pink-lady': 'BDH-PHY-005',
  'pink-lady-secret-ritual': 'BDH-PHY-005',
  dubom: 'BDH-PHY-006',
}

const ALLOWED_QUERY_KEYS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
])

const SENSITIVE_TEXT_PATTERN =
  /(birth|saju|생년월일|양력|음력|출생|사주|궁합|상담|답변|answers|report_content|email|phone|tel|mobile|@)/i

export const AD_CONSENT_STORAGE_KEY = 'bdh_ad_tracking_consent'
export const AD_CONSENT_CHANGE_EVENT = 'bdh-ad-consent-change'

export function setAdTrackingConsent(granted: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(AD_CONSENT_STORAGE_KEY, granted ? 'granted' : 'denied')
    const w = window as unknown as { fbq?: (...args: unknown[]) => void }
    if (typeof w.fbq === 'function') {
      w.fbq('consent', granted ? 'grant' : 'revoke')
    }
    window.dispatchEvent(new CustomEvent(AD_CONSENT_CHANGE_EVENT, { detail: { granted } }))
  } catch {
    // 스토리지 접근 실패 시 조용히 무시 (기본 차단 상태 유지)
  }
}

export function isSensitivePixelBlockedPath(pathname: string | null | undefined): boolean {
  const path = (pathname || '/').trim().toLowerCase()
  return SENSITIVE_PIXEL_BLOCKED_PREFIXES.some((prefix) => path.startsWith(prefix))
}

export function toNeutralExternalProductId(rawSlugOrId: string | null | undefined): string {
  const key = (rawSlugOrId || '').trim().toLowerCase()
  if (!key) return 'BDH-ITEM-GENERIC'
  if (NEUTRAL_EXTERNAL_PRODUCT_MAP[key]) return NEUTRAL_EXTERNAL_PRODUCT_MAP[key]
  // 매핑에 없는 신규 상품도 민감 단어가 있으면 중립 코드로 대체
  if (/(love|reunion|saju|compat|counsel|seoncheon|heart|breakup)/i.test(key)) {
    return 'BDH-ITEM-DIGITAL'
  }
  return key.replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'BDH-ITEM-GENERIC'
}

export function sanitizeUrlForExternal(rawUrl: string | null | undefined): string {
  if (!rawUrl) return 'https://www.baekdohwa.com/'
  try {
    const parsed = new URL(rawUrl, 'https://www.baekdohwa.com')
    const cleanParams = new URLSearchParams()
    parsed.searchParams.forEach((value, key) => {
      const k = key.toLowerCase()
      if (ALLOWED_QUERY_KEYS.has(k) && !SENSITIVE_TEXT_PATTERN.test(value)) {
        cleanParams.set(k, value.slice(0, 64))
      }
    })
    const safePath = isSensitivePixelBlockedPath(parsed.pathname) ? '/restricted' : parsed.pathname
    const qs = cleanParams.toString()
    return `${parsed.origin}${safePath}${qs ? `?${qs}` : ''}`
  } catch {
    return 'https://www.baekdohwa.com/'
  }
}

export function hasAdTrackingConsent(explicitConsent?: boolean | null): boolean {
  if (typeof explicitConsent === 'boolean') return explicitConsent
  if (typeof window === 'undefined') return false
  try {
    const stored = window.localStorage.getItem(AD_CONSENT_STORAGE_KEY)
    // 명시적 거부('denied' 또는 'false') 시 차단; 명시적 허용('granted' 또는 'true')일 때만 허용
    return stored === 'granted' || stored === 'true'
  } catch {
    return false
  }
}

export interface Ga4EcommerceItem {
  item_id: string
  item_name: string
  price?: number
  quantity: number
}

export interface Ga4AllowlistedPayload {
  currency: 'KRW'
  value?: number
  transaction_id?: string
  items: Ga4EcommerceItem[]
}

export function buildGa4AllowlistedPayload(params: {
  productId?: string | null
  amount?: number | null
  orderId?: string | null
  quantity?: number
}): Ga4AllowlistedPayload {
  const neutralId = toNeutralExternalProductId(params.productId)
  const safeValue =
    typeof params.amount === 'number' && Number.isFinite(params.amount) && params.amount >= 0
      ? Math.round(params.amount)
      : undefined
  const item: Ga4EcommerceItem = {
    item_id: neutralId,
    item_name: neutralId,
    quantity: Math.max(1, Math.round(params.quantity || 1)),
    ...(safeValue !== undefined ? { price: safeValue } : {}),
  }
  return {
    currency: 'KRW',
    ...(safeValue !== undefined ? { value: safeValue } : {}),
    ...(params.orderId ? { transaction_id: String(params.orderId).slice(0, 80) } : {}),
    items: [item],
  }
}

export interface MetaAllowlistedPayload {
  content_ids: string[]
  content_type: 'product'
  currency: 'KRW'
  value?: number
  num_items?: number
}

export function buildMetaAllowlistedPayload(params: {
  productId?: string | null
  amount?: number | null
  quantity?: number
}): MetaAllowlistedPayload {
  const neutralId = toNeutralExternalProductId(params.productId)
  const safeValue =
    typeof params.amount === 'number' && Number.isFinite(params.amount) && params.amount >= 0
      ? Math.round(params.amount)
      : undefined
  return {
    content_ids: [neutralId],
    content_type: 'product',
    currency: 'KRW',
    ...(safeValue !== undefined ? { value: safeValue } : {}),
    num_items: Math.max(1, Math.round(params.quantity || 1)),
  }
}
