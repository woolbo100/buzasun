import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import { AdminAffiliateError, getAdminAffiliateOverview } from '@/lib/server/admin-affiliate-service'

export const dynamic = 'force-dynamic'

const NO_CACHE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function GET(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const { searchParams } = new URL(request.url)
    const periodParam = searchParams.get('periodDays')
    const periodDays = periodParam ? Number(periodParam) : null
    const partnerId = searchParams.get('partnerId') || null

    const overview = await getAdminAffiliateOverview({
      periodDays: Number.isFinite(periodDays) ? periodDays : null,
      partnerId,
    })

    return NextResponse.json(
      { ok: true, adminEmail: adminUser.email, ...overview },
      { headers: NO_CACHE }
    )
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof AdminAffiliateError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE }
      )
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '추천인·파트너 데이터를 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE }
    )
  }
}
