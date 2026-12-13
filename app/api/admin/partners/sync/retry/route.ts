import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import {
  AdminAffiliateError,
  runAdminAffiliateRetryAndReconcile,
} from '@/lib/server/admin-affiliate-service'

export const dynamic = 'force-dynamic'

const NO_CACHE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const limit = typeof body?.limit === 'number' ? body.limit : 30

    const result = await runAdminAffiliateRetryAndReconcile({
      adminUserId: adminUser.id,
      limit,
    })

    return NextResponse.json({ ok: true, result }, { headers: NO_CACHE })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof AdminAffiliateError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE }
      )
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '실패 이벤트 재처리 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE }
    )
  }
}
