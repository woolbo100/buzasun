import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import {
  AdminAffiliateError,
  buildAffiliateSettlementsCsvPure,
  getAdminAffiliateOverview,
} from '@/lib/server/admin-affiliate-service'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const { searchParams } = new URL(request.url)
    const monthFilter = (searchParams.get('month') || '').trim()

    const overview = await getAdminAffiliateOverview()
    const rows = (overview.settlements as Array<any>).filter(
      (s) => !monthFilter || s.settlement_month === monthFilter
    )

    const csv = buildAffiliateSettlementsCsvPure(rows)
    const filename = `baekdohwa-partner-settlements-${monthFilter || 'all'}.csv`

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      },
    })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof AdminAffiliateError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status }
      )
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '정산 CSV 생성 중 오류가 발생했습니다.' },
      { status: 500 }
    )
  }
}
