import { resolveEffectiveProductPricing, DEFAULT_SHIPPING_POLICY, type ShippingPolicy } from '../pricing'
import {
  classifyOrderPendingTask,
  resolveCustomerIdentity,
  resolveValidLivePurchaseTimestampMs,
} from './admin-orders-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/admin-dashboard-service must only be used on the server')
}

export type DashboardPeriod = 'today' | '7d' | '30d' | 'month' | 'all'
export type DashboardMode = 'live' | 'test'

export interface DashboardOrderItemRow {
  id: string
  order_id: string
  product_id: string | null
  product_slug: string | null
  product_name: string
  product_type: string
  quantity: number
  line_total: number
  fulfillment_status: string
}

export interface DashboardPaymentRow {
  id: string
  order_id: string
  status: string
  amount: number
  cancelled_amount: number
  pay_method: string | null
  verified_at: string | null
  is_test: boolean
  created_at: string
  updated_at?: string | null
}

export interface DashboardOrderRow {
  id: string
  merchant_uid: string | null
  user_id: string | null
  buyer_type: string | null
  customer_email?: string | null
  product_name: string | null
  product_title: string | null
  payment_method: string | null
  payment_status: string
  order_status: string | null
  refund_status: string | null
  refund_amount: number | null
  subtotal_amount: number | null
  shipping_fee: number | null
  total_amount: number | null
  amount: number | null
  is_test: boolean | null
  is_legacy: boolean | null
  deposit_confirmed_at: string | null
  refund_completed_at?: string | null
  refunded_at?: string | null
  report_status: string | null
  report_review_status: string | null
  report_delivered_at: string | null
  shipping_status?: string | null
  created_at: string
  updated_at?: string | null
}

export interface DashboardProductRow {
  id: string
  slug: string | null
  product_id: string | null
  name: string
  type: string
  price: number
  sale_price?: number | null
  is_sale_active?: boolean | null
  sale_start_at?: string | null
  sale_end_at?: string | null
  is_active: boolean
}

export interface DashboardEbookRow {
  id: string
  product_id: string | null
  is_active: boolean
  storage_path: string | null
}

export interface DashboardBundleItemRow {
  bundle_product_id: string
  ebook_id: string
}

export interface DashboardProfileRow {
  id: string
  role: string | null
  created_at?: string | null
}

export interface DashboardEmailOutboxRow {
  id: string
  status: string
  is_test: boolean
}

export interface DashboardDownloadLogRow {
  id: string
  status: string
}

export interface DashboardClaimRow {
  id: string
  order_id: string
  request_type: string
  status: string
  actual_refunded_amount?: number | null
  completed_at?: string | null
  created_at: string
}

export interface DashboardReportFulfillmentRow {
  id: string
  order_id: string
  order_item_id?: string | null
  report_status: string | null
  review_status?: string | null
  delivered_at?: string | null
  report_review_status?: string | null
  report_delivered_at?: string | null
}

export interface DashboardRawInput {
  orders: DashboardOrderRow[]
  orderItems: DashboardOrderItemRow[]
  payments: DashboardPaymentRow[]
  products: DashboardProductRow[]
  ebooks: DashboardEbookRow[]
  bundleItems: DashboardBundleItemRow[]
  profiles: DashboardProfileRow[]
  emailOutbox: DashboardEmailOutboxRow[]
  downloadLogs: DashboardDownloadLogRow[]
  claims?: DashboardClaimRow[]
  reportFulfillments?: DashboardReportFulfillmentRow[]
  shippingPolicy: ShippingPolicy
}

export interface DailySalesPoint {
  date: string
  label: string
  paidAmount: number
  refundedAmount: number
  netSales: number
  orderCount: number
}

export interface ProductTypeBreakdown {
  type: 'digital_report' | 'digital_ebook' | 'digital_bundle' | 'physical'
  label: string
  quantity: number
  salesAmount: number
  orderCount: number
}

export interface ProductRankingItem {
  productKey: string
  productName: string
  productType: string
  productTypeLabel: string
  quantity: number
  salesAmount: number
  orderCount: number
}

