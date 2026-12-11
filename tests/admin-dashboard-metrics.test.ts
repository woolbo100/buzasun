import assert from 'node:assert/strict'
import {
  computeAdminDashboardData,
  type DashboardOrderRow,
  type DashboardOrderItemRow,
  type DashboardPaymentRow,
  type DashboardRawInput,
} from '../lib/server/admin-dashboard-service'
import { DEFAULT_SHIPPING_POLICY } from '../lib/pricing'

// 고정 기준 시각: 2026-12-11 15:00:00 KST (= 2026-12-11T06:00:00.000Z)
const NOW_MS = Date.parse('2026-12-11T06:00:00.000Z')

function makeBaseRaw(overrides: Partial<DashboardRawInput> = {}): DashboardRawInput {
  return {
    orders: [],
    orderItems: [],
    payments: [],
    products: [],
    ebooks: [],
    bundleItems: [],
    profiles: [],
    emailOutbox: [],
    downloadLogs: [],
    claims: [],
    reportFulfillments: [],
    shippingPolicy: DEFAULT_SHIPPING_POLICY,
    ...overrides,
  }
}

function makeOrder(overrides: Partial<DashboardOrderRow> & { id: string }): DashboardOrderRow {
  return {
    merchant_uid: `BDH-${overrides.id}`,
    user_id: null,
    buyer_type: 'guest',
    customer_email: null,
    product_name: '테스트 상품',
    product_title: null,
    payment_method: 'card',
    payment_status: '결제완료',
    order_status: 'paid',
    refund_status: 'none',
    refund_amount: 0,
    subtotal_amount: 30000,
    shipping_fee: 0,
    total_amount: 30000,
    amount: 30000,
    is_test: false,
    is_legacy: false,
    deposit_confirmed_at: null,
    refund_completed_at: null,
    report_status: null,
    report_review_status: null,
    report_delivered_at: null,
    shipping_status: null,
    created_at: '2026-12-11T01:00:00.000Z', // KST 2026-12-11 10:00
    updated_at: '2026-12-11T01:00:00.000Z',
    ...overrides,
  }
}

