if (typeof window !== 'undefined') {
  throw new Error('lib/server/admin-orders-service must only be used on the server')
}

export type OrderScopeMode = 'live' | 'test' | 'legacy'
export type OrderStatusFilter =
  | 'ALL'
  | 'PAID'
  | 'WAITING_DEPOSIT'
  | 'SHIPPING_PENDING'
  | 'SHIPPING_IN_PROGRESS'
  | 'SHIPPING_DELIVERED'
  | 'CANCELLED_REFUNDED'
export type OrderProductTypeFilter = 'ALL' | 'EBOOK' | 'REPORT' | 'PHYSICAL'
export type OrderPurchaseTypeFilter = 'ALL' | 'FIRST' | 'REPEAT'
export type OrderPendingTaskType =
  | 'WAITING_DEPOSIT'
  | 'CANCEL_REQUEST'
  | 'RETURN_REQUEST'
  | 'REFUND_PENDING'
export type OrderPendingTaskFilter = 'NONE' | OrderPendingTaskType

export interface AdminOrderItemLite {
  id?: string
  product_name?: string
  product_type?: string
  quantity?: number
  line_total?: number
  fulfillment_status?: string
}

export interface AdminOrderPaymentLite {
  id?: string
  status?: string | null
  amount?: number | null
  cancelled_amount?: number | null
  verified_at?: string | null
  created_at?: string | null
  is_test?: boolean | null
}

export interface AdminOrderRawRow extends Record<string, unknown> {
  id: string
  created_at: string
  user_id?: string | null
  buyer_type?: string | null
  customer_name?: string | null
  customer_email?: string | null
  customer_phone?: string | null
  payment_method?: string | null
  payment_status?: string | null
  order_status?: string | null
  refund_status?: string | null
  refund_amount?: number | null
  total_amount?: number | null
  amount?: number | null
  deposit_confirmed_at?: string | null
  shipping_status?: string | null
  report_status?: string | null
  report_review_status?: string | null
  report_delivered_at?: string | null
  is_test?: boolean | null
  is_legacy?: boolean | null
  order_items?: AdminOrderItemLite[]
  payments?: AdminOrderPaymentLite[]
  active_claim?: {
    id: string
    claim_number: string
    request_type: string
    status: string
    reason_category: string
    created_at: string
  } | null
}

export interface EnrichedAdminOrderRow extends AdminOrderRawRow {
  purchase_kind: 'first' | 'repeat' | null
  purchase_sequence: number | null
  customer_purchase_count: number | null
  customer_identity_basis: 'member_id' | 'guest_email' | null
  pending_task: OrderPendingTaskType | null
}

export interface AdminOrdersQueryParams {
  mode: OrderScopeMode
  status: OrderStatusFilter
  productType: OrderProductTypeFilter
  purchaseType: OrderPurchaseTypeFilter
  task?: OrderPendingTaskFilter
  claimOnly?: boolean
}

export interface AdminOrdersPendingTaskCounts {
  WAITING_DEPOSIT: number
  CANCEL_REQUEST: number
  RETURN_REQUEST: number
  REFUND_PENDING: number
}