export interface AdminDashboardResult {
  generatedAt: string
  period: DashboardPeriod
  mode: DashboardMode
  kstToday: string
  kstMonth: string
  kpi: {
    todayPaidAmount: number
    todayRefundedAmount: number
    todayRefundCount: number
    todayNetSales: number
    monthPaidAmount: number
    monthRefundedAmount: number
    monthNetSales: number
    periodPaidAmount: number
    periodRefundedAmount: number
    periodNetSales: number
    paidOrderCount: number
    awaitingDepositCount: number
    totalMemberCount: number
    newMemberCount: number
    shippingFeeTotal: number
    fullRefundAmount: number
    partialRefundOrderCount: number
    partialRefundAmount: number
  }
  trends: {
    last7Days: DailySalesPoint[]
    last30Days: DailySalesPoint[]
  }
  breakdown: {
    byProductType: ProductTypeBreakdown[]
    topProducts: ProductRankingItem[]
    byBuyerType: {
      memberOrders: number
      guestOrders: number
    }
    byPaymentMethod: Array<{
      method: string
      label: string
      orderCount: number
      amount: number
    }>
  }
  reports: {
    received: number
    writing: number
    pending_review: number
    rejected: number
    approved: number
    delivered: number
    totalActive: number
  }
  shipping: {
    physicalSalesEnabled: boolean
    pending: number
    preparing: number
    shipped: number
    delivered: number
    unpaidPhysicalCount: number
    totalShippable: number
  }
  claims: {
    requested: number
    reviewing: number
    returnWaiting: number
    approvedWaitingRefund: number
    completed: number
    activeTotal: number
  }
  pendingTasks: {
    awaitingDeposit: number
    shippingPending: number
    reportReceived: number
    reportPendingReview: number
    cancelRequest: number
    returnRequest: number
    refundPending: number
  }
  catalogAndCustomers: {
    totalMembers: number
    newMembers: number
    memberOrders: number
    guestOrders: number
    firstPurchaseCustomers: number
    repeatPurchaseCustomers: number
    activeProducts: number
    inactiveProducts: number
    saleActiveProducts: number
    saleScheduledProducts: number
    missingPdfEbooks: number
    notReadyProducts: number
  }
  alerts: {
    awaitingDeposit: number
    reportReceived: number
    reportPendingReview: number
    shippingPending: number
    refundReviewNeeded: number
    emailFailed: number
    emailRetryWaiting: number
    emailAcceptedByProvider: number
    downloadLinkFailed: number
    downloadLinkIssued: number
    notReadyProducts: number
  }
  recentOrders: Array<{
    id: string
    merchantUid: string
    createdAt: string
    productName: string
    totalAmount: number
    paymentMethod: string
    paymentMethodLabel: string
    paymentStatus: string
    fulfillmentLabel: string
    buyerType: string
  }>
  counts: {
    legacyOrderCount: number
    testOrderCount: number
  }
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000

export function toKstDateKey(iso: string | null | undefined): string | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10)
}

function buildKstDateRange(nowMs: number, days: number): string[] {
  const result: string[] = []
  const todayKstMs = nowMs + KST_OFFSET_MS
  const base = new Date(todayKstMs)
  base.setUTCHours(0, 0, 0, 0)
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(base.getTime() - i * 86_400_000)
    result.push(d.toISOString().slice(0, 10))
  }
  return result
}

function isDateInPeriod(dateKey: string | null, period: DashboardPeriod, todayKey: string, start7d: string, start30d: string): boolean {
  if (!dateKey) return false
  if (period === 'all') return true
  if (period === 'today') return dateKey === todayKey
  if (period === 'month') return dateKey.slice(0, 7) === todayKey.slice(0, 7)
  if (period === '7d') return dateKey >= start7d && dateKey <= todayKey
  if (period === '30d') return dateKey >= start30d && dateKey <= todayKey
  return true
}

function isLegacyOrder(o: DashboardOrderRow): boolean {
  return o.is_legacy === true || o.payment_method === 'legacy'
}

function mapProductTypeBucket(rawType: string): ProductTypeBreakdown['type'] {
  if (rawType === 'digital_report') return 'digital_report'
  if (rawType === 'digital_bundle' || rawType === 'bundle') return 'digital_bundle'
  if (rawType === 'physical') return 'physical'
  return 'digital_ebook'
}

function mapProductTypeLabel(bucket: ProductTypeBreakdown['type']): string {
  switch (bucket) {
    case 'digital_report':
      return '선천코드 리포트'
    case 'digital_ebook':
      return '전자책'
    case 'digital_bundle':
      return '전자책 번들'
    case 'physical':
      return '실물 상품'
  }
}

function translatePayMethod(method: string | null): string {
  const map: Record<string, string> = {
    card: '카드결제',
    easy_pay: '간편결제',
    bank_transfer_manual: '무통장입금',
    legacy: '레거시',
  }
  return (method && map[method]) || method || '기타'
}

