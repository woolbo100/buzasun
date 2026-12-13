import { NextResponse } from 'next/server'
import { triggerMemberWelcomeAndAdminEmailsSafe } from '@/lib/server/email-outbox-repo'
import { issueSignupAutoCouponsSafe } from '@/lib/server/coupons-service'
import { getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { recordMemberAttributionSafe, upsertCustomerMarketingConsent } from '@/lib/server/crm-service'
import { AFFILIATE_COOKIE_NAME } from '@/lib/affiliate'
import {
  buildAffiliateCookieOptions,
  extractCookieValueFromHeader,
  syncAffiliateAttributionForUser,
} from '@/lib/server/affiliate-service'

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

    // 서명 추천 쿠키가 있으면 회원 귀속 테이블과 비차단 동기화 (만료일 연장 금지)
    const rawAffiliateCookie = extractCookieValueFromHeader(
      request.headers.get('cookie'),
      AFFILIATE_COOKIE_NAME
    )
    const affiliateSync = await syncAffiliateAttributionForUser({
      userId: user.id,
      rawCookieValue: rawAffiliateCookie,
    }).catch(() => null)

    if (body && body.attribution && typeof body.attribution === 'object') {
      const a = body.attribution as Record<string, unknown>
      await recordMemberAttributionSafe({
        userId: user.id,
        utmSource: typeof a.utmSource === 'string' ? a.utmSource : null,
        utmMedium: typeof a.utmMedium === 'string' ? a.utmMedium : null,
        utmCampaign: typeof a.utmCampaign === 'string' ? a.utmCampaign : null,
        utmContent: typeof a.utmContent === 'string' ? a.utmContent : null,
        utmTerm: typeof a.utmTerm === 'string' ? a.utmTerm : null,
        referralCode:
          affiliateSync?.referralCode ||
          (typeof a.referralCode === 'string' ? a.referralCode : null),
        referrerHost: typeof a.referrerHost === 'string' ? a.referrerHost : null,
      })
    } else if (affiliateSync?.synced && affiliateSync.referralCode) {
      await recordMemberAttributionSafe({
        userId: user.id,
        referralCode: affiliateSync.referralCode,
      }).catch(() => null)
    }

    const couponResult = await issueSignupAutoCouponsSafe({
      id: user.id,
    })
    const result = await triggerMemberWelcomeAndAdminEmailsSafe(user)
    const response = NextResponse.json({
      ok: true,
      ...result,
      issuedSignupCoupons: couponResult.issuedCount,
      issuedCoupons: couponResult.issuedCoupons,
    })
    if (affiliateSync?.signedCookieValue && affiliateSync.expiresAtMs) {
      response.cookies.set(
        AFFILIATE_COOKIE_NAME,
        affiliateSync.signedCookieValue,
        buildAffiliateCookieOptions(affiliateSync.expiresAtMs)
      )
    } else if (affiliateSync?.rejectedOtherUserCookie) {
      response.cookies.set(AFFILIATE_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 0,
      })
    }
    return response
  } catch (err) {
    console.error('[POST /api/auth/welcome] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR' }, { status: 500 })
  }
}
