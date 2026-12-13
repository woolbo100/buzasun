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

/**
 * 루모라(www.lumoracode.kr) → 백도화 유입 식별 및 CRM 채널 정규화 순수 함수.
 * - utm_source=lumora 또는 referrerHost가 lumoracode.kr이면 채널을 'lumora'로 확정한다.
 * - 루모라 테스트 키는 utm_campaign 또는 utm_content에서 안전하게 추출한다.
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

  let lumoraTestKey: string | null = sanitizeUtmToken(params.lumoraTestKey, 60)
  if (!lumoraTestKey && isLumora) {
    lumoraTestKey =
      sanitizeUtmToken(params.utmContent, 60) || sanitizeUtmToken(params.utmCampaign, 60) || null
  }

  return { sourceChannel, lumoraTestKey }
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
