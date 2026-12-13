import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import {
  AdminAffiliateError,
  generateMonthlyAffiliateSettlements,
  updateAffiliateSettlementStatus,
} from '@/lib/server/admin-affiliate-service'

export const dynamic = 'force-dynamic'

const NO_CACHE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const settlementMonth = typeof body?.settlementMonth === 'string' ? body.settlementMonth.trim() : ''

    const summary = await generateMonthlyAffiliateSettlements({
      settlementMonth,
      adminUserId: adminUser.id,
    })

    return NextResponse.json({ ok: true, summary }, { headers: NO_CACHE })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof AdminAffiliateError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE }
      )
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '월별 정산서 생성 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE }
    )
  }
}

export async function PATCH(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const settlementId = typeof body?.settlementId === 'string' ? body.settlementId.trim() : ''
    const action = body?.action === 'mark_paid' ? 'mark_paid' : body?.action === 'approve' ? 'approve' : null

    if (!settlementId || !action) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_PARAMS', message: '정산서 ID와 처리 작업이 필요합니다.' },
        { status: 400, headers: NO_CACHE }
      )
    }

    const settlement = await updateAffiliateSettlementStatus({
      settlementId,
      action,
      adminUserId: adminUser.id,
      taxDocumentVerified:
        typeof body?.taxDocumentVerified === 'boolean' ? body.taxDocumentVerified : undefined,
      taxDocumentType: typeof body?.taxDocumentType === 'string' ? body.taxDocumentType : undefined,
      taxDocumentNote: typeof body?.taxDocumentNote === 'string' ? body.taxDocumentNote : undefined,
      payoutMemo: typeof body?.payoutMemo === 'string' ? body.payoutMemo : undefined,
    })

    return NextResponse.json({ ok: true, settlement }, { headers: NO_CACHE })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof AdminAffiliateError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE }
      )
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '정산 상태 처리 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE }
    )
  }
}
