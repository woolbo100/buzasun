import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import { NO_CACHE_HEADERS } from '@/lib/server/customer-download-repo'
import { listAdminMembers } from '@/lib/server/admin-members-service'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const { searchParams } = new URL(request.url)
    const search = searchParams.get('search') || ''
    const rawStatus = (searchParams.get('status') || 'all').toLowerCase()
    const statusFilter: 'all' | 'active' | 'withdrawn' =
      rawStatus === 'active' || rawStatus === 'withdrawn' ? rawStatus : 'all'

    const data = await listAdminMembers({ search, statusFilter })
    return NextResponse.json({ ok: true, ...data }, { headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[GET /api/admin/members] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '회원 목록을 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
