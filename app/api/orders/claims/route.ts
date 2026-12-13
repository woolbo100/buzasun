import { NextResponse } from 'next/server'
import { createSupabaseAdminClient, getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { getGuestOrderWithTokenService } from '@/lib/server/guest-otp-service'
import { triggerOrderEmailSafe } from '@/lib/server/email-outbox-repo'
import { setAffiliateDisputeHold } from '@/lib/server/affiliate-service'
import {
  addBusinessDaysKst,
  calculateRefundBreakdown,
  determineCustomerClaimEligibility,
  encryptRefundBankAccount,
  findActiveClaimForOrder,
  generateClaimNumber,
  getReturnRoundTripShippingFee,
  isSellerFaultReason,
  maskBankAccountNumber,
  OrderClaimError,
  sanitizeClaimForCustomer,
  type ClaimReasonCategory,
} from '@/lib/server/order-claim-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

const ALLOWED_REASON_CATEGORIES = new Set<ClaimReasonCategory>([
  'change_of_mind',
  'defect_or_damage',
  'wrong_item',
  'content_mismatch',
  'access_error',
  'duplicate_payment',
  'other',
])

/**
 * 고객 취소·반품·환불 신청 접수 API (회원 및 비회원 OTP 인증 공용)
 * - 모든 요청은 신청(order_claim_requests)으로만 접수하며, 주문 취소·PG 환불·권한 회수를 직접 실행하지 않는다.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 형식이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const input = body as Record<string, unknown>
    const requestedOrderId = typeof input.orderId === 'string' ? input.orderId.trim() : ''
    const merchantUid = typeof input.merchantUid === 'string' ? input.merchantUid.trim() : ''
    const accessToken = typeof input.accessToken === 'string' ? input.accessToken.trim() : ''
    const reasonCategoryRaw = typeof input.reasonCategory === 'string' ? input.reasonCategory.trim() : ''
    const reasonDetail = typeof input.reasonDetail === 'string' ? input.reasonDetail.trim().slice(0, 1000) : ''
    const targetItemIds = Array.isArray(input.targetItemIds)
      ? input.targetItemIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      : []

    if (!ALLOWED_REASON_CATEGORIES.has(reasonCategoryRaw as ClaimReasonCategory)) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_REASON_CATEGORY', message: '신청 사유를 올바르게 선택해 주세요.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }
    const reasonCategory = reasonCategoryRaw as ClaimReasonCategory
    if (reasonCategory === 'other' && !reasonDetail) {
      return NextResponse.json(
        { ok: false, code: 'MISSING_REASON_DETAIL', message: '기타 사유 선택 시 상세 내용을 입력해 주세요.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    // 1) 본인 인증 및 주문 소유권 검증 (회원 세션 또는 비회원 OTP 토큰)
    let actorType: 'member' | 'guest'
    let requesterUserId: string | null = null
    let verifiedOrderId: string

    const authUser = await getAuthenticatedServerUser(request)
    if (authUser && !accessToken) {
      if (!requestedOrderId) {
        return NextResponse.json(
          { ok: false, code: 'MISSING_ORDER_ID', message: '주문 정보가 누락되었습니다.' },
          { status: 400, headers: NO_CACHE_HEADERS }
        )
      }
      actorType = 'member'
      requesterUserId = authUser.id
      verifiedOrderId = requestedOrderId
    } else if (merchantUid && accessToken) {
      const guestCheck = await getGuestOrderWithTokenService({ merchantUid, accessToken })
      if (!guestCheck.ok || !guestCheck.order) {
        return NextResponse.json(
          {
            ok: false,
            code: guestCheck.code || 'GUEST_AUTH_FAILED',
            message: guestCheck.message || '비회원 주문 인증이 만료되었거나 유효하지 않습니다.',
          },
          { status: guestCheck.httpStatus || 401, headers: NO_CACHE_HEADERS }
        )
      }
      if (requestedOrderId && requestedOrderId !== guestCheck.order.id) {
        return NextResponse.json(
          { ok: false, code: 'ORDER_OWNERSHIP_MISMATCH', message: '인증된 주문에 대해서만 신청할 수 있습니다.' },
          { status: 403, headers: NO_CACHE_HEADERS }
        )
      }
      actorType = 'guest'
      requesterUserId = null
      verifiedOrderId = guestCheck.order.id
    } else {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '로그인 또는 비회원 주문 인증 후 신청해 주세요.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data: order, error: orderErr } = await admin
      .from('orders')
      .select(`
        id, merchant_uid, user_id, buyer_type,
        payment_method, payment_status, order_status, refund_status, refund_amount,
        subtotal_amount, shipping_fee, total_amount, amount,
        shipping_status, report_status, report_review_status, report_delivered_at,
        is_legacy, is_test,
        order_items ( id, product_type, product_name, line_total, fulfillment_status )
      `)
      .eq('id', verifiedOrderId)
      .maybeSingle()

    if (orderErr) throw new Error(orderErr.message)
    if (!order) {
      return NextResponse.json(
        { ok: false, code: 'ORDER_NOT_FOUND', message: '주문을 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    // 회원은 본인 소유 주문만 신청 가능
    if (actorType === 'member' && order.user_id !== requesterUserId) {
      return NextResponse.json(
        { ok: false, code: 'FORBIDDEN_NOT_OWNER', message: '본인의 주문에 대해서만 신청할 수 있습니다.' },
        { status: 403, headers: NO_CACHE_HEADERS }
      )
    }

    const [activeClaim, downloadCountRes, roundTripFee] = await Promise.all([
      findActiveClaimForOrder(order.id),
      admin
        .from('download_link_logs')
        .select('id', { count: 'exact', head: true })
        .eq('order_id', order.id)
        .eq('status', 'issued'),
      getReturnRoundTripShippingFee(),
    ])

    const downloadIssuedCount = downloadCountRes.count ?? 0
    const eligibility = determineCustomerClaimEligibility(
      {
        ...(order as Record<string, unknown>),
        id: String(order.id),
        download_link_issued_count: downloadIssuedCount,
      },
      activeClaim ? { id: String(activeClaim.id), status: String(activeClaim.status) } : null
    )

    if (!eligibility.canApply || !eligibility.requestType) {
      const status = eligibility.blockedReason === 'ACTIVE_CLAIM_EXISTS' ? 409 : 400
      const msg =
        eligibility.blockedReason === 'ACTIVE_CLAIM_EXISTS'
          ? '이미 진행 중인 취소·반품·환불 신청이 있습니다.'
          : '현재 주문 상태에서는 취소·반품·환불 신청을 접수할 수 없습니다.'
      return NextResponse.json(
        { ok: false, code: eligibility.blockedReason || 'CLAIM_NOT_ALLOWED', message: msg },
        { status, headers: NO_CACHE_HEADERS }
      )
    }

    // 2) 무통장 입금 완료 주문에 한해 환불 계좌 수집 (카드·간편결제 및 미입금 주문은 수집 금지)
    let refundBankName: string | null = null
    let refundBankAccount: string | null = null
    let refundAccountHolder: string | null = null
    let refundBankAccountMasked: string | null = null

    if (eligibility.requiresBankAccount) {
      refundBankName = typeof input.refundBankName === 'string' ? input.refundBankName.trim().slice(0, 40) : ''
      const plainBankAccount =
        typeof input.refundBankAccount === 'string'
          ? input.refundBankAccount.replace(/[^0-9-]/g, '').trim().slice(0, 40)
          : ''
      refundAccountHolder =
        typeof input.refundAccountHolder === 'string' ? input.refundAccountHolder.trim().slice(0, 40) : ''

      if (!refundBankName || !plainBankAccount || !refundAccountHolder) {
        return NextResponse.json(
          {
            ok: false,
            code: 'MISSING_REFUND_BANK_INFO',
            message: '무통장 입금 완료 주문의 환불을 위해 은행명, 계좌번호, 예금주를 모두 입력해 주세요.',
          },
          { status: 400, headers: NO_CACHE_HEADERS }
        )
      }
      refundBankAccountMasked = maskBankAccountNumber(plainBankAccount)
      refundBankAccount = encryptRefundBankAccount(plainBankAccount)
    }

    const isSellerFault = isSellerFaultReason(reasonCategory)
    const calc = calculateRefundBreakdown({
      subtotalAmount: Number(order.subtotal_amount ?? order.total_amount ?? order.amount ?? 0),
      initialShippingFee: Number(order.shipping_fee ?? 0),
      totalAmount: Number(order.total_amount ?? order.amount ?? 0),
      alreadyRefundedAmount: Number(order.refund_amount ?? 0),
      requestType: eligibility.requestType,
      isSellerFault,
      defaultRoundTripShippingFee: roundTripFee,
    })

    const now = new Date()
    const claimNumber = generateClaimNumber(now)
    // 법정 환급 기한 기산일 기준:
    // - 미입금 취소(cancel_unpaid): 금전 환급 없음 -> null
    // - 실물 반품(return_refund): 상품 반환 수령일(return_received_at)부터 3영업일이므로 접수 시점에는 null
    // - 배송 전 취소(cancel) / 디지털 환불(refund): 신청 접수일 기준 3영업일 참고 안내
    const dueAt =
      eligibility.requestType === 'cancel_unpaid' || eligibility.requestType === 'return_refund'
        ? null
        : addBusinessDaysKst(now, 3).toISOString()

    const validItemIds = new Set(((order.order_items as Array<{ id: string }>) || []).map((i) => i.id))
    const sanitizedTargetItemIds = targetItemIds.filter((id) => validItemIds.has(id))
    const rawTargetOrderItemId =
      typeof (body as Record<string, unknown>)?.targetOrderItemId === 'string'
        ? String((body as Record<string, unknown>).targetOrderItemId).trim()
        : ''
    if (rawTargetOrderItemId && !validItemIds.has(rawTargetOrderItemId)) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_TARGET_ORDER_ITEM', message: '해당 주문에 포함되지 않은 상품은 환불 신청할 수 없습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }
    const targetOrderItemId =
      rawTargetOrderItemId || (sanitizedTargetItemIds.length === 1 ? sanitizedTargetItemIds[0] : null)

    const insertPayload: Record<string, unknown> = {
      claim_number: claimNumber,
      order_id: order.id,
      target_order_item_id: targetOrderItemId,
      actor_type: actorType,
      requester_user_id: requesterUserId,
      request_type: eligibility.requestType,
      status: 'requested',
      reason_category: reasonCategory,
      is_seller_fault: isSellerFault,
      reason_detail: reasonDetail || null,
      target_item_ids: sanitizedTargetItemIds,
      order_state_snapshot: {
        payment_status: order.payment_status,
        order_status: order.order_status,
        shipping_status: order.shipping_status,
        report_status: order.report_status,
        report_review_status: order.report_review_status,
        download_link_issued_count: downloadIssuedCount,
      },
      policy_snapshot: {
        policy_version: 'step04-v1',
        round_trip_shipping_fee: roundTripFee,
        custom_made_consent_recorded: false,
        digital_preview_notice_recorded: false,
      },
      requested_amount: calc.expectedRefundAmount,
      deducted_shipping_fee: calc.deductedShippingFee,
      refund_bank_name: refundBankName,
      refund_bank_account: refundBankAccount,
      refund_account_holder: refundAccountHolder,
      refund_bank_account_masked: refundBankAccountMasked,
      due_at: dueAt,
    }

    let insertRes = await admin.from('order_claim_requests').insert(insertPayload).select('*').single()
    if (insertRes.error && insertRes.error.message.includes('target_order_item_id')) {
      delete insertPayload.target_order_item_id
      insertRes = await admin.from('order_claim_requests').insert(insertPayload).select('*').single()
    }
    const inserted = insertRes.data
    const insertErr = insertRes.error

    if (insertErr) {
      if (
        insertErr.code === '23505' ||
        insertErr.message.includes('uq_order_claim_requests_active') ||
        insertErr.message.includes('CONFLICTING_ACTIVE_')
      ) {
        return NextResponse.json(
          { ok: false, code: 'ACTIVE_CLAIM_EXISTS', message: '이미 진행 중인 취소·반품·환불 신청이 있습니다.' },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(insertErr.message)
    }

    // 환불·반품 분쟁 진행 중 추천인 정산 보류 (비차단)
    await setAffiliateDisputeHold({
      orderId: order.id,
      hold: true,
      reason: `고객 취소·반품·환불 신청 접수 (${reasonCategory})`,
    })

    // 비차단 이메일 발송 (고객 신청 접수 안내 + 관리자 신규 신청 알림)
    await Promise.all([
      triggerOrderEmailSafe({ orderId: order.id, emailType: 'claim_received', claimId: inserted.id }),
      triggerOrderEmailSafe({ orderId: order.id, emailType: 'admin_claim_received', claimId: inserted.id }),
    ])

    return NextResponse.json(
      {
        ok: true,
        claim: sanitizeClaimForCustomer(inserted as Record<string, unknown>),
        message: '신청이 정상적으로 접수되었습니다. 관리자 확인 후 처리 결과를 안내해 드립니다.',
      },
      { status: 201, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof OrderClaimError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[POST /api/orders/claims] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '신청 접수 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
