import { NextResponse } from 'next/server'
import { createHash, timingSafeEqual } from 'crypto'
import { createSupabaseAdminClient, getAuthenticatedServerUser } from '@/lib/server/supabase-admin'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

function hashGuestToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false
  return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'))
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const merchantUid = (searchParams.get('merchant_uid') || '').trim()
    if (!merchantUid) {
      return NextResponse.json(
        { ok: false, code: 'MISSING_MERCHANT_UID', message: '주문번호가 필요합니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const authenticatedUser = await getAuthenticatedServerUser(request)
    const guestToken = (request.headers.get('x-guest-access-token') || '').trim()

    const admin = createSupabaseAdminClient()
    const { data: order, error: orderErr } = await admin
      .from('orders')
      .select(
        'id, merchant_uid, user_id, buyer_type, order_status, payment_status, payment_method, shipping_fee, total_amount, product_id, product_name, is_test, depositor_name, bank_name, bank_account, account_holder, bank_payment_notice, is_legacy, created_at'
      )
      .eq('merchant_uid', merchantUid)
      .maybeSingle()

    if (orderErr) throw new Error(orderErr.message)
    if (!order || order.is_legacy) {
      return NextResponse.json(
        { ok: false, code: 'ORDER_NOT_FOUND', message: '주문 정보를 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    let authorized = false
    if (authenticatedUser && order.user_id && order.user_id === authenticatedUser.id) {
      authorized = true
    } else if (!order.user_id && guestToken) {
      const { data: meta } = await admin
        .from('order_security_meta')
        .select('guest_access_token_hash')
        .eq('order_id', order.id)
        .maybeSingle()

      const storedHash = (meta as { guest_access_token_hash?: string | null } | null)?.guest_access_token_hash
      if (storedHash && constantTimeHexEqual(hashGuestToken(guestToken), storedHash)) {
        authorized = true
      }
    }

    if (!authorized) {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '해당 주문을 조회할 권한이 없습니다.' },
        { status: 403, headers: NO_CACHE_HEADERS }
      )
    }

    const { data: items } = await admin
      .from('order_items')
      .select('product_type, product_name, quantity, line_total')
      .eq('order_id', order.id)

    const hasEbook = (items ?? []).some(
      (i) => i.product_type === 'digital_ebook' || i.product_type === 'ebook' || i.product_type === 'bundle'
    )
    const hasReport = (items ?? []).some((i) => i.product_type === 'digital_report')
    const hasPhysical = (items ?? []).some((i) => i.product_type === 'physical')

    return NextResponse.json(
      {
        ok: true,
        order: {
          merchant_uid: order.merchant_uid,
          buyer_type: order.buyer_type,
          order_status: order.order_status,
          payment_status: order.payment_status,
          payment_method: order.payment_method,
          shipping_fee: order.shipping_fee ?? 0,
          total_amount: order.total_amount,
          product_id: order.product_id ?? null,
          product_name: order.product_name,
          is_test: Boolean(order.is_test),
          created_at: order.created_at,
          has_ebook: hasEbook,
          has_report: hasReport,
          has_physical: hasPhysical,
          bank_snapshot:
            order.payment_method === 'bank_transfer_manual'
              ? {
                  depositorName: order.depositor_name,
                  bankName: order.bank_name,
                  bankAccount: order.bank_account,
                  accountHolder: order.account_holder,
                  paymentNotice: order.bank_payment_notice,
                }
              : null,
        },
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[GET /api/orders/summary] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '주문 요약 조회 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
