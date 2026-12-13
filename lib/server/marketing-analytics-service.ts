import { createSupabaseAdminClient } from './supabase-admin'
import { isMarketingFunnelEnabled } from './marketing-funnel-service'
import { getBicheopPosts } from '../bicheop'
import {
  computeMarketingAnalyticsPure,
  resolveAnalyticsDateRangePure,
  type AnalyticsAffiliateAdjustmentRow,
  type AnalyticsAffiliateClickRow,
  type AnalyticsAffiliateCommissionRow,
  type AnalyticsAffiliatePartnerRow,
  type AnalyticsBirokPostMeta,
  type AnalyticsCrmAttributionRow,
  type AnalyticsCrmConsentRow,
  type AnalyticsFunnelEventRow,
  type AnalyticsNewsletterCampaignRow,
  type AnalyticsNewsletterSubscriberRow,
  type AnalyticsOrderItemRow,
  type AnalyticsOrderRow,
  type AnalyticsPaymentRow,
  type AnalyticsPeriodPreset,
  type AnalyticsProductRow,
  type AnalyticsProfileRow,
  type MarketingAnalyticsRawInput,
  type MarketingAnalyticsResult,
} from '../marketing-analytics'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/marketing-analytics-service must only be used on the server')
}

const BRAND = 'baekdohwa'
const DEFAULT_PAGE_SIZE = 1000

/**
 * Supabase PostgREST 기본 1,000행 상한을 넘어서는 테이블도 누락·중복 없이 조회하는 페이지네이션 헬퍼.
 * - id 기준 중복 제거를 수행하며, 안전 상한(maxPages) 도달 시 truncated=true를 반환해
 *   관리자 화면에서 불완전한 데이터를 완전한 집계처럼 표시하지 않도록 보호한다.
 */
export async function fetchPaginatedRowsPure<T extends { id?: string }>(params: {
  fetchPage: (from: number, to: number) => Promise<{ data: T[] | null; error: { message: string } | null }>
  pageSize?: number
  maxPages?: number
}): Promise<{ rows: T[]; truncated: boolean; error: string | null }> {
  const pageSize = params.pageSize ?? DEFAULT_PAGE_SIZE
  const maxPages = params.maxPages ?? 10
  const rows: T[] = []
  const seenIds = new Set<string>()
  let truncated = false

  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize
    const to = from + pageSize - 1
    const { data, error } = await params.fetchPage(from, to)
    if (error) {
      return { rows, truncated: true, error: error.message }
    }
    const batch = data || []
    for (const item of batch) {
      if (item.id) {
        if (seenIds.has(item.id)) continue
        seenIds.add(item.id)
      }
      rows.push(item)
    }
    if (batch.length < pageSize) {
      return { rows, truncated: false, error: null }
    }
    if (page === maxPages - 1) {
      truncated = true
    }
  }

  return { rows, truncated, error: null }
}

function maskGaMeasurementId(raw: string | undefined): string | null {
  const trimmed = (raw || '').trim()
  if (!trimmed) return null
  if (trimmed.length <= 4) return 'G-****'
  return `${trimmed.slice(0, 4)}***${trimmed.slice(-2)}`
}

