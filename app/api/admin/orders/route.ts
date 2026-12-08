import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const admin = createSupabaseAdminClient()

    const { searchParams } = new URL(request.url)
    const filter = (searchParams.get('filter') || 'ALL').trim()

    let query = admin
      .from('orders')
      .select(`
        id, merchant_uid, created_at, customer_name, customer_email, customer_phone,
        buyer_type, user_id, product_id, product_name, product_title, payment_name,
        amount, subtotal_amount, shipping_fee, discount_amount, total_amount,
        payment_method, payment_status, order_status, report_status,
        depositor_name, bank_name, bank_account, account_holder,
        is_test, is_legacy, legacy_verification_status,
        order_items ( id, product_name, product_type, quantity, line_total, fulfillment_status )
      `)
      .order('created_at', { ascending: false })

    if (filter === 'WAITING_DEPOSIT') {
      query = query
        .eq('payment_method', 'bank_transfer_manual')
        .eq('payment_status', '결제대기')
    } else if (filter === 'PAID') {
      query = query.eq('payment_status', '결제완료')
    } else if (filter === 'CANCELLED_REFUNDED') {
      query = query.in('payment_status', ['취소완료', '환불완료'])
    } else if (filter === 'TEST') {
      query = query.eq('is_test', true)
    } else if (filter === 'LEGACY') {
      query = query.eq('is_legacy', true)
    }

    const { data, error } = await query
    if (error) throw new Error(error.message)

    let rows = (data || []) as Array<Record<string, unknown>>
    if (filter === 'EBOOK') {
      rows = rows.filter((r) => {
        const items = (r.order_items as Array<{ product_type?: string }> | undefined) || []
        return items.some((i) => ['digital_ebook', 'bundle', 'digital_bundle'].includes(i.product_type || ''))
      })
    } else if (filter === 'REPORT') {
      rows = rows.filter((r) => {
        const items = (r.order_items as Array<{ product_type?: string }> | undefined) || []
        return items.some((i) => i.product_type === 'digital_report') || Boolean(r.report_status)
      })
    }

    return NextResponse.json({ ok: true, orders: rows })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    console.error('[GET /api/admin/orders] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '주문 목록을 불러오지 못했습니다.' }, { status: 500 })
  }
}
