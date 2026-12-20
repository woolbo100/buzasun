import { NextResponse } from 'next/server'
import { triggerOrderEmailSafe } from '@/lib/server/email-outbox-repo'
import { sendGa4RefundSafe } from '@/lib/server/external-tracking-service'
import {
  releaseCouponForOrderSafe,
  restoreCouponOnFullRefundSafe,
} from '@/lib/server/coupons-service'
import {
  cancelAffiliateCommissionOnUnpaidOrder,
  reconcileAffiliateCommissionOnRefund,
} from '@/lib/server/affiliate-service'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { resolvePaymentCompleteConfig } from '@/lib/server/payment-complete-service'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import {
  cancelUnpaidOrderService,
  confirmBankTransferRefundService,
  refundPgOrderService,
  reconcilePgRefundService,
  OrderRefundError,
} from '@/lib/server/order-refund-service'

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ ok: false, code: 'INVALID_BODY', message: '요청 본문이 올바르지 않습니다.' }, { status: 400 })
    }

    const input = body as Record<string, unknown>
    const action = typeof input.action === 'string' ? input.action.trim() : ''
    const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
    const claimId = typeof input.claimId === 'string' && input.claimId.trim() ? input.claimId.trim() : null
    const isFullItemReturn = input.isFullItemReturn === undefined ? true : Boolean(input.isFullItemReturn)
    const rawRefundAmount =
      input.refundAmount !== undefined && input.refundAmount !== null && input.refundAmount !== ''
        ? Number(input.refundAmount)
        : null
    const serverIsTest = resolvePaymentCompleteConfig().serverIsTestMode

    if (action === 'cancel_unpaid') {
      const result = await cancelUnpaidOrderService({
        orderId: params.id,
        adminUserId: adminUser.id,
        reason,
        serverIsTest,
      })

      // 연결된 미입금 취소 신청이 있으면 취소 완료로 동기화
      if (claimId) {
        const admin = createSupabaseAdminClient()
        await admin
          .from('order_claim_requests')
          .update({
            status: 'completed',
            resolution_type: 'cancel_only',
            actual_refunded_amount: 0,
            completed_at: new Date().toISOString(),
            handled_by: adminUser.id,
            updated_at: new Date().toISOString(),
          })
          .eq('id', claimId)
          .eq('order_id', params.id)
      }

      await releaseCouponForOrderSafe(params.id, reason || 'unpaid_order_cancelled')
      await cancelAffiliateCommissionOnUnpaidOrder({ orderId: params.id })
      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'order_cancelled' })
      return NextResponse.json({ ok: true, result })
    }

    const resolveCumulativeRefundAmount = async (fallbackAmount: number | null): Promise<number> => {
      try {
        const admin = createSupabaseAdminClient()
        const { data: ord } = await admin
          .from('orders')
          .select('refund_amount, total_amount')
          .eq('id', params.id)
          .maybeSingle()
        const dbRefund = Number((ord as { refund_amount?: number | null } | null)?.refund_amount ?? 0)
        if (dbRefund > 0) return dbRefund
        if (fallbackAmount && fallbackAmount > 0) return fallbackAmount
        return Number((ord as { total_amount?: number | null } | null)?.total_amount ?? 0)
      } catch {
        return Math.max(0, fallbackAmount || 0)
      }
    }

    const resolveGa4RefundOrderMeta = async (): Promise<{
      transactionId: string
      productId: string | null
      isTestOrder: boolean
    }> => {
      try {
        const admin = createSupabaseAdminClient()
        const { data: ord } = await admin
          .from('orders')
          .select('merchant_uid, product_id, is_test')
          .eq('id', params.id)
          .maybeSingle()
        const row = ord as { merchant_uid?: string | null; product_id?: string | null; is_test?: boolean | null } | null
        return {
          transactionId: (row?.merchant_uid || '').trim() || params.id,
          productId: row?.product_id || null,
          isTestOrder: Boolean(serverIsTest || row?.is_test),
        }
      } catch {
        return { transactionId: params.id, productId: null, isTestOrder: Boolean(serverIsTest) }
      }
    }

    if (action === 'refund_pg') {
      const result = await refundPgOrderService({
        orderId: params.id,
        adminUserId: adminUser.id,
        reason,
        serverIsTest,
        refundAmount: rawRefundAmount,
        isFullItemReturn,
        claimId,
      })
      // 전액 환불 완료 시에만 유효기간이 남은 쿠폰 복원 (부분 환불 시 자동 복원 차단)
      if (!result?.isPartial) {
        await restoreCouponOnFullRefundSafe(params.id, reason || 'full_pg_refund')
      }
      const cumRefund = await resolveCumulativeRefundAmount(rawRefundAmount)
      await reconcileAffiliateCommissionOnRefund({
        orderId: params.id,
        cumulativeRefundedAmount: cumRefund,
        reason: reason || (result?.isPartial ? 'admin_partial_pg_refund' : 'admin_full_pg_refund'),
        actorUserId: adminUser.id,
      })
      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'refund_complete', claimId })
      const ga4Meta = await resolveGa4RefundOrderMeta()
      const eventRefundAmount =
        result?.isPartial && typeof rawRefundAmount === 'number' && rawRefundAmount > 0
          ? rawRefundAmount
          : cumRefund
      await sendGa4RefundSafe({
        orderId: ga4Meta.transactionId,
        productId: ga4Meta.productId,
        refundAmount: eventRefundAmount,
        isTestOrder: ga4Meta.isTestOrder,
      }).catch(() => null)
      return NextResponse.json({ ok: true, result })
    }

    if (action === 'reconcile_pg_refund') {
      const result = await reconcilePgRefundService({
        orderId: params.id,
        adminUserId: adminUser.id,
        reason,
        serverIsTest,
      })
      if (!(result as { isPartial?: boolean })?.isPartial) {
        await restoreCouponOnFullRefundSafe(params.id, reason || 'reconcile_full_pg_refund')
      }
      const cumRefund = await resolveCumulativeRefundAmount(
        typeof (result as { cancel_amount?: unknown })?.cancel_amount === 'number'
          ? Number((result as { cancel_amount: number }).cancel_amount)
          : null
      )
      if (cumRefund > 0) {
        await reconcileAffiliateCommissionOnRefund({
          orderId: params.id,
          cumulativeRefundedAmount: cumRefund,
          reason: reason || 'reconcile_pg_refund',
          actorUserId: adminUser.id,
        })
      }
      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'refund_complete', claimId })
      const ga4Meta = await resolveGa4RefundOrderMeta()
      const cancelAmt =
        typeof (result as { cancel_amount?: unknown })?.cancel_amount === 'number'
          ? Number((result as { cancel_amount: number }).cancel_amount)
          : 0
      const eventRefundAmount =
        (result as { isPartial?: boolean })?.isPartial && cancelAmt > 0 ? cancelAmt : cumRefund
      await sendGa4RefundSafe({
        orderId: ga4Meta.transactionId,
        productId: ga4Meta.productId,
        refundAmount: eventRefundAmount,
        isTestOrder: ga4Meta.isTestOrder,
      }).catch(() => null)
      return NextResponse.json({ ok: true, result })
    }

    if (action === 'confirm_bank_refund') {
      const refundAmount = Number(input.refundAmount)
      const refundBankReference = typeof input.refundBankReference === 'string' ? input.refundBankReference.trim() : ''
      const allowPartial = Boolean(input.allowPartial)
      const result = await confirmBankTransferRefundService({
        orderId: params.id,
        adminUserId: adminUser.id,
        refundAmount,
        refundBankReference,
        reason,
        serverIsTest,
        allowPartial,
        isFullItemReturn,
        claimId,
      })
      if (!allowPartial && !(result as { isPartial?: boolean })?.isPartial) {
        await restoreCouponOnFullRefundSafe(params.id, reason || 'full_bank_refund')
      }
      const cumRefund = await resolveCumulativeRefundAmount(refundAmount)
      await reconcileAffiliateCommissionOnRefund({
        orderId: params.id,
        cumulativeRefundedAmount: cumRefund,
        reason: reason || (allowPartial ? 'admin_partial_bank_refund' : 'admin_full_bank_refund'),
        actorUserId: adminUser.id,
      })
      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'refund_complete', claimId })
      const ga4Meta = await resolveGa4RefundOrderMeta()
      const eventRefundAmount =
        (allowPartial || (result as { isPartial?: boolean })?.isPartial) && refundAmount > 0
          ? refundAmount
          : cumRefund
      await sendGa4RefundSafe({
        orderId: ga4Meta.transactionId,
        productId: ga4Meta.productId,
        refundAmount: eventRefundAmount,
        isTestOrder: ga4Meta.isTestOrder,
      }).catch(() => null)
      return NextResponse.json({ ok: true, result })
    }

    return NextResponse.json(
      { ok: false, code: 'INVALID_ACTION', message: '지원하지 않는 취소·환불 요청입니다.' },
      { status: 400 }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    if (err instanceof OrderRefundError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    console.error('[POST /api/admin/orders/[id]/refund] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '취소·환불 처리 중 오류가 발생했습니다.' }, { status: 500 })
  }
}
