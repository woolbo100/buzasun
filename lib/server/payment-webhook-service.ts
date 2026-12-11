import crypto from 'crypto'
import { sanitizePortOnePayload, type PortOneV1Payment } from './portone'
import {
  verifyPortOnePaymentAgainstOrder,
  resolvePaymentCompleteConfig,
  PaymentCompleteError,
  type OrderForPaymentRecord,
  type PaymentCompleteConfig,
} from './payment-complete-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/payment-webhook-service must only be used on the server')
}

export interface WebhookInput {
  imp_uid: string
  merchant_uid: string
  status: string
  cancellation_id?: string | null
}

export interface ClaimWebhookResult {
  action: 'process' | 'skip_completed' | 'skip_in_progress'
  event_id: string
  claim_token?: string
  attempt_count?: number
  has_verified_cancel?: boolean
}

export interface PaymentWebhookRepo {
  claimEvent(params: {
    impUid: string
    merchantUid: string
    status: string
    payloadHash: string
    sanitizedPayload: Record<string, unknown>
  }): Promise<ClaimWebhookResult>
  finishEvent(params: {
    eventId: string
    claimToken: string
    status: 'completed' | 'failed'
    errorMessage?: string | null
    verifiedCancel?: boolean
    orderId?: string | null
  }): Promise<{ updated: boolean; stale_claim: boolean; order_already_paid?: boolean }>
  findOrderByMerchantUid(merchantUid: string): Promise<OrderForPaymentRecord | null>
  fetchPortOnePayment(impUid: string): Promise<PortOneV1Payment | null>
  recordAuditLog(params: {
    action: string
    orderId: string | null
    details: Record<string, unknown>
  }): Promise<void>
  applyVerifiedPayment(params: {
    orderId: string
    impUid: string
    merchantUid: string
    pgProvider: string
    payMethod: 'card' | 'easy_pay'
    paidAmount: number
    isTest: boolean
    sanitizedPayload: Record<string, unknown>
  }): Promise<void>
  applyVerifiedRefund?(params: {
    orderId: string
    impUid: string
    cancelledAmount: number
    totalAmount: number
    isPartial: boolean
    reason: string
    isTest: boolean
    sanitizedPayload: Record<string, unknown>
  }): Promise<void>
}

export interface WebhookProcessResult {
  httpStatus: number
  ok: boolean
  outcome: string
  appliedExternalRefund?: boolean
}

const ALLOWED_WEBHOOK_STATUSES = new Set(['paid', 'ready', 'failed', 'cancelled'])

export function computeWebhookPayloadHash(input: WebhookInput): string {
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        imp_uid: input.imp_uid,
        merchant_uid: input.merchant_uid,
        status: input.status,
        cancellation_id: input.cancellation_id ?? null,
      })
    )
    .digest('hex')
}

