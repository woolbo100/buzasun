import { normalizeAttributionChannel, sanitizeUtmToken, type CrmAttributionChannel } from './crm'

export const MARKETING_FUNNEL_DEFAULT_BRAND = 'baekdohwa'

export type MarketingFunnelEventType =
  | 'content_view'
  | 'cta_click'
  | 'content_share'
  | 'product_view'
  | 'add_to_cart'
  | 'begin_checkout'
  | 'purchase_complete'

export type ClientAllowedFunnelEventType = Exclude<MarketingFunnelEventType, 'purchase_complete'>

export const CLIENT_ALLOWED_FUNNEL_EVENTS = new Set<ClientAllowedFunnelEventType>([
  'content_view',
  'cta_click',
  'content_share',
  'product_view',
  'add_to_cart',
  'begin_checkout',
])

export const ALL_FUNNEL_EVENTS = new Set<MarketingFunnelEventType>([
  'content_view',
  'cta_click',
  'content_share',
  'product_view',
  'add_to_cart',
  'begin_checkout',
  'purchase_complete',
])

export type LumoraArrivalType = 'free_test' | 'lead_magnet' | 'blog' | 'other'

/**
 * 루모라(www.lumoracode.kr) 공식 무료 테스트 12종 slug 허용 목록.
 * - utm_source=lumora, utm_medium=test_result 및 이 허용 목록에 일치할 때만 lumora_test_key로 인정한다.
 * - 블로그 slug나 비공식 테스트 키가 무료 테스트 성과로 오염되는 것을 원천 차단한다.
 */
export const LUMORA_OFFICIAL_TEST_KEYS = new Set<string>([
  'saju',
  'naming',
  'love-code',
  'egen-vs-teto',
  'aura-code',
  'tarot',
  'attachment-code',
  'relationship-pattern',
  'reunion-test',
  'attraction-code',
  'dream',
  'emotion',
])

/**
 * 루모라 유입 유형을 3가지(무료 테스트 / 무료 전자책 / 블로그) + 기타로 분류한다.
 * - 무료 테스트: utm_medium=test_result
 * - 무료 전자책: utm_campaign이 lead_magnet_ 으로 시작
 * - 블로그: utm_medium=blog (lead_magnet_ 제외)
 */
export function classifyLumoraArrivalTypePure(params: {
  utmMedium?: string | null
  utmCampaign?: string | null
}): LumoraArrivalType {
  const med = String(params.utmMedium || '').trim().toLowerCase()
  const camp = String(params.utmCampaign || '').trim().toLowerCase()
  if (med === 'test_result') return 'free_test'
  if (camp.startsWith('lead_magnet_')) return 'lead_magnet'
  if (med === 'blog') return 'blog'
  return 'other'
}

/**
 * 루모라 무료 테스트 키 허용 여부 검증.
 * - 반드시 utm_medium === 'test_result' 이고 공식 12종 허용 목록에 속하는 경우에만 추출을 허용한다.
 * - 블로그(utm_medium=blog), 무료 전자책(lead_magnet_*), 비공식 테스트 키는 모두 null을 반환한다.
 */
export function sanitizeLumoraTestKeyPure(params: {
  rawKey?: string | null
  utmMedium?: string | null
  utmCampaign?: string | null
}): string | null {
  const arrivalType = classifyLumoraArrivalTypePure({
    utmMedium: params.utmMedium,
    utmCampaign: params.utmCampaign,
  })
  if (arrivalType !== 'free_test') {
    return null
  }
  const token = sanitizeUtmToken(params.rawKey, 60)?.toLowerCase()
  if (!token) return null
  if (!LUMORA_OFFICIAL_TEST_KEYS.has(token)) return null
  return token
}

/**
 * 루모라(www.lumoracode.kr) → 백도화 유입 식별 및 CRM 채널 정규화 순수 함수.
 * - utm_source=lumora 또는 referrerHost가 lumoracode.kr이면 채널을 'lumora'로 확정한다.
 * - lumora_test_key는 반드시 utm_medium=test_result 인 무료 테스트 유입에서만 저장한다.
 */
export function resolveFunnelChannelAndLumoraPure(params: {
  utmSource?: string | null
  utmMedium?: string | null
  utmCampaign?: string | null
  utmContent?: string | null
  referrerHost?: string | null
  referralCode?: string | null
  lumoraTestKey?: string | null
}): {
  sourceChannel: CrmAttributionChannel
  lumoraTestKey: string | null
} {
  const src = sanitizeUtmToken(params.utmSource, 60)?.toLowerCase() || ''
  const refHost = (params.referrerHost || '').trim().toLowerCase()
  const isLumora =
    src === 'lumora' ||
    src.startsWith('lumora_') ||
    refHost === 'lumoracode.kr' ||
    refHost.endsWith('.lumoracode.kr')

  let sourceChannel: CrmAttributionChannel
  if (isLumora) {
    sourceChannel = 'lumora'
  } else if (src) {
    sourceChannel = normalizeAttributionChannel(src)
  } else if (params.referralCode?.trim()) {
    sourceChannel = 'referral'
  } else if (refHost.includes('naver.com')) {
    sourceChannel = 'naver'
  } else if (refHost.includes('google.')) {
    sourceChannel = 'google'
  } else if (refHost.includes('instagram.com')) {
    sourceChannel = 'instagram'
  } else if (refHost.includes('youtube.com') || refHost.includes('youtu.be')) {
    sourceChannel = 'youtube'
  } else if (refHost.includes('threads.net') || refHost.includes('threads.com')) {
    sourceChannel = 'threads'
  } else if (refHost.includes('tiktok.com')) {
    sourceChannel = 'tiktok'
  } else if (refHost) {
    sourceChannel = 'other'
  } else {
    sourceChannel = 'direct'
  }

  let lumoraTestKey: string | null = null
  if (isLumora) {
    const candidate = params.lumoraTestKey || params.utmContent || null
    lumoraTestKey = sanitizeLumoraTestKeyPure({
      rawKey: candidate,
      utmMedium: params.utmMedium,
      utmCampaign: params.utmCampaign,
    })
  }

  return { sourceChannel, lumoraTestKey }
}

