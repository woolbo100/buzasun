import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { listReportFulfillmentsByOrderIds } from '@/lib/server/report-fulfillment-service'

export const dynamic = 'force-dynamic'

type ReportFilterKey = 'all' | 'received' | 'writing' | 'pending_review' | 'rejected' | 'completed'

const STATUS_ALIASES: Record<string, ReportFilterKey> = {
  all: 'all',
  received: 'received',
  '접수완료': 'received',
  writing: 'writing',
  '작성중': 'writing',
  pending_review: 'pending_review',
  rejected: 'rejected',
  completed: 'completed',
  approved: 'completed',
  delivered: 'completed',
  '발송완료': 'completed',
}

type ReportRow = Record<string, unknown> & {
  report_status?: string | null
  report_review_status?: string | null
  report_delivered_at?: string | null
}

/**
 * 대시보드(admin-dashboard-service.ts)와 완전히 동일한 상호배타적 리포트 단계 분류
 */
function classifyReportFilter(row: ReportRow): Exclude<ReportFilterKey, 'all'> {
  if (
    row.report_review_status === 'delivered' ||
    row.report_status === '발송완료' ||
    Boolean(row.report_delivered_at) ||
    row.report_review_status === 'approved'
  ) {
    return 'completed'
  }
  if (row.report_review_status === 'rejected') return 'rejected'
  if (row.report_review_status === 'pending_review') return 'pending_review'
  if (row.report_review_status === 'writing' || row.report_status === '작성중') return 'writing'
  return 'received'
}

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const { searchParams } = new URL(request.url)
    const rawStatus = (searchParams.get('status') || 'all').trim()
    const normalizedStatus = STATUS_ALIASES[rawStatus]
    const rawMode = (searchParams.get('mode') || '').trim()
    const testMode =
      rawMode === 'test' ||
      (rawMode !== 'live' && searchParams.get('testMode') === 'true')

    if (!normalizedStatus) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_STATUS', message: '허용되지 않는 리포트 상태입니다.' },
        { status: 400 }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('orders')
      .select(`
        id, merchant_uid, created_at, customer_name, customer_email, buyer_type,
        product_name, product_title, payment_status, order_status, refund_status,
        report_status, report_review_status, report_file_version, report_file_path,
        report_delivered_at, is_test, is_legacy,
        order_items!inner ( id, product_type, product_name, fulfillment_status ),
        payments ( id, status, payment_channel, verified_at )
      `)
      .eq('is_test', testMode)
      .eq('is_legacy', false)
      .eq('payment_status', '결제완료')
      .in('order_status', ['paid', 'preparing', 'shipped', 'delivered'])
      .eq('refund_status', 'none')
      .eq('order_items.product_type', 'digital_report')
      .order('created_at', { ascending: false })

    if (error) throw new Error(error.message)

    const rawOrders = (data || []) as Array<ReportRow & { id: string; product_name?: string | null; product_title?: string | null }>
    const orderIds = rawOrders.map((o) => String(o.id))
    const fulfillmentsByOrder = await listReportFulfillmentsByOrderIds(orderIds)

    // report_fulfillments가 존재하면 리포트 1건 = 1행으로 전개 (복수 리포트 독립 관리), 없으면 기존 단일 주문 행 유지
    const allReports: ReportRow[] = []
    for (const order of rawOrders) {
      const fList = fulfillmentsByOrder.get(String(order.id)) || []
      if (fList.length > 0) {
        for (const f of fList) {
          allReports.push({
            ...order,
            fulfillment_id: f.id,
            order_item_id: f.order_item_id,
            product_name: f.product_name,
            product_title: f.product_name,
            product_slug: f.product_slug,
            requires_partner_info: f.requires_partner_info,
            report_status: f.report_status,
            report_review_status: f.review_status,
            report_file_version: f.file_version,
            report_file_path: f.file_path,
            report_delivered_at: f.delivered_at,
            is_multi_report_order: fList.length > 1,
            order_report_count: fList.length,
          })
        }
      } else {
        allReports.push({
          ...order,
          fulfillment_id: null,
          is_multi_report_order: false,
          order_report_count: 1,
        })
      }
    }

    const counts: Record<ReportFilterKey, number> = {
      all: allReports.length,
      received: 0,
      writing: 0,
      pending_review: 0,
      rejected: 0,
      completed: 0,
    }

    for (const row of allReports) {
      const bucket = classifyReportFilter(row)
      counts[bucket] += 1
    }

    const reports =
      normalizedStatus === 'all'
        ? allReports
        : allReports.filter((row) => classifyReportFilter(row) === normalizedStatus)

    return NextResponse.json({
      ok: true,
      status: normalizedStatus,
      testMode,
      reports,
      counts,
    })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '리포트 제작 목록을 불러오지 못했습니다.' }, { status: 500 })
  }
}
