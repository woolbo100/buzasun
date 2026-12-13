import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import { loadAdminMarketingAnalytics } from '@/lib/server/marketing-analytics-service'
import type { AnalyticsPeriodPreset } from '@/lib/marketing-analytics'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

const VALID_PRESETS = new Set<AnalyticsPeriodPreset>([
  'today',
  'yesterday',
  '7d',
  '30d',
  'this_month',
  'last_month',
  'custom',
])

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)

    const { searchParams } = new URL(request.url)
    const rawPreset = (searchParams.get('period') || '30d') as AnalyticsPeriodPreset
    const startDate = searchParams.get('startDate')
    const endDate = searchParams.get('endDate')

    if (!VALID_PRESETS.has(rawPreset)) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_PERIOD', message: '유효하지 않은 조회 기간입니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const analytics = await loadAdminMarketingAnalytics({
      preset: rawPreset,
      startDate,
      endDate,
    })

    return NextResponse.json(
      { ok: true, analytics },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[GET /api/admin/marketing/analytics] error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'ANALYTICS_LOAD_FAILED', message: '마케팅 성과 데이터를 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