export interface SanitizedAttributionContext {
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
  utmContent: string | null
  utmTerm: string | null
  lumoraTestKey: string | null
  referralCode: string | null
  referrerHost: string | null
}

/**
 * 체크아웃·주문 생성 요청 헤더(x-bdh-attribution)에서 허용된 UTM·유입 필드만 안전하게 파싱·검증한다.
 * - 개인정보나 허용되지 않은 키는 모두 폐기한다.
 */
export function parseSanitizedAttributionHeaderPure(
  rawHeader: string | null | undefined
): SanitizedAttributionContext | null {
  if (!rawHeader || rawHeader.length > 1500) return null
  try {
    const decoded = decodeURIComponent(rawHeader)
    if (decoded.length > 1200) return null
    const parsed = JSON.parse(decoded) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null

    const utmSource = sanitizeUtmToken(typeof parsed.utmSource === 'string' ? parsed.utmSource : null, 60)
    const utmMedium = sanitizeUtmToken(typeof parsed.utmMedium === 'string' ? parsed.utmMedium : null, 60)
    const utmCampaign = sanitizeUtmToken(typeof parsed.utmCampaign === 'string' ? parsed.utmCampaign : null, 80)
    const utmContent = sanitizeUtmToken(typeof parsed.utmContent === 'string' ? parsed.utmContent : null, 80)
    const utmTerm = sanitizeUtmToken(typeof parsed.utmTerm === 'string' ? parsed.utmTerm : null, 80)
    const referralCode = sanitizeUtmToken(typeof parsed.referralCode === 'string' ? parsed.referralCode : null, 40)
    const rawRefHost = typeof parsed.referrerHost === 'string' ? parsed.referrerHost.trim().toLowerCase() : ''
    const referrerHost = /^[a-z0-9.-]{3,80}$/.test(rawRefHost) ? rawRefHost : null

    const rawLumoraKey = typeof parsed.lumoraTestKey === 'string' ? parsed.lumoraTestKey : null
    const { lumoraTestKey } = resolveFunnelChannelAndLumoraPure({
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      referrerHost,
      referralCode,
      lumoraTestKey: rawLumoraKey,
    })

    if (!utmSource && !utmMedium && !utmCampaign && !utmContent && !referralCode && !referrerHost) {
      return null
    }

    return {
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
      lumoraTestKey,
      referralCode,
      referrerHost,
    }
  } catch {
    return null
  }
}

/**
 * 경로에서 쿼리스트링·개인정보 파라미터를 제거하고 안전한 내부 경로만 추출한다.
 */
export function sanitizeFunnelPathPure(rawPath: string | null | undefined): string {
  const cleaned = String(rawPath || '/')
    .split('?')[0]
    .split('#')[0]
    .trim()
    .slice(0, 200)
  if (!cleaned || !cleaned.startsWith('/')) return '/'
  return cleaned
}

/**
 * 중복 이벤트 방지용 멱등 키 생성 순수 함수.
 * - purchase_complete: 주문 ID 기준 영구 1회 (`purchase:<orderId>`)
 * - begin_checkout (orderId 포함): 주문 ID 기준 영구 1회 (`checkout_order:<orderId>`)
 * - 조회 이벤트(content_view, product_view, begin_checkout): 방문자+대상 기준 10분 버킷
 * - 클릭/공유/장바구니(cta_click, content_share, add_to_cart): 방문자+대상 기준 1분 버킷
 */
export function buildFunnelDedupKeyPure(params: {
  eventType: MarketingFunnelEventType
  visitorHash: string
  orderId?: string | null
  contentSlug?: string | null
  productId?: string | null
  ctaId?: string | null
  shareMethod?: string | null
  path?: string | null
  nowMs?: number
}): string {
  if (params.eventType === 'purchase_complete' && params.orderId) {
    return `purchase:${params.orderId}`
  }
  if (params.eventType === 'begin_checkout' && params.orderId) {
    return `checkout_order:${params.orderId}`
  }
  const nowMs = params.nowMs ?? Date.now()
  const isViewEvent =
    params.eventType === 'content_view' ||
    params.eventType === 'product_view' ||
    params.eventType === 'begin_checkout'
  const bucketMs = isViewEvent ? 10 * 60_000 : 60_000
  const bucket = Math.floor(nowMs / bucketMs)
  const target =
    params.ctaId || params.contentSlug || params.productId || sanitizeFunnelPathPure(params.path)
  const shareSuffix =
    params.eventType === 'content_share' && params.shareMethod
      ? `:${params.shareMethod.slice(0, 24)}`
      : ''
  return `${params.eventType}:${params.visitorHash.slice(0, 24)}:${target.slice(0, 80)}${shareSuffix}:${bucket}`
}
