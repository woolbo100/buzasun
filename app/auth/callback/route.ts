import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { triggerMemberWelcomeAndAdminEmailsSafe } from '@/lib/server/email-outbox-repo'
import { issueSignupAutoCouponsSafe } from '@/lib/server/coupons-service'
import { AFFILIATE_COOKIE_NAME } from '@/lib/affiliate'
import {
  buildAffiliateCookieOptions,
  syncAffiliateAttributionForUser,
} from '@/lib/server/affiliate-service'
import { recordMemberAttributionSafe } from '@/lib/server/crm-service'
import {
  RECOVERY_COOKIE_NAME,
  createSignedRecoveryToken,
  getMemberProfileForUser,
  sanitizeNextRedirectPath,
} from '@/lib/server/member-profile-service'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const oauthError = searchParams.get('error')
  const oauthErrorDesc = searchParams.get('error_description')
  const flowType = (searchParams.get('type') || '').trim().toLowerCase()
  const safeNext = sanitizeNextRedirectPath(searchParams.get('next'), '/mypage')
  const isEmailChangeFlow =
    flowType === 'email_change' || safeNext.startsWith('/auth/email-change-result')

  if (oauthError) {
    if (isEmailChangeFlow) {
      return NextResponse.redirect(`${origin}/auth/email-change-result?error=${encodeURIComponent(oauthError)}`)
    }
    const descParam = oauthErrorDesc ? `&error_description=${encodeURIComponent(oauthErrorDesc)}` : ''
    return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(oauthError)}${descParam}`)
  }

  // Secure Email Change 1차 인증 클릭 시 Supabase가 code 없이 리다이렉트하는 경우:
  // /login으로 튕기지 않고 결과 안내 페이지로 이동해 서버 API로 실제 인증 상태를 검증한다.
  if (!code && isEmailChangeFlow) {
    return NextResponse.redirect(`${origin}/auth/email-change-result`)
  }

  if (code) {
    const cookieStore = cookies()
    const pendingCookies: Array<{ name: string; value: string; options: CookieOptions }> = []
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return cookieStore.get(name)?.value
          },
          set(name: string, value: string, options: CookieOptions) {
            pendingCookies.push({ name, value, options })
            try {
              cookieStore.set({ name, value, ...options })
            } catch {
              // 리다이렉트 응답 헤더에 아래에서 명시적으로 반영
            }
          },
          remove(name: string, options: CookieOptions) {
            pendingCookies.push({ name, value: '', options: { ...options, maxAge: 0 } })
            try {
              cookieStore.delete({ name, ...options })
            } catch {
              // 리다이렉트 응답 헤더에 아래에서 명시적으로 반영
            }
          },
        },
      }
    )
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      let affiliateSyncRes: Awaited<ReturnType<typeof syncAffiliateAttributionForUser>> | null = null
      if (data?.user) {
        const isRecoveryOrEmailChange =
          flowType === 'recovery' ||
          flowType === 'email_change' ||
          safeNext.startsWith('/reset-password')

        // 이메일 변경 완료 시 Auth 이메일 → profiles.email 동기화 + 보안 알림 (비차단)
        await getMemberProfileForUser(data.user.id).catch(() => null)

        // 비밀번호 복구 및 이메일 변경 콜백에서는 가입 환영 메일을 중복 트리거하지 않는다.
        if (!isRecoveryOrEmailChange) {
          const rawAffiliateCookie = cookieStore.get(AFFILIATE_COOKIE_NAME)?.value || null
          affiliateSyncRes = await syncAffiliateAttributionForUser({
            userId: data.user.id,
            rawCookieValue: rawAffiliateCookie,
          }).catch(() => null)
          if (affiliateSyncRes?.synced && affiliateSyncRes.referralCode) {
            await recordMemberAttributionSafe({
              userId: data.user.id,
              referralCode: affiliateSyncRes.referralCode,
            }).catch(() => null)
          }

          // 신규 회원가입 쿠폰을 먼저 발급한 뒤 환영 이메일에 실제 발급된 쿠폰 정보를 반영
          await issueSignupAutoCouponsSafe({
            id: data.user.id,
            created_at: data.user.created_at,
          })
          await triggerMemberWelcomeAndAdminEmailsSafe(data.user)
        }
      }
      const response = NextResponse.redirect(`${origin}${safeNext}`)
      for (const c of pendingCookies) {
        response.cookies.set(c.name, c.value, c.options)
      }
      if (affiliateSyncRes?.signedCookieValue && affiliateSyncRes.expiresAtMs) {
        response.cookies.set(
          AFFILIATE_COOKIE_NAME,
          affiliateSyncRes.signedCookieValue,
          buildAffiliateCookieOptions(affiliateSyncRes.expiresAtMs)
        )
      } else if (affiliateSyncRes?.rejectedOtherUserCookie) {
        response.cookies.set(AFFILIATE_COOKIE_NAME, '', {
          httpOnly: true,
          sameSite: 'lax',
          secure: process.env.NODE_ENV === 'production',
          path: '/',
          maxAge: 0,
        })
      }
      if (data?.user && (flowType === 'recovery' || safeNext.startsWith('/reset-password'))) {
        response.cookies.set(RECOVERY_COOKIE_NAME, createSignedRecoveryToken(data.user.id), {
          httpOnly: true,
          sameSite: 'lax',
          secure: process.env.NODE_ENV === 'production',
          path: '/',
          maxAge: 15 * 60,
        })
      }
      return response
    }
    console.error('[GET /auth/callback] exchangeCodeForSession failed:', error.code || error.status || 'unknown_error')
  } else {
    console.error('[GET /auth/callback] missing OAuth code parameter')
  }

  if (isEmailChangeFlow) {
    return NextResponse.redirect(`${origin}/auth/email-change-result?error=expired`)
  }
  return NextResponse.redirect(`${origin}/login?error=auth-callback-failed`)
}
