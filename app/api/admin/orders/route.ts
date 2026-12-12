import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import {
  computeAdminOrdersView,
  normalizeAdminOrdersQueryParams,
  type AdminOrderRawRow,
} from '@/lib/server/admin-orders-service'
import { ACTIVE_CLAIM_STATUSES } from '@/lib/server/order-claim-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

const ORDER_PAGE_SIZE = 1000
const ORDER_MAX_PAGES = 20 // 최대 20,000건까지 누락 없이 페이지 단위 조회

const ORDER_SELECT_COLS = `
  id, merchant_uid, created_at, customer_name, customer_email, customer_phone,
  buyer_type, user_id, product_id, product_name, product_title, payment_name,
  amount, subtotal_amount, shipping_fee, discount_amount, total_amount,
  payment_method, payment_status, order_status, refund_status, refund_amount,
  deposit_confirmed_at, shipping_status,
  report_status, report_review_status, report_delivered_at,
  depositor_name, bank_name, bank_account, account_holder,
  is_test, is_legacy, legacy_verification_status,
  order_items ( id, product_name, product_type, quantity, line_total, fulfillment_status ),
  payments ( id, status, amount, cancelled_amount, verified_at, created_at, is_test )
`

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const admin = createSupabaseAdminClient()

    const { searchParams } = new URL(request.url)
    const queryParams = normalizeAdminOrdersQueryParams(searchParams)

    // Supabase PostgREST 기본 1,000행 반환 제한으로 인한 조용한 누락을 막기 위해 페이지 단위로 전체 조회
    const allRows: AdminOrderRawRow[] = []
    const seenIds = new Set<string>()
    let truncated = false

    for (let page = 0; page < ORDER_MAX_PAGES; page++) {
      const from = page * ORDER_PAGE_SIZE
      const to = from + ORDER_PAGE_SIZE - 1

      const { data, error } = await admin
        .from('orders')
        .select(ORDER_SELECT_COLS)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to)

      if (error) throw new Error(error.message)

      const chunk = (data || []) as unknown as AdminOrderRawRow[]
      for (const row of chunk) {
        if (row?.id && !seenIds.has(row.id)) {
          seenIds.add(row.id)
          allRows.push(row)
        }
      }

      if (chunk.length < ORDER_PAGE_SIZE) {
        break
      }

      if (page === ORDER_MAX_PAGES - 1) {
        truncated = true
      }
    }

    // 진행 중인 취소·반품·환불 신청 일괄 조회 (N+1 방지, 최신 순 정렬하여 주문별 최신 활성 신청 매핑)
    const activeClaimsRes = await admin
      .from('order_claim_requests')
      .select('id, claim_number, order_id, request_type, status, reason_category, created_at')
      .in('status', ACTIVE_CLAIM_STATUSES)
      .order('created_at', { ascending: false })

    let claimLoadError = false
    if (activeClaimsRes.error) {
      console.error('[GET /api/admin/orders] activeClaims query error:', activeClaimsRes.error.message)
      claimLoadError = true
    } else if (activeClaimsRes.data) {
      const claimByOrderId = new Map<string, AdminOrderRawRow['active_claim']>()
      for (const c of activeClaimsRes.data as Array<Record<string, unknown>>) {
        const oid = String(c.order_id)
        if (!claimByOrderId.has(oid)) {
          claimByOrderId.set(oid, {
            id: String(c.id),
            claim_number: String(c.claim_number || ''),
            request_type: String(c.request_type || ''),
            status: String(c.status || ''),
            reason_category: String(c.reason_category || ''),
            created_at: String(c.created_at || ''),
          })
        }
      }
      for (const row of allRows) {
        row.active_claim = claimByOrderId.get(row.id) || null
      }
    }

    const result = computeAdminOrdersView(allRows, queryParams)

    return NextResponse.json(
      {
        ok: true,
        ...result,
        claimLoadError,
        totalLoadedOrders: allRows.length,
        truncated,
      },
      { headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[GET /api/admin/orders] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '주문 목록을 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
