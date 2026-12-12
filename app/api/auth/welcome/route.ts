import { NextResponse } from 'next/server'
import { triggerMemberWelcomeAndAdminEmailsSafe } from '@/lib/server/email-outbox-repo'
import { issueSignupAutoCouponsSafe } from '@/lib/server/coupons-service'
import { getAuthenticatedServerUser } from '@/lib/server/supabase-admin'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json({ ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' }, { status: 401 })
    }

    const couponResult = await issueSignupAutoCouponsSafe({
      id: user.id,
    })
    const result = await triggerMemberWelcomeAndAdminEmailsSafe(user)
    return NextResponse.json({
      ok: true,
      ...result,
      issuedSignupCoupons: couponResult.issuedCount,
      issuedCoupons: couponResult.issuedCoupons,
    })
  } catch (err) {
    console.error('[POST /api/auth/welcome] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR' }, { status: 500 })
  }
}
