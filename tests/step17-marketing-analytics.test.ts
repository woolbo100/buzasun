import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  calculateDeltaPercentPure,
  classifyMarketingChannelPure,
  computeMarketingAnalyticsPure,
  resolveAnalyticsDateRangePure,
  type MarketingAnalyticsRawInput,
} from '../lib/marketing-analytics'

function runTest(name: string, fn: () => void) {
  try {
    fn()
    console.log(`PASS: ${name}`)
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

const FIXED_NOW_MS = Date.parse('2026-12-14T06:00:00.000Z') // 2026-12-14 15:00:00 KST

function createEmptyInput(
  overrides: Partial<MarketingAnalyticsRawInput> = {}
): MarketingAnalyticsRawInput {
  return {
    range: resolveAnalyticsDateRangePure({ preset: '30d', nowMs: FIXED_NOW_MS }),
    safetySwitches: {
      funnelCollectionEnabled: false,
      affiliateEnabled: false,
      newsletterLiveSendEnabled: false,
    },
    externalAnalytics: {
      ga4Configured: true,
      ga4MeasurementIdMasked: 'G-BW***LR',
      ga4ServerApiConnected: false,
    },
    orders: [],
    orderItems: [],
    payments: [],
    products: [],
    profiles: [],
    funnelEvents: [],
    crmAttributions: [],
    crmConsents: [],
    newsletterSubscribers: [],
    newsletterCampaigns: [],
    affiliatePartners: [],
    affiliateClicks: [],
    affiliateCommissions: [],
    affiliateAdjustments: [],
    birokPosts: [],
    ...overrides,
  }
}

// 1. 관리자 API 인증 및 캐시 차단 검증
runTest('1. 마케팅 성과 관리자 API가 서버 측 requireAdminUser 인증과 no-store 헤더를 강제한다', () => {
  const routeSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'app/api/admin/marketing/analytics/route.ts'),
    'utf8'
  )
  assert.ok(routeSrc.includes('requireAdminUser(request)'))
  assert.ok(routeSrc.includes('AdminAuthError'))
  assert.ok(routeSrc.includes('no-store'))
  assert.ok(routeSrc.includes("export const dynamic = 'force-dynamic'"))
})

// 2. 기간 필터 및 한국 시간대(Asia/Seoul) 경계 + 이전 비교기간 + 0 기준 증감률 차단
runTest('2. 기간 필터가 한국 시간대(Asia/Seoul) 기준으로 계산되고 비교 기준 0이면 임의 증감률을 표시하지 않는다', () => {
  const today = resolveAnalyticsDateRangePure({ preset: 'today', nowMs: FIXED_NOW_MS })
  assert.equal(today.timezone, 'Asia/Seoul')
  assert.equal(today.startDate, '2026-12-14')
  assert.equal(today.endDate, '2026-12-14')
  assert.equal(today.previousStartDate, '2026-12-13')
  assert.equal(today.previousEndDate, '2026-12-13')
  // KST 2026-12-14 00:00:00 = UTC 2026-12-13T15:00:00.000Z
  assert.equal(today.startIso, '2026-12-13T15:00:00.000Z')

  const lastMonth = resolveAnalyticsDateRangePure({ preset: 'last_month', nowMs: FIXED_NOW_MS })
  assert.equal(lastMonth.startDate, '2026-11-01')
  assert.equal(lastMonth.endDate, '2026-11-30')
  assert.equal(lastMonth.days, 30)

  const custom = resolveAnalyticsDateRangePure({
    preset: 'custom',
    startDate: '2026-12-01',
    endDate: '2026-12-10',
    nowMs: FIXED_NOW_MS,
  })
  assert.equal(custom.days, 10)
  assert.equal(custom.previousStartDate, '2026-11-21')
  assert.equal(custom.previousEndDate, '2026-11-30')

  assert.equal(calculateDeltaPercentPure(100, 0), null)
  assert.equal(calculateDeltaPercentPure(150, 100), 50)
})

