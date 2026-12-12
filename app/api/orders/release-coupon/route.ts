import crypto from 'crypto'
import { NextResponse } from 'next/server'
import { createSupabaseAdminClient, getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { releaseCouponForOrderSafe } from '@/lib/server/coupons-service'

export const dynamic = 'force-dynamic'

/**
 * PG 결제창 취소 또는 실패 시, 아직 미결제(pending) 상태인 주문의 쿠폰 예약을 즉시 해제한다.
 * - 회원 주문은 본인 user_id 일치 검증
 * - 비회원 주문은 guestAccessToken 해시 검증
 * - 이미 결제 완료(paid)된 주문에는 절대 영향을 주지 않음
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ ok: false, code: 'INVALID_BODY' }, { status: 400 })
    }

    const input = body as Record<string, unknown>
    const merchantUid = typeof input.merchantUid === 'string' ? input.merchantUid.trim() : ''
    const guestAccessToken = typeof input.guestAccessToken === 'string' ? input.guestAccessToken.trim() : ''
    const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 120) : 'payment_cancelled'

    if (!merchantUid) {
      return NextResponse.json({ ok: false, code: 'MISSING_MERCHANT_UID' }, { status: 400 })
    }

    const admin = createSupabaseAdminClient()
    const { data: order, error } = await admin
      .from('orders')
      .select('id, user_id, buyer_type, order_status, payment_status')
      .eq('merchant_uid', merchantUid)
      .maybeSingle()

    if (error || !order) {
      return NextResponse.json({ ok: false, code: 'ORDER_NOT_FOUND' }, { status: 404 })
    }

    // 결제 대기(pending) 상태일 때만 예약 해제 허용
    if (order.order_status !== 'pending' || order.payment_status === '결제완료') {
      return NextResponse.json({ ok: true, skipped: true })
    }

    const authenticatedUser = await getAuthenticatedServerUser(request)
    if (order.buyer_type === 'member' || order.user_id) {
      if (!authenticatedUser || authenticatedUser.id !== order.user_id) {
        return NextResponse.json({ ok: false, code: 'FORBIDDEN' }, { status: 403 })
      }
    } else {
      if (!guestAccessToken) {
        return NextResponse.json({ ok: false, code: 'FORBIDDEN' }, { status: 403 })
      }
      const { data: meta } = await admin
        .from('order_security_meta')
        .select('guest_access_token_hash')
        .eq('order_id', order.id)
        .maybeSingle()
      const expectedHash = meta?.guest_access_token_hash
      const actualHash = crypto.createHash('sha256').update(guestAccessToken).digest('hex')
      if (!expectedHash || expectedHash !== actualHash) {
        return NextResponse.json({ ok: false, code: 'FORBIDDEN' }, { status: 403 })
      }
    }

    await releaseCouponForOrderSafe(order.id, reason)
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[POST /api/orders/release-coupon] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR' }, { status: 500 })
  }
}
