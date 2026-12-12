import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { generateRandomCouponCode } from '@/lib/coupon'

export const dynamic = 'force-dynamic'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    if (!UUID_REGEX.test(params.id)) {
      return NextResponse.json({ ok: false, code: 'INVALID_ID', message: '유효하지 않은 쿠폰 ID입니다.' }, { status: 400 })
    }

    const admin = createSupabaseAdminClient()
    const { data: src, error: srcErr } = await admin
      .from('coupons')
      .select('*')
      .eq('id', params.id)
      .maybeSingle()

    if (srcErr) throw new Error(srcErr.message)
    if (!src) {
      return NextResponse.json({ ok: false, code: 'NOT_FOUND', message: '복제할 쿠폰을 찾을 수 없습니다.' }, { status: 404 })
    }

    const newCode = src.code ? generateRandomCouponCode('BDH') : null
    const nowIso = new Date().toISOString()

    const { data: created, error: insErr } = await admin
      .from('coupons')
      .insert({
        name: `${src.name} (복사본)`.slice(0, 120),
        code: newCode,
        description: src.description,
        discount_type: src.discount_type,
        discount_value: src.discount_value,
        max_discount_amount: src.max_discount_amount,
        min_order_amount: src.min_order_amount,
        issue_type: src.issue_type,
        target_audience: src.target_audience,
        apply_scope: src.apply_scope,
        applicable_product_ids: src.applicable_product_ids,
        applicable_product_types: src.applicable_product_types,
        allow_sale_overlap: src.allow_sale_overlap,
        allow_bundle: src.allow_bundle,
        allow_addon: src.allow_addon,
        total_quantity: src.total_quantity,
        per_user_limit: src.per_user_limit,
        validity_type: src.validity_type,
        starts_at: src.starts_at,
        ends_at: src.ends_at,
        valid_days: src.valid_days,
        restore_on_full_cancel: src.restore_on_full_cancel,
        is_active: false, // 복제 직후 의도치 않은 자동 발급/노출 방지를 위해 비활성 상태로 생성
        is_archived: false,
        campaign_tag: src.campaign_tag,
        created_by: adminUser.id,
        updated_at: nowIso,
      })
      .select('*')
      .single()

    if (insErr) throw new Error(insErr.message)
    return NextResponse.json({ ok: true, coupon: created }, { status: 201 })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    console.error('[POST /api/admin/coupons/[id]/duplicate] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '쿠폰 복제 중 오류가 발생했습니다.' }, { status: 500 })
  }
}
