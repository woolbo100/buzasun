import { NextResponse } from 'next/server'
import { triggerOrderEmailSafe } from '@/lib/server/email-outbox-repo'
import { confirmCouponForOrderSafe } from '@/lib/server/coupons-service'
import { confirmAffiliateCommissionOnPaidOrder } from '@/lib/server/affiliate-service'
import { recordPurchaseCompleteFunnelEventSafe } from '@/lib/server/marketing-funnel-service'
import { isServerPaymentEnabled, getPaymentMaintenanceResponse } from '@/lib/server/payment-config'
import { createSupabaseAdminClient, getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { getPortOnePaymentByImpUid } from '@/lib/server/portone'
import { checkRateLimit } from '@/lib/server/rate-limit'
import {
  completeVerifiedPayment,
  PaymentCompleteError,
  resolvePaymentCompleteConfig,
  type PaymentCompleteRepo,
  type OrderForPaymentRecord,
} from '@/lib/server/payment-complete-service'

function createSupabasePaymentCompleteRepo(): PaymentCompleteRepo {
  const admin = createSupabaseAdminClient()

  return {
    async findOrderByMerchantUid(merchantUid: string): Promise<OrderForPaymentRecord | null> {
      const { data, error } = await admin
        .from('orders')
        .select('id, merchant_uid, user_id, buyer_type, payment_status, order_status, payment_method, total_amount, is_test, is_legacy')
        .eq('merchant_uid', merchantUid)
        .maybeSingle()
      if (error) throw new Error(error.message)
      return (data as OrderForPaymentRecord | null) ?? null
    },

    async findGuestAccessTokenHash(orderId: string): Promise<string | null> {
      const { data, error } = await admin
        .from('order_security_meta')
        .select('guest_access_token_hash')
        .eq('order_id', orderId)
        .maybeSingle()
      if (error) throw new Error(error.message)
      return (data as { guest_access_token_hash: string | null } | null)?.guest_access_token_hash ?? null
    },

    async fetchPortOnePayment(impUid: string) {
      return getPortOnePaymentByImpUid(impUid)
    },

    async recordVerificationFailureAudit(params) {
      const { error } = await admin.from('admin_audit_logs').insert({
        action: 'payment_verification_failed',
        target_table: 'orders',
        target_id: params.orderId,
        details: {
          reason_code: params.reasonCode,
          reason_detail: params.reasonDetail,
          imp_uid: params.impUid,
          merchant_uid: params.merchantUid,
          portone_amount: params.portoneAmount,
          order_amount: params.orderAmount,
        },
      })
      if (error) {
        console.error('[payment_verification_failed] audit log insert failed:', error.message)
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
          throw new PaymentCompleteError(409, 'IMP_UID_ALREADY_USED', '이미 다른 주문에 사용된 결제 번호입니다.')
        }
        if (error.message.includes('Test/live mode mismatch')) {
          throw new PaymentCompleteError(422, 'TEST_LIVE_MODE_MISMATCH', '테스트 결제와 실결제 환경이 일치하지 않습니다.')
        }
        if (error.message.includes('Missing or invalid ebook/bundle snapshot')) {
          throw new PaymentCompleteError(422, 'INVALID_ORDER_SNAPSHOT', '전자책 또는 번들 스냅샷 정보가 올바르지 않습니다.')
        }
        throw new Error(`apply_verified_payment RPC failed: ${error.message}`)
      }
    },
  }
}

export async function POST(request: Request) {
  // 1) 서버 측 결제 중단 가드
  if (!isServerPaymentEnabled()) {
    return NextResponse.json(getPaymentMaintenanceResponse(), { status: 503 })
  }

  // 2) 요청 제한 (IP 기준 분당 20회)
  const forwardedFor = request.headers.get('x-forwarded-for') || 'unknown'
  const clientIp = forwardedFor.split(',')[0].trim() || 'unknown'
  const rl = checkRateLimit(`payments:complete:${clientIp}`, 20, 60_000)
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, code: 'RATE_LIMITED', message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { ok: false, code: 'INVALID_JSON', message: '유효한 JSON 요청 본문이 필요합니다.' },
      { status: 400 }
    )
  }

  try {
    const authenticatedUser = await getAuthenticatedServerUser(request)
    const repo = createSupabasePaymentCompleteRepo()
    const result = await completeVerifiedPayment(body, authenticatedUser, repo)
    if (result.ok && result.orderId) {
      await confirmCouponForOrderSafe(result.orderId)
      await confirmAffiliateCommissionOnPaidOrder({
        orderId: result.orderId,
        isTestOrder: resolvePaymentCompleteConfig().serverIsTestMode,
      })
      await recordPurchaseCompleteFunnelEventSafe({
        orderId: result.orderId,
        isTestOrder: resolvePaymentCompleteConfig().serverIsTestMode,
      })
      await triggerOrderEmailSafe({
        orderId: result.orderId,
        emailType: 'purchase_complete',
      })
      await triggerOrderEmailSafe({
        orderId: result.orderId,
        emailType: 'admin_new_order',
      })
    }
    return NextResponse.json(result, { status: 200 })
  } catch (err) {
    if (err instanceof PaymentCompleteError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status }
      )
    }
    console.error('[POST /api/payments/complete] Unexpected error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '결제 검증 중 서버 오류가 발생했습니다.' },
      { status: 500 }
    )
  }
}