export interface AdminOrdersSummaryResult {
  mode: OrderScopeMode
  status: OrderStatusFilter
  productType: OrderProductTypeFilter
  purchaseType: OrderPurchaseTypeFilter
  task: OrderPendingTaskFilter
  claimOnly?: boolean
  pendingClaimCount: number
  pendingTaskCounts: AdminOrdersPendingTaskCounts
  orders: EnrichedAdminOrderRow[]
  filteredTotal: number
  modeCounts: {
    live: number
    test: number
    legacy: number
  }
  statusCounts: Record<OrderStatusFilter, number>
  productTypeCounts: Record<OrderProductTypeFilter, number>
  purchaseTypeCounts: Record<OrderPurchaseTypeFilter, number>
  // 기존 UI·클라이언트 하위 호환용 평탄화 건수
  counts: Record<string, number>
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isLegacyOrder(o: AdminOrderRawRow): boolean {
  return o.is_legacy === true || o.payment_method === 'legacy'
}

export function hasPhysicalItem(o: AdminOrderRawRow): boolean {
  return (o.order_items || []).some((i) => i.product_type === 'physical')
}

export function hasReportItem(o: AdminOrderRawRow): boolean {
  return (o.order_items || []).some((i) => i.product_type === 'digital_report')
}

export function hasEbookItem(o: AdminOrderRawRow): boolean {
  return (o.order_items || []).some((i) =>
    ['digital_ebook', 'bundle', 'digital_bundle'].includes(i.product_type || '')
  )
}

export function isActivePaidFulfillable(o: AdminOrderRawRow): boolean {
  return (
    o.payment_status === '결제완료' &&
    ['paid', 'preparing', 'shipped', 'delivered'].includes(o.order_status || 'paid') &&
    (o.refund_status || 'none') === 'none'
  )
}

export interface OrderClaimLite {
  request_type?: string | null
  status?: string | null
}

const ACTIVE_CLAIM_STATUS_SET = new Set([
  'requested',
  'reviewing',
  'approved',
  'return_requested',
  'return_received',
  'refund_processing',
])

const ORDER_REFUND_PENDING_STATUS_SET = new Set([
  'requested',
  'partial_review_required',
  'failed_needs_review',
])

/**
 * 주문 1건에 대해 현재 관리자가 처리해야 할 미처리 업무 1가지를 상호 배타적으로 분류한다.
 * 주문관리와 대시보드가 동일한 함수를 사용하여 중복 집계 및 건수 불일치를 방지한다.
 *
 * 1) CANCEL_REQUEST: 미입금 취소 신청(접수~승인) 또는 결제완료 취소 신청(접수·검토 단계)
 * 2) RETURN_REQUEST: 반품 신청(접수·검토·회수 대기 단계)
 * 3) REFUND_PENDING: 환불 실행 대기(취소 승인·반품 회수 완료·디지털 환불 신청·환불 진행중·주문 환불 검토 필요)
 * 4) WAITING_DEPOSIT: 진행 중인 취소/반품/환불 신청이 없는 일반 무통장 입금 확인 대기
 */
export function classifyOrderPendingTask(
  o: Pick<AdminOrderRawRow, 'payment_method' | 'payment_status' | 'refund_status' | 'active_claim'>,
  overrideActiveClaim?: OrderClaimLite | null
): OrderPendingTaskType | null {
  const claim = overrideActiveClaim !== undefined ? overrideActiveClaim : o.active_claim
  const claimStatus = (claim?.status || '').trim()
  const claimType = (claim?.request_type || '').trim()
  const hasActiveClaim = Boolean(claim && ACTIVE_CLAIM_STATUS_SET.has(claimStatus))

  if (hasActiveClaim) {
    if (claimType === 'cancel_unpaid') {
      if (['requested', 'reviewing', 'approved'].includes(claimStatus)) {
        return 'CANCEL_REQUEST'
      }
    }
    if (claimType === 'cancel') {
      if (['requested', 'reviewing'].includes(claimStatus)) {
        return 'CANCEL_REQUEST'
      }
      if (['approved', 'refund_processing'].includes(claimStatus)) {
        return 'REFUND_PENDING'
      }
    }
    if (claimType === 'return_refund') {
      if (['requested', 'reviewing', 'return_requested'].includes(claimStatus)) {
        return 'RETURN_REQUEST'
      }
      if (['return_received', 'approved', 'refund_processing'].includes(claimStatus)) {
        return 'REFUND_PENDING'
      }
    }
    if (claimType === 'refund') {
      if (['requested', 'reviewing', 'approved', 'refund_processing'].includes(claimStatus)) {
        return 'REFUND_PENDING'
      }
    }
    // 예외적 활성 신청 유형이더라도 환불 대기로 안전 분류
    return 'REFUND_PENDING'
  }

  if (ORDER_REFUND_PENDING_STATUS_SET.has((o.refund_status || '').trim())) {
    return 'REFUND_PENDING'
  }

  if (o.payment_method === 'bank_transfer_manual' && o.payment_status === '결제대기') {
    return 'WAITING_DEPOSIT'
  }

  return null
}

export function isWaitingDeposit(
  o: AdminOrderRawRow,
  overrideActiveClaim?: OrderClaimLite | null
): boolean {
  return classifyOrderPendingTask(o, overrideActiveClaim) === 'WAITING_DEPOSIT'
}

export function isShippingPending(
  o: AdminOrderRawRow,
  overrideActiveClaim?: OrderClaimLite | null
): boolean {
  if (!isActivePaidFulfillable(o) || !hasPhysicalItem(o)) return false
  const claim = overrideActiveClaim !== undefined ? overrideActiveClaim : o.active_claim
  if (claim && ACTIVE_CLAIM_STATUS_SET.has((claim.status || '').trim())) {
    return false
  }
  const s = o.shipping_status || 'pending'
  return s === 'pending' || s === 'preparing'
}

export function isShippingInProgress(o: AdminOrderRawRow): boolean {
  return isActivePaidFulfillable(o) && hasPhysicalItem(o) && o.shipping_status === 'shipped'
}

export function isShippingDelivered(o: AdminOrderRawRow): boolean {
  return isActivePaidFulfillable(o) && hasPhysicalItem(o) && o.shipping_status === 'delivered'
}

export function isCancelledOrRefunded(o: AdminOrderRawRow): boolean {
  return (
    ['취소완료', '환불완료'].includes(o.payment_status || '') ||
    ['refunded', 'partial_refunded', 'requested', 'partial_review_required', 'failed_needs_review'].includes(
      o.refund_status || 'none'
    )
  )
}

/**
 * 고객 식별 키 생성 (안 A):
 * - 회원: 고유 user_id 기준 (member:<user_id>)
 * - 비회원: 앞뒤 공백 제거 + 소문자 변환한 유효 이메일 기준 (guest:<email>)
 * - 회원과 비회원은 키 공간을 분리해 임의 통합하지 않으며, 이름·연락처만으로 병합하지 않는다.
 */
export function resolveCustomerIdentity(o: AdminOrderRawRow): {
  key: string
  basis: 'member_id' | 'guest_email'
} | null {
  const userId = typeof o.user_id === 'string' ? o.user_id.trim() : ''
  if (userId) {
    return { key: `member:${userId}`, basis: 'member_id' }
  }

  // 비회원 주문: 유효한 이메일 형식인 경우에만 동일 비회원 고객으로 집계
  const email = typeof o.customer_email === 'string' ? o.customer_email.trim().toLowerCase() : ''
  if (email && EMAIL_REGEX.test(email)) {
    return { key: `guest:${email}`, basis: 'guest_email' }
  }

  return null
}

/**
 * 실제 운영 유효 구매 주문 여부 및 실제 결제 완료 시각(ms)을 계산한다.
 * - 테스트·레거시 주문 제외
 * - 입금대기·결제실패·취소완료·전액환불완료 제외
 * - 부분환불(partial_refunded)은 실제 결제 승인 이력이 확인되고 유효 잔액이 남은 경우에만 포함
 * - 환불 신청/처리중(requested 등)은 아직 환불 완료가 아니므로 결제 승인 이력과 잔액 확인 시 유효 구매 유지
 * - 결제 승인 이력이 여러 건이면 실제 운영(is_test=false)의 유효 승인(paid/partial_cancelled) 중 최초 승인 시각 사용
 * - 무통장입금은 실제 입금 확인 시점(deposit_confirmed_at) 우선 사용
 * - 결제 승인 이력 및 입금 확인 시점을 모두 확인할 수 없는 경우 created_at을 임의로 결제 완료 시각으로 간주하지 않음
 */
export function resolveValidLivePurchaseTimestampMs(o: AdminOrderRawRow): number | null {
  if (isLegacyOrder(o) || Boolean(o.is_test)) {
    return null
  }

  const payStatus = (o.payment_status || '').trim()
  const orderStatus = (o.order_status || '').trim()
  const refundStatus = (o.refund_status || 'none').trim()

  // 미결제·취소·전액환불·결제실패 제외
  if (
    ['결제대기', '입금대기', '결제실패', '취소완료', '환불완료'].includes(payStatus) ||
    ['pending', 'cancelled', 'refunded', 'failed'].includes(orderStatus) ||
    refundStatus === 'refunded'
  ) {
    return null
  }

  // 실제 운영 결제 승인 기록 필터링
  const liveValidPayments = (o.payments || []).filter(
    (p) => !Boolean(p.is_test) && ['paid', 'partial_cancelled'].includes((p.status || '').trim())
  )

  // 결제 완료 시점 결정
  let effectivePaidAtIso: string | null = null
  if (o.payment_method === 'bank_transfer_manual') {
    if (o.deposit_confirmed_at) {
      effectivePaidAtIso = o.deposit_confirmed_at
    } else if (liveValidPayments.length > 0) {
      const sortedPays = [...liveValidPayments].sort((a, b) => {
        const am = Date.parse(a.verified_at || a.created_at || '') || Number.MAX_SAFE_INTEGER
        const bm = Date.parse(b.verified_at || b.created_at || '') || Number.MAX_SAFE_INTEGER
        return am - bm
      })
      effectivePaidAtIso = sortedPays[0]?.verified_at || sortedPays[0]?.created_at || null
    }
  } else {
    if (liveValidPayments.length > 0) {
      const sortedPays = [...liveValidPayments].sort((a, b) => {
        const am = Date.parse(a.verified_at || a.created_at || '') || Number.MAX_SAFE_INTEGER
        const bm = Date.parse(b.verified_at || b.created_at || '') || Number.MAX_SAFE_INTEGER
        return am - bm
      })
      effectivePaidAtIso = sortedPays[0]?.verified_at || sortedPays[0]?.created_at || null
    } else if (o.deposit_confirmed_at) {
      effectivePaidAtIso = o.deposit_confirmed_at
    }
  }

  // 결제 승인 이력 또는 입금 확인 시점이 확인되지 않으면 유효 구매에서 제외
  if (!effectivePaidAtIso) {
    return null
  }

  const paidMs = Date.parse(effectivePaidAtIso)
  if (!Number.isFinite(paidMs)) {
    return null
  }

  // 유효 잔액 검증 (부분 환불 또는 전액 환불 금액 확인)
  const grossAmount = Number(
    liveValidPayments[0]?.amount ?? o.total_amount ?? o.amount ?? 0
  )
  const cancelledFromPayment = liveValidPayments.reduce(
    (sum, p) => sum + Math.max(0, Number(p.cancelled_amount || 0)),
    0
  )
  const refundedAmount = Math.max(Number(o.refund_amount || 0), cancelledFromPayment)
  const remainingAmount = grossAmount - refundedAmount

  if (grossAmount > 0 && remainingAmount <= 0) {
    return null
  }

  // payment_status가 '결제완료'가 아니면서 부분환불 상태도 아닌 경우 제외
  if (payStatus !== '결제완료' && refundStatus !== 'partial_refunded') {
    return null
  }

  return paidMs
}

function matchesStatusFilter(o: EnrichedAdminOrderRow, status: OrderStatusFilter): boolean {
  switch (status) {
    case 'ALL':
      return true
    case 'PAID':
      return o.payment_status === '결제완료'
    case 'WAITING_DEPOSIT':
      return isWaitingDeposit(o)
    case 'SHIPPING_PENDING':
      return isShippingPending(o)
    case 'SHIPPING_IN_PROGRESS':
      return isShippingInProgress(o)
    case 'SHIPPING_DELIVERED':
      return isShippingDelivered(o)
    case 'CANCELLED_REFUNDED':
      return isCancelledOrRefunded(o)
  }
}

function matchesProductTypeFilter(o: EnrichedAdminOrderRow, productType: OrderProductTypeFilter): boolean {
  switch (productType) {
    case 'ALL':
      return true
    case 'EBOOK':
      return hasEbookItem(o)
    case 'REPORT':
      return hasReportItem(o)
    case 'PHYSICAL':
      return hasPhysicalItem(o)
  }
}

function matchesPurchaseTypeFilter(o: EnrichedAdminOrderRow, purchaseType: OrderPurchaseTypeFilter): boolean {
  switch (purchaseType) {
    case 'ALL':
      return true
    case 'FIRST':
      return o.purchase_kind === 'first'
    case 'REPEAT':
      return o.purchase_kind === 'repeat'
  }
}

/**
 * 구형 단일 filter 파라미터와 신규 복합 파라미터(mode/status/productType/purchaseType)를 모두 파싱한다.
 */
export function normalizeAdminOrdersQueryParams(searchParams: URLSearchParams): AdminOrdersQueryParams {
  const rawMode = (searchParams.get('mode') || '').trim().toLowerCase()
  const rawFilter = (searchParams.get('filter') || '').trim().toUpperCase()
  const rawStatus = (searchParams.get('status') || '').trim().toUpperCase()
  const rawProductType = (searchParams.get('productType') || '').trim().toUpperCase()
  const rawPurchaseType = (searchParams.get('purchaseType') || '').trim().toUpperCase()

  let mode: OrderScopeMode =
    rawMode === 'test' ? 'test' : rawMode === 'legacy' ? 'legacy' : 'live'

  let status: OrderStatusFilter = 'ALL'
  let productType: OrderProductTypeFilter = 'ALL'
  let purchaseType: OrderPurchaseTypeFilter = 'ALL'

  const validStatuses: OrderStatusFilter[] = [
    'ALL',
    'PAID',
    'WAITING_DEPOSIT',
    'SHIPPING_PENDING',
    'SHIPPING_IN_PROGRESS',
    'SHIPPING_DELIVERED',
    'CANCELLED_REFUNDED',
  ]
  const validProductTypes: OrderProductTypeFilter[] = ['ALL', 'EBOOK', 'REPORT', 'PHYSICAL']
  const validPurchaseTypes: OrderPurchaseTypeFilter[] = ['ALL', 'FIRST', 'REPEAT']

  // 기존 단일 filter 파라미터 하위 호환 (대시보드 링크 등)
  if (rawFilter) {
    if (rawFilter === 'LEGACY') {
      mode = 'legacy'
    } else if (rawFilter === 'TEST') {
      mode = 'test'
    } else if (rawFilter === 'EBOOK' || rawFilter === 'REPORT' || rawFilter === 'PHYSICAL') {
      productType = rawFilter as OrderProductTypeFilter
    } else if (validStatuses.includes(rawFilter as OrderStatusFilter)) {
      status = rawFilter as OrderStatusFilter
    }
  }

  // 명시적 신규 파라미터가 있으면 우선 적용
  if (rawStatus && validStatuses.includes(rawStatus as OrderStatusFilter)) {
    status = rawStatus as OrderStatusFilter
  }
  if (rawProductType && validProductTypes.includes(rawProductType as OrderProductTypeFilter)) {
    productType = rawProductType as OrderProductTypeFilter
  }
  if (rawPurchaseType && validPurchaseTypes.includes(rawPurchaseType as OrderPurchaseTypeFilter)) {
    purchaseType = rawPurchaseType as OrderPurchaseTypeFilter
  }

  // 테스트·레거시 모드에서는 실제 운영 구매 구분 필터 비활성화
  if (mode !== 'live') {
    purchaseType = 'ALL'
  }

  const rawClaimStatus = (searchParams.get('claimStatus') || '').trim().toUpperCase()
  const claimOnly = rawClaimStatus === 'PENDING'

  const rawTask = (searchParams.get('task') || '').trim().toUpperCase()
  const validTasks: OrderPendingTaskFilter[] = [
    'NONE',
    'WAITING_DEPOSIT',
    'CANCEL_REQUEST',
    'RETURN_REQUEST',
    'REFUND_PENDING',
  ]
  const task: OrderPendingTaskFilter = validTasks.includes(rawTask as OrderPendingTaskFilter)
    ? (rawTask as OrderPendingTaskFilter)
    : 'NONE'

  return claimOnly
    ? { mode, status, productType, purchaseType, task, claimOnly: true }
    : { mode, status, productType, purchaseType, task }
}

/**
 * 전체 주문 데이터를 받아:
 * 1) 실제 운영 유효 구매 이력을 고객별 실제 구매 시점 순으로 선집계하여 첫 구매·재구매·누적 횟수 부여
 * 2) 각 필터 그룹별 교차 건수(자기 그룹 선택 제외, 나머지 조건 반영) 계산
 * 3) 최종 복합 필터 적용 주문 목록 반환
 */
export function computeAdminOrdersView(
  allRawRows: AdminOrderRawRow[],
  params: AdminOrdersQueryParams
): AdminOrdersSummaryResult {
  const legacyRaw = allRawRows.filter(isLegacyOrder)
  const testRaw = allRawRows.filter((o) => !isLegacyOrder(o) && Boolean(o.is_test))
  const liveRaw = allRawRows.filter((o) => !isLegacyOrder(o) && !Boolean(o.is_test))

  // 1) 실제 운영 전체 주문 기준 고객별 유효 구매 이력 선집계
  const validOrdersByCustomer = new Map<
    string,
    Array<{ orderId: string; paidMs: number; createdMs: number; basis: 'member_id' | 'guest_email' }>
  >()

  for (const o of liveRaw) {
    const paidMs = resolveValidLivePurchaseTimestampMs(o)
    if (paidMs === null) continue
    const identity = resolveCustomerIdentity(o)
    if (!identity) continue
    const list = validOrdersByCustomer.get(identity.key) || []
    list.push({
      orderId: o.id,
      paidMs,
      createdMs: Date.parse(o.created_at || '') || 0,
      basis: identity.basis,
    })
    validOrdersByCustomer.set(identity.key, list)
  }

  const purchaseMetaByOrderId = new Map<
    string,
    {
      purchase_kind: 'first' | 'repeat'
      purchase_sequence: number
      customer_purchase_count: number
      customer_identity_basis: 'member_id' | 'guest_email'
    }
  >()

  for (const list of validOrdersByCustomer.values()) {
    list.sort((a, b) => a.paidMs - b.paidMs || a.createdMs - b.createdMs || a.orderId.localeCompare(b.orderId))
    const totalCount = list.length
    list.forEach((entry, idx) => {
      purchaseMetaByOrderId.set(entry.orderId, {
        purchase_kind: idx === 0 ? 'first' : 'repeat',
        purchase_sequence: idx + 1,
        customer_purchase_count: totalCount,
        customer_identity_basis: entry.basis,
      })
    })
  }

  const enrichRow = (o: AdminOrderRawRow, allowPurchaseMeta: boolean): EnrichedAdminOrderRow => {
    const meta = allowPurchaseMeta ? purchaseMetaByOrderId.get(o.id) : undefined
    // 내부 payments 배열은 응답 페이로드 비대화 방지를 위해 제외
    const { payments: _omitPayments, ...rest } = o
    return {
      ...rest,
      purchase_kind: meta?.purchase_kind ?? null,
      purchase_sequence: meta?.purchase_sequence ?? null,
      customer_purchase_count: meta?.customer_purchase_count ?? null,
      customer_identity_basis: meta?.customer_identity_basis ?? null,
      pending_task: classifyOrderPendingTask(o),
    }
  }

  const liveEnriched = liveRaw.map((o) => enrichRow(o, true))
  const testEnriched = testRaw.map((o) => enrichRow(o, false))
  const legacyEnriched = legacyRaw.map((o) => enrichRow(o, false))

  const scopedRows =
    params.mode === 'test' ? testEnriched : params.mode === 'legacy' ? legacyEnriched : liveEnriched

  const effectivePurchaseType: OrderPurchaseTypeFilter = params.mode === 'live' ? params.purchaseType : 'ALL'

  // 2) 교차 필터링 건수 계산 (각 그룹 자체 선택은 제외하고 나머지 조건 적용)
  const baseForStatus = scopedRows.filter(
    (o) => matchesProductTypeFilter(o, params.productType) && matchesPurchaseTypeFilter(o, effectivePurchaseType)
  )
  const statusCounts: Record<OrderStatusFilter, number> = {
    ALL: baseForStatus.length,
    PAID: baseForStatus.filter((o) => matchesStatusFilter(o, 'PAID')).length,
    WAITING_DEPOSIT: baseForStatus.filter((o) => matchesStatusFilter(o, 'WAITING_DEPOSIT')).length,
    SHIPPING_PENDING: baseForStatus.filter((o) => matchesStatusFilter(o, 'SHIPPING_PENDING')).length,
    SHIPPING_IN_PROGRESS: baseForStatus.filter((o) => matchesStatusFilter(o, 'SHIPPING_IN_PROGRESS')).length,
    SHIPPING_DELIVERED: baseForStatus.filter((o) => matchesStatusFilter(o, 'SHIPPING_DELIVERED')).length,
    CANCELLED_REFUNDED: baseForStatus.filter((o) => matchesStatusFilter(o, 'CANCELLED_REFUNDED')).length,
  }

  const baseForProductType = scopedRows.filter(
    (o) => matchesStatusFilter(o, params.status) && matchesPurchaseTypeFilter(o, effectivePurchaseType)
  )
  const productTypeCounts: Record<OrderProductTypeFilter, number> = {
    ALL: baseForProductType.length,
    EBOOK: baseForProductType.filter((o) => matchesProductTypeFilter(o, 'EBOOK')).length,
    REPORT: baseForProductType.filter((o) => matchesProductTypeFilter(o, 'REPORT')).length,
    PHYSICAL: baseForProductType.filter((o) => matchesProductTypeFilter(o, 'PHYSICAL')).length,
  }

  const baseForPurchaseType = scopedRows.filter(
    (o) => matchesStatusFilter(o, params.status) && matchesProductTypeFilter(o, params.productType)
  )
  const purchaseTypeCounts: Record<OrderPurchaseTypeFilter, number> =
    params.mode === 'live'
      ? {
          ALL: baseForPurchaseType.length,
          FIRST: baseForPurchaseType.filter((o) => matchesPurchaseTypeFilter(o, 'FIRST')).length,
          REPEAT: baseForPurchaseType.filter((o) => matchesPurchaseTypeFilter(o, 'REPEAT')).length,
        }
      : {
          ALL: baseForPurchaseType.length,
          FIRST: 0,
          REPEAT: 0,
        }

  const pendingClaimCount = scopedRows.filter((o) => Boolean(o.active_claim)).length
  const pendingTaskCounts: AdminOrdersPendingTaskCounts = {
    WAITING_DEPOSIT: scopedRows.filter((o) => o.pending_task === 'WAITING_DEPOSIT').length,
    CANCEL_REQUEST: scopedRows.filter((o) => o.pending_task === 'CANCEL_REQUEST').length,
    RETURN_REQUEST: scopedRows.filter((o) => o.pending_task === 'RETURN_REQUEST').length,
    REFUND_PENDING: scopedRows.filter((o) => o.pending_task === 'REFUND_PENDING').length,
  }
  const effectiveTask: OrderPendingTaskFilter = params.task || 'NONE'

  // 3) 최종 필터링 결과
  const filteredRows = scopedRows.filter(
    (o) =>
      matchesStatusFilter(o, params.status) &&
      matchesProductTypeFilter(o, params.productType) &&
      matchesPurchaseTypeFilter(o, effectivePurchaseType) &&
      (effectiveTask === 'NONE' || o.pending_task === effectiveTask) &&
      (!params.claimOnly || Boolean(o.active_claim))
  )

  const modeCounts = {
    live: liveEnriched.length,
    test: testEnriched.length,
    legacy: legacyEnriched.length,
  }

  return {
    mode: params.mode,
    status: params.status,
    productType: params.productType,
    purchaseType: effectivePurchaseType,
    task: effectiveTask,
    claimOnly: Boolean(params.claimOnly),
    pendingClaimCount,
    pendingTaskCounts,
    orders: filteredRows,
    filteredTotal: filteredRows.length,
    modeCounts,
    statusCounts,
    productTypeCounts,
    purchaseTypeCounts,
    counts: {
      ...statusCounts,
      EBOOK: productTypeCounts.EBOOK,
      REPORT: productTypeCounts.REPORT,
      PHYSICAL: productTypeCounts.PHYSICAL,
      FIRST: purchaseTypeCounts.FIRST,
      REPEAT: purchaseTypeCounts.REPEAT,
      TEST: modeCounts.test,
      LEGACY: modeCounts.legacy,
    },
  }
}
