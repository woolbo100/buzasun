import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import { AdminAffiliateError, updateAffiliateSettings } from '@/lib/server/admin-affiliate-service'

export const dynamic = 'force-dynamic'

const NO_CACHE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function PATCH(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 형식이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE }
      )
    }

    const settings = await updateAffiliateSettings({
      adminUserId: adminUser.id,
      patch: {
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        defaultCommissionRateBps:
          typeof body.defaultCommissionRateBps === 'number'
            ? body.defaultCommissionRateBps
            : undefined,
        commissionBasis:
          body.commissionBasis === 'ex_vat_supply' || body.commissionBasis === 'net_paid_product'
            ? body.commissionBasis
            : undefined,
        attributionWindowDays:
          typeof body.attributionWindowDays === 'number' ? body.attributionWindowDays : undefined,
        settlementHoldDays:
          typeof body.settlementHoldDays === 'number' ? body.settlementHoldDays : undefined,
        minPayoutAmount:
          typeof body.minPayoutAmount === 'number' ? body.minPayoutAmount : undefined,
        payoutDayOfMonth:
          typeof body.payoutDayOfMonth === 'number' ? body.payoutDayOfMonth : undefined,
      },
    })

    return NextResponse.json({ ok: true, settings }, { headers: NO_CACHE })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof AdminAffiliateError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE }
      )
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '추천인 정책 설정 저장 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE }
    )
  }
}