function summarizeFulfillment(
  order: DashboardOrderRow,
  items: DashboardOrderItemRow[]
): string {
  if (order.refund_status && order.refund_status !== 'none') {
    if (order.refund_status === 'partial_review_required') return '부분환불 검토'
    if (order.refund_status === 'failed_needs_review') return '환불 확인필요'
    if (order.refund_status === 'partial_refunded') return '부분환불'
    return '취소·환불'
  }
  if (order.payment_status !== '결제완료') {
    return order.payment_status === '결제대기' ? '입금·결제 대기' : order.payment_status
  }
  const hasPhysical = items.some((i) => i.product_type === 'physical')
  const hasReport = items.some((i) => i.product_type === 'digital_report')
  const parts: string[] = []
  if (hasReport) {
    if (order.report_review_status === 'delivered' || order.report_status === '발송완료' || order.report_delivered_at) {
      parts.push('리포트 전달완료')
    } else if (order.report_review_status === 'approved') {
      parts.push('리포트 승인완료')
    } else if (order.report_review_status === 'pending_review') {
      parts.push('리포트 검수대기')
    } else if (order.report_review_status === 'rejected') {
      parts.push('리포트 수정필요')
    } else if (order.report_review_status === 'writing' || order.report_status === '작성중') {
      parts.push('리포트 제작중')
    } else {
      parts.push('리포트 접수')
    }
  }
  if (hasPhysical) {
    const s = order.shipping_status || 'pending'
    parts.push(
      s === 'delivered'
        ? '배송완료'
        : s === 'shipped'
        ? '배송중'
        : s === 'preparing'
        ? '배송준비중'
        : '배송대기'
    )
  }
  if (parts.length === 0) {
    parts.push('전자책 이용가능')
  }
  return parts.join(' / ')
}

/**
 * 순수 집계 함수: DB 행 데이터를 입력받아 KST 기준 관리자 대시보드 지표를 계산한다.
 * 테스트 코드에서도 동일 함수를 직접 호출해 검증할 수 있다.
 */
