import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'

export const dynamic = 'force-dynamic'

const ALLOWED_STATUSES = new Set(['all', '접수완료', '작성중', '발송완료'])

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const { searchParams } = new URL(request.url)
    const status = (searchParams.get('status') || 'all').trim()
    const testMode = searchParams.get('testMode') === 'true'

    if (!ALLOWED_STATUSES.has(status)) {
      return NextResponse.json({ ok: false, code: 'INVALID_STATUS', message: '허용되지 않는 리포트 상태입니다.' }, { status: 400 })
    }

    const admin = createSupabaseAdminClient()
    let query = admin
      .from('orders')
      .select(`
        id, merchant_uid, created_at, customer_name, customer_email, buyer_type,
        product_name, product_title, payment_status, order_status,
        report_status, report_review_status, report_file_version, report_file_path,
        report_delivered_at, is_test, is_legacy,
        order_items!inner ( id, product_type, product_name, fulfillment_status ),
        payments!inner ( id, status, payment_channel, verified_at ),
        user_entitlements!inner ( id, entitlement_type, status )
      `)
      .eq('is_test', testMode)
      .eq('is_legacy', false)
      .eq('payment_status', '결제완료')
      .in('order_status', ['paid', 'preparing', 'shipped', 'delivered'])
      .eq('refund_status', 'none')
      .eq('order_items.product_type', 'digital_report')
      .eq('payments.status', 'paid')
      .eq('user_entitlements.entitlement_type', 'report')
      .eq('user_entitlements.status', 'active')
      .order('created_at', { ascending: false })

    if (status !== 'all') {
      query = query.eq('report_status', status)
    }

    const { data, error } = await query
    if (error) throw new Error(error.message)

    return NextResponse.json({ ok: true, reports: data || [] })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '리포트 제작 목록을 불러오지 못했습니다.' }, { status: 500 })
  }
}
