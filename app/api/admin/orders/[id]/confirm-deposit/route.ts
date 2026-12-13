import { NextResponse } from 'next/server'
import { triggerOrderEmailSafe } from '@/lib/server/email-outbox-repo'
import { confirmCouponForOrderSafe } from '@/lib/server/coupons-service'
import { confirmAffiliateCommissionOnPaidOrder } from '@/lib/server/affiliate-service'
import { recordPurchaseCompleteFunnelEventSafe } from '@/lib/server/marketing-funnel-service'
import { resolvePaymentCompleteConfig } from '@/lib/server/payment-complete-service'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import {
  confirmBankDeposit,
  ConfirmDepositError,
  type ConfirmDepositRepo,
} from '@/lib/server/bank-confirm-service'

function createSupabaseConfirmDepositRepo(): ConfirmDepositRepo {
  const admin = createSupabaseAdminClient()

  return {
    async confirmDepositAtomic(params) {
      const { data, error } = await admin.rpc('confirm_bank_transfer_deposit', {
        p_order_id: params.orderId,
        p_admin_user_id: params.adminUserId,
        p_confirmed_amount: params.confirmedAmount,
        p_confirm_memo: params.confirmMemo,
        p_bank_reference: params.bankReference,
        p_confirmed_depositor_name: params.confirmedDepositorName,
        p_server_is_test: params.serverIsTest,
      })

      if (error) {
        if (error.message.includes('Forbidden: user')) {
          throw new ConfirmDepositError(403, 'FORBIDDEN_ADMIN_ONLY', '관리자 권한이 확인되지 않았습니다.')
        }
        if (error.message.includes('Depositor name mismatch')) {
          throw new ConfirmDepositError(422, 'DEPOSITOR_NAME_MISMATCH', '확인된 입금자명이 주문 정보와 일치하지 않습니다.')
        }
        if (error.message.includes('Test/live mode mismatch')) {
          throw new ConfirmDepositError(422, 'TEST_LIVE_MODE_MISMATCH', '테스트 주문과 실결제 환경이 일치하지 않습니다.')
        }
        if (error.message.includes('Order not found')) {
          throw new ConfirmDepositError(404, 'ORDER_NOT_FOUND', '주문을 찾을 수 없습니다.')
        }
        if (error.message.includes('legacy order')) {
          throw new ConfirmDepositError(403, 'LEGACY_ORDER_BLOCKED', '기존 레거시 주문은 수동 입금 확인 대상이 아닙니다.')
        }
        if (error.message.includes('Only bank_transfer_manual')) {
          throw new ConfirmDepositError(422, 'NOT_BANK_TRANSFER_ORDER', '무통장 입금 주문만 수동 입금 확인이 가능합니다.')
        }
        if (error.message.includes('cancelled/refunded')) {
          throw new ConfirmDepositError(409, 'ORDER_CANCELLED_OR_REFUNDED', '이미 취소 또는 환불된 주문입니다.')
        }
        if (error.message.includes('Deposit amount mismatch')) {
          throw new ConfirmDepositError(422, 'DEPOSIT_AMOUNT_MISMATCH', '확인된 입금 금액이 주문 금액과 일치하지 않습니다.')
        }
        if (error.message.includes('uq_payments_bank_reference') || error.message.includes('duplicate key')) {
          throw new ConfirmDepositError(409, 'DUPLICATE_BANK_REFERENCE', '이미 다른 주문에 사용된 은행 거래 참조번호입니다.')
        }
        if (error.message.includes('Idempotency mismatch') || error.message.includes('Invalid order status transition')) {
          throw new ConfirmDepositError(409, 'INVALID_ORDER_STATE', '현재 주문 상태에서는 입금 확인을 진행할 수 없습니다.')
        }
        throw new Error(`confirm_bank_transfer_deposit RPC failed: ${error.message}`)
      }

      return data as {
        deduplicated: boolean
        order_id: string
        merchant_uid: string
        payment_status: string
        order_status: string
      }
    },
  }
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ ok: false, code: 'INVALID_BODY', message: '요청 본문이 올바르지 않습니다.' }, { status: 400 })
    }

    const repo = createSupabaseConfirmDepositRepo()
    const result = await confirmBankDeposit(
      { ...(body as Record<string, unknown>), orderId: params.id },
      adminUser,
      repo
    )
    if (result.order?.orderId) {
      await confirmCouponForOrderSafe(result.order.orderId)
      await confirmAffiliateCommissionOnPaidOrder({
        orderId: result.order.orderId,
        isTestOrder: resolvePaymentCompleteConfig().serverIsTestMode,
      })
      await recordPurchaseCompleteFunnelEventSafe({
        orderId: result.order.orderId,
        isTestOrder: resolvePaymentCompleteConfig().serverIsTestMode,
      })
      await triggerOrderEmailSafe({
        orderId: result.order.orderId,
        emailType: 'purchase_complete',
      })
    }
    return NextResponse.json(result, { status: 200 })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof ConfirmDepositError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    console.error('[POST /api/admin/orders/[id]/confirm-deposit] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '입금 확인 처리 중 서버 오류가 발생했습니다.' }, { status: 500 })
  }
}