export async function processPortOneWebhook(
  rawInput: unknown,
  repo: PaymentWebhookRepo,
  config: PaymentCompleteConfig = resolvePaymentCompleteConfig()
): Promise<WebhookProcessResult> {
  if (!rawInput || typeof rawInput !== 'object') {
    return { httpStatus: 400, ok: false, outcome: 'INVALID_BODY' }
  }

  const raw = rawInput as Record<string, unknown>
  const impUid = typeof raw.imp_uid === 'string' ? raw.imp_uid.trim() : ''
  const merchantUid = typeof raw.merchant_uid === 'string' ? raw.merchant_uid.trim() : ''
  const status = typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : ''
  const cancellationId =
    typeof raw.cancellation_id === 'string' && raw.cancellation_id.trim()
      ? raw.cancellation_id.trim()
      : null

  if (!impUid || !merchantUid || !ALLOWED_WEBHOOK_STATUSES.has(status)) {
    return { httpStatus: 400, ok: false, outcome: 'INVALID_WEBHOOK_FIELDS' }
  }

  const input: WebhookInput = {
    imp_uid: impUid,
    merchant_uid: merchantUid,
    status,
    cancellation_id: cancellationId,
  }
  const payloadHash = computeWebhookPayloadHash(input)
  const sanitizedWebhookPayload = {
    imp_uid: impUid,
    merchant_uid: merchantUid,
    status,
    cancellation_id: cancellationId,
  }

  let claim: ClaimWebhookResult
  try {
    claim = await repo.claimEvent({
      impUid,
      merchantUid,
      status,
      payloadHash,
      sanitizedPayload: sanitizedWebhookPayload,
    })
  } catch {
    return { httpStatus: 500, ok: false, outcome: 'TRANSIENT_CLAIM_ERROR' }
  }

  if (claim.action === 'skip_completed') {
    return { httpStatus: 200, ok: true, outcome: 'ALREADY_COMPLETED' }
  }
  if (claim.action === 'skip_in_progress') {
    return { httpStatus: 503, ok: false, outcome: 'IN_PROGRESS_RETRY' }
  }

  const eventId = claim.event_id
  const claimToken = claim.claim_token || ''

  const finish = async (
    processingStatus: 'completed' | 'failed',
    errorMessage: string | null = null,
    verifiedCancel = false,
    orderId: string | null = null
  ) => {
    return repo.finishEvent({
      eventId,
      claimToken,
      status: processingStatus,
      errorMessage,
      verifiedCancel,
      orderId,
    })
  }

  try {
    // 1) 웹훅 payload를 신뢰하지 않고 PortOne V1 REST API로 실제 결제 재조회
    const payment = await repo.fetchPortOnePayment(impUid)
    if (!payment) {
      await repo.recordAuditLog({
        action: 'webhook_portone_not_found',
        orderId: null,
        details: { imp_uid: impUid, merchant_uid: merchantUid, webhook_status: status },
      })
      await finish('completed', 'PORTONE_PAYMENT_NOT_FOUND', false)
      return { httpStatus: 200, ok: true, outcome: 'PORTONE_PAYMENT_NOT_FOUND' }
    }

    // 2) 주문 조회 및 존재/레거시 확인
    const order = await repo.findOrderByMerchantUid(merchantUid)
    if (!order) {
      await repo.recordAuditLog({
        action: 'webhook_order_not_found',
        orderId: null,
        details: { imp_uid: impUid, merchant_uid: merchantUid, portone_status: payment.status },
      })
      await finish('completed', 'ORDER_NOT_FOUND', false)
      return { httpStatus: 200, ok: true, outcome: 'ORDER_NOT_FOUND' }
    }

    if (order.is_legacy) {
      await repo.recordAuditLog({
        action: 'webhook_legacy_order_blocked',
        orderId: order.id,
        details: { imp_uid: impUid, merchant_uid: merchantUid, portone_status: payment.status },
      })
      await finish('completed', 'LEGACY_ORDER_BLOCKED', false)
      return { httpStatus: 200, ok: true, outcome: 'LEGACY_ORDER_BLOCKED' }
    }

    const isOrderCancelled =
      order.payment_status === '환불완료' ||
      order.payment_status === '취소완료' ||
      order.order_status === 'cancelled' ||
      order.order_status === 'refunded'

    // 3) 실제 PortOne 상태 기준 분기
    if (payment.status === 'cancelled') {
      const isVerifiedCancel = payment.imp_uid === impUid && payment.merchant_uid === order.merchant_uid
      const cancelAmt = Number(payment.cancel_amount ?? payment.amount ?? 0)
      const isPartial = cancelAmt > 0 && cancelAmt < Number(payment.amount ?? 0)

      await repo.recordAuditLog({
        action: isVerifiedCancel ? 'webhook_payment_cancelled_notice' : 'webhook_cancelled_mismatch_ignored',
        orderId: order.id,
        details: {
          imp_uid: impUid,
          merchant_uid: order.merchant_uid,
          portone_merchant_uid: payment.merchant_uid,
          amount: payment.amount,
          cancel_amount: cancelAmt,
          is_partial: isPartial,
          cancellation_id: cancellationId,
          verified_cancel: isVerifiedCancel,
        },
      })
      const finCancel = await finish(
        'completed',
        isVerifiedCancel ? 'CANCELLED_VERIFIED_FOR_ADMIN' : 'CANCELLED_MISMATCH_IGNORED',
        isVerifiedCancel,
        isVerifiedCancel ? order.id : null
      )
      let appliedExternalRefund = false
      if (isVerifiedCancel && (finCancel.order_already_paid || order.payment_status === '결제완료')) {
        if (repo.applyVerifiedRefund && cancelAmt > 0) {
          await repo.applyVerifiedRefund({
            orderId: order.id,
            impUid,
            cancelledAmount: cancelAmt,
            totalAmount: Number(payment.amount),
            isPartial,
            reason: isPartial ? 'PortOne 웹훅 부분 취소 확인' : 'PortOne 웹훅 전체 취소 확인',
            isTest: config.serverIsTestMode,
            sanitizedPayload: sanitizePortOnePayload(payment),
          })
          appliedExternalRefund = true
        } else {
          await repo.recordAuditLog({
            action: 'webhook_cancel_after_paid_requires_refund_revocation',
            orderId: order.id,
            details: { imp_uid: impUid, merchant_uid: order.merchant_uid, cancellation_id: cancellationId },
          })
        }
      }
      return {
        httpStatus: 200,
        ok: true,
        outcome: isVerifiedCancel ? 'CANCELLED_RECORDED' : 'CANCELLED_MISMATCH_IGNORED',
        appliedExternalRefund,
      }
    }

    if (payment.status === 'ready') {
      await finish('completed', 'READY_IGNORED', false)
      return { httpStatus: 200, ok: true, outcome: 'READY_NOT_PAID' }
    }

    if (payment.status === 'failed') {
      await finish('completed', payment.fail_reason || 'PAYMENT_FAILED', false)
      return { httpStatus: 200, ok: true, outcome: 'FAILED_RECORDED' }
    }

    if (payment.status === 'paid') {
      const hasPartialCancel =
        (payment.cancel_amount ?? 0) > 0 ||
        (Array.isArray(payment.cancel_history) && payment.cancel_history.length > 0)

      if (hasPartialCancel || claim.has_verified_cancel || isOrderCancelled) {
        await repo.recordAuditLog({
          action: hasPartialCancel ? 'webhook_partial_cancel_blocked' : 'webhook_delayed_paid_after_cancel_blocked',
          orderId: order.id,
          details: {
            imp_uid: impUid,
            merchant_uid: order.merchant_uid,
            cancel_amount: payment.cancel_amount ?? 0,
            has_verified_cancel: Boolean(claim.has_verified_cancel),
            is_order_cancelled: isOrderCancelled,
          },
        })
        let appliedExternalPartialRefund = false
        if (hasPartialCancel && repo.applyVerifiedRefund && order.payment_status === '결제완료') {
          await repo.applyVerifiedRefund({
            orderId: order.id,
            impUid,
            cancelledAmount: Number(payment.cancel_amount ?? 0),
            totalAmount: Number(payment.amount),
            isPartial: true,
            reason: 'PortOne 웹훅 부분 취소 확인(관리자 검토 필요)',
            isTest: config.serverIsTestMode,
            sanitizedPayload: sanitizePortOnePayload(payment),
          })
          appliedExternalPartialRefund = true
        }
        await finish('completed', hasPartialCancel ? 'PARTIAL_CANCEL_NOT_ALLOWED' : 'DELAYED_PAID_AFTER_CANCEL_BLOCKED', hasPartialCancel)
        return {
          httpStatus: 200,
          ok: true,
          outcome: hasPartialCancel ? 'PARTIAL_CANCEL_NOT_ALLOWED' : 'CANCELLED_ORDER_BLOCKED',
          appliedExternalRefund: appliedExternalPartialRefund,
        }
      }

      try {
        const verified = await verifyPortOnePaymentAgainstOrder(
          order,
          payment,
          impUid,
          config,
          (auditParams) =>
            repo.recordAuditLog({
              action: 'payment_verification_failed',
              orderId: auditParams.orderId,
              details: {
                source: 'webhook',
                reason_code: auditParams.reasonCode,
                reason_detail: auditParams.reasonDetail,
                imp_uid: auditParams.impUid,
                merchant_uid: auditParams.merchantUid,
                portone_amount: auditParams.portoneAmount,
                order_amount: auditParams.orderAmount,
              },
            })
        )

        await repo.applyVerifiedPayment({
          orderId: order.id,
          impUid,
          merchantUid: order.merchant_uid,
          pgProvider: payment.pg_provider,
          payMethod: verified.normalizedPayMethod,
          paidAmount: payment.amount,
          isTest: verified.isTest,
          sanitizedPayload: verified.sanitizedPayload,
        })

        const fin = await finish('completed', null, false)
        return { httpStatus: 200, ok: true, outcome: fin.stale_claim ? 'STALE_CLAIM_IGNORED' : 'PAID_CONFIRMED' }
      } catch (err) {
        if (err instanceof PaymentCompleteError) {
          await finish('completed', err.code, false)
          return { httpStatus: 200, ok: true, outcome: err.code }
        }
        throw err
      }
    }

    await finish('completed', `UNHANDLED_STATUS_${payment.status}`, false)
    return { httpStatus: 200, ok: true, outcome: 'UNHANDLED_STATUS' }
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 300) : 'TRANSIENT_ERROR'
    try {
      await finish('failed', msg, false)
    } catch {
      // finish 실패 시에도 500 반환
    }
    return { httpStatus: 500, ok: false, outcome: 'TRANSIENT_ERROR' }
  }
}
