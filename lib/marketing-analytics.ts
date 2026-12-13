/**
 * MASTER 03 — STEP 17: 백도화 마케팅 데이터 및 성과 분석 순수 계산 엔진
 *
 * 설계 원칙:
 * - 모든 매출·주문·환불 수치는 실제 결제 검증된 orders/payments 원장만 기준으로 계산한다.
 * - orders 매출과 marketing_funnel_events.purchase_complete를 합산(중복 집계)하지 않는다.
 * - 테스트 주문(is_test), 레거시 주문(is_legacy), 미결제·실패 주문은 실매출에서 제외한다.
 * - 방문자(고유 visitor_hash 세션)와 단순 이벤트 조회 수를 구분하며, 전환율은 고유 세션 기준으로 산출한다.
 * - 직접 결제(장바구니 미경유) 흐름을 별도 추적해 정상 구매로 반영한다.
 * - 모든 날짜 범위는 한국 시간대(Asia/Seoul, UTC+9)를 기준으로 일관되게 처리한다.
 * - 비교 기준값이 0이거나 데이터가 없으면 임의의 증감률(Infinity% 등)을 만들지 않고 null을 반환한다.
 * - 개인정보(이메일·전화번호·이름 등)는 분석 결과에 절대 포함하지 않는다.
 */

import { classifyLumoraArrivalTypePure, LUMORA_OFFICIAL_TEST_KEYS } from './marketing-funnel'

export type AnalyticsPeriodPreset =
  | 'today'
  | 'yesterday'
  | '7d'
  | '30d'
  | 'this_month'
  | 'last_month'
  | 'custom'

export type DataSectionStatus =
  | 'ok'
  | 'zero'
  | 'collection_disabled'
  | 'no_data'
  | 'unmeasurable'
  | 'error'

export type MarketingChannelKey =
  | 'lumora'
  | 'naver'
  | 'google'
  | 'other_search'
  | 'instagram'
  | 'youtube'
  | 'threads'
  | 'tiktok'
  | 'kakaotalk'
  | 'newsletter'
  | 'referral'
  | 'direct'
  | 'other_unknown'

export const MARKETING_CHANNEL_LABELS: Record<MarketingChannelKey, string> = {
  lumora: '루모라',
  naver: '네이버 검색',
  google: '구글 검색',
  other_search: '기타 검색',
  instagram: '인스타그램',
  youtube: '유튜브',
  threads: '스레드',
  tiktok: '틱톡',
  kakaotalk: '카카오톡',
  newsletter: '뉴스레터',
  referral: '추천인·파트너',
  direct: '직접 방문',
  other_unknown: '기타·미확인',
}

export const MARKETING_CHANNEL_ORDER: MarketingChannelKey[] = [
  'lumora',
  'naver',
  'google',
  'other_search',
  'instagram',
  'youtube',
  'threads',
  'tiktok',
  'kakaotalk',
  'newsletter',
  'referral',
  'direct',
  'other_unknown',
]

export interface AnalyticsDateRange {
  preset: AnalyticsPeriodPreset
  timezone: 'Asia/Seoul'
  startDate: string // YYYY-MM-DD (KST)
  endDate: string // YYYY-MM-DD (KST)
  startIso: string // UTC ISO inclusive
  endIso: string // UTC ISO inclusive (end of KST day)
  days: number
  previousStartDate: string
  previousEndDate: string
  previousStartIso: string
  previousEndIso: string
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/

export function toKstDateKey(isoOrMs: string | number | null | undefined): string | null {
  if (isoOrMs === null || isoOrMs === undefined) return null
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(String(isoOrMs))
  if (!Number.isFinite(ms)) return null
  const kst = new Date(ms + KST_OFFSET_MS)
  const y = kst.getUTCFullYear()
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0')
  const d = String(kst.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function kstDateStartMs(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number)
  return Date.UTC(y, m - 1, d, 0, 0, 0, 0) - KST_OFFSET_MS
}

function kstDateEndMs(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number)
  return Date.UTC(y, m - 1, d, 23, 59, 59, 999) - KST_OFFSET_MS
}

function shiftKstDateKey(dateKey: string, deltaDays: number): string {
  const ms = kstDateStartMs(dateKey) + deltaDays * DAY_MS
  return toKstDateKey(ms)!
}

function isValidDateKey(raw: string | null | undefined): raw is string {
  if (!raw || !DATE_KEY_RE.test(raw)) return false
  const [y, m, d] = raw.split('-').map(Number)
  const check = new Date(Date.UTC(y, m - 1, d))
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() + 1 === m &&
    check.getUTCDate() === d
  )
}

/**
 * 한국 시간대(Asia/Seoul) 기준 기간 필터 및 이전 동일 기간 범위 계산 순수 함수
 */
