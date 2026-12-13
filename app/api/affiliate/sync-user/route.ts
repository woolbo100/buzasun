import { NextResponse } from 'next/server'
import { AFFILIATE_COOKIE_NAME } from '@/lib/affiliate'
import {
  buildAffiliateCookieOptions,
  extractCookieValueFromHeader,
  syncAffiliateAttributionForUser,
  verifySignedAffiliateCookieValue,
} from '@/lib/server/affiliate-service'
import { recordMemberAttributionSafe } from '@/lib/server/crm-service'
import { getAuthenticatedServerUser } from '@/lib/server/supabase-admin'

export const dynamic = 'force-dynamic'

/**
 * 로그인·회원가입 직후 서명 추천 쿠키를 회원 서버 귀속 테이블과 동기화한다.
 * - 기존 유효기간을 임의로 연장하지 않는다.
 * - 타인 계정에 바인딩된 쿠키가 감지되면 혼입을 차단하고 해당 쿠키를 즉시 비운다.
 * - 마케팅 수신 동의는 절대 변경하지 않는다.
 */
export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json({ ok: true, synced: false })
    }

    const rawCookie = extractCookieValueFromHeader(
      request.headers.get('cookie'),
      AFFILIATE_COOKIE_NAME
    )

    const result = await syncAffiliateAttributionForUser({
      userId: user.id,
      rawCookieValue: rawCookie,
    })

    if (result.synced && result.referralCode) {
      await recordMemberAttributionSafe({
        userId: user.id,
        referralCode: result.referralCode,
      }).catch(() => null)
    }

    const response = NextResponse.json({
      ok: true,
      synced: result.synced,
    })

    if (result.signedCookieValue && result.expiresAtMs) {
      response.cookies.set(
        AFFILIATE_COOKIE_NAME,
        result.signedCookieValue,
        buildAffiliateCookieOptions(result.expiresAtMs)
      )
    } else if (result.rejectedOtherUserCookie) {
      // 타인 계정에 귀속된 쿠키는 즉시 정리하여 혼입 차단
      response.cookies.set(AFFILIATE_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 0,
      })
    }

    return response
  } catch {
    return NextResponse.json({ ok: true, synced: false })
  }
}

/**
 * 로그아웃 시 이전 로그인 계정에 바인딩된 추천 쿠키를 정리하여
 * 다른 계정 로그인 시 타인의 회원 귀속 정보가 혼입되지 않도록 보호한다.
 */
export async function DELETE(request: Request) {
  const response = NextResponse.json({ ok: true, cleared: false })
  try {
    const rawCookie = extractCookieValueFromHeader(
      request.headers.get('cookie'),
      AFFILIATE_COOKIE_NAME
    )
    const parsed = verifySignedAffiliateCookieValue(rawCookie)
    if (parsed?.boundUserId) {
      response.cookies.set(AFFILIATE_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 0,
      })
      return NextResponse.json(
        { ok: true, cleared: true },
        {
          headers: response.headers,
        }
      )
    }
  } catch {
    // 로그아웃 흐름을 절대 방해하지 않음
  }
  return response
}
