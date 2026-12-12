import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { validateCouponInput, CouponServiceError } from '@/lib/server/coupons-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    if (!UUID_REGEX.test(params.id)) {
      return NextResponse.json({ ok: false, code: 'INVALID_ID', message: '유효하지 않은 쿠폰 ID입니다.' }, { status: 400, headers: NO_CACHE_HEADERS })
    }

    const admin = createSupabaseAdminClient()
    const [couponRes, issuancesRes, redemptionsRes] = await Promise.all([
      admin.from('coupons').select('*').eq('id', params.id).maybeSingle(),
      admin
        .from('user_coupons')
        .select('id, user_id, issue_source, status, issued_at, expires_at, used_at, reserved_order_id, used_order_id, memo')
        .eq('coupon_id', params.id)
        .order('issued_at', { ascending: false })
        .limit(200),
      admin
        .from('coupon_redemptions')
        .select('id, order_id, user_id, buyer_type, customer_email, status, coupon_name_snapshot, discount_amount, final_total_amount, is_first_purchase, is_repurchase, reserved_at, confirmed_at, released_at, restored_at, release_reason')
        .eq('coupon_id', params.id)
        .order('created_at', { ascending: false })
        .limit(200),
    ])

    if (couponRes.error) throw new Error(couponRes.error.message)
    if (!couponRes.data) {
      return NextResponse.json({ ok: false, code: 'NOT_FOUND', message: '쿠폰을 찾을 수 없습니다.' }, { status: 404, headers: NO_CACHE_HEADERS })
    }

    // 회원 이름/이메일 및 주문번호 매핑
    const userIds = Array.from(
      new Set([
        ...((issuancesRes.data || []) as Array<{ user_id: string }>).map((r) => r.user_id),
        ...((redemptionsRes.data || []) as Array<{ user_id: string | null }>).map((r) => r.user_id).filter((v): v is string => Boolean(v)),
      ])
    )
    const orderIds = Array.from(
      new Set(
        ((redemptionsRes.data || []) as Array<{ order_id: string }>).map((r) => r.order_id)
      )
    )

    const issuanceIdemKeys = ((issuancesRes.data || []) as Array<{ id: string }>).map(
      (r) => `coupon_issued:${r.id}`
    )

    const [profilesRes, ordersRes, emailOutboxRes] = await Promise.all([
      userIds.length > 0
        ? admin.from('profiles').select('id, name, email').in('id', userIds)
        : Promise.resolve({ data: [] }),
      orderIds.length > 0
        ? admin.from('orders').select('id, merchant_uid, customer_name, payment_status, order_status').in('id', orderIds)
        : Promise.resolve({ data: [] }),
      issuanceIdemKeys.length > 0
        ? admin
            .from('email_outbox')
            .select('idempotency_key, status, sent_at, last_error')
            .in('idempotency_key', issuanceIdemKeys)
        : Promise.resolve({ data: [] }),
    ])

    const emailStatusMap = new Map<string, { status: string; sentAt: string | null; lastError: string | null }>()
    for (const e of (emailOutboxRes.data || []) as Array<{
      idempotency_key: string
      status: string
      sent_at: string | null
      last_error: string | null
    }>) {
      emailStatusMap.set(e.idempotency_key, {
        status: e.status,
        sentAt: e.sent_at,
        lastError: e.last_error,
      })
    }

    const profileMap = new Map<string, { name: string | null; email: string | null }>()
    for (const p of (profilesRes.data || []) as Array<{ id: string; name: string | null; email: string | null }>) {
      profileMap.set(p.id, { name: p.name, email: p.email })
    }

    const orderMap = new Map<string, { merchant_uid: string; customer_name: string | null; payment_status: string; order_status: string }>()
    for (const o of (ordersRes.data || []) as Array<{ id: string; merchant_uid: string; customer_name: string | null; payment_status: string; order_status: string }>) {
      orderMap.set(o.id, o)
    }

    const issuances = ((issuancesRes.data || []) as Array<Record<string, unknown>>).map((row) => {
      const p = profileMap.get(String(row.user_id))
      const em = emailStatusMap.get(`coupon_issued:${String(row.id)}`)
      return {
        ...row,
        memberName: p?.name || '-',
        memberEmail: p?.email || '-',
        emailStatus: em?.status || null,
        emailSentAt: em?.sentAt || null,
      }
    })

    const redemptions = ((redemptionsRes.data || []) as Array<Record<string, unknown>>).map((row) => {
      const o = orderMap.get(String(row.order_id))
      const p = row.user_id ? profileMap.get(String(row.user_id)) : undefined
      return {
        ...row,
        merchantUid: o?.merchant_uid || '-',
        customerName: o?.customer_name || p?.name || '-',
        orderPaymentStatus: o?.payment_status || '-',
        orderStatus: o?.order_status || '-',
      }
    })

    return NextResponse.json(
      {
        ok: true,
        coupon: couponRes.data,
        issuances,
        redemptions,
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    console.error('[GET /api/admin/coupons/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '쿠폰 상세 조회 중 오류가 발생했습니다.' }, { status: 500, headers: NO_CACHE_HEADERS })
  }
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    if (!UUID_REGEX.test(params.id)) {
      return NextResponse.json({ ok: false, code: 'INVALID_ID', message: '유효하지 않은 쿠폰 ID입니다.' }, { status: 400, headers: NO_CACHE_HEADERS })
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ ok: false, code: 'INVALID_BODY', message: '요청 데이터가 올바르지 않습니다.' }, { status: 400, headers: NO_CACHE_HEADERS })
    }

    const admin = createSupabaseAdminClient()
    const input = body as Record<string, unknown>

    // 단순 활성화/비활성화 또는 보관 토글
    if (input.quickAction === 'toggle_active' && typeof input.is_active === 'boolean') {
      const { data, error } = await admin
        .from('coupons')
        .update({ is_active: input.is_active, updated_at: new Date().toISOString() })
        .eq('id', params.id)
        .select('*')
        .single()
      if (error) throw new Error(error.message)
      return NextResponse.json({ ok: true, coupon: data }, { status: 200, headers: NO_CACHE_HEADERS })
    }

    if (input.quickAction === 'archive') {
      const { data, error } = await admin
        .from('coupons')
        .update({ is_active: false, is_archived: true, updated_at: new Date().toISOString() })
        .eq('id', params.id)
        .select('*')
        .single()
      if (error) throw new Error(error.message)
      return NextResponse.json({ ok: true, coupon: data }, { status: 200, headers: NO_CACHE_HEADERS })
    }

    // 전체 필드 수정
    const validated = validateCouponInput(body)
    const { data, error } = await admin
      .from('coupons')
      .update({
        ...validated,
        updated_at: new Date().toISOString(),
      })
      .eq('id', params.id)
      .select('*')
      .single()

    if (error) {
      if (error.message.includes('uq_coupons_code_upper') || error.message.includes('duplicate key')) {
        return NextResponse.json(
          { ok: false, code: 'DUPLICATE_CODE', message: '이미 사용 중인 쿠폰 코드입니다.' },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }

    return NextResponse.json({ ok: true, coupon: data }, { status: 200, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof CouponServiceError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    console.error('[PATCH /api/admin/coupons/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '쿠폰 수정 중 오류가 발생했습니다.' }, { status: 500, headers: NO_CACHE_HEADERS })
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    if (!UUID_REGEX.test(params.id)) {
      return NextResponse.json({ ok: false, code: 'INVALID_ID', message: '유효하지 않은 쿠폰 ID입니다.' }, { status: 400, headers: NO_CACHE_HEADERS })
    }

    const admin = createSupabaseAdminClient()
    const [ucCnt, redCnt] = await Promise.all([
      admin.from('user_coupons').select('id', { count: 'exact', head: true }).eq('coupon_id', params.id),
      admin.from('coupon_redemptions').select('id', { count: 'exact', head: true }).eq('coupon_id', params.id),
    ])

    // 발급 또는 사용 이력이 있는 쿠폰은 과거 기록 보호를 위해 영구 삭제 차단 (비활성화/보관 유도)
    if ((ucCnt.count ?? 0) > 0 || (redCnt.count ?? 0) > 0) {
      return NextResponse.json(
        {
          ok: false,
          code: 'COUPON_HAS_HISTORY',
          message: '이미 발급 또는 사용 이력이 있는 쿠폰은 기록 보호를 위해 삭제할 수 없습니다. 비활성화 또는 보관 처리해 주세요.',
        },
        { status: 409, headers: NO_CACHE_HEADERS }
      )
    }

    const { error } = await admin.from('coupons').delete().eq('id', params.id)
    if (error) throw new Error(error.message)

    return NextResponse.json({ ok: true }, { status: 200, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    console.error('[DELETE /api/admin/coupons/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '쿠폰 삭제 중 오류가 발생했습니다.' }, { status: 500, headers: NO_CACHE_HEADERS })
  }
}
