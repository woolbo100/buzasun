import { NextResponse } from 'next/server'
import { triggerOrderEmailSafe } from '@/lib/server/email-outbox-repo'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { findActiveClaimForOrder, OrderClaimError } from '@/lib/server/order-claim-service'

const ALLOWED_SHIPPING_STATUSES = new Set(['pending', 'preparing', 'shipped', 'delivered'])

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 본문이 올바르지 않습니다.' },
        { status: 400 }
      )
    }

    const input = body as Record<string, unknown>
    const shippingStatus = typeof input.shippingStatus === 'string' ? input.shippingStatus.trim() : ''
    const courier = typeof input.courier === 'string' ? input.courier.trim().slice(0, 80) : ''
    const trackingNumber =
      typeof input.trackingNumber === 'string' ? input.trackingNumber.trim().slice(0, 80) : ''
    const note = typeof input.note === 'string' ? input.note.trim().slice(0, 300) : ''

    if (!ALLOWED_SHIPPING_STATUSES.has(shippingStatus)) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_SHIPPING_STATUS', message: '유효한 배송 상태값이 아닙니다.' },
        { status: 400 }
      )
    }

    if (shippingStatus === 'shipped' || shippingStatus === 'delivered') {
      const activeClaim = await findActiveClaimForOrder(params.id)
      if (activeClaim) {
        return NextResponse.json(
          {
            ok: false,
            code: 'ACTIVE_CLAIM_BLOCKS_SHIPPING',
            message: '진행 중인 취소·반품·환불 신청이 있어 신규 출고 처리를 차단했습니다. 먼저 신청을 처리해 주세요.',
          },
          { status: 409 }
        )
      }
      if (!courier) {
        return NextResponse.json(
          { ok: false, code: 'MISSING_COURIER', message: '택배사를 입력해 주세요.' },
          { status: 400 }
        )
      }
      if (!trackingNumber) {
        return NextResponse.json(
          { ok: false, code: 'MISSING_TRACKING_NUMBER', message: '송장번호를 입력해 주세요.' },
          { status: 400 }
        )
      }
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin.rpc('update_order_shipping_status', {
      p_order_id: params.id,
      p_admin_user_id: adminUser.id,
      p_shipping_status: shippingStatus,
      p_courier: courier || null,
      p_tracking_number: trackingNumber || null,
      p_note: note || null,
    })

    if (error) {
      if (error.message.includes('Forbidden: user')) {
        return NextResponse.json(
          { ok: false, code: 'FORBIDDEN_ADMIN_ONLY', message: '관리자 권한이 확인되지 않았습니다.' },
          { status: 403 }
        )
      }
      if (error.message.includes('Legacy orders cannot update')) {
        return NextResponse.json(
          { ok: false, code: 'LEGACY_ORDER_BLOCKED', message: '기존 레거시 주문은 배송 상태를 변경할 수 없습니다.' },
          { status: 403 }
        )
      }
      if (error.message.includes('Invalid shipping status transition')) {
        return NextResponse.json(
          { ok: false, code: 'INVALID_SHIPPING_TRANSITION', message: '이전 배송 단계로 되돌릴 수 없습니다.' },
          { status: 409 }
        )
      }
      if (error.message.includes('Courier and tracking_number are required')) {
        return NextResponse.json(
          { ok: false, code: 'COURIER_AND_TRACKING_REQUIRED', message: '배송중·배송완료 처리 시 택배사와 운송장 번호를 모두 입력해 주세요.' },
          { status: 400 }
        )
      }
      if (error.message.includes('Unpaid, cancelled, or refunded')) {
        return NextResponse.json(
          {
            ok: false,
            code: 'UNPAID_OR_REFUNDED_ORDER',
            message: '결제 완료 및 미환불 상태의 주문만 배송 상태를 변경할 수 있습니다.',
          },
          { status: 409 }
        )
      }
      if (error.message.includes('does not contain any physical')) {
        return NextResponse.json(
          {
            ok: false,
            code: 'NO_PHYSICAL_ITEMS',
            message: '실물 상품이 포함되지 않은 주문입니다.',
          },
          { status: 422 }
        )
      }
      if (error.message.includes('ACTIVE_CLAIM_BLOCKS_SHIPPING')) {
        return NextResponse.json(
          {
            ok: false,
            code: 'ACTIVE_CLAIM_BLOCKS_SHIPPING',
            message: '진행 중인 취소·반품·환불 신청이 있어 신규 출고 처리를 차단했습니다. 먼저 신청을 처리해 주세요.',
          },
          { status: 409 }
        )
      }
      if (error.message.includes('Order not found')) {
        return NextResponse.json(
          { ok: false, code: 'ORDER_NOT_FOUND', message: '주문을 찾을 수 없습니다.' },
          { status: 404 }
        )
      }
      throw new Error(error.message)
    }

    if (shippingStatus === 'shipped') {
      await triggerOrderEmailSafe({
        orderId: params.id,
        emailType: 'shipping_started',
      })
    }

    return NextResponse.json({ ok: true, shipping: data })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    if (err instanceof OrderClaimError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    console.error('[POST /api/admin/orders/[id]/shipping] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '배송 상태 저장 중 오류가 발생했습니다.' },
      { status: 500 }
    )
  }
}
