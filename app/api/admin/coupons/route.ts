import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import {
  validateCouponInput,
  CouponServiceError,
  type CouponRecord,
} from '@/lib/server/coupons-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
}

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const admin = createSupabaseAdminClient()

    const { searchParams } = new URL(request.url)
    const search = (searchParams.get('search') || '').trim().toLowerCase()
    const statusFilter = (searchParams.get('status') || 'all').trim()

    const [couponsRes, userCouponsRes, redemptionsRes, productsRes] = await Promise.all([
      admin.from('coupons').select('*').order('created_at', { ascending: false }).limit(500),
      admin.from('user_coupons').select('coupon_id, status'),
      admin
        .from('coupon_redemptions')
        .select('coupon_id, status, discount_amount, final_total_amount, is_first_purchase, is_repurchase'),
      admin
        .from('products')
        .select('id, name, price, sale_price, is_sale_active, type, is_active')
        .order('created_at', { ascending: false }),
    ])

    if (couponsRes.error) {
      throw new Error(couponsRes.error.message)
    }

    const issuedMap = new Map<string, number>()
    for (const row of (userCouponsRes.data || []) as Array<{ coupon_id: string; status: string }>) {
      issuedMap.set(row.coupon_id, (issuedMap.get(row.coupon_id) || 0) + 1)
    }

    const statsMap = new Map<
      string,
      {
        usedCount: number
        reservedCount: number
        totalDiscountAmount: number
        totalOrderAmount: number
        firstPurchaseUsedCount: number
        repurchaseUsedCount: number
      }
    >()

    let summaryUsedOrders = 0
    let summaryTotalDiscount = 0
    let summaryActualPurchase = 0
    let summaryFirstPurchaseUsed = 0
    let summaryRepurchaseUsed = 0

    for (const r of (redemptionsRes.data || []) as Array<{
      coupon_id: string
      status: string
      discount_amount: number
      final_total_amount: number
      is_first_purchase: boolean
      is_repurchase: boolean
    }>) {
      const cur = statsMap.get(r.coupon_id) || {
        usedCount: 0,
        reservedCount: 0,
        totalDiscountAmount: 0,
        totalOrderAmount: 0,
        firstPurchaseUsedCount: 0,
        repurchaseUsedCount: 0,
      }
      if (r.status === 'used') {
        cur.usedCount++
        cur.totalDiscountAmount += Number(r.discount_amount || 0)
        cur.totalOrderAmount += Number(r.final_total_amount || 0)
        if (r.is_first_purchase) cur.firstPurchaseUsedCount++
        if (r.is_repurchase) cur.repurchaseUsedCount++

        summaryUsedOrders++
        summaryTotalDiscount += Number(r.discount_amount || 0)
        summaryActualPurchase += Number(r.final_total_amount || 0)
        if (r.is_first_purchase) summaryFirstPurchaseUsed++
        if (r.is_repurchase) summaryRepurchaseUsed++
      } else if (r.status === 'reserved') {
        cur.reservedCount++
      }
      statsMap.set(r.coupon_id, cur)
    }

    const nowMs = Date.now()
    const enriched = ((couponsRes.data || []) as CouponRecord[]).map((c) => {
      const issuedCount = issuedMap.get(c.id) || 0
      const st = statsMap.get(c.id) || {
        usedCount: 0,
        reservedCount: 0,
        totalDiscountAmount: 0,
        totalOrderAmount: 0,
        firstPurchaseUsedCount: 0,
        repurchaseUsedCount: 0,
      }

      const remainingQuantity =
        c.total_quantity !== null
          ? Math.max(0, c.total_quantity - (st.usedCount + st.reservedCount))
          : null

      let displayStatus: 'active' | 'scheduled' | 'expired' | 'inactive' | 'archived' = 'active'
      if (c.is_archived) {
        displayStatus = 'archived'
      } else if (!c.is_active) {
        displayStatus = 'inactive'
      } else if (c.validity_type === 'fixed_period') {
        if (c.starts_at && nowMs < Date.parse(c.starts_at)) {
          displayStatus = 'scheduled'
        } else if (c.ends_at && nowMs >= Date.parse(c.ends_at)) {
          displayStatus = 'expired'
        }
      }

      return {
        ...c,
        displayStatus,
        stats: {
          issuedCount,
          usedCount: st.usedCount,
          reservedCount: st.reservedCount,
          remainingQuantity,
          orderCount: st.usedCount,
          totalDiscountAmount: st.totalDiscountAmount,
          totalOrderAmount: st.totalOrderAmount,
          firstPurchaseUsedCount: st.firstPurchaseUsedCount,
          repurchaseUsedCount: st.repurchaseUsedCount,
        },
      }
    })

    const filtered = enriched.filter((item) => {
      if (statusFilter !== 'all' && item.displayStatus !== statusFilter) {
        return false
      }
      if (search) {
        const hay = `${item.name} ${item.code || ''} ${item.description || ''} ${item.campaign_tag || ''}`.toLowerCase()
        if (!hay.includes(search)) return false
      }
      return true
    })

    return NextResponse.json(
      {
        ok: true,
        coupons: filtered,
        summary: {
          totalCoupons: enriched.length,
          activeCoupons: enriched.filter((c) => c.displayStatus === 'active').length,
          usedOrders: summaryUsedOrders,
          totalDiscountAmount: summaryTotalDiscount,
          actualPurchaseAmount: summaryActualPurchase,
          firstPurchaseUsed: summaryFirstPurchaseUsed,
          repurchaseUsed: summaryRepurchaseUsed,
        },
        products: productsRes.data || [],
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    console.error('[GET /api/admin/coupons] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '쿠폰 목록을 불러오는 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    const validated = validateCouponInput(body)

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('coupons')
      .insert({
        ...validated,
        created_by: adminUser.id,
        updated_at: new Date().toISOString(),
      })
      .select('*')
      .single()

    if (error) {
      if (error.message.includes('uq_coupons_code_upper') || error.message.includes('duplicate key')) {
        return NextResponse.json(
          { ok: false, code: 'DUPLICATE_CODE', message: '이미 사용 중인 쿠폰 코드입니다. 다른 코드를 입력해 주세요.' },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }

    return NextResponse.json(
      { ok: true, coupon: data },
      { status: 201, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof CouponServiceError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    console.error('[POST /api/admin/coupons] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '쿠폰 생성 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