export function computeAdminDashboardData(
  raw: DashboardRawInput,
  options: { period?: DashboardPeriod; mode?: DashboardMode; nowMs?: number } = {}
): AdminDashboardResult {
  const period: DashboardPeriod = options.period ?? '30d'
  const mode: DashboardMode = options.mode ?? 'live'
  const nowMs = options.nowMs ?? Date.now()
  const targetIsTest = mode === 'test'

  const todayKey = toKstDateKey(new Date(nowMs).toISOString())!
  const monthKey = todayKey.slice(0, 7)
  const keys7d = buildKstDateRange(nowMs, 7)
  const keys30d = buildKstDateRange(nowMs, 30)
  const start7d = keys7d[0]
  const start30d = keys30d[0]

  const legacyOrders = raw.orders.filter(isLegacyOrder)
  const testOrders = raw.orders.filter((o) => !isLegacyOrder(o) && Boolean(o.is_test))
  const scopedOrders = raw.orders.filter(
    (o) => !isLegacyOrder(o) && Boolean(o.is_test) === targetIsTest
  )

  const itemsByOrderId = new Map<string, DashboardOrderItemRow[]>()
  for (const item of raw.orderItems) {
    const arr = itemsByOrderId.get(item.order_id) || []
    arr.push(item)
    itemsByOrderId.set(item.order_id, arr)
  }

  const paymentsByOrderId = new Map<string, DashboardPaymentRow[]>()
  for (const p of raw.payments) {
    const arr = paymentsByOrderId.get(p.order_id) || []
    arr.push(p)
    paymentsByOrderId.set(p.order_id, arr)
  }

  const fulfillmentsByOrderId = new Map<string, DashboardReportFulfillmentRow[]>()
  for (const rf of raw.reportFulfillments || []) {
    const arr = fulfillmentsByOrderId.get(rf.order_id) || []
    arr.push(rf)
    fulfillmentsByOrderId.set(rf.order_id, arr)
  }

  const scopedOrderIds = new Set(scopedOrders.map((o) => o.id))
  const scopedClaims = (raw.claims || []).filter((c) => scopedOrderIds.has(c.order_id))
  const completedRefundClaimsByOrderId = new Map<string, DashboardClaimRow[]>()
  for (const c of scopedClaims) {
    if (
      c.status === 'completed' &&
      typeof c.actual_refunded_amount === 'number' &&
      c.actual_refunded_amount > 0
    ) {
      const arr = completedRefundClaimsByOrderId.get(c.order_id) || []
      arr.push(c)
      completedRefundClaimsByOrderId.set(c.order_id, arr)
    }
  }

  let claimRequested = 0
  let claimReviewing = 0
  let claimReturnWaiting = 0
  let claimApprovedWaitingRefund = 0
  let claimCompleted = 0
  const activeClaimOrderIds = new Set<string>()
  const activeClaimByOrderId = new Map<string, DashboardClaimRow>()
  const sortedScopedClaims = [...scopedClaims].sort(
    (a, b) => Date.parse(b.created_at || '') - Date.parse(a.created_at || '')
  )
  for (const c of sortedScopedClaims) {
    const isActiveStatus = [
      'requested',
      'reviewing',
      'return_requested',
      'return_received',
      'approved',
      'refund_processing',
    ].includes(c.status)
    if (isActiveStatus && !activeClaimByOrderId.has(c.order_id)) {
      activeClaimByOrderId.set(c.order_id, c)
    }

    if (c.status === 'requested') {
      claimRequested++
      activeClaimOrderIds.add(c.order_id)
    } else if (c.status === 'reviewing') {
      claimReviewing++
      activeClaimOrderIds.add(c.order_id)
    } else if (c.status === 'return_requested' || c.status === 'return_received') {
      claimReturnWaiting++
      activeClaimOrderIds.add(c.order_id)
    } else if (c.status === 'approved' || c.status === 'refund_processing') {
      claimApprovedWaitingRefund++
      activeClaimOrderIds.add(c.order_id)
    } else if (c.status === 'completed') {
      claimCompleted++
    }
  }
  const claimActiveTotal =
    claimRequested + claimReviewing + claimReturnWaiting + claimApprovedWaitingRefund

  // 일별 매출 추이 버킷 초기화 (최근 30일)
  const dailyMap = new Map<string, DailySalesPoint>()
  for (const d of keys30d) {
    dailyMap.set(d, {
      date: d,
      label: `${d.slice(5, 7)}/${d.slice(8, 10)}`,
      paidAmount: 0,
      refundedAmount: 0,
      netSales: 0,
      orderCount: 0,
    })
  }

  let todayPaidAmount = 0
  let todayRefundedAmount = 0
  let todayRefundCount = 0
  let monthPaidAmount = 0
  let monthRefundedAmount = 0
  let periodPaidAmount = 0
  let periodRefundedAmount = 0
  let paidOrderCount = 0
  let awaitingDepositCount = 0
  let cancelRequestPendingCount = 0
  let returnRequestPendingCount = 0
  let refundPendingCount = 0
  let shippingFeeTotal = 0
  let fullRefundAmount = 0
  let partialRefundOrderCount = 0
  let partialRefundAmount = 0
  let memberOrders = 0
  let guestOrders = 0

  const typeMap = new Map<ProductTypeBreakdown['type'], ProductTypeBreakdown>([
    ['digital_report', { type: 'digital_report', label: '선천코드 리포트', quantity: 0, salesAmount: 0, orderCount: 0 }],
    ['digital_ebook', { type: 'digital_ebook', label: '전자책', quantity: 0, salesAmount: 0, orderCount: 0 }],
    ['digital_bundle', { type: 'digital_bundle', label: '전자책 번들', quantity: 0, salesAmount: 0, orderCount: 0 }],
    ['physical', { type: 'physical', label: '실물 상품', quantity: 0, salesAmount: 0, orderCount: 0 }],
  ])
  const productRankMap = new Map<string, ProductRankingItem>()
  const payMethodMap = new Map<string, { method: string; label: string; orderCount: number; amount: number }>()

  let reportReceived = 0
  let reportWriting = 0
  let reportPendingReview = 0
  let reportRejected = 0
  let reportApproved = 0
  let reportDelivered = 0

  let shippingPending = 0
  let shippingPreparing = 0
  let shippingShipped = 0
  let shippingDelivered = 0
  let unpaidPhysicalCount = 0
  const refundReviewOrderIds = new Set<string>(activeClaimOrderIds)

  for (const o of scopedOrders) {
    const orderItems = itemsByOrderId.get(o.id) || []
    const orderPayments = (paymentsByOrderId.get(o.id) || []).filter(
      (p) => Boolean(p.is_test) === targetIsTest
    )
    const verifiedPay = orderPayments.find((p) =>
      ['paid', 'cancelled', 'partial_cancelled'].includes(p.status)
    )

    // 주문관리와 동일한 공통 분류 함수로 처리 대기 업무 집계 (중복 집계 방지)
    const activeClaim = activeClaimByOrderId.get(o.id) || null
    const pendingTask = classifyOrderPendingTask(o, activeClaim)
    if (pendingTask === 'WAITING_DEPOSIT') {
      awaitingDepositCount++
    } else if (pendingTask === 'CANCEL_REQUEST') {
      cancelRequestPendingCount++
    } else if (pendingTask === 'RETURN_REQUEST') {
      returnRequestPendingCount++
    } else if (pendingTask === 'REFUND_PENDING') {
      refundPendingCount++
    }

    if (
      o.refund_status &&
      ['requested', 'partial_review_required', 'failed_needs_review'].includes(o.refund_status)
    ) {
      refundReviewOrderIds.add(o.id)
    }

    const hasPhysical = orderItems.some((i) => i.product_type === 'physical')
    const hasReport = orderItems.some((i) => i.product_type === 'digital_report')

    if (hasPhysical && o.payment_status === '결제대기') {
      unpaidPhysicalCount++
    }

    // 검증된 결제 금액 및 일자(KST)
    const isVerifiedPaidRecord =
      Boolean(verifiedPay) ||
      (Boolean(o.deposit_confirmed_at) &&
        ['결제완료', '환불완료', '취소완료'].includes(o.payment_status))

    if (isVerifiedPaidRecord) {
      const paidAmt = verifiedPay ? Number(verifiedPay.amount || 0) : Number(o.total_amount ?? o.amount ?? 0)
      const paidDateKey = toKstDateKey(
        verifiedPay?.verified_at || o.deposit_confirmed_at || o.created_at
      )

      if (paidDateKey === todayKey) {
        todayPaidAmount += paidAmt
      }
      if (paidDateKey && paidDateKey.slice(0, 7) === monthKey) {
        monthPaidAmount += paidAmt
      }
      if (paidDateKey && dailyMap.has(paidDateKey)) {
        const pt = dailyMap.get(paidDateKey)!
        pt.paidAmount += paidAmt
        pt.orderCount += 1
      }
      if (isDateInPeriod(paidDateKey, period, todayKey, start7d, start30d)) {
        periodPaidAmount += paidAmt
        paidOrderCount += 1
        shippingFeeTotal += Number(o.shipping_fee || 0)

        if (o.buyer_type === 'member' || o.user_id) {
          memberOrders += 1
        } else {
          guestOrders += 1
        }

        const methodKey = o.payment_method || 'other'
        const existingMethod = payMethodMap.get(methodKey) || {
          method: methodKey,
          label: translatePayMethod(o.payment_method),
          orderCount: 0,
          amount: 0,
        }
        existingMethod.orderCount += 1
        existingMethod.amount += paidAmt
        payMethodMap.set(methodKey, existingMethod)

        // 상품 유형 및 상품별 매출 (주문 당시 확정 order_items.line_total 기준, 번들 중복 집계 방지)
        const countedTypesForOrder = new Set<ProductTypeBreakdown['type']>()
        const countedProductsForOrder = new Set<string>()
        for (const item of orderItems) {
          const bucket = mapProductTypeBucket(item.product_type)
          const typeStat = typeMap.get(bucket)!
          typeStat.quantity += Number(item.quantity || 0)
          typeStat.salesAmount += Number(item.line_total || 0)
          if (!countedTypesForOrder.has(bucket)) {
            typeStat.orderCount += 1
            countedTypesForOrder.add(bucket)
          }

          const pKey = item.product_id || item.product_slug || item.product_name
          const existingProd = productRankMap.get(pKey) || {
            productKey: pKey,
            productName: item.product_name,
            productType: bucket,
            productTypeLabel: mapProductTypeLabel(bucket),
            quantity: 0,
            salesAmount: 0,
            orderCount: 0,
          }
          existingProd.quantity += Number(item.quantity || 0)
          existingProd.salesAmount += Number(item.line_total || 0)
          if (!countedProductsForOrder.has(pKey)) {
            existingProd.orderCount += 1
            countedProductsForOrder.add(pKey)
          }
          productRankMap.set(pKey, existingProd)
        }
      }
    }

    // 확정 환불 금액 및 일자(KST) — 여러 차례 부분 환불이 발생해도 주문별 누적 환불액을 1회만 차감(중복 차감·결제액 초과 방지)
    const paidCap = verifiedPay
      ? Number(verifiedPay.amount || 0)
      : Number(o.total_amount ?? o.amount ?? 0)
    const hasConfirmedRefundStatus =
      ['환불완료', '취소완료'].includes(o.payment_status) ||
      ['completed', 'refunded', 'partial_refunded', 'partial_review_required'].includes(
        o.refund_status || ''
      )
    const rawCancelledAmt = verifiedPay
      ? Math.max(
          Number(verifiedPay.cancelled_amount || 0),
          hasConfirmedRefundStatus ? Number(o.refund_amount || 0) : 0
        )
      : hasConfirmedRefundStatus
      ? Number(o.refund_amount || 0)
      : 0
    const cancelledAmt = Math.min(Math.max(0, paidCap), Math.max(0, rawCancelledAmt))

    if (cancelledAmt > 0 && isVerifiedPaidRecord) {
      const isPartialRefundOrder =
        o.refund_status === 'partial_refunded' ||
        o.refund_status === 'partial_review_required' ||
        (paidCap > 0 && cancelledAmt < paidCap)
      const fallbackRefundDateKey = toKstDateKey(
        o.refund_completed_at || o.refunded_at || verifiedPay?.updated_at || o.updated_at || o.created_at
      )

      // 회차별 실제 환불 이력(order_claim_requests.actual_refunded_amount + completed_at)이 존재하면 각 확정일별로 분할 집계
      const completedClaims = completedRefundClaimsByOrderId.get(o.id) || []
      const refundEvents: Array<{ dateKey: string | null; amount: number }> = []
      let remainingCap = cancelledAmt
      for (const cl of completedClaims) {
        if (remainingCap <= 0) break
        const amt = Math.min(remainingCap, Math.max(0, Number(cl.actual_refunded_amount || 0)))
        if (amt <= 0) continue
        remainingCap -= amt
        refundEvents.push({
          dateKey: toKstDateKey(cl.completed_at || cl.created_at) || fallbackRefundDateKey,
          amount: amt,
        })
      }
      // 클레임 이력이 없거나(관리자 직접 수동 환불) 클레임 합계 외 잔여 환불액이 있으면 주문 확정일 기준으로 1회 반영 (임의 추정 분할 없음)
      if (remainingCap > 0) {
        refundEvents.push({
          dateKey: fallbackRefundDateKey,
          amount: remainingCap,
        })
      }

      let countedPartialOrderInPeriod = false
      for (const ev of refundEvents) {
        if (ev.dateKey === todayKey) {
          todayRefundedAmount += ev.amount
          todayRefundCount += 1
        }
        if (ev.dateKey && ev.dateKey.slice(0, 7) === monthKey) {
          monthRefundedAmount += ev.amount
        }
        if (ev.dateKey && dailyMap.has(ev.dateKey)) {
          const pt = dailyMap.get(ev.dateKey)!
          pt.refundedAmount += ev.amount
        }
        if (isDateInPeriod(ev.dateKey, period, todayKey, start7d, start30d)) {
          periodRefundedAmount += ev.amount
          if (isPartialRefundOrder) {
            if (!countedPartialOrderInPeriod) {
              partialRefundOrderCount += 1
              countedPartialOrderInPeriod = true
            }
            partialRefundAmount += ev.amount
          } else {
            fullRefundAmount += ev.amount
          }
        }
      }
    }

    // 리포트 제작 관리 현황 (결제완료 & 미환불/부분환불 건, 복수 리포트는 report_fulfillments 개별 건수 기준)
    const isActivePaidFulfillable =
      o.payment_status === '결제완료' &&
      ['paid', 'preparing', 'shipped', 'delivered'].includes(o.order_status || 'paid') &&
      ['none', 'partial_refunded'].includes(o.refund_status || 'none')

    if (isActivePaidFulfillable && hasReport) {
      const orderFulfillments = fulfillmentsByOrderId.get(o.id) || []
      if (orderFulfillments.length > 0) {
        for (const rf of orderFulfillments) {
          const rfReviewStatus = rf.review_status ?? rf.report_review_status ?? null
          const rfDeliveredAt = rf.delivered_at ?? rf.report_delivered_at ?? null
          if (
            rfReviewStatus === 'delivered' ||
            rf.report_status === '발송완료' ||
            Boolean(rfDeliveredAt)
          ) {
            reportDelivered++
          } else if (rfReviewStatus === 'approved') {
            reportApproved++
          } else if (rfReviewStatus === 'rejected') {
            reportRejected++
          } else if (rfReviewStatus === 'pending_review') {
            reportPendingReview++
          } else if (rfReviewStatus === 'writing' || rf.report_status === '작성중') {
            reportWriting++
          } else {
            reportReceived++
          }
        }
      } else {
        if (
          o.report_review_status === 'delivered' ||
          o.report_status === '발송완료' ||
          Boolean(o.report_delivered_at)
        ) {
          reportDelivered++
        } else if (o.report_review_status === 'approved') {
          reportApproved++
        } else if (o.report_review_status === 'rejected') {
          reportRejected++
        } else if (o.report_review_status === 'pending_review') {
          reportPendingReview++
        } else if (o.report_review_status === 'writing' || o.report_status === '작성중') {
          reportWriting++
        } else {
          reportReceived++
        }
      }
    }

    // 실물 상품 배송 현황 (결제완료 & 미환불 & 실물 포함 주문만, 진행 중 취소·반품 신청 건은 배송 대기 제외)
    if (isActivePaidFulfillable && hasPhysical) {
      const s = o.shipping_status || 'pending'
      if (s === 'delivered') shippingDelivered++
      else if (s === 'shipped') shippingShipped++
      else if (!activeClaim) {
        if (s === 'preparing') shippingPreparing++
        else shippingPending++
      }
    }
  }

  for (const pt of dailyMap.values()) {
    pt.netSales = pt.paidAmount - pt.refundedAmount
  }
  const last30Days = keys30d.map((k) => dailyMap.get(k)!)
  const last7Days = keys7d.map((k) => dailyMap.get(k)!)

  // 회원 통계 (관리자 제외 일반 회원 기준)
  const memberProfiles = raw.profiles.filter((p) => p.role !== 'admin')
  const totalMembers = memberProfiles.length
  const newMembers = memberProfiles.filter((p) =>
    isDateInPeriod(toKstDateKey(p.created_at), period, todayKey, start7d, start30d)
  ).length

  // 첫 구매 / 재구매 고객 집계 (STEP 06 유효 구매·고객 식별 로직 재사용 — 실제 운영 데이터 기준)
  const customerValidPurchaseCounts = new Map<string, number>()
  for (const o of raw.orders) {
    const orderForRule = {
      ...o,
      payments: paymentsByOrderId.get(o.id) || [],
    }
    const validTs = resolveValidLivePurchaseTimestampMs(orderForRule)
    if (validTs === null) continue
    const identity = resolveCustomerIdentity(orderForRule)
    if (!identity) continue
    customerValidPurchaseCounts.set(
      identity.key,
      (customerValidPurchaseCounts.get(identity.key) || 0) + 1
    )
  }
  let firstPurchaseCustomers = 0
  let repeatPurchaseCustomers = 0
  for (const cnt of customerValidPurchaseCounts.values()) {
    if (cnt === 1) firstPurchaseCustomers++
    else if (cnt >= 2) repeatPurchaseCustomers++
  }

  const refundReviewNeeded = refundReviewOrderIds.size

  // 상품/전자책/할인/판매준비 상태
  const activeEbookByProductId = new Map<string, DashboardEbookRow>()
  const ebookById = new Map<string, DashboardEbookRow>()
  let missingPdfEbooks = 0

  for (const eb of raw.ebooks) {
    ebookById.set(eb.id, eb)
    if (eb.is_active) {
      if (eb.product_id && !activeEbookByProductId.has(eb.product_id)) {
        activeEbookByProductId.set(eb.product_id, eb)
      }
      if (!eb.storage_path || !eb.storage_path.trim()) {
        missingPdfEbooks++
      }
    }
  }

  const bundleEbooksMap = new Map<string, string[]>()
  for (const bi of raw.bundleItems) {
    const arr = bundleEbooksMap.get(bi.bundle_product_id) || []
    arr.push(bi.ebook_id)
    bundleEbooksMap.set(bi.bundle_product_id, arr)
  }

  let activeProducts = 0
  let inactiveProducts = 0
  let saleActiveProducts = 0
  let saleScheduledProducts = 0
  let notReadyProducts = 0

  for (const prod of raw.products) {
    if (prod.is_active) activeProducts++
    else inactiveProducts++

    const pricing = resolveEffectiveProductPricing(prod, nowMs)
    if (pricing.saleStatus === 'active') saleActiveProducts++
    else if (pricing.saleStatus === 'scheduled') saleScheduledProducts++

    if (prod.is_active) {
      let ready = Number.isInteger(pricing.effectivePrice) && pricing.effectivePrice > 0
      if (ready && prod.type === 'digital_ebook') {
        const eb = activeEbookByProductId.get(prod.id)
        if (!eb || !eb.storage_path || !eb.storage_path.trim()) ready = false
      } else if (ready && (prod.type === 'bundle' || prod.type === 'digital_bundle')) {
        const childIds = bundleEbooksMap.get(prod.id) || []
        if (
          childIds.length === 0 ||
          childIds.some((id) => {
            const eb = ebookById.get(id)
            return !eb || !eb.is_active || !eb.storage_path || !eb.storage_path.trim()
          })
        ) {
          ready = false
        }
      } else if (ready && prod.type === 'physical' && !raw.shippingPolicy.physicalSalesEnabled) {
        ready = false
      }
      if (!ready) notReadyProducts++
    }
  }

  // 이메일 및 다운로드 로그 (발송 서비스 접수 vs 실패 구분, 링크 발급 vs 발급 오류 구분)
  const scopedEmails = raw.emailOutbox.filter((e) => Boolean(e.is_test) === targetIsTest)
  const emailFailed = scopedEmails.filter((e) =>
    ['failed_permanent', 'failed_needs_review', 'provider_unconfigured'].includes(e.status)
  ).length
  const emailRetryWaiting = scopedEmails.filter((e) =>
    ['pending', 'retry_waiting'].includes(e.status)
  ).length
  const emailAcceptedByProvider = scopedEmails.filter(
    (e) => e.status === 'accepted_by_provider'
  ).length

  const downloadLinkFailed = raw.downloadLogs.filter((d) => d.status === 'failed').length
  const downloadLinkIssued = raw.downloadLogs.filter((d) => d.status === 'issued').length

  const recentOrders = [...scopedOrders]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 10)
    .map((o) => ({
      id: o.id,
      merchantUid: o.merchant_uid || o.id.slice(0, 8),
      createdAt: o.created_at,
      productName: o.product_name || o.product_title || '상품',
      totalAmount: Number(o.total_amount ?? o.amount ?? 0),
      paymentMethod: o.payment_method || 'unknown',
      paymentMethodLabel: translatePayMethod(o.payment_method),
      paymentStatus: o.payment_status,
      fulfillmentLabel: summarizeFulfillment(o, itemsByOrderId.get(o.id) || []),
      buyerType: o.buyer_type === 'member' || o.user_id ? '회원' : '비회원',
    }))

  return {
    generatedAt: new Date(nowMs).toISOString(),
    period,
    mode,
    kstToday: todayKey,
    kstMonth: monthKey,
    kpi: {
      todayPaidAmount,
      todayRefundedAmount,
      todayRefundCount,
      todayNetSales: todayPaidAmount - todayRefundedAmount,
      monthPaidAmount,
      monthRefundedAmount,
      monthNetSales: monthPaidAmount - monthRefundedAmount,
      periodPaidAmount,
      periodRefundedAmount,
      periodNetSales: periodPaidAmount - periodRefundedAmount,
      paidOrderCount,
      awaitingDepositCount,
      totalMemberCount: totalMembers,
      newMemberCount: newMembers,
      shippingFeeTotal,
      fullRefundAmount,
      partialRefundOrderCount,
      partialRefundAmount,
    },
    trends: {
      last7Days,
      last30Days,
    },
    breakdown: {
      byProductType: Array.from(typeMap.values()),
      topProducts: Array.from(productRankMap.values())
        .sort((a, b) => b.salesAmount - a.salesAmount || b.quantity - a.quantity)
        .slice(0, 10),
      byBuyerType: {
        memberOrders,
        guestOrders,
      },
      byPaymentMethod: Array.from(payMethodMap.values()).sort((a, b) => b.amount - a.amount),
    },
    reports: {
      received: reportReceived,
      writing: reportWriting,
      pending_review: reportPendingReview,
      rejected: reportRejected,
      approved: reportApproved,
      delivered: reportDelivered,
      totalActive:
        reportReceived +
        reportWriting +
        reportPendingReview +
        reportRejected +
        reportApproved +
        reportDelivered,
    },
    shipping: {
      physicalSalesEnabled: raw.shippingPolicy.physicalSalesEnabled,
      pending: shippingPending,
      preparing: shippingPreparing,
      shipped: shippingShipped,
      delivered: shippingDelivered,
      unpaidPhysicalCount,
      totalShippable: shippingPending + shippingPreparing + shippingShipped + shippingDelivered,
    },
    claims: {
      requested: claimRequested,
      reviewing: claimReviewing,
      returnWaiting: claimReturnWaiting,
      approvedWaitingRefund: claimApprovedWaitingRefund,
      completed: claimCompleted,
      activeTotal: claimActiveTotal,
    },
    pendingTasks: {
      awaitingDeposit: awaitingDepositCount,
      shippingPending: shippingPending + shippingPreparing,
      reportReceived,
      reportPendingReview,
      cancelRequest: cancelRequestPendingCount,
      returnRequest: returnRequestPendingCount,
      refundPending: refundPendingCount,
    },
    catalogAndCustomers: {
      totalMembers,
      newMembers,
      memberOrders,
      guestOrders,
      firstPurchaseCustomers,
      repeatPurchaseCustomers,
      activeProducts,
      inactiveProducts,
      saleActiveProducts,
      saleScheduledProducts,
      missingPdfEbooks,
      notReadyProducts,
    },
    alerts: {
      awaitingDeposit: awaitingDepositCount,
      reportReceived,
      reportPendingReview,
      shippingPending,
      refundReviewNeeded,
      emailFailed,
      emailRetryWaiting,
      emailAcceptedByProvider,
      downloadLinkFailed,
      downloadLinkIssued,
      notReadyProducts,
    },
    recentOrders,
    counts: {
      legacyOrderCount: legacyOrders.length,
      testOrderCount: testOrders.length,
    },
  }
}
