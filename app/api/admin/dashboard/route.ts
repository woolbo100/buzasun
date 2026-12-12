import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { getShippingPolicy } from '@/lib/server/shipping-policy-repo'
import {
  computeAdminDashboardData,
  type DashboardMode,
  type DashboardPeriod,
  type DashboardOrderRow,
  type DashboardOrderItemRow,
  type DashboardPaymentRow,
  type DashboardProductRow,
  type DashboardEbookRow,
  type DashboardBundleItemRow,
  type DashboardProfileRow,
  type DashboardEmailOutboxRow,
  type DashboardDownloadLogRow,
  type DashboardClaimRow,
  type DashboardReportFulfillmentRow,
} from '@/lib/server/admin-dashboard-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

const VALID_PERIODS = new Set<DashboardPeriod>(['today', '7d', '30d', 'month', 'all'])
const VALID_MODES = new Set<DashboardMode>(['live', 'test'])

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)

    const { searchParams } = new URL(request.url)
    const rawPeriod = (searchParams.get('period') || '30d') as DashboardPeriod
    const rawMode = (searchParams.get('mode') || 'live') as DashboardMode

    if (!VALID_PERIODS.has(rawPeriod)) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_PERIOD', message: '유효하지 않은 조회 기간입니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }
    if (!VALID_MODES.has(rawMode)) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_MODE', message: '유효하지 않은 조회 모드입니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()

    const [
      ordersRes,
      orderItemsRes,
      paymentsRes,
      productsRes,
      ebooksRes,
      bundleItemsRes,
      profilesRes,
      emailOutboxRes,
      downloadLogsRes,
      claimsRes,
      reportFulfillmentsRes,
      shippingPolicy,
    ] = await Promise.all([
      admin
        .from('orders')
        .select(
          'id, merchant_uid, user_id, buyer_type, customer_email, product_name, product_title, payment_method, payment_status, order_status, refund_status, refund_amount, subtotal_amount, shipping_fee, total_amount, amount, is_test, is_legacy, deposit_confirmed_at, refund_completed_at, report_status, report_review_status, report_delivered_at, shipping_status, created_at, updated_at'
        )
        .order('created_at', { ascending: false })
        .limit(5000),
      admin
        .from('order_items')
        .select('id, order_id, product_id, product_slug, product_name, product_type, quantity, line_total, fulfillment_status')
        .limit(10000),
      admin
        .from('payments')
        .select('id, order_id, status, amount, cancelled_amount, pay_method, verified_at, is_test, created_at, updated_at')
        .limit(5000),
      admin
        .from('products')
        .select('id, slug, product_id, name, type, price, sale_price, is_sale_active, sale_start_at, sale_end_at, is_active'),
      admin.from('ebooks').select('id, product_id, is_active, storage_path'),
      admin.from('product_bundle_items').select('bundle_product_id, ebook_id'),
      admin.from('profiles').select('id, role, created_at'),
      admin.from('email_outbox').select('id, status, is_test').limit(5000),
      admin.from('download_link_logs').select('id, status').limit(5000),
      admin
        .from('order_claim_requests')
        .select('id, order_id, request_type, status, actual_refunded_amount, completed_at, created_at')
        .limit(5000),
      admin
        .from('report_fulfillments')
        .select('id, order_id, order_item_id, report_status, review_status, delivered_at')
        .limit(5000),
      getShippingPolicy(),
    ])

    const errors = [
      ordersRes.error,
      orderItemsRes.error,
      paymentsRes.error,
      productsRes.error,
      ebooksRes.error,
      bundleItemsRes.error,
      profilesRes.error,
      emailOutboxRes.error,
      downloadLogsRes.error,
      claimsRes.error,
      reportFulfillmentsRes.error,
    ].filter(Boolean)

    if (errors.length > 0) {
      throw new Error(errors[0]!.message)
    }

    const dashboard = computeAdminDashboardData(
      {
        orders: (ordersRes.data || []) as DashboardOrderRow[],
        orderItems: (orderItemsRes.data || []) as DashboardOrderItemRow[],
        payments: (paymentsRes.data || []) as DashboardPaymentRow[],
        products: (productsRes.data || []) as DashboardProductRow[],
        ebooks: (ebooksRes.data || []) as DashboardEbookRow[],
        bundleItems: (bundleItemsRes.data || []) as DashboardBundleItemRow[],
        profiles: (profilesRes.data || []) as DashboardProfileRow[],
        emailOutbox: (emailOutboxRes.data || []) as DashboardEmailOutboxRow[],
        downloadLogs: (downloadLogsRes.data || []) as DashboardDownloadLogRow[],
        claims: (claimsRes.data || []) as DashboardClaimRow[],
        reportFulfillments: (reportFulfillmentsRes.data || []) as DashboardReportFulfillmentRow[],
        shippingPolicy,
      },
      { period: rawPeriod, mode: rawMode }
    )

    // 미답변 1:1 문의 건수 집계 (오류 발생 시 대시보드 전체 실패 방지 + 정상 0건으로 위장하지 않음)
    let inquiriesSummary: { unansweredCount: number | null; loadError: boolean } = {
      unansweredCount: null,
      loadError: false,
    }
    try {
      const { count, error: inqErr } = await admin
        .from('inquiries')
        .select('id', { count: 'exact', head: true })
        .in('status', ['received', 'in_progress'])
      if (inqErr) {
        console.error('[GET /api/admin/dashboard] inquiries count error:', inqErr.message)
        inquiriesSummary = { unansweredCount: null, loadError: true }
      } else {
        inquiriesSummary = { unansweredCount: count ?? 0, loadError: false }
      }
    } catch (inqEx) {
      console.error('[GET /api/admin/dashboard] inquiries exception:', inqEx instanceof Error ? inqEx.message : 'unknown')
      inquiriesSummary = { unansweredCount: null, loadError: true }
    }

    return NextResponse.json(
      { ok: true, dashboard: { ...dashboard, inquiries: inquiriesSummary } },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[GET /api/admin/dashboard] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '관리자 대시보드 데이터를 불러오는 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