// 3. 실결제·환불 집계, 테스트/미결제 제외, 주문-퍼널 매출 중복 합산 방지
runTest('3. 테스트·미결제·실패 주문을 제외하고 실결제·환불만 집계하며 퍼널 구매 이벤트와 중복 합산하지 않는다', () => {
  const res = computeMarketingAnalyticsPure(
    createEmptyInput({
      safetySwitches: {
        funnelCollectionEnabled: true,
        affiliateEnabled: false,
        newsletterLiveSendEnabled: false,
      },
      orders: [
        // 정상 실결제 + 부분 환불
        {
          id: 'ord-1',
          user_id: 'user-1',
          payment_status: 'partial_refunded',
          total_amount: 50000,
          refund_amount: 10000,
          is_test: false,
          created_at: '2026-12-10T03:00:00.000Z',
        },
        // 테스트 주문 -> 제외
        {
          id: 'ord-test',
          user_id: 'user-2',
          payment_status: 'paid',
          total_amount: 99000,
          is_test: true,
          created_at: '2026-12-11T03:00:00.000Z',
        },
        // 미결제/실패 주문 -> 제외
        {
          id: 'ord-failed',
          user_id: 'user-3',
          payment_status: 'failed',
          total_amount: 30000,
          is_test: false,
          created_at: '2026-12-11T04:00:00.000Z',
        },
      ],
      funnelEvents: [
        // 동일 주문에 대한 purchase_complete 이벤트가 있어도 orders와 합산하지 않음
        {
          id: 'ev-1',
          event_type: 'purchase_complete',
          visitor_hash: 'vis-1',
          order_id: 'ord-1',
          amount: 50000,
          source_channel: 'direct',
          created_at: '2026-12-10T03:00:05.000Z',
        },
      ],
    })
  )

  assert.equal(res.overview.paidOrderCount, 1)
  assert.equal(res.overview.grossSales, 50000)
  assert.equal(res.overview.refundAmount, 10000)
  assert.equal(res.overview.netSales, 40000)
})

// 4. 상품별 매출 집계(다중 상품 중복 방지 + 다중 상품 부분 환불 임의 안분 금지 + 비활성 상품 보존)
runTest('4. 다중 상품 주문 매출 중복을 방지하고 다중 부분 환불은 임의 안분하지 않으며 비활성 상품 과거 매출을 보존한다', () => {
  const res = computeMarketingAnalyticsPure(
    createEmptyInput({
      products: [
        { id: 'p1', slug: 'abundance-report', name: '풍요 리포트', type: 'digital_report', is_active: true },
        { id: 'p2', slug: 'old-ebook', name: '구판 전자책', type: 'digital_ebook', is_active: false },
      ],
      orders: [
        {
          id: 'ord-multi',
          user_id: 'u1',
          payment_status: 'partial_refunded',
          total_amount: 80000,
          refund_amount: 15000, // 다중 상품 부분 환불
          is_test: false,
          created_at: '2026-12-12T02:00:00.000Z',
        },
      ],
      orderItems: [
        { id: 'i1', order_id: 'ord-multi', product_slug: 'abundance-report', product_name: '풍요 리포트', quantity: 1, line_total: 50000 },
        { id: 'i2', order_id: 'ord-multi', product_slug: 'old-ebook', product_name: '구판 전자책', quantity: 1, line_total: 30000 },
      ],
    })
  )

  const p1 = res.products.items.find((x) => x.slug === 'abundance-report')!
  const p2 = res.products.items.find((x) => x.slug === 'old-ebook')!
  assert.equal(p1.grossSales, 50000)
  assert.equal(p2.grossSales, 30000)
  assert.equal(p2.isActive, false)
  assert.equal(p1.confirmedRefundAmount, 0)
  assert.equal(p1.hasUnallocatedMultiItemRefund, true)
  assert.equal(res.products.unallocatedMultiItemRefundTotal, 15000)
})