export function resolveAnalyticsDateRangePure(params: {
  preset?: AnalyticsPeriodPreset | string | null
  startDate?: string | null
  endDate?: string | null
  nowMs?: number
}): AnalyticsDateRange {
  const nowMs = params.nowMs ?? Date.now()
  const todayKey = toKstDateKey(nowMs)!
  const rawPreset = (params.preset || '30d') as AnalyticsPeriodPreset

  let preset: AnalyticsPeriodPreset = [
    'today',
    'yesterday',
    '7d',
    '30d',
    'this_month',
    'last_month',
    'custom',
  ].includes(rawPreset)
    ? rawPreset
    : '30d'

  let startKey = todayKey
  let endKey = todayKey

  if (preset === 'today') {
    startKey = todayKey
    endKey = todayKey
  } else if (preset === 'yesterday') {
    startKey = shiftKstDateKey(todayKey, -1)
    endKey = startKey
  } else if (preset === '7d') {
    startKey = shiftKstDateKey(todayKey, -6)
    endKey = todayKey
  } else if (preset === '30d') {
    startKey = shiftKstDateKey(todayKey, -29)
    endKey = todayKey
  } else if (preset === 'this_month') {
    startKey = `${todayKey.slice(0, 7)}-01`
    endKey = todayKey
  } else if (preset === 'last_month') {
    const [y, m] = todayKey.split('-').map(Number)
    const prevY = m === 1 ? y - 1 : y
    const prevM = m === 1 ? 12 : m - 1
    const lastDay = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate()
    startKey = `${prevY}-${String(prevM).padStart(2, '0')}-01`
    endKey = `${prevY}-${String(prevM).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  } else if (preset === 'custom') {
    if (isValidDateKey(params.startDate) && isValidDateKey(params.endDate)) {
      startKey = params.startDate <= params.endDate ? params.startDate : params.endDate
      endKey = params.startDate <= params.endDate ? params.endDate : params.startDate
      // 최대 366일 제한 (성능 보호)
      const maxStart = shiftKstDateKey(endKey, -365)
      if (startKey < maxStart) {
        startKey = maxStart
      }
    } else {
      preset = '30d'
      startKey = shiftKstDateKey(todayKey, -29)
      endKey = todayKey
    }
  }

  const startMs = kstDateStartMs(startKey)
  const endMs = kstDateEndMs(endKey)
  const days = Math.max(1, Math.round((kstDateStartMs(endKey) - startMs) / DAY_MS) + 1)

  const prevEndKey = shiftKstDateKey(startKey, -1)
  const prevStartKey = shiftKstDateKey(prevEndKey, -(days - 1))

  return {
    preset,
    timezone: 'Asia/Seoul',
    startDate: startKey,
    endDate: endKey,
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
    days,
    previousStartDate: prevStartKey,
    previousEndDate: prevEndKey,
    previousStartIso: new Date(kstDateStartMs(prevStartKey)).toISOString(),
    previousEndIso: new Date(kstDateEndMs(prevEndKey)).toISOString(),
  }
}

/**
 * 이전 동일 기간 대비 증감률(%) 계산.
 * 비교 기준값(previous)이 0 이하이면 임의 증감률을 표시하지 않고 null을 반환한다.
 */
export function calculateDeltaPercentPure(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) {
    return null
  }
  return Math.round(((current - previous) / previous) * 1000) / 10
}

export function calculateSafeRatePercentPure(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null
  }
  return Math.round((numerator / denominator) * 1000) / 10
}

/**
 * 유입 소스/채널/리퍼러를 13개 표준 마케팅 채널로 분류한다.
 * 근거가 없으면 임의로 특정 채널에 귀속시키지 않고 other_unknown(기타·미확인)으로 분류한다.
 */
export function classifyMarketingChannelPure(params: {
  sourceChannel?: string | null
  utmSource?: string | null
  utmMedium?: string | null
  referrerHost?: string | null
  referralCode?: string | null
}): MarketingChannelKey {
  const ch = String(params.sourceChannel || '').trim().toLowerCase()
  const src = String(params.utmSource || '').trim().toLowerCase()
  const med = String(params.utmMedium || '').trim().toLowerCase()
  const ref = String(params.referrerHost || '').trim().toLowerCase()

  if (
    ch === 'lumora' ||
    src === 'lumora' ||
    src.startsWith('lumora_') ||
    ref === 'lumoracode.kr' ||
    ref.endsWith('.lumoracode.kr')
  ) {
    return 'lumora'
  }
  if (
    ch === 'kakaotalk' ||
    ch === 'kakao' ||
    src === 'kakaotalk' ||
    src === 'kakao' ||
    src.includes('kakao') ||
    ref.includes('kakao.com') ||
    ref.includes('kakaocorp.com')
  ) {
    return 'kakaotalk'
  }
  if (ch === 'newsletter' || src === 'newsletter' || med === 'email') {
    return 'newsletter'
  }
  if (ch === 'referral' || Boolean(params.referralCode?.trim()) || src === 'partner' || med === 'referral') {
    return 'referral'
  }
  if (ch === 'naver' || src.includes('naver') || ref.includes('naver.com')) {
    return 'naver'
  }
  if (ch === 'google' || src.includes('google') || ref.includes('google.')) {
    return 'google'
  }
  if (
    ch === 'other_search' ||
    src === 'daum' ||
    src === 'bing' ||
    src === 'yahoo' ||
    src === 'zum' ||
    ref.includes('daum.net') ||
    ref.includes('bing.com') ||
    ref.includes('yahoo.') ||
    ref.includes('zum.com')
  ) {
    return 'other_search'
  }
  if (ch === 'instagram' || src.includes('instagram') || src === 'ig' || ref.includes('instagram.com')) {
    return 'instagram'
  }
  if (ch === 'youtube' || src.includes('youtube') || src === 'yt' || ref.includes('youtube.com') || ref.includes('youtu.be')) {
    return 'youtube'
  }
  if (ch === 'threads' || src.includes('threads') || ref.includes('threads.net') || ref.includes('threads.com')) {
    return 'threads'
  }
  if (ch === 'tiktok' || src.includes('tiktok') || ref.includes('tiktok.com')) {
    return 'tiktok'
  }
  if (ch === 'direct' || src === 'direct') {
    return 'direct'
  }
  return 'other_unknown'
}

// ============================================================================
// 원천 데이터 입력 타입 (기존 운영 DB 실컬럼 100% 일치)
// ============================================================================

export interface AnalyticsOrderRow {
  id: string
  user_id?: string | null
  buyer_type?: string | null
  customer_email?: string | null
  payment_status?: string | null
  order_status?: string | null
  refund_status?: string | null
  refund_amount?: number | null
  total_amount?: number | null
  amount?: number | null
  is_test?: boolean | null
  is_legacy?: boolean | null
  deposit_confirmed_at?: string | null
  created_at: string
}

export interface AnalyticsOrderItemRow {
  id: string
  order_id: string
  product_id?: string | null
  product_slug?: string | null
  product_name: string
  product_type?: string | null
  quantity: number
  line_total: number
}

export interface AnalyticsPaymentRow {
  id: string
  order_id: string
  status?: string | null
  amount?: number | null
  cancelled_amount?: number | null
  verified_at?: string | null
  is_test?: boolean | null
  created_at?: string | null
}

export interface AnalyticsProductRow {
  id: string
  slug?: string | null
  product_id?: string | null
  name: string
  type?: string | null
  is_active?: boolean | null
}

export interface AnalyticsProfileRow {
  id: string
  role?: string | null
  created_at?: string | null
}

export interface AnalyticsFunnelEventRow {
  id: string
  event_type:
    | 'content_view'
    | 'cta_click'
    | 'content_share'
    | 'product_view'
    | 'add_to_cart'
    | 'begin_checkout'
    | 'purchase_complete'
  visitor_hash: string
  user_id?: string | null
  buyer_type?: string | null
  path?: string | null
  content_slug?: string | null
  product_id?: string | null
  cta_id?: string | null
  cta_type?: string | null
  share_method?: string | null
  source_channel?: string | null
  utm_source?: string | null
  utm_medium?: string | null
  utm_campaign?: string | null
  utm_content?: string | null
  lumora_test_key?: string | null
  referral_code?: string | null
  referrer_host?: string | null
  order_id?: string | null
  amount?: number | null
  created_at: string
}

export interface AnalyticsCrmAttributionRow {
  customer_key: string
  first_channel?: string | null
  last_channel?: string | null
  utm_source?: string | null
  utm_medium?: string | null
  utm_campaign?: string | null
  referral_code?: string | null
  first_seen_at?: string | null
  last_seen_at?: string | null
}

export interface AnalyticsCrmConsentRow {
  customer_key: string
  status: string
  updated_at?: string | null
}

export interface AnalyticsNewsletterSubscriberRow {
  id: string
  status: string
  subscribed_at?: string | null
  unsubscribed_at?: string | null
  created_at?: string | null
}

export interface AnalyticsNewsletterCampaignRow {
  id: string
  status: string
  sent_at?: string | null
  sent_count?: number | null
  delivered_count?: number | null
  failed_count?: number | null
  bounced_count?: number | null
  complained_count?: number | null
  opened_count?: number | null
  clicked_count?: number | null
  unsubscribed_count?: number | null
  created_at?: string | null
}

export interface AnalyticsAffiliateClickRow {
  id: string
  partner_id: string
  created_at: string
}

export interface AnalyticsAffiliateCommissionRow {
  id: string
  order_id: string
  partner_id: string
  status: string
  eligible_product_amount?: number | null
  refunded_eligible_amount?: number | null
  net_commissionable_amount?: number | null
  commission_amount?: number | null
  created_at: string
}

export interface AnalyticsAffiliateAdjustmentRow {
  id: string
  partner_id: string
  amount: number
  created_at: string
}

export interface AnalyticsAffiliatePartnerRow {
  id: string
  name: string
  referral_code: string
  status: string
}

export interface AnalyticsBirokPostMeta {
  slug: string
  title: string
  category: string
  categoryName: string
  hasCta: boolean
  ctaType?: string | null
}

export interface MarketingAnalyticsRawInput {
  range: AnalyticsDateRange
  safetySwitches: {
    funnelCollectionEnabled: boolean
    affiliateEnabled: boolean
    newsletterLiveSendEnabled: boolean
  }
  externalAnalytics: {
    ga4Configured: boolean
    ga4MeasurementIdMasked: string | null
    ga4ServerApiConnected: boolean
  }
  orders: AnalyticsOrderRow[]
  orderItems: AnalyticsOrderItemRow[]
  payments: AnalyticsPaymentRow[]
  products: AnalyticsProductRow[]
  profiles: AnalyticsProfileRow[]
  funnelEvents: AnalyticsFunnelEventRow[]
  crmAttributions: AnalyticsCrmAttributionRow[]
  crmConsents: AnalyticsCrmConsentRow[]
  newsletterSubscribers: AnalyticsNewsletterSubscriberRow[]
  newsletterCampaigns: AnalyticsNewsletterCampaignRow[]
  affiliatePartners: AnalyticsAffiliatePartnerRow[]
  affiliateClicks: AnalyticsAffiliateClickRow[]
  affiliateCommissions: AnalyticsAffiliateCommissionRow[]
  affiliateAdjustments: AnalyticsAffiliateAdjustmentRow[]
  birokPosts: AnalyticsBirokPostMeta[]
  sectionErrors?: Partial<Record<
    'orders' | 'funnel' | 'crm' | 'newsletter' | 'affiliate' | 'profiles',
    string
  >>
  paginationTruncatedDomains?: string[]
}

// ============================================================================
// 실주문 검증 (기존 admin-dashboard-service 기준과 동일)
// ============================================================================

const PAID_PAYMENT_STATUSES = new Set([
  'paid',
  'completed',
  'refunded',
  'partial_refunded',
  'partially_refunded',
  'partial_cancelled',
])

const CANCELLED_BEFORE_PAY_STATUSES = new Set(['failed', 'pending', 'awaiting_deposit', 'cancelled', 'expired'])

export function isVerifiedLiveOrderPure(
  order: AnalyticsOrderRow,
  orderPayments: AnalyticsPaymentRow[]
): boolean {
  if (order.is_test || order.is_legacy) return false
  const ps = String(order.payment_status || '').toLowerCase()
  const os = String(order.order_status || '').toLowerCase()
  const hasVerifiedPayment = orderPayments.some((p) => {
    if (p.is_test) return false
    const st = String(p.status || '').toLowerCase()
    if (PAID_PAYMENT_STATUSES.has(st)) return true
    // 결제 완료 후 전액 취소된 payments 행(verified_at 존재)도 기존 대시보드와 동일하게 실결제→환불 원장에 포함
    if (st === 'cancelled' && Boolean(p.verified_at) && (Number(p.amount) || 0) > 0) return true
    return false
  })
  if (hasVerifiedPayment) return true
  if (PAID_PAYMENT_STATUSES.has(ps)) return true
  if (order.deposit_confirmed_at && !CANCELLED_BEFORE_PAY_STATUSES.has(ps)) return true
  if (os === 'completed' && !CANCELLED_BEFORE_PAY_STATUSES.has(ps)) return true
  return false
}

export function resolveOrderMonetaryPure(
  order: AnalyticsOrderRow,
  orderPayments: AnalyticsPaymentRow[]
): { grossAmount: number; refundAmount: number; netAmount: number } {
  const grossRaw =
    typeof order.total_amount === 'number' && order.total_amount > 0
      ? order.total_amount
      : typeof order.amount === 'number' && order.amount > 0
        ? order.amount
        : orderPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)

  const grossAmount = Math.max(0, Math.round(grossRaw))
  const paymentCancelled = orderPayments.reduce(
    (sum, p) => sum + Math.max(0, Math.round(Number(p.cancelled_amount) || 0)),
    0
  )
  const orderRefund = Math.max(0, Math.round(Number(order.refund_amount) || 0))
  const refundAmount = Math.min(grossAmount, Math.max(orderRefund, paymentCancelled))
  const netAmount = Math.max(0, grossAmount - refundAmount)
  return { grossAmount, refundAmount, netAmount }
}

/**
 * 고객 식별 키 생성 (회원/비회원 혼입 및 임의 통합 금지)
 * - 회원: `member:<user_id>`
 * - 비회원: `guest:<normalized_email>` (이메일 없으면 `anon_order:<order_id>`)
 */
export function resolveAnalyticsCustomerKeyPure(order: AnalyticsOrderRow): {
  key: string
  basis: 'member_id' | 'guest_email' | 'unidentified'
} {
  if (order.user_id) {
    return { key: `member:${order.user_id}`, basis: 'member_id' }
  }
  const email = String(order.customer_email || '').trim().toLowerCase()
  if (email) {
    return { key: `guest:${email}`, basis: 'guest_email' }
  }
  return { key: `anon_order:${order.id}`, basis: 'unidentified' }
}

function isInRange(iso: string | null | undefined, startMs: number, endMs: number): boolean {
  if (!iso) return false
  const ms = Date.parse(iso)
  return Number.isFinite(ms) && ms >= startMs && ms <= endMs
}

// ============================================================================
// 결과 출력 타입
// ============================================================================

export interface MarketingAnalyticsResult {
  range: AnalyticsDateRange
  safetySwitches: MarketingAnalyticsRawInput['safetySwitches']
  externalAnalytics: MarketingAnalyticsRawInput['externalAnalytics']
  sectionStatus: {
    overview: DataSectionStatus
    funnel: DataSectionStatus
    channels: DataSectionStatus
    contents: DataSectionStatus
    products: DataSectionStatus
    customers: DataSectionStatus
    newsletter: DataSectionStatus
    affiliate: DataSectionStatus
    lumora: DataSectionStatus
  }
  sectionErrors: MarketingAnalyticsRawInput['sectionErrors']
  paginationTruncatedDomains: string[]
  overview: {
    uniqueEventSessions: number | null
    uniqueEventSessionsDelta: number | null
    newCustomers: number
    newCustomersDelta: number | null
    productViewEvents: number | null
    ctaClickEvents: number | null
    addToCartEvents: number | null
    beginCheckoutEvents: number | null
    paidOrderCount: number
    paidOrderCountDelta: number | null
    grossSales: number
    grossSalesDelta: number | null
    refundAmount: number
    netSales: number
    netSalesDelta: number | null
    averageOrderValue: number | null
    purchaseConversionRate: number | null
    repeatBuyersInPeriod: number
    sessionMetricLabel: string
  }
  channels: Array<{
    channel: MarketingChannelKey
    label: string
    uniqueSessions: number
    eventCount: number
    crmCustomers: number
    attributedOrders: number
    attributedNetSales: number
    conversionRate: number | null
  }>
  funnels: {
    status: DataSectionStatus
    contentFunnel: {
      steps: Array<{
        key: 'content_view' | 'cta_click' | 'product_view' | 'purchase_complete'
        label: string
        eventCount: number
        uniqueSessions: number
        stepConversionRate: number | null
      }>
      overallConversionRate: number | null
    }
    productFunnel: {
      steps: Array<{
        key: 'product_view' | 'add_to_cart' | 'begin_checkout' | 'purchase_complete'
        label: string
        eventCount: number
        uniqueSessions: number
        stepConversionRate: number | null
      }>
      directCheckoutSessions: number
      directPurchaseSessions: number
      overallConversionRate: number | null
    }
  }
  contents: Array<{
    slug: string
    title: string
    category: string
    categoryName: string
    hasCta: boolean
    views: number
    uniqueSessions: number
    ctaClicks: number
    ctaCtr: number | null
    shareClicks: number
    kakaoShareClicks: number
    copyShareClicks: number
    nativeShareClicks: number
    attributedProductViews: number
    attributedOrders: number | null
    attributedNetSales: number | null
    attributionStatus: 'measured' | 'unmeasurable'
  }>
  products: {
    items: Array<{
      productKey: string
      productId: string | null
      slug: string | null
      name: string
      type: string
      isActive: boolean
      productViews: number | null
      addToCart: number | null
      beginCheckout: number | null
      quantitySold: number
      orderCount: number
      grossSales: number
      confirmedRefundAmount: number
      netSales: number
      hasUnallocatedMultiItemRefund: boolean
      conversionRate: number | null
    }>
    unallocatedMultiItemRefundTotal: number
  }
  customers: {
    newMembers: number
    newBuyers: number
    existingBuyersInPeriod: number
    repeatBuyersInPeriod: number
    memberOrdersInPeriod: number
    guestOrdersInPeriod: number
    averageOrderValue: number | null
    newsletterActiveSubscribers: number
    marketingAgreedCustomers: number
    identityNote: string
  }
  newsletter: {
    status: DataSectionStatus
    totalSubscribers: number
    activeSubscribers: number
    newSubscribersInPeriod: number
    unsubscribedInPeriod: number
    bouncedSubscribers: number
    complainedSubscribers: number
    marketingAgreedCustomers: number
    campaignsSentInPeriod: number
    sentCount: number
    deliveredCount: number
    failedCount: number
    bouncedCount: number
    complainedCount: number
    openedCount: number
    clickedCount: number
    openTrackingNote: string
  }
  affiliate: {
    status: DataSectionStatus
    enabled: boolean
    totalPartners: number
    activePartners: number
    clicksInPeriod: number
    attributedOrders: number
    attributedNetRevenue: number
    refundAdjustments: number
    pendingHoldCommission: number
    eligibleCommission: number
    approvedCommission: number
    paidCommission: number
    totalCommissionInPeriod: number
    topPartners: Array<{
      partnerId: string
      name: string
      referralCode: string
      status: string
      clicks: number
      orders: number
      netRevenue: number
      commission: number
    }>
  }
  lumora: {
    status: DataSectionStatus
    uniqueSessions: number
    eventCount: number
    attributedOrders: number
    attributedNetSales: number
    conversionRate: number | null
    byTestKey: Array<{
      testKey: string
      uniqueSessions: number
      productViews: number
      attributedOrders: number
      attributedNetSales: number
    }>
    byBlogPost: Array<{
      blogSlug: string
      campaign: string
      uniqueSessions: number
      productViews: number
      attributedOrders: number
      attributedNetSales: number
    }>
    byLeadMagnet: Array<{
      campaign: string
      blogSlug: string
      uniqueSessions: number
      productViews: number
      attributedOrders: number
      attributedNetSales: number
    }>
    byCampaign: Array<{
      campaign: string
      uniqueSessions: number
      attributedOrders: number
    }>
    topViewedProducts: Array<{
      productId: string
      views: number
    }>
    boundaryNote: string
  }
}

// ============================================================================
// 메인 통합 계산 순수 함수
// ============================================================================

export function computeMarketingAnalyticsPure(
  input: MarketingAnalyticsRawInput
): MarketingAnalyticsResult {
  const { range, safetySwitches, externalAnalytics } = input
  const errs = input.sectionErrors || {}
  const curStartMs = Date.parse(range.startIso)
  const curEndMs = Date.parse(range.endIso)
  const prevStartMs = Date.parse(range.previousStartIso)
  const prevEndMs = Date.parse(range.previousEndIso)

  // 1. 주문/결제 인덱싱 (실결제 검증 주문만 추출 — 테스트·레거시·미결제·실패 제외)
  const paymentsByOrderId = new Map<string, AnalyticsPaymentRow[]>()
  for (const p of input.payments) {
    const arr = paymentsByOrderId.get(p.order_id) || []
    arr.push(p)
    paymentsByOrderId.set(p.order_id, arr)
  }

  const itemsByOrderId = new Map<string, AnalyticsOrderItemRow[]>()
  for (const it of input.orderItems) {
    const arr = itemsByOrderId.get(it.order_id) || []
    arr.push(it)
    itemsByOrderId.set(it.order_id, arr)
  }

  const allLiveOrders = input.orders
    .filter((o) => isVerifiedLiveOrderPure(o, paymentsByOrderId.get(o.id) || []))
    .map((o) => {
      const money = resolveOrderMonetaryPure(o, paymentsByOrderId.get(o.id) || [])
      const customer = resolveAnalyticsCustomerKeyPure(o)
      const createdMs = Date.parse(o.created_at)
      return { order: o, money, customer, createdMs }
    })

  const liveOrderById = new Map(allLiveOrders.map((x) => [x.order.id, x]))

  // 고객별 최초 구매 시각 및 누적 구매 횟수 계산 (회원·비회원 분리 식별)
  const customerFirstOrderMs = new Map<string, number>()
  const customerTotalOrders = new Map<string, number>()
  for (const x of allLiveOrders) {
    const prevFirst = customerFirstOrderMs.get(x.customer.key)
    if (prevFirst === undefined || x.createdMs < prevFirst) {
      customerFirstOrderMs.set(x.customer.key, x.createdMs)
    }
    customerTotalOrders.set(x.customer.key, (customerTotalOrders.get(x.customer.key) || 0) + 1)
  }

  const curOrders = allLiveOrders.filter((x) => x.createdMs >= curStartMs && x.createdMs <= curEndMs)
  const prevOrders = allLiveOrders.filter((x) => x.createdMs >= prevStartMs && x.createdMs <= prevEndMs)

  const curGrossSales = curOrders.reduce((s, x) => s + x.money.grossAmount, 0)
  const curRefundAmount = curOrders.reduce((s, x) => s + x.money.refundAmount, 0)
  const curNetSales = curOrders.reduce((s, x) => s + x.money.netAmount, 0)
  const curOrderCount = curOrders.length

  const prevGrossSales = prevOrders.reduce((s, x) => s + x.money.grossAmount, 0)
  const prevNetSales = prevOrders.reduce((s, x) => s + x.money.netAmount, 0)
  const prevOrderCount = prevOrders.length

  // 기간 내 고객 분석
  const curBuyerKeys = new Set<string>()
  const curNewBuyerKeys = new Set<string>()
  const curExistingBuyerKeys = new Set<string>()
  const curRepeatBuyerKeys = new Set<string>()
  let memberOrdersInPeriod = 0
  let guestOrdersInPeriod = 0

  for (const x of curOrders) {
    if (x.customer.basis === 'member_id') memberOrdersInPeriod++
    else guestOrdersInPeriod++
    curBuyerKeys.add(x.customer.key)
    const firstMs = customerFirstOrderMs.get(x.customer.key)!
    if (firstMs >= curStartMs && firstMs <= curEndMs) {
      curNewBuyerKeys.add(x.customer.key)
    } else if (firstMs < curStartMs) {
      curExistingBuyerKeys.add(x.customer.key)
    }
    if ((customerTotalOrders.get(x.customer.key) || 0) >= 2) {
      curRepeatBuyerKeys.add(x.customer.key)
    }
  }

  const prevNewBuyerKeys = new Set<string>()
  for (const x of prevOrders) {
    const firstMs = customerFirstOrderMs.get(x.customer.key)!
    if (firstMs >= prevStartMs && firstMs <= prevEndMs) {
      prevNewBuyerKeys.add(x.customer.key)
    }
  }

  const newMembers = input.profiles.filter(
    (p) => p.role !== 'admin' && isInRange(p.created_at, curStartMs, curEndMs)
  ).length

  // 2. 퍼널 이벤트 기간 필터
  const curEvents = input.funnelEvents.filter((e) => isInRange(e.created_at, curStartMs, curEndMs))
  const prevEvents = input.funnelEvents.filter((e) => isInRange(e.created_at, prevStartMs, prevEndMs))

  const funnelHasData = curEvents.length > 0
  const funnelStatus: DataSectionStatus = errs.funnel
    ? 'error'
    : !safetySwitches.funnelCollectionEnabled && !funnelHasData
      ? 'collection_disabled'
      : funnelHasData
        ? 'ok'
        : 'zero'

  const curUniqueSessions = new Set(curEvents.map((e) => e.visitor_hash))
  const prevUniqueSessions = new Set(prevEvents.map((e) => e.visitor_hash))

  const countEvents = (type: AnalyticsFunnelEventRow['event_type']) =>
    curEvents.filter((e) => e.event_type === type).length

  // 서버 검증된 실결제 주문과 일치하는 purchase_complete 이벤트 세션 집합
  const verifiedPurchaseEvents = curEvents.filter(
    (e) => e.event_type === 'purchase_complete' && e.order_id && liveOrderById.has(e.order_id)
  )
  const verifiedPurchaseSessionSet = new Set(verifiedPurchaseEvents.map((e) => e.visitor_hash))

  // 3. 구매 전환 퍼널 (콘텐츠 퍼널 vs 상품 구매 퍼널 분리, 고유 세션 기준)
  const sessionsByType = {
    content_view: new Set<string>(),
    cta_click: new Set<string>(),
    product_view: new Set<string>(),
    add_to_cart: new Set<string>(),
    begin_checkout: new Set<string>(),
    purchase_complete: verifiedPurchaseSessionSet,
  }
  for (const e of curEvents) {
    if (e.event_type === 'content_view') sessionsByType.content_view.add(e.visitor_hash)
    else if (e.event_type === 'cta_click') sessionsByType.cta_click.add(e.visitor_hash)
    else if (e.event_type === 'product_view') sessionsByType.product_view.add(e.visitor_hash)
    else if (e.event_type === 'add_to_cart') sessionsByType.add_to_cart.add(e.visitor_hash)
    else if (e.event_type === 'begin_checkout') sessionsByType.begin_checkout.add(e.visitor_hash)
  }

  // 콘텐츠 퍼널 진행 세션 (교집합 기반 단계별 전환)
  const cfView = sessionsByType.content_view
  const cfCta = new Set([...sessionsByType.cta_click].filter((v) => cfView.has(v)))
  const cfProd = new Set([...sessionsByType.product_view].filter((v) => cfCta.has(v) || cfView.has(v)))
  const cfBuy = new Set([...sessionsByType.purchase_complete].filter((v) => cfView.has(v)))

  // 상품 구매 퍼널 진행 세션 (직접 결제 포함!)
  const pfProd = sessionsByType.product_view
  const pfCart = new Set([...sessionsByType.add_to_cart].filter((v) => pfProd.has(v) || true))
  const pfCheckout = sessionsByType.begin_checkout
  const pfBuy = sessionsByType.purchase_complete
  const directCheckoutSessions = [...pfCheckout].filter((v) => !sessionsByType.add_to_cart.has(v)).length
  const directPurchaseSessions = [...pfBuy].filter((v) => !sessionsByType.add_to_cart.has(v)).length

  // 4. 유입 경로 분석 (퍼널 이벤트 + CRM 유입 정보 통합, 미확인 분리)
  const channelAcc = new Map<
    MarketingChannelKey,
    {
      sessions: Set<string>
      events: number
      crmCustomers: Set<string>
      orderIds: Set<string>
    }
  >()
  for (const ch of MARKETING_CHANNEL_ORDER) {
    channelAcc.set(ch, {
      sessions: new Set(),
      events: 0,
      crmCustomers: new Set(),
      orderIds: new Set(),
    })
  }

  for (const e of curEvents) {
    const ch = classifyMarketingChannelPure({
      sourceChannel: e.source_channel,
      utmSource: e.utm_source,
      utmMedium: e.utm_medium,
      referrerHost: e.referrer_host,
      referralCode: e.referral_code,
    })
    const bucket = channelAcc.get(ch)!
    bucket.sessions.add(e.visitor_hash)
    bucket.events += 1
    if (e.event_type === 'purchase_complete' && e.order_id && liveOrderById.has(e.order_id)) {
      bucket.orderIds.add(e.order_id)
    }
  }

  for (const attr of input.crmAttributions) {
    if (
      !isInRange(attr.last_seen_at || attr.first_seen_at, curStartMs, curEndMs) &&
      !isInRange(attr.first_seen_at, curStartMs, curEndMs)
    ) {
      continue
    }
    const ch = classifyMarketingChannelPure({
      sourceChannel: attr.last_channel || attr.first_channel,
      utmSource: attr.utm_source,
      utmMedium: attr.utm_medium,
      referralCode: attr.referral_code,
    })
    channelAcc.get(ch)!.crmCustomers.add(attr.customer_key)
  }

  const channels = MARKETING_CHANNEL_ORDER.map((ch) => {
    const b = channelAcc.get(ch)!
    let attributedNetSales = 0
    for (const oid of b.orderIds) {
      const ord = liveOrderById.get(oid)
      if (ord) attributedNetSales += ord.money.netAmount
    }
    const sessions = b.sessions.size
    return {
      channel: ch,
      label: MARKETING_CHANNEL_LABELS[ch],
      uniqueSessions: sessions,
      eventCount: b.events,
      crmCustomers: b.crmCustomers.size,
      attributedOrders: b.orderIds.size,
      attributedNetSales,
      conversionRate: calculateSafeRatePercentPure(b.orderIds.size, sessions),
    }
  })

  // 5. 비록 콘텐츠 성과 분석
  const visitorProductViews = new Map<string, number>()
  const visitorPurchasedOrderIds = new Map<string, Set<string>>()
  for (const e of curEvents) {
    if (e.event_type === 'product_view') {
      visitorProductViews.set(e.visitor_hash, (visitorProductViews.get(e.visitor_hash) || 0) + 1)
    }
    if (e.event_type === 'purchase_complete' && e.order_id && liveOrderById.has(e.order_id)) {
      const set = visitorPurchasedOrderIds.get(e.visitor_hash) || new Set<string>()
      set.add(e.order_id)
      visitorPurchasedOrderIds.set(e.visitor_hash, set)
    }
  }

  const contents = input.birokPosts.map((post) => {
    const postEvents = curEvents.filter((e) => e.content_slug === post.slug)
    const viewEvents = postEvents.filter((e) => e.event_type === 'content_view')
    const viewSessions = new Set(viewEvents.map((e) => e.visitor_hash))
    const ctaClicks = postEvents.filter((e) => e.event_type === 'cta_click').length
    const shareEvents = postEvents.filter((e) => e.event_type === 'content_share')
    const kakaoShareClicks = shareEvents.filter((e) => e.share_method === 'kakao').length
    const copyShareClicks = shareEvents.filter((e) => e.share_method === 'copy').length
    const nativeShareClicks = shareEvents.filter((e) => e.share_method === 'native').length

    let attributedProductViews = 0
    const attrOrderIds = new Set<string>()
    for (const v of viewSessions) {
      if ((visitorProductViews.get(v) || 0) > 0) attributedProductViews++
      const oids = visitorPurchasedOrderIds.get(v)
      if (oids) {
        for (const oid of oids) attrOrderIds.add(oid)
      }
    }

    const canMeasureAttribution = safetySwitches.funnelCollectionEnabled || curEvents.length > 0
    let attributedNetSales: number | null = null
    let attributedOrders: number | null = null
    if (canMeasureAttribution) {
      attributedOrders = attrOrderIds.size
      attributedNetSales = 0
      for (const oid of attrOrderIds) {
        const ord = liveOrderById.get(oid)
        if (ord) attributedNetSales += ord.money.netAmount
      }
    }

    return {
      slug: post.slug,
      title: post.title,
      category: post.category,
      categoryName: post.categoryName,
      hasCta: post.hasCta,
      views: viewEvents.length,
      uniqueSessions: viewSessions.size,
      ctaClicks,
      ctaCtr: calculateSafeRatePercentPure(ctaClicks, viewSessions.size),
      shareClicks: shareEvents.length,
      kakaoShareClicks,
      copyShareClicks,
      nativeShareClicks,
      attributedProductViews,
      attributedOrders,
      attributedNetSales,
      attributionStatus: canMeasureAttribution ? ('measured' as const) : ('unmeasurable' as const),
    }
  })

  // 6. 상품별 성과 분석 (비활성 상품 과거 매출 보존, 다중 상품 주문 매출 중복 방지, 환불 임의 안분 금지)
  const productMap = new Map<
    string,
    {
      productKey: string
      productId: string | null
      slug: string | null
      name: string
      type: string
      isActive: boolean
      aliases: Set<string>
      viewSessions: Set<string>
      addToCartCount: number
      beginCheckoutCount: number
      quantitySold: number
      orderIds: Set<string>
      grossSales: number
      confirmedRefundAmount: number
      hasUnallocatedMultiItemRefund: boolean
    }
  >()

  const aliasToKey = new Map<string, string>()

  for (const prod of input.products) {
    const key = prod.slug || prod.product_id || prod.id
    const aliases = new Set<string>(
      [prod.id, prod.product_id, prod.slug].filter((x): x is string => Boolean(x && x.trim()))
    )
    productMap.set(key, {
      productKey: key,
      productId: prod.product_id || prod.id,
      slug: prod.slug || null,
      name: prod.name,
      type: prod.type || 'other',
      isActive: prod.is_active !== false,
      aliases,
      viewSessions: new Set(),
      addToCartCount: 0,
      beginCheckoutCount: 0,
      quantitySold: 0,
      orderIds: new Set(),
      grossSales: 0,
      confirmedRefundAmount: 0,
      hasUnallocatedMultiItemRefund: false,
    })
    for (const a of aliases) {
      aliasToKey.set(a, key)
    }
  }

  let unallocatedMultiItemRefundTotal = 0

  for (const x of curOrders) {
    const items = itemsByOrderId.get(x.order.id) || []
    if (items.length === 0) continue

    const isMultiItem = items.length > 1
    const isFullRefund = x.money.refundAmount >= x.money.grossAmount && x.money.grossAmount > 0
    const isPartialMultiRefund = isMultiItem && x.money.refundAmount > 0 && !isFullRefund
    if (isPartialMultiRefund) {
      unallocatedMultiItemRefundTotal += x.money.refundAmount
    }

    for (const item of items) {
      const lookup =
        (item.product_slug && aliasToKey.get(item.product_slug)) ||
        (item.product_id && aliasToKey.get(item.product_id)) ||
        item.product_slug ||
        item.product_id ||
        `legacy:${item.product_name}`

      let entry = productMap.get(lookup)
      if (!entry) {
        entry = {
          productKey: lookup,
          productId: item.product_id || null,
          slug: item.product_slug || null,
          name: item.product_name,
          type: item.product_type || 'other',
          isActive: false,
          aliases: new Set([lookup]),
          viewSessions: new Set(),
          addToCartCount: 0,
          beginCheckoutCount: 0,
          quantitySold: 0,
          orderIds: new Set(),
          grossSales: 0,
          confirmedRefundAmount: 0,
          hasUnallocatedMultiItemRefund: false,
        }
        productMap.set(lookup, entry)
      }

      const lineGross = Math.max(0, Math.round(Number(item.line_total) || 0))
      entry.quantitySold += Math.max(1, Math.round(Number(item.quantity) || 1))
      entry.orderIds.add(x.order.id)
      entry.grossSales += lineGross

      if (x.money.refundAmount > 0) {
        if (!isMultiItem) {
          // 단일 상품 주문은 환불 금액 귀속이 100% 명확함
          entry.confirmedRefundAmount += Math.min(lineGross, x.money.refundAmount)
        } else if (isFullRefund) {
          // 다중 상품 전액 환불도 각 항목 전액 환불이 명확함
          entry.confirmedRefundAmount += lineGross
        } else {
          // 다중 상품 부분 환불은 order_items에 항목별 환불 필드가 없으므로 임의 안분 금지
          entry.hasUnallocatedMultiItemRefund = true
        }
      }
    }
  }

  for (const e of curEvents) {
    if (!e.product_id) continue
    const key = aliasToKey.get(e.product_id)
    if (!key) continue
    const entry = productMap.get(key)
    if (!entry) continue
    if (e.event_type === 'product_view') entry.viewSessions.add(e.visitor_hash)
    else if (e.event_type === 'add_to_cart') entry.addToCartCount++
    else if (e.event_type === 'begin_checkout') entry.beginCheckoutCount++
  }

  const productItems = [...productMap.values()]
    .map((p) => {
      const views = funnelHasData || safetySwitches.funnelCollectionEnabled ? p.viewSessions.size : null
      const netSales = Math.max(0, p.grossSales - p.confirmedRefundAmount)
      return {
        productKey: p.productKey,
        productId: p.productId,
        slug: p.slug,
        name: p.name,
        type: p.type,
        isActive: p.isActive,
        productViews: views,
        addToCart: funnelHasData || safetySwitches.funnelCollectionEnabled ? p.addToCartCount : null,
        beginCheckout: funnelHasData || safetySwitches.funnelCollectionEnabled ? p.beginCheckoutCount : null,
        quantitySold: p.quantitySold,
        orderCount: p.orderIds.size,
        grossSales: p.grossSales,
        confirmedRefundAmount: p.confirmedRefundAmount,
        netSales,
        hasUnallocatedMultiItemRefund: p.hasUnallocatedMultiItemRefund,
        conversionRate: views !== null ? calculateSafeRatePercentPure(p.orderIds.size, views) : null,
      }
    })
    .sort((a, b) => b.netSales - a.netSales || b.quantitySold - a.quantitySold)

  // 7. 뉴스레터 성과 분석
  const marketingAgreedCustomers = input.crmConsents.filter((c) => c.status === 'agreed').length
  const totalSubscribers = input.newsletterSubscribers.length
  const activeSubscribers = input.newsletterSubscribers.filter((s) => s.status === 'active').length
  const newSubscribersInPeriod = input.newsletterSubscribers.filter((s) =>
    isInRange(s.subscribed_at || s.created_at, curStartMs, curEndMs)
  ).length
  const unsubscribedInPeriod = input.newsletterSubscribers.filter(
    (s) => s.status === 'unsubscribed' && isInRange(s.unsubscribed_at, curStartMs, curEndMs)
  ).length
  const bouncedSubscribers = input.newsletterSubscribers.filter((s) => s.status === 'bounced').length
  const complainedSubscribers = input.newsletterSubscribers.filter((s) => s.status === 'complained').length

  const sentCampaignsInPeriod = input.newsletterCampaigns.filter(
    (c) => c.status === 'sent' && isInRange(c.sent_at || c.created_at, curStartMs, curEndMs)
  )
  const nlSent = sentCampaignsInPeriod.reduce((s, c) => s + (Number(c.sent_count) || 0), 0)
  const nlDelivered = sentCampaignsInPeriod.reduce((s, c) => s + (Number(c.delivered_count) || 0), 0)
  const nlFailed = sentCampaignsInPeriod.reduce((s, c) => s + (Number(c.failed_count) || 0), 0)
  const nlBounced = sentCampaignsInPeriod.reduce((s, c) => s + (Number(c.bounced_count) || 0), 0)
  const nlComplained = sentCampaignsInPeriod.reduce((s, c) => s + (Number(c.complained_count) || 0), 0)
  const nlOpened = sentCampaignsInPeriod.reduce((s, c) => s + (Number(c.opened_count) || 0), 0)
  const nlClicked = sentCampaignsInPeriod.reduce((s, c) => s + (Number(c.clicked_count) || 0), 0)

  // 8. 추천인·파트너 성과 분석
  const partnerById = new Map(input.affiliatePartners.map((p) => [p.id, p]))
  const clicksInPeriod = input.affiliateClicks.filter((c) => isInRange(c.created_at, curStartMs, curEndMs))
  const validCommissions = input.affiliateCommissions.filter(
    (c) =>
      c.status !== 'tracked_unpaid' &&
      c.status !== 'cancelled' &&
      isInRange(c.created_at, curStartMs, curEndMs)
  )
  const adjustmentsInPeriod = input.affiliateAdjustments.filter((a) =>
    isInRange(a.created_at, curStartMs, curEndMs)
  )

  const affNetRevenue = validCommissions.reduce(
    (s, c) => s + Math.max(0, Number(c.net_commissionable_amount) || 0),
    0
  )
  const affRefundAdj =
    validCommissions.reduce((s, c) => s + Math.max(0, Number(c.refunded_eligible_amount) || 0), 0) +
    adjustmentsInPeriod.reduce((s, a) => s + Math.abs(Math.min(0, Number(a.amount) || 0)), 0)
  const affPendingHold = validCommissions
    .filter((c) => c.status === 'pending_hold')
    .reduce((s, c) => s + (Number(c.commission_amount) || 0), 0)
  const affEligible = validCommissions
    .filter((c) => c.status === 'eligible')
    .reduce((s, c) => s + (Number(c.commission_amount) || 0), 0)
  const affApproved = validCommissions
    .filter((c) => c.status === 'approved')
    .reduce((s, c) => s + (Number(c.commission_amount) || 0), 0)
  const affPaid = validCommissions
    .filter((c) => c.status === 'paid')
    .reduce((s, c) => s + (Number(c.commission_amount) || 0), 0)

  const partnerPerfMap = new Map<
    string,
    { clicks: number; orders: number; netRevenue: number; commission: number }
  >()
  for (const clk of clicksInPeriod) {
    const cur = partnerPerfMap.get(clk.partner_id) || { clicks: 0, orders: 0, netRevenue: 0, commission: 0 }
    cur.clicks += 1
    partnerPerfMap.set(clk.partner_id, cur)
  }
  for (const com of validCommissions) {
    const cur = partnerPerfMap.get(com.partner_id) || { clicks: 0, orders: 0, netRevenue: 0, commission: 0 }
    cur.orders += 1
    cur.netRevenue += Math.max(0, Number(com.net_commissionable_amount) || 0)
    cur.commission += Math.max(0, Number(com.commission_amount) || 0)
    partnerPerfMap.set(com.partner_id, cur)
  }
  const topPartners = [...partnerPerfMap.entries()]
    .map(([partnerId, stats]) => {
      const p = partnerById.get(partnerId)
      return {
        partnerId,
        name: p?.name || '등록 파트너',
        referralCode: p?.referral_code || '-',
        status: p?.status || 'active',
        ...stats,
      }
    })
    .sort((a, b) => b.netRevenue - a.netRevenue || b.clicks - a.clicks)
    .slice(0, 10)

  // 9. 루모라(www.lumoracode.kr) → 백도화 유입 전용 분석 (무료 테스트 / 블로그 / 무료 전자책 3유형 분리)
  const lumoraEvents = curEvents.filter(
    (e) =>
      classifyMarketingChannelPure({
        sourceChannel: e.source_channel,
        utmSource: e.utm_source,
        utmMedium: e.utm_medium,
        referrerHost: e.referrer_host,
        referralCode: e.referral_code,
      }) === 'lumora'
  )
  const lumoraSessions = new Set(lumoraEvents.map((e) => e.visitor_hash))
  const lumoraOrderIds = new Set<string>()
  const lumoraTestMap = new Map<
    string,
    { sessions: Set<string>; productViews: number; orderIds: Set<string> }
  >()
  const lumoraBlogMap = new Map<
    string,
    { blogSlug: string; campaign: string; sessions: Set<string>; productViews: number; orderIds: Set<string> }
  >()
  const lumoraLeadMagnetMap = new Map<
    string,
    { campaign: string; blogSlug: string; sessions: Set<string>; productViews: number; orderIds: Set<string> }
  >()
  const lumoraCampaignMap = new Map<string, { sessions: Set<string>; orderIds: Set<string> }>()
  const lumoraProductViewsMap = new Map<string, number>()

  for (const e of lumoraEvents) {
    const arrivalType = classifyLumoraArrivalTypePure({
      utmMedium: e.utm_medium,
      utmCampaign: e.utm_campaign,
    })
    const isVerifiedPurchase = Boolean(
      e.event_type === 'purchase_complete' && e.order_id && liveOrderById.has(e.order_id)
    )
    if (e.event_type === 'product_view' && e.product_id) {
      lumoraProductViewsMap.set(e.product_id, (lumoraProductViewsMap.get(e.product_id) || 0) + 1)
    }
    if (isVerifiedPurchase && e.order_id) {
      lumoraOrderIds.add(e.order_id)
    }

    if (arrivalType === 'free_test') {
      const candidateKey = String(e.lumora_test_key || e.utm_content || '').trim().toLowerCase()
      // 공식 12종 무료 테스트 허용 목록에 해당하는 경우에만 테스트별 성과에 포함
      if (LUMORA_OFFICIAL_TEST_KEYS.has(candidateKey)) {
        const tb = lumoraTestMap.get(candidateKey) || { sessions: new Set(), productViews: 0, orderIds: new Set() }
        tb.sessions.add(e.visitor_hash)
        if (e.event_type === 'product_view') tb.productViews++
        if (isVerifiedPurchase && e.order_id) tb.orderIds.add(e.order_id)
        lumoraTestMap.set(candidateKey, tb)
      }
    } else if (arrivalType === 'lead_magnet') {
      const camp = e.utm_campaign || 'lead_magnet_미지정'
      const blogSlug = e.utm_content || '미지정'
      const key = `${camp}::${blogSlug}`
      const lb = lumoraLeadMagnetMap.get(key) || {
        campaign: camp,
        blogSlug,
        sessions: new Set(),
        productViews: 0,
        orderIds: new Set(),
      }
      lb.sessions.add(e.visitor_hash)
      if (e.event_type === 'product_view') lb.productViews++
      if (isVerifiedPurchase && e.order_id) lb.orderIds.add(e.order_id)
      lumoraLeadMagnetMap.set(key, lb)
    } else if (arrivalType === 'blog') {
      const blogSlug = e.utm_content || '미지정'
      const camp = e.utm_campaign || '미지정'
      const key = `${blogSlug}::${camp}`
      const bb = lumoraBlogMap.get(key) || {
        blogSlug,
        campaign: camp,
        sessions: new Set(),
        productViews: 0,
        orderIds: new Set(),
      }
      bb.sessions.add(e.visitor_hash)
      if (e.event_type === 'product_view') bb.productViews++
      if (isVerifiedPurchase && e.order_id) bb.orderIds.add(e.order_id)
      lumoraBlogMap.set(key, bb)
    }

    const camp = e.utm_campaign || '미지정'
    const cb = lumoraCampaignMap.get(camp) || { sessions: new Set(), orderIds: new Set() }
    cb.sessions.add(e.visitor_hash)
    if (isVerifiedPurchase && e.order_id) {
      cb.orderIds.add(e.order_id)
    }
    lumoraCampaignMap.set(camp, cb)
  }

  let lumoraNetSales = 0
  for (const oid of lumoraOrderIds) {
    const ord = liveOrderById.get(oid)
    if (ord) lumoraNetSales += ord.money.netAmount
  }

  const sumOrderIdsNet = (orderIds: Set<string>) => {
    let net = 0
    for (const oid of orderIds) {
      const ord = liveOrderById.get(oid)
      if (ord) net += ord.money.netAmount
    }
    return net
  }

  const lumoraByTestKey = [...lumoraTestMap.entries()]
    .map(([testKey, b]) => ({
      testKey,
      uniqueSessions: b.sessions.size,
      productViews: b.productViews,
      attributedOrders: b.orderIds.size,
      attributedNetSales: sumOrderIdsNet(b.orderIds),
    }))
    .sort((a, b) => b.uniqueSessions - a.uniqueSessions)

  const lumoraByBlogPost = [...lumoraBlogMap.values()]
    .map((b) => ({
      blogSlug: b.blogSlug,
      campaign: b.campaign,
      uniqueSessions: b.sessions.size,
      productViews: b.productViews,
      attributedOrders: b.orderIds.size,
      attributedNetSales: sumOrderIdsNet(b.orderIds),
    }))
    .sort((a, b) => b.uniqueSessions - a.uniqueSessions)

  const lumoraByLeadMagnet = [...lumoraLeadMagnetMap.values()]
    .map((b) => ({
      campaign: b.campaign,
      blogSlug: b.blogSlug,
      uniqueSessions: b.sessions.size,
      productViews: b.productViews,
      attributedOrders: b.orderIds.size,
      attributedNetSales: sumOrderIdsNet(b.orderIds),
    }))
    .sort((a, b) => b.uniqueSessions - a.uniqueSessions)

  const lumoraByCampaign = [...lumoraCampaignMap.entries()]
    .map(([campaign, b]) => ({
      campaign,
      uniqueSessions: b.sessions.size,
      attributedOrders: b.orderIds.size,
    }))
    .sort((a, b) => b.uniqueSessions - a.uniqueSessions)

  const lumoraTopViewedProducts = [...lumoraProductViewsMap.entries()]
    .map(([productId, views]) => ({ productId, views }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 8)

  // 종합 현황 및 상태 요약
  const aov = curOrderCount > 0 ? Math.round(curNetSales / curOrderCount) : null
  const sessionConversion =
    funnelHasData && curUniqueSessions.size > 0
      ? calculateSafeRatePercentPure(verifiedPurchaseSessionSet.size, curUniqueSessions.size)
      : null

  return {
    range,
    safetySwitches,
    externalAnalytics,
    sectionStatus: {
      overview: errs.orders ? 'error' : curOrderCount > 0 || funnelHasData ? 'ok' : 'zero',
      funnel: funnelStatus,
      channels: errs.funnel && errs.crm ? 'error' : funnelStatus,
      contents: errs.funnel ? 'error' : funnelStatus,
      products: errs.orders ? 'error' : productItems.length > 0 ? 'ok' : 'no_data',
      customers: errs.orders && errs.profiles ? 'error' : 'ok',
      newsletter: errs.newsletter
        ? 'error'
        : totalSubscribers > 0 || sentCampaignsInPeriod.length > 0
          ? 'ok'
          : 'no_data',
      affiliate: errs.affiliate
        ? 'error'
        : !safetySwitches.affiliateEnabled && clicksInPeriod.length === 0 && validCommissions.length === 0
          ? 'collection_disabled'
          : 'ok',
      lumora: errs.funnel
        ? 'error'
        : !safetySwitches.funnelCollectionEnabled && lumoraEvents.length === 0
          ? 'collection_disabled'
          : lumoraEvents.length > 0
            ? 'ok'
            : 'no_data',
    },
    sectionErrors: errs,
    paginationTruncatedDomains: input.paginationTruncatedDomains || [],
    overview: {
      uniqueEventSessions: funnelHasData || safetySwitches.funnelCollectionEnabled ? curUniqueSessions.size : null,
      uniqueEventSessionsDelta:
        funnelHasData || safetySwitches.funnelCollectionEnabled
          ? calculateDeltaPercentPure(curUniqueSessions.size, prevUniqueSessions.size)
          : null,
      newCustomers: curNewBuyerKeys.size,
      newCustomersDelta: calculateDeltaPercentPure(curNewBuyerKeys.size, prevNewBuyerKeys.size),
      productViewEvents: funnelHasData || safetySwitches.funnelCollectionEnabled ? countEvents('product_view') : null,
      ctaClickEvents: funnelHasData || safetySwitches.funnelCollectionEnabled ? countEvents('cta_click') : null,
      addToCartEvents: funnelHasData || safetySwitches.funnelCollectionEnabled ? countEvents('add_to_cart') : null,
      beginCheckoutEvents: funnelHasData || safetySwitches.funnelCollectionEnabled ? countEvents('begin_checkout') : null,
      paidOrderCount: curOrderCount,
      paidOrderCountDelta: calculateDeltaPercentPure(curOrderCount, prevOrderCount),
      grossSales: curGrossSales,
      grossSalesDelta: calculateDeltaPercentPure(curGrossSales, prevGrossSales),
      refundAmount: curRefundAmount,
      netSales: curNetSales,
      netSalesDelta: calculateDeltaPercentPure(curNetSales, prevNetSales),
      averageOrderValue: aov,
      purchaseConversionRate: sessionConversion,
      repeatBuyersInPeriod: curRepeatBuyerKeys.size,
      sessionMetricLabel: '퍼널 측정 고유 방문자(익명 해시 기준 · 사이트 전체 방문자 수와 별도)',
    },
    channels,
    funnels: {
      status: funnelStatus,
      contentFunnel: {
        steps: [
          {
            key: 'content_view',
            label: '비록 조회',
            eventCount: countEvents('content_view'),
            uniqueSessions: cfView.size,
            stepConversionRate: null,
          },
          {
            key: 'cta_click',
            label: 'CTA 클릭',
            eventCount: countEvents('cta_click'),
            uniqueSessions: cfCta.size,
            stepConversionRate: calculateSafeRatePercentPure(cfCta.size, cfView.size),
          },
          {
            key: 'product_view',
            label: '상품 상세 유입',
            eventCount: countEvents('product_view'),
            uniqueSessions: cfProd.size,
            stepConversionRate: calculateSafeRatePercentPure(cfProd.size, cfView.size),
          },
          {
            key: 'purchase_complete',
            label: '검증 구매 완료',
            eventCount: verifiedPurchaseEvents.length,
            uniqueSessions: cfBuy.size,
            stepConversionRate: calculateSafeRatePercentPure(cfBuy.size, cfProd.size),
          },
        ],
        overallConversionRate: calculateSafeRatePercentPure(cfBuy.size, cfView.size),
      },
      productFunnel: {
        steps: [
          {
            key: 'product_view',
            label: '상품 조회',
            eventCount: countEvents('product_view'),
            uniqueSessions: pfProd.size,
            stepConversionRate: null,
          },
          {
            key: 'add_to_cart',
            label: '장바구니 추가',
            eventCount: countEvents('add_to_cart'),
            uniqueSessions: pfCart.size,
            stepConversionRate: calculateSafeRatePercentPure(pfCart.size, pfProd.size),
          },
          {
            key: 'begin_checkout',
            label: '결제 시작',
            eventCount: countEvents('begin_checkout'),
            uniqueSessions: pfCheckout.size,
            stepConversionRate: calculateSafeRatePercentPure(pfCheckout.size, pfProd.size),
          },
          {
            key: 'purchase_complete',
            label: '검증 구매 완료',
            eventCount: verifiedPurchaseEvents.length,
            uniqueSessions: pfBuy.size,
            stepConversionRate: calculateSafeRatePercentPure(pfBuy.size, pfCheckout.size),
          },
        ],
        directCheckoutSessions,
        directPurchaseSessions,
        overallConversionRate: calculateSafeRatePercentPure(pfBuy.size, pfProd.size),
      },
    },
    contents,
    products: {
      items: productItems,
      unallocatedMultiItemRefundTotal,
    },
    customers: {
      newMembers,
      newBuyers: curNewBuyerKeys.size,
      existingBuyersInPeriod: curExistingBuyerKeys.size,
      repeatBuyersInPeriod: curRepeatBuyerKeys.size,
      memberOrdersInPeriod,
      guestOrdersInPeriod,
      averageOrderValue: aov,
      newsletterActiveSubscribers: activeSubscribers,
      marketingAgreedCustomers,
      identityNote:
        '회원은 user_id, 비회원은 주문 이메일 기준으로 분리 식별하며 확실히 검증되지 않은 회원·비회원 주문은 임의로 통합하지 않습니다.',
    },
    newsletter: {
      status: errs.newsletter
        ? 'error'
        : totalSubscribers > 0 || sentCampaignsInPeriod.length > 0
          ? 'ok'
          : 'no_data',
      totalSubscribers,
      activeSubscribers,
      newSubscribersInPeriod,
      unsubscribedInPeriod,
      bouncedSubscribers,
      complainedSubscribers,
      marketingAgreedCustomers,
      campaignsSentInPeriod: sentCampaignsInPeriod.length,
      sentCount: nlSent,
      deliveredCount: nlDelivered,
      failedCount: nlFailed,
      bouncedCount: nlBounced,
      complainedCount: nlComplained,
      openedCount: nlOpened,
      clickedCount: nlClicked,
      openTrackingNote:
        '수신 서버 전달 성공(delivered)과 실제 열람(opened)은 별도 지표입니다. 열람·클릭은 Resend 웹훅에 실제 기록된 건수만 표시합니다.',
    },
    affiliate: {
      status: errs.affiliate
        ? 'error'
        : !safetySwitches.affiliateEnabled && clicksInPeriod.length === 0 && validCommissions.length === 0
          ? 'collection_disabled'
          : 'ok',
      enabled: safetySwitches.affiliateEnabled,
      totalPartners: input.affiliatePartners.length,
      activePartners: input.affiliatePartners.filter((p) => p.status === 'active').length,
      clicksInPeriod: clicksInPeriod.length,
      attributedOrders: validCommissions.length,
      attributedNetRevenue: affNetRevenue,
      refundAdjustments: affRefundAdj,
      pendingHoldCommission: affPendingHold,
      eligibleCommission: affEligible,
      approvedCommission: affApproved,
      paidCommission: affPaid,
      totalCommissionInPeriod: affPendingHold + affEligible + affApproved + affPaid,
      topPartners,
    },
    lumora: {
      status: errs.funnel
        ? 'error'
        : !safetySwitches.funnelCollectionEnabled && lumoraEvents.length === 0
          ? 'collection_disabled'
          : lumoraEvents.length > 0
            ? 'ok'
            : 'no_data',
      uniqueSessions: lumoraSessions.size,
      eventCount: lumoraEvents.length,
      attributedOrders: lumoraOrderIds.size,
      attributedNetSales: lumoraNetSales,
      conversionRate: calculateSafeRatePercentPure(lumoraOrderIds.size, lumoraSessions.size),
      byTestKey: lumoraByTestKey,
      byBlogPost: lumoraByBlogPost,
      byLeadMagnet: lumoraByLeadMagnet,
      byCampaign: lumoraByCampaign,
      topViewedProducts: lumoraTopViewedProducts,
      boundaryNote:
        '루모라 내부 무료 테스트 완료 수나 CTA 노출 수는 백도화 데이터만으로 추정하지 않으며, 실제 백도화 도착 유입(utm_source=lumora 또는 lumoracode.kr 리퍼러)만 집계합니다.',
    },
  }
}
