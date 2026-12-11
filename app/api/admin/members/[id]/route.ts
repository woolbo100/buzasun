import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import { NO_CACHE_HEADERS } from '@/lib/server/customer-download-repo'
import { getAdminMemberDetail } from '@/lib/server/admin-members-service'

export const dynamic = 'force-dynamic'

export async function GET(
  request: Request,
  context: { params: { id: string } }
) {
  try {
    await requireAdminUser(request)
    const memberId = (context.params?.id || '').trim()
    if (!memberId) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_ID', message: '회원 ID가 필요합니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const member = await getAdminMemberDetail(memberId)
    if (!member) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: '회원 정보를 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    return NextResponse.json({ ok: true, member }, { headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[GET /api/admin/members/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '회원 상세 정보를 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