// 5. 고유 세션 기준 퍼널 전환율 + 직접 결제 흐름 + 카카오톡 공유 시도 집계
runTest('5. 고유 세션 기준 퍼널 전환율, 장바구니 미경유 직접 결제, 카카오톡/복사/모바일 공유 시도가 정확히 구분된다', () => {
  const res = computeMarketingAnalyticsPure(
    createEmptyInput({
      safetySwitches: {
        funnelCollectionEnabled: true,
        affiliateEnabled: false,
        newsletterLiveSendEnabled: false,
      },
      birokPosts: [
        { slug: 'why-love-keeps-missing', title: '사랑이 어긋나는 이유', category: 'love', categoryName: '연애비록', hasCta: true },
      ],
      orders: [
        { id: 'ord-direct', user_id: 'u1', payment_status: 'paid', total_amount: 45000, is_test: false, created_at: '2026-12-12T05:00:00.000Z' },
      ],
      funnelEvents: [
        // 동일 세션 vis-A가 content_view를 3번 발생시켜도 고유 세션은 1
        { id: 'e1', event_type: 'content_view', visitor_hash: 'vis-A', content_slug: 'why-love-keeps-missing', created_at: '2026-12-12T04:00:00.000Z' },
        { id: 'e2', event_type: 'content_view', visitor_hash: 'vis-A', content_slug: 'why-love-keeps-missing', created_at: '2026-12-12T04:01:00.000Z' },
        { id: 'e3', event_type: 'content_share', visitor_hash: 'vis-A', content_slug: 'why-love-keeps-missing', share_method: 'kakao', created_at: '2026-12-12T04:02:00.000Z' },
        { id: 'e4', event_type: 'content_share', visitor_hash: 'vis-A', content_slug: 'why-love-keeps-missing', share_method: 'copy', created_at: '2026-12-12T04:03:00.000Z' },
        { id: 'e5', event_type: 'product_view', visitor_hash: 'vis-A', product_id: 'abundance-report', created_at: '2026-12-12T04:04:00.000Z' },
        // 장바구니 없이 직접 결제
        { id: 'e6', event_type: 'begin_checkout', visitor_hash: 'vis-A', created_at: '2026-12-12T04:05:00.000Z' },
        { id: 'e7', event_type: 'purchase_complete', visitor_hash: 'vis-A', order_id: 'ord-direct', amount: 45000, created_at: '2026-12-12T05:00:01.000Z' },
        // vis-B는 조회만
        { id: 'e8', event_type: 'product_view', visitor_hash: 'vis-B', product_id: 'abundance-report', created_at: '2026-12-12T06:00:00.000Z' },
      ],
    })
  )

  const post = res.contents[0]
  assert.equal(post.views, 2)
  assert.equal(post.uniqueSessions, 1)
  assert.equal(post.kakaoShareClicks, 1)
  assert.equal(post.copyShareClicks, 1)
  assert.equal(post.nativeShareClicks, 0)
  assert.equal(post.attributedOrders, 1)
  assert.equal(post.attributedNetSales, 45000)

  // 상품 퍼널: product_view 2세션 중 1세션 구매 -> 50% (직접 결제 1세션)
  assert.equal(res.funnels.productFunnel.overallConversionRate, 50)
  assert.equal(res.funnels.productFunnel.directCheckoutSessions, 1)
  assert.equal(res.funnels.productFunnel.directPurchaseSessions, 1)
})

