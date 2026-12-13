import { NextResponse } from 'next/server'
import { triggerOrderEmailByMerchantUidSafe } from '@/lib/server/email-outbox-repo'
import {
  confirmCouponForOrderSafe,
  restoreCouponOnFullRefundSafe,
} from '@/lib/server/coupons-service'
import {
  confirmAffiliateCommissionOnPaidOrder,
  reconcileAffiliateCommissionOnRefund,
} from '@/lib/server/affiliate-service'
import { recordPurchaseCompleteFunnelEventSafe } from '@/lib/server/marketing-funnel-service'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { getPortOnePaymentByImpUid } from '@/lib/server/portone'
import { checkRateLimit } from '@/lib/server/rate-limit'
import { PaymentCompleteError, type OrderForPaymentRecord } from '@/lib/server/payment-complete-service'
import {
  processPortOneWebhook,
  type PaymentWebhookRepo,
  type ClaimWebhookResult,
} from '@/lib/server/payment-webhook-service'

const MAX_WEBHOOK_BODY_BYTES = 16_384

function createSupabaseWebhookRepo(): PaymentWebhookRepo {
  const admin = createSupabaseAdminClient()

  return {
    async claimEvent(params): Promise<ClaimWebhookResult> {
      const { data, error } = await admin.rpc('claim_payment_webhook_event', {
        p_imp_uid: params.impUid,
        p_merchant_uid: params.merchantUid,
        p_status: params.status,
        p_payload_hash: params.payloadHash,
        p_sanitized_payload: params.sanitizedPayload,
        p_stale_lock_seconds: 120,
      })
      if (error) throw new Error(error.message)
      return data as ClaimWebhookResult
    },

    async finishEvent({ eventId, claimToken, status, errorMessage = null, verifiedCancel = false, orderId = null }) {
      const { data, error } = await admin.rpc('finish_payment_webhook_event', {
        p_event_id: eventId,
        p_claim_token: claimToken,
        p_processing_status: status,
        p_error_message: errorMessage,
        p_verified_cancel: verifiedCancel,
        p_order_id: orderId,
      })
      if (error) throw new Error(error.message)
      return data as { updated: boolean; stale_claim: boolean; order_already_paid?: boolean }
    },

    async findOrderByMerchantUid(merchantUid: string): Promise<OrderForPaymentRecord | null> {
      const { data, error } = await admin
        .from('orders')
        .select('id, merchant_uid, user_id, buyer_type, payment_status, order_status, payment_method, total_amount, is_test, is_legacy')
        .eq('merchant_uid', merchantUid)
        .maybeSingle()
      if (error) throw new Error(error.message)
      return (data as OrderForPaymentRecord | null) ?? null
    },

    async fetchPortOnePayment(impUid: string) {
      return getPortOnePaymentByImpUid(impUid)
    },

    async recordAuditLog(params) {
      const { error } = await admin.from('admin_audit_logs').insert({
        action: params.action,
        target_table: 'orders',
        target_id: params.orderId,
        details: params.details,
      })
      if (error) {
        console.error('[webhook] audit log insert failed:', error.message)
      }
    },

    async applyVerifiedPayment(params) {
      const { error } = await admin.rpc('apply_verified_payment', {
        p_order_id: params.orderId,
        p_imp_uid: params.impUid,
        p_merchant_uid: params.merchantUid,
        p_pg_provider: params.pgProvider,
        p_pay_method: params.payMethod,
        p_paid_amount: params.paidAmount,
        p_is_test: params.isTest,
        p_sanitized_payload: params.sanitizedPayload,
      })
      if (error) {
        if (error.message.includes('already linked to another order') || error.message.includes('Concurrent payment conflict')) {
          throw new PaymentCompleteError(422, 'IMP_UID_ALREADY_USED', '이미 다른 주문에 사용된 결제 번호입니다.')
        }
        if (error.message.includes('Cannot overwrite cancelled/refunded payment') || error.message.includes('cancelled/refunded order') || error.message.includes('after verified cancellation')) {
          throw new PaymentCompleteError(422, 'CANCELLED_ORDER_BLOCKED', '취소 또는 환불된 주문/결제입니다.')
        }
        throw new Error(`apply_verified_payment RPC failed: ${error.message}`)
      }
      await confirmCouponForOrderSafe(params.orderId)
      await confirmAffiliateCommissionOnPaidOrder({
        orderId: params.orderId,
        isTestOrder: params.isTest,
      })
      await recordPurchaseCompleteFunnelEventSafe({
        orderId: params.orderId,
        isTestOrder: params.isTest,
      })
    },

    async applyVerifiedRefund(params) {
      const { error } = await admin.rpc('apply_verified_refund', {
        p_order_id: params.orderId,
        p_imp_uid: params.impUid,
        p_cancelled_amount: params.cancelledAmount,
        p_total_amount: params.totalAmount,
        p_is_partial: params.isPartial,
        p_reason: params.reason,
        p_admin_user_id: null,
        p_sanitized_payload: params.sanitizedPayload,
        p_source: 'webhook',
        p_cancel_request_id: null,
        p_is_test: params.isTest,
      })
      if (error) {
        throw new Error(`apply_verified_refund RPC failed: ${error.message}`)
      }
      if (!params.isPartial) {
        await restoreCouponOnFullRefundSafe(params.orderId, params.reason || 'webhook_full_refund')
      }
      await reconcileAffiliateCommissionOnRefund({
        orderId: params.orderId,
        cumulativeRefundedAmount: params.cancelledAmount,
        reason: params.reason || (params.isPartial ? 'webhook_partial_refund' : 'webhook_full_refund'),
      })
    },
  }
}

