import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import { handleAdminReportError } from '@/lib/server/admin-report-repo'
import { findActiveClaimForOrder } from '@/lib/server/order-claim-service'
import {
  findActiveClaimBlockingReport,
  listReportFulfillmentsByOrderIds,
} from '@/lib/server/report-fulfillment-service'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'

export const dynamic = 'force-dynamic'

export async function GET(
  request: Request,
  { params }: { params: { orderId: string } }
) {
  try {
    await requireAdminUser(request)
    const orderId = String(params?.orderId || '').trim()
    const { searchParams } = new URL(request.url)
    const requestedFulfillmentId = (searchParams.get('fulfillmentId') || '').trim() || null
    const admin = createSupabaseAdminClient()

    const [
      { data: order, error: orderErr },
      { data: orderItems, error: itemsErr },
      { data: payments, error: payErr },
      { data: entitlements, error: entErr },
      fulfillmentsMap,
    ] = await Promise.all([
      admin.from('orders').select('*').eq('id', orderId).maybeSingle(),
      admin.from('order_items').select('*').eq('order_id', orderId),
      admin.from('payments').select('id, status, amount, verified_at, is_test, pay_method').eq('order_id', orderId),
      admin.from('user_entitlements').select('id, order_item_id, entitlement_type, status, granted_at').eq('order_id', orderId),
      listReportFulfillmentsByOrderIds([orderId]),
    ])

    if (orderErr) throw new Error(orderErr.message)
    if (!order) {
      return NextResponse.json({ ok: false, code: 'ORDER_NOT_FOUND', message: '주문을 찾을 수 없습니다.' }, { status: 404 })
    }
    if (itemsErr) throw new Error(itemsErr.message)
    if (payErr) throw new Error(payErr.message)
    if (entErr) throw new Error(entErr.message)

    const fulfillments = fulfillmentsMap.get(orderId) || []
    const activeFulfillment =
      (requestedFulfillmentId ? fulfillments.find((f) => f.id === requestedFulfillmentId) : fulfillments[0]) || null

    if (requestedFulfillmentId && fulfillments.length > 0 && !activeFulfillment) {
      return NextResponse.json(
        { ok: false, code: 'FULFILLMENT_NOT_FOUND', message: '해당 주문의 리포트 항목을 찾을 수 없습니다.' },
        { status: 404 }
      )
    }

    // 선택된 리포트 항목 기준으로 report_data 및 report_file_versions 조회 (다른 리포트 데이터 격리)
    let reportData: unknown = null
    if (activeFulfillment) {
      const rdRes = await admin
        .from('report_data')
        .select('*')
        .eq('fulfillment_id', activeFulfillment.id)
        .maybeSingle()
      if (!rdRes.error) {
        reportData = rdRes.data || null
      } else if (rdRes.error.message.includes('fulfillment_id')) {
        const legacyRd = await admin.from('report_data').select('*').eq('order_id', orderId).maybeSingle()
        reportData = legacyRd.data || null
      }
    } else {
      const legacyRd = await admin.from('report_data').select('*').eq('order_id', orderId).maybeSingle()
      reportData = legacyRd.data || null
    }

    let versions: unknown[] = []
    if (activeFulfillment) {
      const verRes = await admin
        .from('report_file_versions')
        .select('id, fulfillment_id, version_no, storage_bucket, storage_path, file_size_bytes, file_sha256, review_status, uploaded_at, reviewed_at, rejected_reason')
        .eq('fulfillment_id', activeFulfillment.id)
        .order('version_no', { ascending: false })
      if (!verRes.error) {
        versions = verRes.data || []
      } else if (verRes.error.message.includes('fulfillment_id')) {
        const legacyVer = await admin
          .from('report_file_versions')
          .select('id, version_no, storage_bucket, storage_path, file_size_bytes, file_sha256, review_status, uploaded_at, reviewed_at, rejected_reason')
          .eq('order_id', orderId)
          .order('version_no', { ascending: false })
        versions = legacyVer.data || []
      }
    } else {
      const legacyVer = await admin
        .from('report_file_versions')
        .select('id, version_no, storage_bucket, storage_path, file_size_bytes, file_sha256, review_status, uploaded_at, reviewed_at, rejected_reason')
        .eq('order_id', orderId)
        .order('version_no', { ascending: false })
      versions = legacyVer.data || []
    }

    // 전체 주문 또는 선택 리포트(order_item_id) 차단 환불 신청 확인
    const activeClaim = activeFulfillment
      ? await findActiveClaimBlockingReport(orderId, activeFulfillment.order_item_id).catch(() => null)
      : await findActiveClaimForOrder(orderId, { failClosed: false })

    // 선택된 리포트 상태를 주문 뷰에 투영해 기존 상세 UI가 자연스럽게 동작하도록 지원
    const effectiveOrder = activeFulfillment
      ? {
          ...order,
          product_name: activeFulfillment.product_name,
          product_title: activeFulfillment.product_name,
          report_status: activeFulfillment.report_status,
          report_review_status: activeFulfillment.review_status,
          report_file_version: activeFulfillment.file_version,
          report_file_path: activeFulfillment.file_path,
          report_rejected_reason: activeFulfillment.rejected_reason,
          report_delivered_at: activeFulfillment.delivered_at,
          partner_info: activeFulfillment.requires_partner_info ? activeFulfillment.partner_info_snapshot : null,
        }
      : order

    return NextResponse.json({
      ok: true,
      order: effectiveOrder,
      orderItems: orderItems || [],
      fulfillments,
      activeFulfillment,
      reportData,
      versions,
      payments: payments || [],
      entitlements: entitlements || [],
      activeClaim,
    })
  } catch (err) {
    return handleAdminReportError(err)
  }
}