// 6. 루모라 유입 분류 + 뉴스레터 상태별 집계 + 추천인 귀속 매출 집계
runTest('6. 루모라 유입·테스트 키 분류, 뉴스레터 전달/열람 분리 집계, 추천인 귀속 매출 집계가 정확하다', () => {
  assert.equal(classifyMarketingChannelPure({ utmSource: 'lumora' }), 'lumora')
  assert.equal(classifyMarketingChannelPure({ referrerHost: 'www.lumoracode.kr' }), 'lumora')
  assert.equal(classifyMarketingChannelPure({ utmSource: 'kakaotalk' }), 'kakaotalk')
  assert.equal(classifyMarketingChannelPure({}), 'other_unknown')

  const res = computeMarketingAnalyticsPure(
    createEmptyInput({
      safetySwitches: {
        funnelCollectionEnabled: true,
        affiliateEnabled: true,
        newsletterLiveSendEnabled: false,
      },
      orders: [
        { id: 'ord-lum', user_id: 'u1', payment_status: 'paid', total_amount: 39000, is_test: false, created_at: '2026-12-13T03:00:00.000Z' },
      ],
      funnelEvents: [
        {
          id: 'l1',
          event_type: 'product_view',
          visitor_hash: 'vis-lum-1',
          product_id: 'baekdohwa-report',
          source_channel: 'lumora',
          utm_source: 'lumora',
          utm_campaign: 'test_result_cta',
          lumora_test_key: 'love_attachment',
          created_at: '2026-12-13T02:50:00.000Z',
        },
        {
          id: 'l2',
          event_type: 'purchase_complete',
          visitor_hash: 'vis-lum-1',
          order_id: 'ord-lum',
          amount: 39000,
          source_channel: 'lumora',
          utm_source: 'lumora',
          utm_campaign: 'test_result_cta',
          lumora_test_key: 'love_attachment',
          created_at: '2026-12-13T03:00:02.000Z',
        },
      ],
      newsletterSubscribers: [
        { id: 's1', status: 'active', subscribed_at: '2026-12-10T00:00:00.000Z' },
        { id: 's2', status: 'unsubscribed', unsubscribed_at: '2026-12-12T00:00:00.000Z' },
      ],
      newsletterCampaigns: [
        {
          id: 'c1',
          status: 'sent',
          sent_at: '2026-12-11T00:00:00.000Z',
          sent_count: 100,
          delivered_count: 96,
          failed_count: 2,
          bounced_count: 2,
          opened_count: 0,
          clicked_count: 0,
        },
      ],
      affiliatePartners: [{ id: 'p-1', name: '파트너A', referral_code: 'BDH001', status: 'active' }],
      affiliateClicks: [{ id: 'clk-1', partner_id: 'p-1', created_at: '2026-12-12T00:00:00.000Z' }],
      affiliateCommissions: [
        {
          id: 'com-1',
          order_id: 'ord-lum',
          partner_id: 'p-1',
          status: 'pending_hold',
          net_commissionable_amount: 39000,
          commission_amount: 11700,
          created_at: '2026-12-13T03:00:05.000Z',
        },
      ],
    })
  )

  assert.equal(res.lumora.uniqueSessions, 1)
  assert.equal(res.lumora.attributedOrders, 1)
  assert.equal(res.lumora.attributedNetSales, 39000)
  assert.equal(res.lumora.byTestKey[0].testKey, 'love_attachment')

  assert.equal(res.newsletter.activeSubscribers, 1)
  assert.equal(res.newsletter.unsubscribedInPeriod, 1)
  assert.equal(res.newsletter.deliveredCount, 96)
  assert.equal(res.newsletter.openedCount, 0)

  assert.equal(res.affiliate.clicksInPeriod, 1)
  assert.equal(res.affiliate.attributedOrders, 1)
  assert.equal(res.affiliate.attributedNetRevenue, 39000)
  assert.equal(res.affiliate.pendingHoldCommission, 11700)
})

// 7. 수집 OFF 상태 표시, 0건/데이터 없음/조회 오류 구분, 개인정보 미노출 검증
runTest('7. 퍼널 수집 OFF 상태, 조회 오류 상태가 명확히 구분되고 결과 JSON에 고객 개인정보(이메일 등)가 포함되지 않는다', () => {
  const res = computeMarketingAnalyticsPure(
    createEmptyInput({
      orders: [
        {
          id: 'ord-pii',
          customer_email: 'secret-customer@example.com',
          payment_status: 'paid',
          total_amount: 20000,
          is_test: false,
          created_at: '2026-12-12T01:00:00.000Z',
        },
      ],
      sectionErrors: {
        newsletter: '뉴스레터 조회 일시 오류',
      },
    })
  )

  assert.equal(res.sectionStatus.funnel, 'collection_disabled')
  assert.equal(res.sectionStatus.affiliate, 'collection_disabled')
  assert.equal(res.sectionStatus.lumora, 'collection_disabled')
  assert.equal(res.sectionStatus.newsletter, 'error')
  assert.equal(res.overview.uniqueEventSessions, null)

  // 결과 직렬화 문자열에 고객 이메일 원문이 절대 포함되지 않음
  const serialized = JSON.stringify(res)
  assert.equal(serialized.includes('secret-customer@example.com'), false)
})

console.log('ALL STEP 17 MARKETING ANALYTICS TESTS PASSED (7/7)')