async function parseWebhookBody(request: Request): Promise<Record<string, unknown> | null> {
  const rawText = await request.text()
  if (!rawText || Buffer.byteLength(rawText, 'utf8') > MAX_WEBHOOK_BODY_BYTES) {
    return null
  }

  const contentType = (request.headers.get('content-type') || '').toLowerCase()
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const params = new URLSearchParams(rawText)
    return {
      imp_uid: params.get('imp_uid') || '',
      merchant_uid: params.get('merchant_uid') || '',
      status: params.get('status') || '',
      cancellation_id: params.get('cancellation_id') || undefined,
    }
  }

  try {
    const parsed = JSON.parse(rawText)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * PortOne V1 서버 간 웹훅 엔드포인트.
 * 신규 결제 일시 중단 상태와 무관하게 이미 발생한 결제의 사후 정산·검증만 처리한다.
 */
export async function POST(request: Request) {
  const forwardedFor = request.headers.get('x-forwarded-for') || 'unknown'
  const clientIp = forwardedFor.split(',')[0].trim() || 'unknown'

  // 1) 선택적 IP 화이트리스트 검사 (PORTONE_WEBHOOK_ALLOWED_IPS 설정 시 적용)
  const allowedIpsEnv = (process.env.PORTONE_WEBHOOK_ALLOWED_IPS || '').trim()
  if (allowedIpsEnv) {
    const allowedSet = new Set(allowedIpsEnv.split(',').map((s) => s.trim()).filter(Boolean))
    if (!allowedSet.has(clientIp)) {
      return NextResponse.json({ ok: false, outcome: 'FORBIDDEN_IP' }, { status: 403 })
    }
  }

  // 2) 요청 남용 방지 Rate Limit (IP당 분당 60회)
  const rl = checkRateLimit(`payments:webhook:${clientIp}`, 60, 60_000)
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, outcome: 'RATE_LIMITED' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    )
  }

  // 3) 본문 크기 및 형식 파싱 (JSON + form-urlencoded 지원)
  const body = await parseWebhookBody(request)
  if (!body) {
    return NextResponse.json({ ok: false, outcome: 'INVALID_WEBHOOK_PAYLOAD' }, { status: 400 })
  }

  const repo = createSupabaseWebhookRepo()
  const result = await processPortOneWebhook(body, repo)

  const webhookMerchantUid =
    body && typeof body === 'object' && typeof (body as { merchant_uid?: unknown }).merchant_uid === 'string'
      ? (body as { merchant_uid: string }).merchant_uid.trim()
      : ''

  if (webhookMerchantUid) {
    if (result.outcome === 'PAID_CONFIRMED' || result.outcome === 'ALREADY_COMPLETED') {
      await triggerOrderEmailByMerchantUidSafe({
        merchantUid: webhookMerchantUid,
        emailType: 'purchase_complete',
      })
      await triggerOrderEmailByMerchantUidSafe({
        merchantUid: webhookMerchantUid,
        emailType: 'admin_new_order',
      })
    }
    if (
      result.outcome === 'CANCELLED_RECORDED' ||
      result.outcome === 'ALREADY_COMPLETED' ||
      result.appliedExternalRefund
    ) {
      await triggerOrderEmailByMerchantUidSafe({
        merchantUid: webhookMerchantUid,
        emailType: 'refund_complete',
      })
    }
    // 외부 결제사/자동 취소 웹훅이 실제 환불을 반영한 경우에만 관리자 알림 발송 (관리자 직접 환불 후 지연 웹훅은 중복 알림 차단)
    if (result.appliedExternalRefund) {
      await triggerOrderEmailByMerchantUidSafe({
        merchantUid: webhookMerchantUid,
        emailType: 'admin_order_cancelled_or_refunded',
      })
    }
  }

  // 응답에 고객 개인정보 및 주문 상세 정보를 절대 노출하지 않는다.
  return NextResponse.json({ ok: result.ok, outcome: result.outcome }, { status: result.httpStatus })
}
