import { NextResponse } from 'next/server'
import { triggerMemberWelcomeAndAdminEmailsSafe } from '@/lib/server/email-outbox-repo'
import { issueSignupAutoCouponsSafe } from '@/lib/server/coupons-service'
import { getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { recordMemberAttributionSafe, upsertCustomerMarketingConsent } from '@/lib/server/crm-service'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json({ ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' }, { status: 401 })
    }

    const body = await request.json().catch(() => null)
    // 회원가입 시 선택적으로 이메일 마케팅 수신 동의를 체크한 경우에만 기록 (미전달 시 자동 동의 절대 금지)
    if (body && typeof body.marketingEmailAgreed === 'boolean' && user.email) {
      await upsertCustomerMarketingConsent({
        userId: user.id,
        email: user.email,
        agreed: body.marketingEmailAgreed,
        source: 'signup',
      }).catch(() => null)
    }

    if (body && body.attribution && typeof body.attribution === 'object') {
      const a = body.attribution as Record<string, unknown>
      await recordMemberAttributionSafe({
        userId: user.id,
        utmSource: typeof a.utmSource === 'string' ? a.utmSource : null,
        utmMedium: typeof a.utmMedium === 'string' ? a.utmMedium : null,
        utmCampaign: typeof a.utmCampaign === 'string' ? a.utmCampaign : null,
        utmContent: typeof a.utmContent === 'string' ? a.utmContent : null,
        utmTerm: typeof a.utmTerm === 'string' ? a.utmTerm : null,
        referralCode: typeof a.referralCode === 'string' ? a.referralCode : null,
        referrerHost: typeof a.referrerHost === 'string' ? a.referrerHost : null,
      })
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
