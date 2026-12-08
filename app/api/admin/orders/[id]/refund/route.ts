import { NextResponse } from 'next/server'
import { triggerOrderEmailSafe } from '@/lib/server/email-outbox-repo'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { resolvePaymentCompleteConfig } from '@/lib/server/payment-complete-service'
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
    const serverIsTest = resolvePaymentCompleteConfig().serverIsTestMode

    if (action === 'cancel_unpaid') {
      const result = await cancelUnpaidOrderService({
        orderId: params.id,
        adminUserId: adminUser.id,
        reason,
        serverIsTest,
      })
      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'order_cancelled' })
      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'admin_order_cancelled_or_refunded' })
      return NextResponse.json({ ok: true, result })
    }

    if (action === 'refund_pg') {
      const result = await refundPgOrderService({
        orderId: params.id,
        adminUserId: adminUser.id,
        reason,
        serverIsTest,
      })
      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'refund_complete' })
      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'admin_order_cancelled_or_refunded' })
      return NextResponse.json({ ok: true, result })
    }

    if (action === 'reconcile_pg_refund') {
      const result = await reconcilePgRefundService({
        orderId: params.id,
        adminUserId: adminUser.id,
        reason,
        serverIsTest,
      })
      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'refund_complete' })
      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'admin_order_cancelled_or_refunded' })
      return NextResponse.json({ ok: true, result })
    }

    if (action === 'confirm_bank_refund') {
      const refundAmount = Number(input.refundAmount)
      const refundBankReference = typeof input.refundBankReference === 'string' ? input.refundBankReference.trim() : ''
      const result = await confirmBankTransferRefundService({
        orderId: params.id,
        adminUserId: adminUser.id,
        refundAmount,
        refundBankReference,
        reason,
        serverIsTest,
      })
      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'refund_complete' })
      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'admin_order_cancelled_or_refunded' })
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