export async function loadAdminMarketingAnalytics(params: {
  preset?: AnalyticsPeriodPreset | string | null
  startDate?: string | null
  endDate?: string | null
}): Promise<MarketingAnalyticsResult> {
  const range = resolveAnalyticsDateRangePure({
    preset: params.preset,
    startDate: params.startDate,
    endDate: params.endDate,
  })

  const admin = createSupabaseAdminClient()
  const sectionErrors: MarketingAnalyticsRawInput['sectionErrors'] = {}
  const truncatedDomains = new Set<string>()

  let orders: AnalyticsOrderRow[] = []
  let orderItems: AnalyticsOrderItemRow[] = []
  let payments: AnalyticsPaymentRow[] = []
  let products: AnalyticsProductRow[] = []
  let profiles: AnalyticsProfileRow[] = []
  let funnelEvents: AnalyticsFunnelEventRow[] = []
  let crmAttributions: AnalyticsCrmAttributionRow[] = []
  let crmConsents: AnalyticsCrmConsentRow[] = []
  let newsletterSubscribers: AnalyticsNewsletterSubscriberRow[] = []
  let newsletterCampaigns: AnalyticsNewsletterCampaignRow[] = []
  let affiliatePartners: AnalyticsAffiliatePartnerRow[] = []
  let affiliateClicks: AnalyticsAffiliateClickRow[] = []
  let affiliateCommissions: AnalyticsAffiliateCommissionRow[] = []
  let affiliateAdjustments: AnalyticsAffiliateAdjustmentRow[] = []
  let affiliateEnabled = false

  // 도메인별 병렬 조회 + 페이지네이션(.range) + 독립 try/catch 격리
  await Promise.all([
    // 1) 주문·주문상세·결제·상품
    (async () => {
      try {
        const [ordersRes, itemsRes, paymentsRes, productsRes] = await Promise.all([
          fetchPaginatedRowsPure<AnalyticsOrderRow>({
            maxPages: 10,
            fetchPage: async (from, to) => {
              const r = await admin
                .from('orders')
                .select(
                  'id, user_id, buyer_type, customer_email, payment_status, order_status, refund_status, refund_amount, total_amount, amount, is_test, is_legacy, deposit_confirmed_at, created_at'
                )
                .order('created_at', { ascending: false })
                .order('id', { ascending: false })
                .range(from, to)
              return { data: (r.data || null) as AnalyticsOrderRow[] | null, error: r.error }
            },
          }),
          fetchPaginatedRowsPure<AnalyticsOrderItemRow>({
            maxPages: 12,
            fetchPage: async (from, to) => {
              const r = await admin
                .from('order_items')
                .select('id, order_id, product_id, product_slug, product_name, product_type, quantity, line_total')
                .order('id', { ascending: false })
                .range(from, to)
              return { data: (r.data || null) as AnalyticsOrderItemRow[] | null, error: r.error }
            },
          }),
          fetchPaginatedRowsPure<AnalyticsPaymentRow>({
            maxPages: 10,
            fetchPage: async (from, to) => {
              const r = await admin
                .from('payments')
                .select('id, order_id, status, amount, cancelled_amount, verified_at, is_test, created_at')
                .order('created_at', { ascending: false })
                .order('id', { ascending: false })
                .range(from, to)
              return { data: (r.data || null) as AnalyticsPaymentRow[] | null, error: r.error }
            },
          }),
          admin.from('products').select('id, slug, product_id, name, type, is_active').limit(500),
        ])

        const firstErr = ordersRes.error || itemsRes.error || paymentsRes.error || productsRes.error?.message
        if (firstErr) {
          sectionErrors.orders = '주문·상품 데이터를 불러오지 못했습니다.'
          console.error('[marketing-analytics] orders query error:', firstErr)
          return
        }
        if (ordersRes.truncated || itemsRes.truncated || paymentsRes.truncated) {
          truncatedDomains.add('주문·매출 원장')
        }
        orders = ordersRes.rows
        orderItems = itemsRes.rows
        payments = paymentsRes.rows
        products = (productsRes.data || []) as AnalyticsProductRow[]
      } catch (err) {
        sectionErrors.orders = '주문·상품 데이터 조회 중 오류가 발생했습니다.'
        console.error('[marketing-analytics] orders exception:', err instanceof Error ? err.message : 'unknown')
      }
    })(),

    // 2) 회원 가입 수 (profiles)
    (async () => {
      try {
        const res = await fetchPaginatedRowsPure<AnalyticsProfileRow>({
          maxPages: 5,
          fetchPage: async (from, to) => {
            const r = await admin
              .from('profiles')
              .select('id, role, created_at')
              .gte('created_at', range.previousStartIso)
              .lte('created_at', range.endIso)
              .order('created_at', { ascending: false })
              .order('id', { ascending: false })
              .range(from, to)
            return { data: (r.data || null) as AnalyticsProfileRow[] | null, error: r.error }
          },
        })
        if (res.error) {
          sectionErrors.profiles = '회원 데이터를 불러오지 못했습니다.'
          console.error('[marketing-analytics] profiles error:', res.error)
          return
        }
        if (res.truncated) truncatedDomains.add('회원 가입 데이터')
        profiles = res.rows
      } catch (err) {
        sectionErrors.profiles = '회원 데이터 조회 중 오류가 발생했습니다.'
        console.error('[marketing-analytics] profiles exception:', err instanceof Error ? err.message : 'unknown')
      }
    })(),

    // 3) 마케팅 퍼널 이벤트 (marketing_funnel_events — 페이지네이션 적용)
    (async () => {
      try {
        const res = await fetchPaginatedRowsPure<AnalyticsFunnelEventRow>({
          maxPages: 15,
          fetchPage: async (from, to) => {
            const r = await admin
              .from('marketing_funnel_events')
              .select(
                'id, event_type, visitor_hash, user_id, buyer_type, path, content_slug, product_id, cta_id, cta_type, share_method, source_channel, utm_source, utm_medium, utm_campaign, utm_content, lumora_test_key, referral_code, referrer_host, order_id, amount, created_at'
              )
              .eq('brand', BRAND)
              .gte('created_at', range.previousStartIso)
              .lte('created_at', range.endIso)
              .order('created_at', { ascending: false })
              .order('id', { ascending: false })
              .range(from, to)
            return { data: (r.data || null) as AnalyticsFunnelEventRow[] | null, error: r.error }
          },
        })
        if (res.error) {
          sectionErrors.funnel = '퍼널 이벤트 데이터를 불러오지 못했습니다.'
          console.error('[marketing-analytics] funnel error:', res.error)
          return
        }
        if (res.truncated) truncatedDomains.add('마케팅 퍼널 이벤트')
        funnelEvents = res.rows
      } catch (err) {
        sectionErrors.funnel = '퍼널 이벤트 조회 중 오류가 발생했습니다.'
        console.error('[marketing-analytics] funnel exception:', err instanceof Error ? err.message : 'unknown')
      }
    })(),

    // 4) CRM 유입 경로 & 마케팅 수신 동의
    (async () => {
      try {
        const [attrRes, consentRes] = await Promise.all([
          fetchPaginatedRowsPure<AnalyticsCrmAttributionRow & { id?: string }>({
            maxPages: 5,
            fetchPage: async (from, to) => {
              const r = await admin
                .from('crm_attributions')
                .select(
                  'id, customer_key, first_channel, last_channel, utm_source, utm_medium, utm_campaign, referral_code, first_seen_at, last_seen_at'
                )
                .eq('brand', BRAND)
                .order('last_seen_at', { ascending: false })
                .order('id', { ascending: false })
                .range(from, to)
              return { data: (r.data || null) as (AnalyticsCrmAttributionRow & { id?: string })[] | null, error: r.error }
            },
          }),
          fetchPaginatedRowsPure<AnalyticsCrmConsentRow & { id?: string }>({
            maxPages: 5,
            fetchPage: async (from, to) => {
              const r = await admin
                .from('crm_marketing_consents')
                .select('id, customer_key, status, updated_at')
                .eq('brand', BRAND)
                .eq('channel', 'email')
                .order('updated_at', { ascending: false })
                .order('id', { ascending: false })
                .range(from, to)
              return { data: (r.data || null) as (AnalyticsCrmConsentRow & { id?: string })[] | null, error: r.error }
            },
          }),
        ])
        if (attrRes.error || consentRes.error) {
          sectionErrors.crm = 'CRM 유입·동의 데이터를 불러오지 못했습니다.'
          console.error('[marketing-analytics] crm error:', attrRes.error || consentRes.error)
          return
        }
        if (attrRes.truncated || consentRes.truncated) truncatedDomains.add('CRM 유입·동의 데이터')
        crmAttributions = attrRes.rows
        crmConsents = consentRes.rows
      } catch (err) {
        sectionErrors.crm = 'CRM 데이터 조회 중 오류가 발생했습니다.'
        console.error('[marketing-analytics] crm exception:', err instanceof Error ? err.message : 'unknown')
      }
    })(),

    // 5) 뉴스레터 구독자 및 캠페인 발송 성과
    (async () => {
      try {
        const [subRes, campRes] = await Promise.all([
          fetchPaginatedRowsPure<AnalyticsNewsletterSubscriberRow>({
            maxPages: 10,
            fetchPage: async (from, to) => {
              const r = await admin
                .from('newsletter_subscribers')
                .select('id, status, subscribed_at, unsubscribed_at, created_at')
                .eq('brand', BRAND)
                .order('created_at', { ascending: false })
                .order('id', { ascending: false })
                .range(from, to)
              return { data: (r.data || null) as AnalyticsNewsletterSubscriberRow[] | null, error: r.error }
            },
          }),
          admin
            .from('newsletter_campaigns')
            .select(
              'id, status, sent_at, sent_count, delivered_count, failed_count, bounced_count, complained_count, opened_count, clicked_count, unsubscribed_count, created_at'
            )
            .eq('brand', BRAND)
            .order('created_at', { ascending: false })
            .limit(1000),
        ])
        if (subRes.error || campRes.error) {
          sectionErrors.newsletter = '뉴스레터 데이터를 불러오지 못했습니다.'
          console.error('[marketing-analytics] newsletter error:', subRes.error || campRes.error?.message)
          return
        }
        if (subRes.truncated) truncatedDomains.add('뉴스레터 구독자')
        newsletterSubscribers = subRes.rows
        newsletterCampaigns = (campRes.data || []) as AnalyticsNewsletterCampaignRow[]
      } catch (err) {
        sectionErrors.newsletter = '뉴스레터 데이터 조회 중 오류가 발생했습니다.'
        console.error('[marketing-analytics] newsletter exception:', err instanceof Error ? err.message : 'unknown')
      }
    })(),

    // 6) 추천인·파트너 성과 요약
    (async () => {
      try {
        const [settingsRes, partnersRes, clicksRes, commRes, adjRes] = await Promise.all([
          admin
            .from('affiliate_settings')
            .select('enabled')
            .eq('brand', BRAND)
            .maybeSingle(),
          admin
            .from('affiliate_partners')
            .select('id, name, referral_code, status')
            .eq('brand', BRAND)
            .limit(1000),
          fetchPaginatedRowsPure<AnalyticsAffiliateClickRow>({
            maxPages: 10,
            fetchPage: async (from, to) => {
              const r = await admin
                .from('affiliate_clicks')
                .select('id, partner_id, created_at')
                .eq('brand', BRAND)
                .gte('created_at', range.startIso)
                .lte('created_at', range.endIso)
                .order('created_at', { ascending: false })
                .order('id', { ascending: false })
                .range(from, to)
              return { data: (r.data || null) as AnalyticsAffiliateClickRow[] | null, error: r.error }
            },
          }),
          fetchPaginatedRowsPure<AnalyticsAffiliateCommissionRow>({
            maxPages: 5,
            fetchPage: async (from, to) => {
              const r = await admin
                .from('affiliate_order_commissions')
                .select(
                  'id, order_id, partner_id, status, eligible_product_amount, refunded_eligible_amount, net_commissionable_amount, commission_amount, created_at'
                )
                .eq('brand', BRAND)
                .gte('created_at', range.startIso)
                .lte('created_at', range.endIso)
                .order('created_at', { ascending: false })
                .order('id', { ascending: false })
                .range(from, to)
              return { data: (r.data || null) as AnalyticsAffiliateCommissionRow[] | null, error: r.error }
            },
          }),
          admin
            .from('affiliate_commission_adjustments')
            .select('id, partner_id, amount, created_at')
            .eq('brand', BRAND)
            .gte('created_at', range.startIso)
            .lte('created_at', range.endIso)
            .limit(1000),
        ])

        const firstErr =
          settingsRes.error?.message ||
          partnersRes.error?.message ||
          clicksRes.error ||
          commRes.error ||
          adjRes.error?.message
        if (firstErr) {
          sectionErrors.affiliate = '추천인·파트너 데이터를 불러오지 못했습니다.'
          console.error('[marketing-analytics] affiliate error:', firstErr)
          return
        }
        if (clicksRes.truncated || commRes.truncated) truncatedDomains.add('추천인·파트너 이력')
        affiliateEnabled = Boolean(settingsRes.data?.enabled)
        affiliatePartners = (partnersRes.data || []) as AnalyticsAffiliatePartnerRow[]
        affiliateClicks = clicksRes.rows
        affiliateCommissions = commRes.rows
        affiliateAdjustments = (adjRes.data || []) as AnalyticsAffiliateAdjustmentRow[]
      } catch (err) {
        sectionErrors.affiliate = '추천인·파트너 조회 중 오류가 발생했습니다.'
        console.error('[marketing-analytics] affiliate exception:', err instanceof Error ? err.message : 'unknown')
      }
    })(),
  ])

  // 7) 비록 공개 게시글 메타데이터 (Markdown 단일 소스 재사용)
  const birokPosts: AnalyticsBirokPostMeta[] = getBicheopPosts().map((p) => ({
    slug: p.slug,
    title: p.title,
    category: p.category,
    categoryName: p.categoryName,
    hasCta: Boolean(p.cta && p.cta.enabled !== false && p.cta.type && p.cta.type !== 'none'),
    ctaType: p.cta?.type || null,
  }))

  const newsletterLiveSendEnabled =
    String(process.env.NEWSLETTER_LIVE_SEND_ENABLED || '').trim().toLowerCase() === 'true'

  const gaId = process.env.NEXT_PUBLIC_GA_ID || 'G-BW9DP0D6LR'

  return computeMarketingAnalyticsPure({
    range,
    safetySwitches: {
      funnelCollectionEnabled: isMarketingFunnelEnabled(),
      affiliateEnabled,
      newsletterLiveSendEnabled,
    },
    externalAnalytics: {
      ga4Configured: Boolean(gaId),
      ga4MeasurementIdMasked: maskGaMeasurementId(gaId),
      ga4ServerApiConnected: false,
    },
    orders,
    orderItems,
    payments,
    products,
    profiles,
    funnelEvents,
    crmAttributions,
    crmConsents,
    newsletterSubscribers,
    newsletterCampaigns,
    affiliatePartners,
    affiliateClicks,
    affiliateCommissions,
    affiliateAdjustments,
    birokPosts,
    sectionErrors,
    paginationTruncatedDomains: [...truncatedDomains],
  })
}