function runTests() {
  let passed = 0
  const test = (name: string, fn: () => void) => {
    fn()
    passed += 1
    console.log(`PASS: ${name}`)
  }

  // 1. 미입금 주문, 결제 실패 주문, 미입금 주문 취소는 실제 매출에서 제외
  test('unpaid, failed, and cancelled-before-payment orders are excluded from sales', () => {
    const orders: DashboardOrderRow[] = [
      makeOrder({
        id: 'unpaid-1',
        payment_method: 'bank_transfer_manual',
        payment_status: '결제대기',
        order_status: 'awaiting_deposit',
        total_amount: 50000,
      }),
      makeOrder({
        id: 'failed-1',
        payment_method: 'card',
        payment_status: '결제실패',
        order_status: 'failed',
        total_amount: 40000,
      }),
      makeOrder({
        id: 'cancel-unpaid-1',
        payment_method: 'bank_transfer_manual',
        payment_status: '취소완료',
        order_status: 'cancelled',
        deposit_confirmed_at: null,
        total_amount: 30000,
      }),
    ]
    const payments: DashboardPaymentRow[] = [
      {
        id: 'p-fail',
        order_id: 'failed-1',
        status: 'failed',
        amount: 40000,
        cancelled_amount: 0,
        pay_method: 'card',
        verified_at: null,
        is_test: false,
        created_at: '2026-12-11T01:00:00.000Z',
      },
    ]

    const res = computeAdminDashboardData(makeBaseRaw({ orders, payments }), {
      period: '30d',
      mode: 'live',
      nowMs: NOW_MS,
    })

    assert.equal(res.kpi.todayPaidAmount, 0)
    assert.equal(res.kpi.periodPaidAmount, 0)
    assert.equal(res.kpi.periodNetSales, 0)
    assert.equal(res.kpi.paidOrderCount, 0)
    assert.equal(res.kpi.awaitingDepositCount, 1)
  })

  // 2. 결제 완료 + 전액 환불 + 부분 환불 + 여러 차례 부분 환불(중복 차감 방지) + 할인·추가구매 스냅샷
  test('paid, full refund, partial refund, multi-partial refund, and discounted add-on snapshot calculation', () => {
    const orders: DashboardOrderRow[] = [
      // A: 결제 완료 주문 (할인된 기본 상품 39,000 + 추가구매 15,000 + 배송비 3,000 = 57,000)
      makeOrder({
        id: 'ord-paid',
        user_id: 'user-1',
        buyer_type: 'member',
        subtotal_amount: 54000,
        shipping_fee: 3000,
        total_amount: 57000,
        amount: 57000,
      }),
      // B: 전액 환불 주문 (30,000 결제 -> 30,000 환불)
      makeOrder({
        id: 'ord-full-ref',
        user_id: 'user-1',
        buyer_type: 'member',
        payment_status: '환불완료',
        order_status: 'refunded',
        refund_status: 'completed',
        refund_amount: 30000,
        total_amount: 30000,
        refund_completed_at: '2026-12-11T02:00:00.000Z',
      }),
      // C: 여러 차례 부분 환불 주문 (60,000 결제 -> 1차 10,000 + 2차 14,000 = 누적 24,000)
      makeOrder({
        id: 'ord-multi-partial',
        buyer_type: 'guest',
        customer_email: 'guest@example.com',
        payment_status: '결제완료',
        order_status: 'paid',
        refund_status: 'partial_refunded',
        refund_amount: 24000,
        total_amount: 60000,
        refund_completed_at: '2026-12-11T03:00:00.000Z',
      }),
    ]
    const orderItems: DashboardOrderItemRow[] = [
      {
        id: 'oi-1',
        order_id: 'ord-paid',
        product_id: 'p-1',
        product_slug: 'love-report',
        product_name: '선천코드 연애리포트',
        product_type: 'digital_report',
        quantity: 1,
        line_total: 39000,
        fulfillment_status: 'pending',
      },
      {
        id: 'oi-2',
        order_id: 'ord-paid',
        product_id: 'p-2',
        product_slug: 'bookmark',
        product_name: '프리미엄 책갈피 (추가구매)',
        product_type: 'physical',
        quantity: 1,
        line_total: 15000,
        fulfillment_status: 'pending',
      },
    ]
    const payments: DashboardPaymentRow[] = [
      {
        id: 'pay-a',
        order_id: 'ord-paid',
        status: 'paid',
        amount: 57000,
        cancelled_amount: 0,
        pay_method: 'card',
        verified_at: '2026-12-11T01:05:00.000Z',
        is_test: false,
        created_at: '2026-12-11T01:05:00.000Z',
      },
      {
        id: 'pay-b',
        order_id: 'ord-full-ref',
        status: 'cancelled',
        amount: 30000,
        cancelled_amount: 30000,
        pay_method: 'card',
        verified_at: '2026-12-11T01:10:00.000Z',
        is_test: false,
        created_at: '2026-12-11T01:10:00.000Z',
      },
      {
        id: 'pay-c',
        order_id: 'ord-multi-partial',
        status: 'partial_cancelled',
        amount: 60000,
        cancelled_amount: 24000, // 누적 부분 환불액
        pay_method: 'easy_pay',
        verified_at: '2026-12-11T01:20:00.000Z',
        is_test: false,
        created_at: '2026-12-11T01:20:00.000Z',
      },
    ]

    const res = computeAdminDashboardData(makeBaseRaw({ orders, orderItems, payments }), {
      period: 'today',
      mode: 'live',
      nowMs: NOW_MS,
    })

    // 총 결제금액: 57,000 + 30,000 + 60,000 = 147,000 (주문·결제 중복 합산 없음)
    assert.equal(res.kpi.todayPaidAmount, 147000)
    assert.equal(res.kpi.paidOrderCount, 3)
    // 환불 금액: 전액 30,000 + 다중 부분 누적 24,000 = 54,000 (중복 차감 없음)
    assert.equal(res.kpi.todayRefundedAmount, 54000)
    assert.equal(res.kpi.fullRefundAmount, 30000)
    assert.equal(res.kpi.partialRefundAmount, 24000)
    assert.equal(res.kpi.partialRefundOrderCount, 1)
    // 순결제매출: 147,000 - 54,000 = 93,000
    assert.equal(res.kpi.todayNetSales, 93000)
    assert.equal(res.kpi.periodNetSales, 93000)
    // 배송비 별도 집계 확인 (3,000)
    assert.equal(res.kpi.shippingFeeTotal, 3000)
    // 상품 유형별 스냅샷 금액 (배송비 미포함, 추가구매 스냅샷 반영)
    const reportBucket = res.breakdown.byProductType.find((t) => t.type === 'digital_report')!
    const physicalBucket = res.breakdown.byProductType.find((t) => t.type === 'physical')!
    assert.equal(reportBucket.salesAmount, 39000)
    assert.equal(physicalBucket.salesAmount, 15000)
  })

  // 3. 회원/비회원 첫 구매·재구매 고객 집계 (STEP 06 로직 재사용)
  test('first-purchase and repeat-purchase customer counts reuse STEP 06 identity rules', () => {
    const orders: DashboardOrderRow[] = [
      // 회원 1: 유효 구매 2건 -> 재구매 고객
      makeOrder({
        id: 'm1-1',
        user_id: 'member-1',
        buyer_type: 'member',
        payment_method: 'bank_transfer_manual',
        deposit_confirmed_at: '2026-12-01T01:00:00.000Z',
      }),
      makeOrder({
        id: 'm1-2',
        user_id: 'member-1',
        buyer_type: 'member',
        payment_method: 'bank_transfer_manual',
        deposit_confirmed_at: '2026-12-10T01:00:00.000Z',
      }),
      // 비회원 1 (대소문자/공백 다른 동일 이메일): 유효 구매 1건 -> 첫 구매 고객
      makeOrder({
        id: 'g1-1',
        user_id: null,
        buyer_type: 'guest',
        customer_email: ' Guest1@Example.com ',
        payment_method: 'bank_transfer_manual',
        deposit_confirmed_at: '2026-12-05T01:00:00.000Z',
      }),
    ]

    const res = computeAdminDashboardData(makeBaseRaw({ orders }), {
      period: '30d',
      mode: 'live',
      nowMs: NOW_MS,
    })

    assert.equal(res.catalogAndCustomers.firstPurchaseCustomers, 1)
    assert.equal(res.catalogAndCustomers.repeatPurchaseCustomers, 1)
  })

  // 4. 복수 리포트(report_fulfillments) 개별 제작 건수 및 클레임 5상태 집계
  test('counts individual report fulfillments and all 5 claim workflow states', () => {
    const orders: DashboardOrderRow[] = [
      makeOrder({
        id: 'ord-multi-rep',
        payment_method: 'bank_transfer_manual',
        deposit_confirmed_at: '2026-12-11T01:00:00.000Z',
      }),
    ]
    const orderItems: DashboardOrderItemRow[] = [
      {
        id: 'ri-1',
        order_id: 'ord-multi-rep',
        product_id: 'pr-1',
        product_slug: 'love-report',
        product_name: '연애리포트',
        product_type: 'digital_report',
        quantity: 1,
        line_total: 49000,
        fulfillment_status: 'pending',
      },
      {
        id: 'ri-2',
        order_id: 'ord-multi-rep',
        product_id: 'pr-2',
        product_slug: 'abundance-report',
        product_name: '풍요리포트',
        product_type: 'digital_report',
        quantity: 1,
        line_total: 49000,
        fulfillment_status: 'pending',
      },
    ]
    const reportFulfillments = [
      {
        id: 'rf-1',
        order_id: 'ord-multi-rep',
        order_item_id: 'ri-1',
        report_status: '접수',
        report_review_status: 'pending',
        report_delivered_at: null,
      },
      {
        id: 'rf-2',
        order_id: 'ord-multi-rep',
        order_item_id: 'ri-2',
        report_status: '작성중',
        report_review_status: 'pending_review',
        report_delivered_at: null,
      },
    ]
    const claims = [
      { id: 'c1', order_id: 'ord-multi-rep', request_type: 'refund', status: 'requested', created_at: '2026-12-11T02:00:00.000Z' },
      { id: 'c2', order_id: 'ord-multi-rep', request_type: 'return_refund', status: 'return_requested', created_at: '2026-12-11T02:05:00.000Z' },
      { id: 'c3', order_id: 'ord-multi-rep', request_type: 'cancel', status: 'approved', created_at: '2026-12-11T02:10:00.000Z' },
      { id: 'c4', order_id: 'ord-multi-rep', request_type: 'cancel_unpaid', status: 'completed', created_at: '2026-12-11T02:15:00.000Z' },
    ]

    const res = computeAdminDashboardData(
      makeBaseRaw({ orders, orderItems, reportFulfillments, claims }),
      { period: '30d', mode: 'live', nowMs: NOW_MS }
    )

    // 1개 주문에 2개 리포트 -> 개별 리포트 2건으로 정확히 집계
    assert.equal(res.reports.received, 1)
    assert.equal(res.reports.pending_review, 1)
    assert.equal(res.reports.totalActive, 2)

    // 클레임 상태 매핑 확인
    assert.equal(res.claims.requested, 1)
    assert.equal(res.claims.returnWaiting, 1)
    assert.equal(res.claims.approvedWaitingRefund, 1)
    assert.equal(res.claims.completed, 1)
    assert.equal(res.claims.activeTotal, 3)
    assert.equal(res.alerts.refundReviewNeeded, 1) // 동일 주문 중복 제거
  })

  // 5. 판매 데이터가 없는 기간: 0원/0건 반환 (임시 데이터 없음)
  test('empty period returns clean zeros with no mock data', () => {
    const res = computeAdminDashboardData(makeBaseRaw(), {
      period: 'today',
      mode: 'live',
      nowMs: NOW_MS,
    })

    assert.equal(res.kpi.todayPaidAmount, 0)
    assert.equal(res.kpi.monthPaidAmount, 0)
    assert.equal(res.kpi.periodNetSales, 0)
    assert.equal(res.breakdown.topProducts.length, 0)
    assert.equal(res.recentOrders.length, 0)
    assert.equal(res.trends.last7Days.length, 7)
    assert.equal(res.trends.last7Days.every((p) => p.paidAmount === 0 && p.netSales === 0), true)
  })

  // 6. 동일 주문에서 서로 다른 날짜에 여러 차례 부분 환불 시 각 확정일별 순결제매출 집계 검증
  test('multi-date partial refunds on the same order split cleanly by each completed_at date', () => {
    // 기준 시각: 2026-12-12 18:00 KST (= 2026-12-12T09:00:00.000Z)
    const nowDec12Ms = Date.parse('2026-12-12T09:00:00.000Z')
    const orders: DashboardOrderRow[] = [
      makeOrder({
        id: 'ord-split-ref',
        payment_method: 'card',
        payment_status: '결제완료',
        order_status: 'paid',
        refund_status: 'partial_refunded',
        refund_amount: 50000, // 누적 환불액 20,000 + 30,000
        total_amount: 100000,
        created_at: '2026-12-10T02:00:00.000Z', // KST 2026-12-10
        refund_completed_at: '2026-12-12T03:00:00.000Z', // 마지막 환불일
      }),
    ]
    const payments: DashboardPaymentRow[] = [
      {
        id: 'pay-split-1',
        order_id: 'ord-split-ref',
        status: 'partial_cancelled',
        amount: 100000,
        cancelled_amount: 50000,
        pay_method: 'card',
        verified_at: '2026-12-10T02:05:00.000Z', // KST 2026-12-10 11:05
        is_test: false,
        created_at: '2026-12-10T02:05:00.000Z',
      },
    ]
    const claims = [
      {
        id: 'cl-11',
        order_id: 'ord-split-ref',
        request_type: 'return_refund',
        status: 'completed',
        actual_refunded_amount: 20000,
        completed_at: '2026-12-11T04:00:00.000Z', // KST 2026-12-11 13:00
        created_at: '2026-12-11T01:00:00.000Z',
      },
      {
        id: 'cl-12',
        order_id: 'ord-split-ref',
        request_type: 'return_refund',
        status: 'completed',
        actual_refunded_amount: 30000,
        completed_at: '2026-12-12T03:00:00.000Z', // KST 2026-12-12 12:00
        created_at: '2026-12-12T01:00:00.000Z',
      },
    ]

    const res = computeAdminDashboardData(makeBaseRaw({ orders, payments, claims }), {
      period: '7d',
      mode: 'live',
      nowMs: nowDec12Ms,
    })

    const dec10 = res.trends.last7Days.find((p) => p.date === '2026-12-10')!
    const dec11 = res.trends.last7Days.find((p) => p.date === '2026-12-11')!
    const dec12 = res.trends.last7Days.find((p) => p.date === '2026-12-12')!

    assert.equal(dec10.paidAmount, 100000)
    assert.equal(dec10.refundedAmount, 0)
    assert.equal(dec10.netSales, 100000)

    assert.equal(dec11.paidAmount, 0)
    assert.equal(dec11.refundedAmount, 20000)
    assert.equal(dec11.netSales, -20000)

    assert.equal(dec12.paidAmount, 0)
    assert.equal(dec12.refundedAmount, 30000)
    assert.equal(dec12.netSales, -30000)

    // 전체 합계: 100,000 - (20,000 + 30,000) = 50,000 (중복 차감 없음)
    assert.equal(res.kpi.periodPaidAmount, 100000)
    assert.equal(res.kpi.periodRefundedAmount, 50000)
    assert.equal(res.kpi.partialRefundAmount, 50000)
    assert.equal(res.kpi.partialRefundOrderCount, 1)
    assert.equal(res.kpi.periodNetSales, 50000)
    assert.equal(res.kpi.todayRefundedAmount, 30000)
    assert.equal(res.kpi.todayNetSales, -30000)
  })

  console.log(`\nALL ${passed} ADMIN DASHBOARD METRICS TESTS PASSED`)
}

runTests()
