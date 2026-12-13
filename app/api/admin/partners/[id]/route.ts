import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import {
  AdminAffiliateError,
  deleteOrEndAffiliatePartner,
  updateAffiliatePartner,
} from '@/lib/server/admin-affiliate-service'

export const dynamic = 'force-dynamic'

const NO_CACHE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 형식이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE }
      )
    }

    const partner = await updateAffiliatePartner({
      id: params.id,
      adminUserId: adminUser.id,
      patch: body,
    })
    return NextResponse.json({ ok: true, partner }, { headers: NO_CACHE })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof AdminAffiliateError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE }
      )
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '파트너 수정 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE }
    )
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const result = await deleteOrEndAffiliatePartner({
      id: params.id,
      adminUserId: adminUser.id,
    })
    return NextResponse.json({ ok: true, ...result }, { headers: NO_CACHE })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof AdminAffiliateError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE }
      )
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '파트너 종료/삭제 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE }
    )
  }
}
