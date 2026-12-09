import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'

export const dynamic = 'force-dynamic'

type OrderItemLite = {
  id?: string
  product_name?: string
  product_type?: string
  quantity?: number
  line_total?: number
  fulfillment_status?: string
}

type OrderRow = Record<string, unknown> & {
  payment_method?: string | null
  payment_status?: string | null
  order_status?: string | null
  refund_status?: string | null
  shipping_status?: string | null
  report_status?: string | null
  report_review_status?: string | null
  report_delivered_at?: string | null
  is_test?: boolean | null
  is_legacy?: boolean | null
  order_items?: OrderItemLite[]
}

function isLegacyOrder(o: OrderRow): boolean {
  return o.is_legacy === true || o.payment_method === 'legacy'
}

function hasPhysicalItem(o: OrderRow): boolean {
  return (o.order_items || []).some((i) => i.product_type === 'physical')
}

function hasReportItem(o: OrderRow): boolean {
  return (o.order_items || []).some((i) => i.product_type === 'digital_report')
}

function hasEbookItem(o: OrderRow): boolean {
  return (o.order_items || []).some((i) =>
    ['digital_ebook', 'bundle', 'digital_bundle'].includes(i.product_type || '')
  )
}

function isActivePaidFulfillable(o: OrderRow): boolean {
  return (
    o.payment_status === '결제완료' &&
    ['paid', 'preparing', 'shipped', 'delivered'].includes(o.order_status || 'paid') &&
    (o.refund_status || 'none') === 'none'
  )
}

function isWaitingDeposit(o: OrderRow): boolean {
  return o.payment_method === 'bank_transfer_manual' && o.payment_status === '결제대기'
}

function isShippingPending(o: OrderRow): boolean {
  if (!isActivePaidFulfillable(o) || !hasPhysicalItem(o)) return false
  const s = o.shipping_status || 'pending'
  return s === 'pending' || s === 'preparing'
}

function isShippingInProgress(o: OrderRow): boolean {
  return isActivePaidFulfillable(o) && hasPhysicalItem(o) && o.shipping_status === 'shipped'
}

function isShippingDelivered(o: OrderRow): boolean {
  return isActivePaidFulfillable(o) && hasPhysicalItem(o) && o.shipping_status === 'delivered'
}

function isCancelledOrRefunded(o: OrderRow): boolean {
  return (
    ['취소완료', '환불완료'].includes(o.payment_status || '') ||
    ['refunded', 'partial_refunded', 'requested', 'partial_review_required', 'failed_needs_review'].includes(
      o.refund_status || 'none'
    )
  )
}

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const admin = createSupabaseAdminClient()

    const { searchParams } = new URL(request.url)
    const filter = (searchParams.get('filter') || 'ALL').trim()
    const rawMode = (searchParams.get('mode') || 'live').trim()
    const mode = rawMode === 'test' ? 'test' : 'live'

    const { data, error } = await admin
      .from('orders')
      .select(`
        id, merchant_uid, created_at, customer_name, customer_email, customer_phone,
        buyer_type, user_id, product_id, product_name, product_title, payment_name,
        amount, subtotal_amount, shipping_fee, discount_amount, total_amount,
        payment_method, payment_status, order_status, refund_status, shipping_status,
        report_status, report_review_status, report_delivered_at,
        depositor_name, bank_name, bank_account, account_holder,
        is_test, is_legacy, legacy_verification_status,
        order_items ( id, product_name, product_type, quantity, line_total, fulfillment_status )
      `)
      .order('created_at', { ascending: false })
      .limit(5000)

    if (error) throw new Error(error.message)

    const allRows = (data || []) as OrderRow[]
    const legacyRows = allRows.filter(isLegacyOrder)
    const testRows = allRows.filter((o) => !isLegacyOrder(o) && Boolean(o.is_test))
    const liveRows = allRows.filter((o) => !isLegacyOrder(o) && !Boolean(o.is_test))
    const scopedRows = mode === 'test' ? testRows : liveRows

    const counts = {
      ALL: scopedRows.length,
      PAID: scopedRows.filter((o) => o.payment_status === '결제완료').length,
      WAITING_DEPOSIT: scopedRows.filter(isWaitingDeposit).length,
      SHIPPING_PENDING: scopedRows.filter(isShippingPending).length,
      SHIPPING_IN_PROGRESS: scopedRows.filter(isShippingInProgress).length,
      SHIPPING_DELIVERED: scopedRows.filter(isShippingDelivered).length,
      CANCELLED_REFUNDED: scopedRows.filter(isCancelledOrRefunded).length,
      EBOOK: scopedRows.filter(hasEbookItem).length,
      REPORT: scopedRows.filter(hasReportItem).length,
      TEST: testRows.length,
      LEGACY: legacyRows.length,
    }

    let rows: OrderRow[] = scopedRows
    if (filter === 'PAID') {
      rows = scopedRows.filter((o) => o.payment_status === '결제완료')
    } else if (filter === 'WAITING_DEPOSIT') {
      rows = scopedRows.filter(isWaitingDeposit)
    } else if (filter === 'SHIPPING_PENDING') {
      rows = scopedRows.filter(isShippingPending)
    } else if (filter === 'SHIPPING_IN_PROGRESS') {
      rows = scopedRows.filter(isShippingInProgress)
    } else if (filter === 'SHIPPING_DELIVERED') {
      rows = scopedRows.filter(isShippingDelivered)
    } else if (filter === 'CANCELLED_REFUNDED') {
      rows = scopedRows.filter(isCancelledOrRefunded)
    } else if (filter === 'EBOOK') {
      rows = scopedRows.filter(hasEbookItem)
    } else if (filter === 'REPORT') {
      rows = scopedRows.filter(hasReportItem)
    } else if (filter === 'TEST') {
      rows = testRows
    } else if (filter === 'LEGACY') {
      rows = legacyRows
    }

    return NextResponse.json({ ok: true, mode, orders: rows, counts })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    console.error('[GET /api/admin/orders] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '주문 목록을 불러오지 못했습니다.' }, { status: 500 })
  }
}
