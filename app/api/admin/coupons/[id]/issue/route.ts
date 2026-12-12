import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { issueCouponToMembers, CouponServiceError } from '@/lib/server/coupons-service'
import { sendCouponIssuedEmailsSafe } from '@/lib/server/coupon-emails'

export const dynamic = 'force-dynamic'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    if (!UUID_REGEX.test(params.id)) {
      return NextResponse.json({ ok: false, code: 'INVALID_ID', message: '유효하지 않은 쿠폰 ID입니다.' }, { status: 400 })
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ ok: false, code: 'INVALID_BODY', message: '요청 데이터가 올바르지 않습니다.' }, { status: 400 })
    }

    const input = body as Record<string, unknown>
    const userIds = Array.isArray(input.userIds)
      ? input.userIds.filter((v): v is string => typeof v === 'string')
      : []
    const memo = typeof input.memo === 'string' ? input.memo : null
    const issueSource =
      input.issueSource === 'repurchase' || input.issueSource === 'campaign'
        ? input.issueSource
        : 'direct'

    const sendEmail = Boolean(input.sendEmail)

    const result = await issueCouponToMembers({
      couponId: params.id,
      userIds,
      adminUserId: adminUser.id,
      issueSource,
      memo,
    })

    // 프로모션 쿠폰 이메일 발송은 STEP 12 CRM 광고 수신 동의 연동 전까지 서버에서 제한
    let emailResult: {
      sentCount: number
      failedCount: number
      skippedCount: number
      blockedReason?: string
    } | null = null
    if (sendEmail && result.issuedRows.length > 0 && result.coupon) {
      emailResult = await sendCouponIssuedEmailsSafe({
        coupon: result.coupon,
        issuedRows: result.issuedRows,
      })
    }

    return NextResponse.json(
      {
        ok: true,
        issuedCount: result.issuedCount,
        skippedCount: result.skippedCount,
        emailResult,
      },
      { status: 200 }
    )
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof CouponServiceError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    console.error('[POST /api/admin/coupons/[id]/issue] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '쿠폰 발급 중 오류가 발생했습니다.' }, { status: 500 })
  }
}
