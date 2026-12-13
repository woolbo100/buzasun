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

  // 도메인별 병렬 조회 + 독립 try/catch 격리 (한 영역 조회 실패 시 다른 영역 및 사이트 보호)
  await Promise.all([
    // 1) 주문·주문상세·결제·상품 (기존 운영 테이블 재사용)
    (async () => {
      try {
        const [ordersRes, itemsRes, paymentsRes, productsRes] = await Promise.all([
          admin
            .from('orders')
            .select(
              'id, user_id, buyer_type, customer_email, payment_status, order_status, refund_status, refund_amount, total_amount, amount, is_test, is_legacy, deposit_confirmed_at, created_at'
            )
            .order('created_at', { ascending: false })
            .limit(5000),
          admin
            .from('order_items')
            .select('id, order_id, product_id, product_slug, product_name, product_type, quantity, line_total')
            .limit(10000),
          admin
            .from('payments')
            .select('id, order_id, status, amount, cancelled_amount, verified_at, is_test, created_at')
            .limit(5000),
          admin.from('products').select('id, slug, product_id, name, type, is_active').limit(500),
        ])

        const firstErr = ordersRes.error || itemsRes.error || paymentsRes.error || productsRes.error
        if (firstErr) {
          sectionErrors.orders = '주문·상품 데이터를 불러오지 못했습니다.'
          console.error('[marketing-analytics] orders query error:', firstErr.message)
          return
        }
        orders = (ordersRes.data || []) as AnalyticsOrderRow[]
        orderItems = (itemsRes.data || []) as AnalyticsOrderItemRow[]
        payments = (paymentsRes.data || []) as AnalyticsPaymentRow[]
        products = (productsRes.data || []) as AnalyticsProductRow[]
      } catch (err) {
        sectionErrors.orders = '주문·상품 데이터 조회 중 오류가 발생했습니다.'
        console.error('[marketing-analytics] orders exception:', err instanceof Error ? err.message : 'unknown')
      }
    })(),

    // 2) 회원 가입 수 (profiles)
    (async () => {
      try {
        const { data, error } = await admin
          .from('profiles')
          .select('id, role, created_at')
          .gte('created_at', range.previousStartIso)
          .lte('created_at', range.endIso)
          .limit(5000)
        if (error) {
          sectionErrors.profiles = '회원 데이터를 불러오지 못했습니다.'
          console.error('[marketing-analytics] profiles error:', error.message)
          return
        }
        profiles = (data || []) as AnalyticsProfileRow[]
      } catch (err) {
        sectionErrors.profiles = '회원 데이터 조회 중 오류가 발생했습니다.'
        console.error('[marketing-analytics] profiles exception:', err instanceof Error ? err.message : 'unknown')
      }
    })(),

    // 3) 마케팅 퍼널 이벤트 (marketing_funnel_events — 이전 비교기간~현재기간 인덱스 조회)
    (async () => {
      try {
        const { data, error } = await admin
          .from('marketing_funnel_events')
          .select(
            'id, event_type, visitor_hash, user_id, buyer_type, path, content_slug, product_id, cta_id, cta_type, share_method, source_channel, utm_source, utm_medium, utm_campaign, utm_content, lumora_test_key, referral_code, referrer_host, order_id, amount, created_at'
          )
          .eq('brand', BRAND)
          .gte('created_at', range.previousStartIso)
          .lte('created_at', range.endIso)
          .order('created_at', { ascending: false })
          .limit(15000)
        if (error) {
          sectionErrors.funnel = '퍼널 이벤트 데이터를 불러오지 못했습니다.'
          console.error('[marketing-analytics] funnel error:', error.message)
          return
        }
        funnelEvents = (data || []) as AnalyticsFunnelEventRow[]
      } catch (err) {
        sectionErrors.funnel = '퍼널 이벤트 조회 중 오류가 발생했습니다.'
        console.error('[marketing-analytics] funnel exception:', err instanceof Error ? err.message : 'unknown')
      }
    })(),

    // 4) CRM 유입 경로 & 마케팅 수신 동의
    (async () => {
      try {
        const [attrRes, consentRes] = await Promise.all([
          admin
            .from('crm_attributions')
            .select(
              'customer_key, first_channel, last_channel, utm_source, utm_medium, utm_campaign, referral_code, first_seen_at, last_seen_at'
            )
            .eq('brand', BRAND)
            .limit(5000),
          admin
            .from('crm_marketing_consents')
            .select('customer_key, status, updated_at')
            .eq('brand', BRAND)
            .eq('channel', 'email')
            .limit(5000),
        ])
        if (attrRes.error || consentRes.error) {
          sectionErrors.crm = 'CRM 유입·동의 데이터를 불러오지 못했습니다.'
          console.error('[marketing-analytics] crm error:', (attrRes.error || consentRes.error)?.message)
          return
        }
        crmAttributions = (attrRes.data || []) as AnalyticsCrmAttributionRow[]
        crmConsents = (consentRes.data || []) as AnalyticsCrmConsentRow[]
      } catch (err) {
        sectionErrors.crm = 'CRM 데이터 조회 중 오류가 발생했습니다.'
        console.error('[marketing-analytics] crm exception:', err instanceof Error ? err.message : 'unknown')
      }
    })(),

    // 5) 뉴스레터 구독자 및 캠페인 발송 성과
    (async () => {
      try {
        const [subRes, campRes] = await Promise.all([
          admin
            .from('newsletter_subscribers')
            .select('id, status, subscribed_at, unsubscribed_at, created_at')
            .eq('brand', BRAND)
            .limit(10000),
          admin
            .from('newsletter_campaigns')
            .select(
              'id, status, sent_at, sent_count, delivered_count, failed_count, bounced_count, complained_count, opened_count, clicked_count, unsubscribed_count, created_at'
            )
            .eq('brand', BRAND)
            .limit(1000),
        ])
        if (subRes.error || campRes.error) {
          sectionErrors.newsletter = '뉴스레터 데이터를 불러오지 못했습니다.'
          console.error('[marketing-analytics] newsletter error:', (subRes.error || campRes.error)?.message)
          return
        }
        newsletterSubscribers = (subRes.data || []) as AnalyticsNewsletterSubscriberRow[]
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
          admin
            .from('affiliate_clicks')
            .select('id, partner_id, created_at')
            .eq('brand', BRAND)
            .gte('created_at', range.startIso)
            .lte('created_at', range.endIso)
            .limit(10000),
          admin
            .from('affiliate_order_commissions')
            .select(
              'id, order_id, partner_id, status, eligible_product_amount, refunded_eligible_amount, net_commissionable_amount, commission_amount, created_at'
            )
            .eq('brand', BRAND)
            .gte('created_at', range.startIso)
            .lte('created_at', range.endIso)
            .limit(5000),
          admin
            .from('affiliate_commission_adjustments')
            .select('id, partner_id, amount, created_at')
            .eq('brand', BRAND)
            .gte('created_at', range.startIso)
            .lte('created_at', range.endIso)
            .limit(5000),
        ])

        const firstErr =
          settingsRes.error || partnersRes.error || clicksRes.error || commRes.error || adjRes.error
        if (firstErr) {
          sectionErrors.affiliate = '추천인·파트너 데이터를 불러오지 못했습니다.'
          console.error('[marketing-analytics] affiliate error:', firstErr.message)
          return
        }
        affiliateEnabled = Boolean(settingsRes.data?.enabled)
        affiliatePartners = (partnersRes.data || []) as AnalyticsAffiliatePartnerRow[]
        affiliateClicks = (clicksRes.data || []) as AnalyticsAffiliateClickRow[]
        affiliateCommissions = (commRes.data || []) as AnalyticsAffiliateCommissionRow[]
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
  })
}
