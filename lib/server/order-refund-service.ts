import {
  cancelPortOnePayment,
  getPortOnePaymentByImpUid,
  getPortOnePaymentByMerchantUid,
  sanitizePortOnePayload,
  type PortOneV1Payment,
} from './portone'
import { createSupabaseAdminClient } from './supabase-admin'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/order-refund-service must only be used on the server')
}

export class OrderRefundError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, status: number, message: string) {
    super(message)
    this.code = code
    this.status = status
  }
}

export interface BeginPgRefundResult {
  order_id: string
  merchant_uid: string
  payment_id: string
  imp_uid: string
  amount: number
  cancelled_amount: number
  cancelable_amount: number
  target_cancel_amount?: number
  cancel_request_id: string
}

export interface OrderRefundRepo {
  cancelUnpaidOrder(params: {
    orderId: string
    adminUserId: string
    reason: string
    serverIsTest: boolean
  }): Promise<Record<string, unknown>>
  beginPgRefundRequest(params: {
    orderId: string
    adminUserId: string
    reason: string
    serverIsTest: boolean
    requestedCancelAmount?: number | null
    claimId?: string | null
  }): Promise<BeginPgRefundResult>
  fetchPortOnePayment(impUid: string): Promise<PortOneV1Payment | null>
  fetchPortOnePaymentByMerchantUid?(merchantUid: string): Promise<PortOneV1Payment | null>
  getOrderSummaryForCancel?(orderId: string): Promise<{ merchant_uid: string; payment_method: string | null } | null>
  getOrderPgReconcileContext?(orderId: string): Promise<{
    order_id: string
    merchant_uid: string
    imp_uid: string
    amount: number
    refund_reason: string | null
    cancel_request_id: string | null
  } | null>
  recordAuditLog?(params: { orderId: string; adminUserId: string; action: string; note: string }): Promise<void>
  cancelPortOnePayment(params: {
    impUid: string
    merchantUid: string
    amount: number
    checksum: number
    reason: string
  }): Promise<PortOneV1Payment>
  applyVerifiedRefund(params: {
    orderId: string
    impUid: string
    cancelledAmount: number
    totalAmount: number
    isPartial: boolean
    reason: string
    adminUserId: string | null
    sanitizedPayload: Record<string, unknown> | null
    source: 'admin' | 'webhook'
    cancelRequestId?: string | null
    isTest?: boolean | null
    expectedPartialAmount?: number | null
    isFullItemReturn?: boolean
    claimId?: string | null
  }): Promise<Record<string, unknown>>
  markRefundNeedsReview(params: {
    orderId: string
    adminUserId: string | null
    reason: string
    errorDetail: string
    cancelRequestId?: string | null
  }): Promise<void>
  confirmBankTransferRefund(params: {
    orderId: string
    adminUserId: string
    refundAmount: number
    refundBankReference: string
    reason: string
    serverIsTest: boolean
    allowPartial?: boolean
    isFullItemReturn?: boolean
    claimId?: string | null
  }): Promise<Record<string, unknown>>
}

export class SupabaseOrderRefundRepo implements OrderRefundRepo {
  private readonly admin = createSupabaseAdminClient()

  async cancelUnpaidOrder(params: {
    orderId: string
    adminUserId: string
    reason: string
    serverIsTest: boolean
  }) {
    const { data, error } = await this.admin.rpc('cancel_unpaid_order', {
      p_order_id: params.orderId,
      p_admin_user_id: params.adminUserId,
      p_reason: params.reason,
      p_server_is_test: params.serverIsTest,
    })
    if (error) throw new Error(error.message)
    return (data || {}) as Record<string, unknown>
  }

  async beginPgRefundRequest(params: {
    orderId: string
    adminUserId: string
    reason: string
    serverIsTest: boolean
    requestedCancelAmount?: number | null
    claimId?: string | null
  }) {
    const rpcPayload: Record<string, unknown> = {
      p_order_id: params.orderId,
      p_admin_user_id: params.adminUserId,
      p_reason: params.reason,
      p_server_is_test: params.serverIsTest,
    }
    if (params.requestedCancelAmount !== undefined && params.requestedCancelAmount !== null) {
      rpcPayload.p_requested_cancel_amount = params.requestedCancelAmount
    }
    if (params.claimId) {
      rpcPayload.p_claim_id = params.claimId
    }
    const { data, error } = await this.admin.rpc('begin_pg_refund_request', rpcPayload)
    if (error) throw new Error(error.message)
    return data as BeginPgRefundResult
  }

