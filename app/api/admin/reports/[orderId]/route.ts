import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import { handleAdminReportError } from '@/lib/server/admin-report-repo'
import { findActiveClaimForOrder } from '@/lib/server/order-claim-service'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'

export const dynamic = 'force-dynamic'

export async function GET(
  request: Request,
  { params }: { params: { orderId: string } }
) {
  try {
    await requireAdminUser(request)
    const orderId = String(params?.orderId || '').trim()
    const admin = createSupabaseAdminClient()

    const [
      { data: order, error: orderErr },
      { data: orderItems, error: itemsErr },
      { data: reportData, error: reportDataErr },
      { data: versions, error: verErr },
      { data: payments, error: payErr },
      { data: entitlements, error: entErr },
    ] = await Promise.all([
      admin.from('orders').select('*').eq('id', orderId).maybeSingle(),
      admin.from('order_items').select('*').eq('order_id', orderId),
      admin.from('report_data').select('*').eq('order_id', orderId).maybeSingle(),
      admin
        .from('report_file_versions')
        .select('id, version_no, storage_bucket, storage_path, file_size_bytes, file_sha256, review_status, uploaded_at, reviewed_at, rejected_reason')
        .eq('order_id', orderId)
        .order('version_no', { ascending: false }),
      admin.from('payments').select('id, status, amount, verified_at, is_test, pay_method').eq('order_id', orderId),
      admin.from('user_entitlements').select('id, entitlement_type, status, granted_at').eq('order_id', orderId),
    ])

    if (orderErr) throw new Error(orderErr.message)
    if (!order) {
      return NextResponse.json({ ok: false, code: 'ORDER_NOT_FOUND', message: '주문을 찾을 수 없습니다.' }, { status: 404 })
    }
    if (itemsErr) throw new Error(itemsErr.message)
    if (reportDataErr) throw new Error(reportDataErr.message)
    if (verErr) throw new Error(verErr.message)
    if (payErr) throw new Error(payErr.message)
    if (entErr) throw new Error(entErr.message)

    const activeClaim = await findActiveClaimForOrder(orderId, { failClosed: false })

    return NextResponse.json({
      ok: true,
      order,
      orderItems: orderItems || [],
      reportData: reportData || null,
      versions: versions || [],
      payments: payments || [],
      entitlements: entitlements || [],
      activeClaim,
    })
  } catch (err) {
    return handleAdminReportError(err)
  }
}
