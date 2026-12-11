import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { listOrderEmailOutboxLogs } from '@/lib/server/email-outbox-repo'
import {
  decryptRefundBankAccount,
  findActiveClaimForOrder,
  getReturnRoundTripShippingFee,
  isActiveClaimStatus,
  OrderClaimError,
} from '@/lib/server/order-claim-service'

const ALLOWED_REPORT_STATUSES = new Set(['접수완료', '작성중', '발송완료'])

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const admin = createSupabaseAdminClient()

    const fullOrderSelect = `
        *,
        order_items ( id, product_id, product_slug, product_name, product_type, option_name, option_id, option_price_delta, is_addon, parent_product_id, addon_id, original_unit_price, unit_price, quantity, line_total, bundle_snapshot, fulfillment_status ),
        payments ( id, imp_uid, merchant_uid, pg_provider, pay_method, payment_channel, bank_reference, status, amount, verified_at, is_test, created_at ),
        user_entitlements ( id, order_item_id, ebook_id, entitlement_type, status, granted_at, revoked_at )
      `
    const legacyOrderSelect = `
        *,
        order_items ( id, product_id, product_slug, product_name, product_type, option_name, unit_price, quantity, line_total, bundle_snapshot, fulfillment_status ),
        payments ( id, imp_uid, merchant_uid, pg_provider, pay_method, payment_channel, bank_reference, status, amount, verified_at, is_test, created_at ),
        user_entitlements ( id, order_item_id, ebook_id, entitlement_type, status, granted_at, revoked_at )
      `

    let { data: order, error } = await admin
      .from('orders')
      .select(fullOrderSelect)
      .eq('id', params.id)
      .maybeSingle()

    if (error && error.message.includes('does not exist')) {
      const fb = await admin
        .from('orders')
        .select(legacyOrderSelect)
        .eq('id', params.id)
        .maybeSingle()
      order = fb.data as typeof order
      error = fb.error
    }

    if (error) throw new Error(error.message)
    if (!order) {
      return NextResponse.json({ ok: false, code: 'ORDER_NOT_FOUND', message: '주문을 찾을 수 없습니다.' }, { status: 404 })
    }

    const { data: auditLogs } = await admin
      .from('admin_audit_logs')
      .select('id, action, admin_user_id, after_summary, note, created_at')
      .eq('target_table', 'orders')
      .eq('target_id', params.id)
      .order('created_at', { ascending: false })
      .limit(20)

    const { data: downloadLogs } = await admin
      .from('download_link_logs')
      .select('id, order_item_id, entitlement_id, asset_type, ebook_id, file_version, actor_type, status, error_code, created_at')
      .eq('order_id', params.id)
      .order('created_at', { ascending: false })
      .limit(30)

    const [emailLogs, claimsRes, returnRoundTripShippingFee] = await Promise.all([
      listOrderEmailOutboxLogs(params.id).catch(() => []),
      admin
        .from('order_claim_requests')
        .select('*')
        .eq('order_id', params.id)
        .order('created_at', { ascending: false }),
      getReturnRoundTripShippingFee(),
    ])
    const rawClaims = claimsRes.error ? [] : (claimsRes.data || [])
    let viewedBankAccountClaimIds: string[] = []
    const claims = rawClaims.map((c: any) => {
      if (typeof c.refund_bank_account === 'string' && c.refund_bank_account.trim()) {
        viewedBankAccountClaimIds.push(String(c.id))
        return {
          ...c,
          refund_bank_account: decryptRefundBankAccount(c.refund_bank_account) || c.refund_bank_account_masked,
        }
      }
      return c
    })
    if (viewedBankAccountClaimIds.length > 0) {
      await admin.from('admin_audit_logs').insert({
        admin_user_id: adminUser.id,
        action: 'refund_bank_account_viewed',
        target_table: 'orders',
        target_id: params.id,
        after_summary: { claim_ids: viewedBankAccountClaimIds },
        note: '관리자 주문 상세에서 환불 계좌 정보 조회',
      })
    }
    const activeClaim = claims.find((c: any) => isActiveClaimStatus(c.status)) || null

    return NextResponse.json({
      ok: true,
      order,
      auditLogs: auditLogs || [],
      downloadLogs: downloadLogs || [],
      emailLogs,
      claims,
      activeClaim,
      returnRoundTripShippingFee,
    })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    console.error('[GET /api/admin/orders/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '주문 상세를 불러오지 못했습니다.' }, { status: 500 })
  }
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ ok: false, code: 'INVALID_BODY', message: '요청 본문이 올바르지 않습니다.' }, { status: 400 })
    }

    const input = body as Record<string, unknown>

    // 일반적인 상태 변경 API로 결제완료/주문상태/환불상태 직접 수정 차단
    if (
      'payment_status' in input ||
      'order_status' in input ||
      'total_amount' in input ||
      'is_test' in input ||
      'refund_status' in input ||
      'refund_amount' in input ||
      'refund_reason' in input ||
      'refund_bank_reference' in input ||
      'refund_completed_at' in input ||
      'refund_processed_by' in input ||
      'deposit_confirmed_at' in input ||
      'deposit_confirmed_amount' in input ||
      'deposit_confirmed_by' in input
    ) {
      return NextResponse.json(
        { ok: false, code: 'FORBIDDEN_DIRECT_PAYMENT_MUTATION', message: '결제 및 환불 상태는 일반 수정으로 변경할 수 없습니다. 전용 입금 확인 또는 취소·환불 절차를 이용해 주세요.' },
        { status: 403 }
      )
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    }

    if (typeof input.admin_memo === 'string') {
      updates.admin_memo = input.admin_memo.trim().slice(0, 1000)
    }
    if (typeof input.report_status === 'string' && input.report_status.trim()) {
      const nextReportStatus = input.report_status.trim()
      if (!ALLOWED_REPORT_STATUSES.has(nextReportStatus)) {
        return NextResponse.json(
          { ok: false, code: 'INVALID_REPORT_STATUS', message: '허용되지 않는 리포트 상태입니다. (접수완료, 작성중, 발송완료)' },
          { status: 400 }
        )
      }
      if (nextReportStatus === '발송완료') {
        const activeClaim = await findActiveClaimForOrder(params.id)
        if (activeClaim) {
          return NextResponse.json(
            {
              ok: false,
              code: 'REPORT_BLOCKED_BY_ACTIVE_CLAIM',
              message: '진행 중인 환불 신청이 있어 리포트 발송완료 상태로 변경할 수 없습니다.',
            },
            { status: 409 }
          )
        }
      }
      updates.report_status = nextReportStatus
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('orders')
      .update(updates)
      .eq('id', params.id)
      .select('id, admin_memo, report_status, updated_at')
      .maybeSingle()

    if (error) throw new Error(error.message)
    if (!data) {
      return NextResponse.json({ ok: false, code: 'ORDER_NOT_FOUND', message: '주문을 찾을 수 없습니다.' }, { status: 404 })
    }

    return NextResponse.json({ ok: true, order: data })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    if (err instanceof OrderClaimError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    console.error('[PATCH /api/admin/orders/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '주문 메모/리포트 상태 저장 중 오류가 발생했습니다.' }, { status: 500 })
  }
}