  async fetchPortOnePayment(impUid: string) {
    return getPortOnePaymentByImpUid(impUid)
  }

  async fetchPortOnePaymentByMerchantUid(merchantUid: string) {
    return getPortOnePaymentByMerchantUid(merchantUid)
  }

  async getOrderSummaryForCancel(orderId: string) {
    const { data, error } = await this.admin
      .from('orders')
      .select('merchant_uid, payment_method')
      .eq('id', orderId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    return data as { merchant_uid: string; payment_method: string | null } | null
  }

  async getOrderPgReconcileContext(orderId: string) {
    const { data: order, error: orderErr } = await this.admin
      .from('orders')
      .select('id, merchant_uid, refund_reason')
      .eq('id', orderId)
      .maybeSingle()
    if (orderErr) throw new Error(orderErr.message)
    if (!order) return null

    const { data: payment, error: payErr } = await this.admin
      .from('payments')
      .select('imp_uid, amount, cancel_request_id')
      .eq('order_id', orderId)
      .eq('payment_channel', 'pg_portone')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (payErr) throw new Error(payErr.message)
    if (!payment?.imp_uid) return null

    return {
      order_id: order.id,
      merchant_uid: order.merchant_uid,
      imp_uid: payment.imp_uid,
      amount: payment.amount,
      refund_reason: order.refund_reason,
      cancel_request_id: payment.cancel_request_id,
    }
  }

  async recordAuditLog(params: { orderId: string; adminUserId: string; action: string; note: string }) {
    await this.admin.from('admin_audit_logs').insert({
      admin_user_id: params.adminUserId,
      action: params.action,
      target_table: 'orders',
      target_id: params.orderId,
      note: params.note,
    })
  }

  async cancelPortOnePayment(params: {
    impUid: string
    merchantUid: string
    amount: number
    checksum: number
    reason: string
  }) {
    return cancelPortOnePayment(params)
  }

  async applyVerifiedRefund(params: {
    orderId: string
    impUid: string
    cancelledAmount: number
    totalAmount: number
    isPartial: boolean
    reason: string
    adminUserId: string | null
    sanitizedPayload: Record<string, unknown> | null
    source: 'admin' | 'webhook'
    cancelRequestId?: string | null
    isTest?: boolean | null
    expectedPartialAmount?: number | null
    isFullItemReturn?: boolean
    claimId?: string | null
  }) {
    const rpcPayload: Record<string, unknown> = {
      p_order_id: params.orderId,
      p_imp_uid: params.impUid,
      p_cancelled_amount: params.cancelledAmount,
      p_total_amount: params.totalAmount,
      p_is_partial: params.isPartial,
      p_reason: params.reason,
      p_admin_user_id: params.adminUserId,
      p_sanitized_payload: params.sanitizedPayload,
      p_source: params.source,
      p_cancel_request_id: params.cancelRequestId ?? null,
      p_is_test: params.isTest ?? null,
    }
    if (params.expectedPartialAmount !== undefined && params.expectedPartialAmount !== null) {
      rpcPayload.p_expected_partial_amount = params.expectedPartialAmount
    }
    if (params.isFullItemReturn !== undefined) {
      rpcPayload.p_is_full_item_return = params.isFullItemReturn
    }
    if (params.claimId) {
      rpcPayload.p_claim_id = params.claimId
    }
    const { data, error } = await this.admin.rpc('apply_verified_refund', rpcPayload)
    if (error) throw new Error(error.message)
    return (data || {}) as Record<string, unknown>
  }

  async markRefundNeedsReview(params: {
    orderId: string
    adminUserId: string | null
    reason: string
    errorDetail: string
    cancelRequestId?: string | null
  }) {
    const { error } = await this.admin.rpc('mark_refund_needs_review', {
      p_order_id: params.orderId,
      p_admin_user_id: params.adminUserId,
      p_reason: params.reason,
      p_error_detail: params.errorDetail,
      p_cancel_request_id: params.cancelRequestId ?? null,
    })
    if (error) throw new Error(error.message)
  }

  async confirmBankTransferRefund(params: {
    orderId: string
    adminUserId: string
    refundAmount: number
    refundBankReference: string
    reason: string
    serverIsTest: boolean
    allowPartial?: boolean
    isFullItemReturn?: boolean
    claimId?: string | null
  }) {
    const rpcPayload: Record<string, unknown> = {
      p_order_id: params.orderId,
      p_admin_user_id: params.adminUserId,
      p_refund_amount: params.refundAmount,
      p_refund_bank_reference: params.refundBankReference,
      p_reason: params.reason,
      p_server_is_test: params.serverIsTest,
    }
    if (params.allowPartial !== undefined) {
      rpcPayload.p_allow_partial = params.allowPartial
    }
    if (params.isFullItemReturn !== undefined) {
      rpcPayload.p_is_full_item_return = params.isFullItemReturn
    }
    if (params.claimId) {
      rpcPayload.p_claim_id = params.claimId
    }
    const { data, error } = await this.admin.rpc('confirm_bank_transfer_refund', rpcPayload)
    if (error) throw new Error(error.message)
    return (data || {}) as Record<string, unknown>
  }
}

function mapRpcError(err: unknown): never {
  const msg = err instanceof Error ? err.message : '환불/취소 처리 중 오류가 발생했습니다.'
  if (msg.includes('Unauthorized admin')) {
    throw new OrderRefundError('FORBIDDEN_ADMIN_ONLY', 403, msg)
  }
  if (msg.includes('Order not found') || msg.includes('not found')) {
    throw new OrderRefundError('ORDER_NOT_FOUND', 404, msg)
  }
  if (msg.includes('already refunded') || msg.includes('already in processing')) {
    throw new OrderRefundError('REFUND_CONFLICT', 409, msg)
  }
  if (msg.includes('legacy') || msg.includes('Test/live mode mismatch')) {
    throw new OrderRefundError('REFUND_POLICY_BLOCKED', 400, msg)
  }
  throw new OrderRefundError('REFUND_FAILED', 400, msg)
}

export async function cancelUnpaidOrderService(
  params: { orderId: string; adminUserId: string; reason: string; serverIsTest: boolean },
  repo?: OrderRefundRepo
) {
  const reason = params.reason?.trim()
  if (!reason) {
    throw new OrderRefundError('MISSING_REASON', 400, '취소 사유를 입력해 주세요.')
  }
  if (typeof params.serverIsTest !== 'boolean') {
    throw new OrderRefundError('INVALID_SERVER_MODE', 500, '서버 결제 모드를 확인할 수 없습니다.')
  }
  const resolvedRepo = repo ?? new SupabaseOrderRefundRepo()
  try {
    // 카드·간편결제 대기 주문 취소 전 실제 PG 승인 여부 확인
    if (resolvedRepo.getOrderSummaryForCancel && resolvedRepo.fetchPortOnePaymentByMerchantUid) {
      const summary = await resolvedRepo.getOrderSummaryForCancel(params.orderId)
      if (summary && (summary.payment_method === 'card' || summary.payment_method === 'easy_pay')) {
        const pgPayment = await resolvedRepo.fetchPortOnePaymentByMerchantUid(summary.merchant_uid)
        if (pgPayment && pgPayment.status === 'paid') {
          if (resolvedRepo.recordAuditLog) {
            await resolvedRepo.recordAuditLog({
              orderId: params.orderId,
              adminUserId: params.adminUserId,
              action: 'unpaid_cancel_blocked_pg_paid',
              note: `PG 실제 승인 건(${pgPayment.imp_uid})으로 미입금 취소 차단`,
            })
          }
          throw new OrderRefundError(
            'PG_PAYMENT_ALREADY_PAID',
            409,
            'PortOne에 실제 승인된 결제 내역이 존재하여 미입금 취소를 차단했습니다. 결제 대사 후 환불 절차를 진행해 주세요.'
          )
        }
      }
    }
    return await resolvedRepo.cancelUnpaidOrder({ ...params, reason })
  } catch (err) {
    if (err instanceof OrderRefundError) throw err
    mapRpcError(err)
  }
}

export async function confirmBankTransferRefundService(
  params: {
    orderId: string
    adminUserId: string
    refundAmount: number
    refundBankReference: string
    reason: string
    serverIsTest: boolean
    allowPartial?: boolean
    isFullItemReturn?: boolean
    claimId?: string | null
  },
  repo?: OrderRefundRepo
) {
  const reason = params.reason?.trim()
  const ref = params.refundBankReference?.trim()
  if (!reason) {
    throw new OrderRefundError('MISSING_REASON', 400, '환불 사유를 입력해 주세요.')
  }
  if (!ref) {
    throw new OrderRefundError('MISSING_BANK_REFERENCE', 400, '실제 은행 환불 거래 참조번호를 입력해 주세요.')
  }
  if (!Number.isInteger(params.refundAmount) || params.refundAmount <= 0) {
    throw new OrderRefundError('INVALID_REFUND_AMOUNT', 400, '환불 금액이 올바르지 않습니다.')
  }
  if (typeof params.serverIsTest !== 'boolean') {
    throw new OrderRefundError('INVALID_SERVER_MODE', 500, '서버 결제 모드를 확인할 수 없습니다.')
  }
  const resolvedRepo = repo ?? new SupabaseOrderRefundRepo()
  try {
    return await resolvedRepo.confirmBankTransferRefund({
      ...params,
      reason,
      refundBankReference: ref,
    })
  } catch (err) {
    if (err instanceof OrderRefundError) throw err
    mapRpcError(err)
  }
}

async function reconcilePgPaymentState(
  req: BeginPgRefundResult,
  payment: PortOneV1Payment | null,
  reason: string,
  adminUserId: string,
  serverIsTest: boolean,
  repo: OrderRefundRepo,
  partialOptions?: {
    expectedPartialAmount?: number | null
    isFullItemReturn?: boolean
    claimId?: string | null
  }
) {
  if (!payment) return null
  if (payment.merchant_uid !== req.merchant_uid || payment.imp_uid !== req.imp_uid) {
    throw new OrderRefundError('PORTONE_ORDER_MISMATCH', 409, 'PortOne 결제 정보와 주문번호가 일치하지 않습니다.')
  }

  const cancelAmt = Number(payment.cancel_amount ?? 0)
  if (payment.status === 'cancelled' && cancelAmt === payment.amount) {
    return repo.applyVerifiedRefund({
      orderId: req.order_id,
      impUid: req.imp_uid,
      cancelledAmount: cancelAmt,
      totalAmount: payment.amount,
      isPartial: false,
      reason,
      adminUserId,
      sanitizedPayload: sanitizePortOnePayload(payment),
      source: 'admin',
      cancelRequestId: req.cancel_request_id,
      isTest: serverIsTest,
      claimId: partialOptions?.claimId ?? null,
    })
  }

  if (cancelAmt > 0 && cancelAmt < payment.amount) {
    return repo.applyVerifiedRefund({
      orderId: req.order_id,
      impUid: req.imp_uid,
      cancelledAmount: cancelAmt,
      totalAmount: payment.amount,
      isPartial: true,
      reason,
      adminUserId,
      sanitizedPayload: sanitizePortOnePayload(payment),
      source: 'admin',
      cancelRequestId: req.cancel_request_id,
      isTest: serverIsTest,
      expectedPartialAmount: partialOptions?.expectedPartialAmount ?? null,
      isFullItemReturn: partialOptions?.isFullItemReturn ?? false,
      claimId: partialOptions?.claimId ?? null,
    })
  }

  return null
}

export async function refundPgOrderService(
  params: {
    orderId: string
    adminUserId: string
    reason: string
    serverIsTest: boolean
    refundAmount?: number | null
    isFullItemReturn?: boolean
    claimId?: string | null
  },
  repo?: OrderRefundRepo
) {
  const reason = params.reason?.trim()
  if (!reason) {
    throw new OrderRefundError('MISSING_REASON', 400, '환불 사유를 입력해 주세요.')
  }
  if (typeof params.serverIsTest !== 'boolean') {
    throw new OrderRefundError('INVALID_SERVER_MODE', 500, '서버 결제 모드를 확인할 수 없습니다.')
  }
  if (params.refundAmount !== undefined && params.refundAmount !== null) {
    if (!Number.isInteger(params.refundAmount) || params.refundAmount <= 0) {
      throw new OrderRefundError('INVALID_REFUND_AMOUNT', 400, '환불 금액은 1원 이상의 정수여야 합니다.')
    }
  }
  const resolvedRepo = repo ?? new SupabaseOrderRefundRepo()

  let req: BeginPgRefundResult
  try {
    req = await resolvedRepo.beginPgRefundRequest({
      orderId: params.orderId,
      adminUserId: params.adminUserId,
      reason,
      serverIsTest: params.serverIsTest,
      requestedCancelAmount: params.refundAmount ?? null,
      claimId: params.claimId ?? null,
    })
  } catch (err) {
    if (err instanceof OrderRefundError) throw err
    mapRpcError(err)
  }

  const targetCancelAmount =
    params.refundAmount !== undefined && params.refundAmount !== null
      ? params.refundAmount
      : req.target_cancel_amount ?? req.cancelable_amount

  if (targetCancelAmount <= 0 || targetCancelAmount > req.cancelable_amount) {
    throw new OrderRefundError('INVALID_REFUND_AMOUNT', 400, '환불 요청 금액이 잔여 취소 가능 금액을 초과합니다.')
  }

  const isIntentionalPartial = targetCancelAmount < req.cancelable_amount
  const expectedCumulativeCancelled = req.cancelled_amount + targetCancelAmount
  const partialOptions = {
    expectedPartialAmount: isIntentionalPartial ? expectedCumulativeCancelled : null,
    isFullItemReturn: Boolean(params.isFullItemReturn),
    claimId: params.claimId ?? null,
  }

  // 1) PG 취소 호출 전 PortOne 실제 상태 조회 (이미 취소/부분취소된 건 재취소 방지)
  let currentPg: PortOneV1Payment | null = null
  try {
    currentPg = await resolvedRepo.fetchPortOnePayment(req.imp_uid)
    const preReconciled = await reconcilePgPaymentState(
      req,
      currentPg,
      reason,
      params.adminUserId,
      params.serverIsTest,
      resolvedRepo,
      { claimId: params.claimId ?? null }
    )
    if (preReconciled) return preReconciled
  } catch (err) {
    if (err instanceof OrderRefundError) throw err
    await resolvedRepo.markRefundNeedsReview({
      orderId: req.order_id,
      adminUserId: params.adminUserId,
      reason,
      errorDetail: err instanceof Error ? err.message : 'PORTONE_PRECHECK_FAILED',
      cancelRequestId: req.cancel_request_id,
    })
    throw new OrderRefundError('PG_PRECHECK_FAILED', 502, 'PortOne 결제 상태 조회에 실패했습니다. 관리자 확인이 필요합니다.')
  }

  if (!currentPg || currentPg.status !== 'paid' || currentPg.amount !== req.amount) {
    await resolvedRepo.markRefundNeedsReview({
      orderId: req.order_id,
      adminUserId: params.adminUserId,
      reason,
      errorDetail: `UNEXPECTED_PG_STATE_${currentPg?.status ?? 'NULL'}`,
      cancelRequestId: req.cancel_request_id,
    })
    throw new OrderRefundError('PG_STATE_MISMATCH', 409, 'PortOne 실제 결제 상태가 환불 가능 상태와 일치하지 않아 관리자 확인이 필요합니다.')
  }

  // 2) PortOne V1 취소 요청 (전액 또는 승인된 부분 환불)
  try {
    await resolvedRepo.cancelPortOnePayment({
      impUid: req.imp_uid,
      merchantUid: req.merchant_uid,
      amount: targetCancelAmount,
      checksum: req.cancelable_amount,
      reason,
    })
  } catch (cancelErr) {
    // 네트워크 오류 또는 응답 유실 시 실제 취소 여부를 재조회하여 복구 또는 확인 필요 분리
    try {
      const recovered = await resolvedRepo.fetchPortOnePayment(req.imp_uid)
      const reconciled = await reconcilePgPaymentState(
        req,
        recovered,
        reason,
        params.adminUserId,
        params.serverIsTest,
        resolvedRepo,
        partialOptions
      )
      if (reconciled) return reconciled
    } catch {
      // 재조회마저 실패 시 아래 needs_review로 분리
    }
    await resolvedRepo.markRefundNeedsReview({
      orderId: req.order_id,
      adminUserId: params.adminUserId,
      reason,
      errorDetail: cancelErr instanceof Error ? cancelErr.message : 'PORTONE_CANCEL_ERROR',
      cancelRequestId: req.cancel_request_id,
    })
    throw new OrderRefundError(
      'PG_RESPONSE_UNCERTAIN',
      502,
      'PG 취소 응답이 불명확하여 재취소를 중단하고 관리자 확인 대상으로 분리했습니다.'
    )
  }

  // 3) PG 취소 결과를 서버에서 재조회하여 최종 검증 후 환불완료 및 권한 회수
  try {
    const verifiedAfter = await resolvedRepo.fetchPortOnePayment(req.imp_uid)
    const finalized = await reconcilePgPaymentState(
      req,
      verifiedAfter,
      reason,
      params.adminUserId,
      params.serverIsTest,
      resolvedRepo,
      partialOptions
    )
    if (finalized) return finalized

    await resolvedRepo.markRefundNeedsReview({
      orderId: req.order_id,
      adminUserId: params.adminUserId,
      reason,
      errorDetail: `PG_NOT_CANCELLED_AFTER_CALL_${verifiedAfter?.status ?? 'NULL'}`,
      cancelRequestId: req.cancel_request_id,
    })
    throw new OrderRefundError(
      'PG_CANCEL_NOT_CONFIRMED',
      502,
      'PG 재조회 결과 취소가 확인되지 않아 관리자 확인 대상으로 분리했습니다.'
    )
  } catch (err) {
    if (err instanceof OrderRefundError) throw err
    await resolvedRepo.markRefundNeedsReview({
      orderId: req.order_id,
      adminUserId: params.adminUserId,
      reason,
      errorDetail: err instanceof Error ? err.message : 'DB_APPLY_AFTER_PG_CANCEL_FAILED',
      cancelRequestId: req.cancel_request_id,
    })
    throw new OrderRefundError(
      'DB_APPLY_FAILED_NEEDS_REVIEW',
      500,
      'PG 취소 후 DB 반영 중 오류가 발생하여 관리자 확인 대상으로 분리했습니다.'
    )
  }
}

/**
 * processing / failed_needs_review 상태 주문을 PortOne 재조회만으로 안전하게 복구·대사한다.
 * 재취소(POST /payments/cancel)는 절대 호출하지 않는다.
 */
export async function reconcilePgRefundService(
  params: { orderId: string; adminUserId: string; reason?: string; serverIsTest: boolean },
  repo?: OrderRefundRepo
) {
  if (typeof params.serverIsTest !== 'boolean') {
    throw new OrderRefundError('INVALID_SERVER_MODE', 500, '서버 결제 모드를 확인할 수 없습니다.')
  }
  const resolvedRepo = repo ?? new SupabaseOrderRefundRepo()
  if (!resolvedRepo.getOrderPgReconcileContext) {
    throw new OrderRefundError('RECONCILE_UNSUPPORTED', 500, 'PG 대사 컨텍스트 조회가 지원되지 않습니다.')
  }

  const ctx = await resolvedRepo.getOrderPgReconcileContext(params.orderId)
  if (!ctx) {
    throw new OrderRefundError('ORDER_NOT_FOUND', 404, '대사할 PG 결제 정보를 찾을 수 없습니다.')
  }

  const pgPayment = await resolvedRepo.fetchPortOnePayment(ctx.imp_uid)
  if (!pgPayment) {
    throw new OrderRefundError('PORTONE_PAYMENT_NOT_FOUND', 404, 'PortOne에서 결제 내역을 찾을 수 없습니다.')
  }

  const reason = params.reason?.trim() || ctx.refund_reason || '관리자 PG 상태 대사 복구'
  const reconciled = await reconcilePgPaymentState(
    {
      order_id: ctx.order_id,
      merchant_uid: ctx.merchant_uid,
      payment_id: '',
      imp_uid: ctx.imp_uid,
      amount: ctx.amount,
      cancelled_amount: 0,
      cancelable_amount: ctx.amount,
      cancel_request_id: ctx.cancel_request_id || '',
    },
    pgPayment,
    reason,
    params.adminUserId,
    params.serverIsTest,
    resolvedRepo
  )

  if (reconciled) return reconciled

  return {
    order_id: ctx.order_id,
    merchant_uid: ctx.merchant_uid,
    pg_status: pgPayment.status,
    cancel_amount: pgPayment.cancel_amount ?? 0,
    reconciled: false,
    message: 'PortOne 조회 결과 아직 취소가 확인되지 않았습니다.',
  }
}
