import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import {
  AdminAffiliateError,
  deleteAffiliateProductRule,
  upsertAffiliateProductRule,
} from '@/lib/server/admin-affiliate-service'

export const dynamic = 'force-dynamic'

const NO_CACHE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function POST(request: Request) {
  try {
    await requireAdminUser(request)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 형식이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE }
      )
    }

    const rule = await upsertAffiliateProductRule({
      partnerId: typeof body.partnerId === 'string' && body.partnerId.trim() ? body.partnerId.trim() : null,
      productId: String(body.productId || ''),
      isExcluded: Boolean(body.isExcluded),
      commissionRateBps:
        body.commissionRateBps === null || body.commissionRateBps === '' || body.commissionRateBps === undefined
          ? null
          : Number(body.commissionRateBps),
    })

    return NextResponse.json({ ok: true, rule }, { headers: NO_CACHE })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof AdminAffiliateError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE }
      )
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '상품 수수료 규칙 저장 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE }
    )
  }
}

export async function DELETE(request: Request) {
  try {
    await requireAdminUser(request)
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id') || ''
    if (!id) {
      return NextResponse.json(
        { ok: false, code: 'MISSING_ID', message: '삭제할 규칙 ID가 필요합니다.' },
        { status: 400, headers: NO_CACHE }
      )
    }
    await deleteAffiliateProductRule(id)
    return NextResponse.json({ ok: true }, { headers: NO_CACHE })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof AdminAffiliateError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE }
      )
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '상품 수수료 규칙 삭제 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE }
    )
  }
}
