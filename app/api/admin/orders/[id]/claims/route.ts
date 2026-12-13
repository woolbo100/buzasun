import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { triggerOrderEmailSafe } from '@/lib/server/email-outbox-repo'
import { setAffiliateDisputeHold } from '@/lib/server/affiliate-service'
import {
  addBusinessDaysKst,
  calculateRefundBreakdown,
  getReturnRoundTripShippingFee,
  OrderClaimError,
  type ClaimRequestType,
} from '@/lib/server/order-claim-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

/**
 * 관리자 취소·반품·환불 신청 검토 처리 API
 * - approve: 신청 승인 (실물 반품은 return_requested, 그 외 approved). 실제 환불은 별도 실행!
 * - reject: 신청 거절 (거절 사유 필수)
 * - mark_return_received: 반품 회수 및 검수 완료 확인
 * - complete_free_exchange: 판매자 귀책 무상 교환 완료 이력 기록
 * - save_memo: 관리자 메모 저장
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 본문이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const input = body as Record<string, unknown>
    const claimId = typeof input.claimId === 'string' ? input.claimId.trim() : ''
    const action = typeof input.action === 'string' ? input.action.trim() : ''
    const adminMemo = typeof input.adminMemo === 'string' ? input.adminMemo.trim().slice(0, 1000) : ''

    if (!claimId) {
      return NextResponse.json(
        { ok: false, code: 'MISSING_CLAIM_ID', message: '신청 ID가 필요합니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const [{ data: claim, error: claimErr }, { data: order, error: orderErr }, roundTripFee] =
      await Promise.all([
        admin
          .from('order_claim_requests')
          .select('*')
          .eq('id', claimId)
          .eq('order_id', params.id)
          .maybeSingle(),
        admin
          .from('orders')
          .select('id, subtotal_amount, shipping_fee, total_amount, amount, refund_amount, payment_status, order_status')
          .eq('id', params.id)
          .maybeSingle(),
        getReturnRoundTripShippingFee(),
      ])

    if (claimErr) throw new Error(claimErr.message)
    if (orderErr) throw new Error(orderErr.message)
    if (!claim || !order) {
      return NextResponse.json(
        { ok: false, code: 'CLAIM_NOT_FOUND', message: '해당 주문의 신청 내역을 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    if (action === 'save_memo') {
      const { data: updated, error: updErr } = await admin
        .from('order_claim_requests')
        .update({
          admin_memo: adminMemo,
          handled_by: adminUser.id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', claim.id)
        .select('*')
        .single()
      if (updErr) throw new Error(updErr.message)
      return NextResponse.json({ ok: true, claim: updated }, { headers: NO_CACHE_HEADERS })
    }

    if (action === 'reject') {
      if (!['requested', 'return_requested', 'approved'].includes(claim.status)) {
        return NextResponse.json(
          { ok: false, code: 'INVALID_CLAIM_TRANSITION', message: '현재 상태에서는 거절 처리할 수 없습니다.' },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }
      const rejectReason =
        typeof input.rejectReason === 'string' ? input.rejectReason.trim().slice(0, 500) : ''
      if (!rejectReason) {
        return NextResponse.json(
          { ok: false, code: 'MISSING_REJECT_REASON', message: '거절 사유를 반드시 입력해 주세요.' },
          { status: 400, headers: NO_CACHE_HEADERS }
        )
      }

      const nowIso = new Date().toISOString()
      const { data: updated, error: updErr } = await admin
        .from('order_claim_requests')
        .update({
          status: 'rejected',
          reject_reason: rejectReason,
          refund_bank_account: null,
          admin_memo: adminMemo || claim.admin_memo,
          handled_by: adminUser.id,
          rejected_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', claim.id)
        .select('*')
        .single()

      if (updErr) throw new Error(updErr.message)

      await admin.from('admin_audit_logs').insert({
        admin_user_id: adminUser.id,
        action: 'order_claim_rejected',
        target_table: 'orders',
        target_id: params.id,
        before_summary: { claim_id: claim.id, status: claim.status },
        after_summary: { claim_id: claim.id, status: 'rejected', reject_reason: rejectReason },
        note: rejectReason,
      })

      // 다른 진행 중 클레임이 없으면 추천인 정산 분쟁 보류 해제 (비차단)
      const { data: remainingClaims } = await admin
        .from('order_claim_requests')
        .select('id')
        .eq('order_id', params.id)
        .in('status', ['requested', 'return_requested', 'approved', 'return_received'])
        .limit(1)
      if (!remainingClaims || remainingClaims.length === 0) {
        await setAffiliateDisputeHold({ orderId: params.id, hold: false })
      }

      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'claim_decided', claimId: claim.id })
      return NextResponse.json({ ok: true, claim: updated }, { headers: NO_CACHE_HEADERS })
    }

    if (action === 'approve' || action === 'mark_return_received') {
      const isApprove = action === 'approve'
      if (isApprove && claim.status !== 'requested') {
        return NextResponse.json(
          { ok: false, code: 'INVALID_CLAIM_TRANSITION', message: '신청 접수 상태에서만 승인할 수 있습니다.' },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }
      if (!isApprove && claim.status !== 'return_requested') {
        return NextResponse.json(
          { ok: false, code: 'INVALID_CLAIM_TRANSITION', message: '반품 회수 대기 상태에서만 회수 완료 확인할 수 있습니다.' },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }

      const separateReturnShippingPaidAmount =
        input.separateReturnShippingPaidAmount !== undefined &&
        input.separateReturnShippingPaidAmount !== null &&
        input.separateReturnShippingPaidAmount !== ''
          ? Number(input.separateReturnShippingPaidAmount)
          : Number(claim.separate_return_shipping_paid ?? 0)
      const overrideDeductedShippingFee =
        input.deductedShippingFee !== undefined && input.deductedShippingFee !== null && input.deductedShippingFee !== ''
          ? Number(input.deductedShippingFee)
          : null
      const shippingFeeOverrideReason =
        typeof input.shippingFeeOverrideReason === 'string'
          ? input.shippingFeeOverrideReason.trim().slice(0, 300)
          : ''

      // 신청 이후 무통장 입금이 확인된 주문은 미입금 취소 대신 결제 완료 환불 심사로 전환
      let effectiveRequestType = claim.request_type as ClaimRequestType
      if (effectiveRequestType === 'cancel_unpaid' && order.payment_status === '결제완료') {
        effectiveRequestType = 'cancel'
      }

      const calc = calculateRefundBreakdown({
        subtotalAmount: Number(order.subtotal_amount ?? order.total_amount ?? order.amount ?? 0),
        initialShippingFee: Number(order.shipping_fee ?? 0),
        totalAmount: Number(order.total_amount ?? order.amount ?? 0),
        alreadyRefundedAmount: Number(order.refund_amount ?? 0),
        requestType: effectiveRequestType,
        isSellerFault: Boolean(claim.is_seller_fault),
        defaultRoundTripShippingFee: roundTripFee,
        separateReturnShippingPaidAmount,
        overrideDeductedShippingFee,
        overrideReason: shippingFeeOverrideReason,
      })

      const nextStatus = isApprove
        ? effectiveRequestType === 'return_refund'
          ? 'return_requested'
          : 'approved'
        : 'return_received'

      const now = new Date()
      const nowIso = now.toISOString()
      // 실물 반품 건은 상품 회수 확인(mark_return_received) 시점부터 3영업일을 법정 환급 참고 기한으로 설정
      const nextDueAt =
        !isApprove && effectiveRequestType === 'return_refund'
          ? addBusinessDaysKst(now, 3).toISOString()
          : claim.due_at

      const { data: updated, error: updErr } = await admin
        .from('order_claim_requests')
        .update({
          request_type: effectiveRequestType,
          status: nextStatus,
          separate_return_shipping_paid: calc.separateReturnShippingPaidAmount,
          deducted_shipping_fee: calc.deductedShippingFee,
          shipping_fee_override_reason: shippingFeeOverrideReason || claim.shipping_fee_override_reason,
          approved_refund_amount: calc.expectedRefundAmount,
          admin_memo: adminMemo || claim.admin_memo,
          handled_by: adminUser.id,
          approved_at: isApprove ? nowIso : claim.approved_at,
          return_received_at: isApprove ? claim.return_received_at : nowIso,
          due_at: nextDueAt,
          updated_at: nowIso,
        })
        .eq('id', claim.id)
        .select('*')
        .single()

      if (updErr) throw new Error(updErr.message)

      await admin.from('admin_audit_logs').insert({
        admin_user_id: adminUser.id,
        action: isApprove ? 'order_claim_approved' : 'order_claim_return_received',
        target_table: 'orders',
        target_id: params.id,
        before_summary: { claim_id: claim.id, status: claim.status },
        after_summary: {
          claim_id: claim.id,
          status: nextStatus,
          deducted_shipping_fee: calc.deductedShippingFee,
          approved_refund_amount: calc.expectedRefundAmount,
        },
        note: shippingFeeOverrideReason || adminMemo || (isApprove ? '신청 승인' : '반품 회수 및 검수 완료'),
      })

      if (isApprove) {
        // 다른 진행 중 클레임이 없으면 추천인 정산 분쟁 보류 해제 (비차단)
      const { data: remainingClaims } = await admin
        .from('order_claim_requests')
        .select('id')
        .eq('order_id', params.id)
        .in('status', ['requested', 'return_requested', 'approved', 'return_received'])
        .limit(1)
      if (!remainingClaims || remainingClaims.length === 0) {
        await setAffiliateDisputeHold({ orderId: params.id, hold: false })
      }

      await triggerOrderEmailSafe({ orderId: params.id, emailType: 'claim_decided', claimId: claim.id })
      }
      return NextResponse.json({ ok: true, claim: updated, breakdown: calc }, { headers: NO_CACHE_HEADERS })
    }

    if (action === 'complete_free_exchange') {
      if (!claim.is_seller_fault) {
        return NextResponse.json(
          { ok: false, code: 'FREE_EXCHANGE_SELLER_FAULT_ONLY', message: '무상 교환 처리는 판매자 귀책 사유 건에만 적용할 수 있습니다.' },
          { status: 400, headers: NO_CACHE_HEADERS }
        )
      }
      if (!['approved', 'return_requested', 'return_received'].includes(claim.status)) {
        return NextResponse.json(
          { ok: false, code: 'INVALID_CLAIM_TRANSITION', message: '승인 또는 반품 회수 상태에서 무상 교환 완료 처리할 수 있습니다.' },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }
      const exchangeNote = adminMemo || '판매자 귀책 무상 교환 처리 완료'
      const nowIso = new Date().toISOString()
      const { data: updated, error: updErr } = await admin
        .from('order_claim_requests')
        .update({
          status: 'completed',
          resolution_type: 'free_exchange',
          deducted_shipping_fee: 0,
          approved_refund_amount: 0,
          actual_refunded_amount: 0,
          refund_bank_account: null,
          admin_memo: exchangeNote,
          handled_by: adminUser.id,
          completed_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', claim.id)
        .select('*')
        .single()
      if (updErr) throw new Error(updErr.message)

      await admin.from('admin_audit_logs').insert({
        admin_user_id: adminUser.id,
        action: 'order_claim_free_exchange_completed',
        target_table: 'orders',
        target_id: params.id,
        before_summary: { claim_id: claim.id, status: claim.status },
        after_summary: { claim_id: claim.id, status: 'completed', resolution_type: 'free_exchange' },
        note: exchangeNote,
      })

      return NextResponse.json({ ok: true, claim: updated }, { headers: NO_CACHE_HEADERS })
    }

    return NextResponse.json(
      { ok: false, code: 'INVALID_ACTION', message: '지원하지 않는 신청 처리 요청입니다.' },
      { status: 400, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    if (err instanceof OrderClaimError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[POST /api/admin/orders/[id]/claims] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '신청 처리 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
