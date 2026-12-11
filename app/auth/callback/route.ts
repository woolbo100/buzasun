import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { triggerMemberWelcomeAndAdminEmailsSafe } from '@/lib/server/email-outbox-repo'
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

  if (oauthError) {
    const descParam = oauthErrorDesc ? `&error_description=${encodeURIComponent(oauthErrorDesc)}` : ''
    return NextResponse.redirect(`${origin}/login?error=${encodeURIComponent(oauthError)}${descParam}`)
  }

  if (code) {
    const cookieStore = cookies()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return cookieStore.get(name)?.value
          },
          set(name: string, value: string, options: CookieOptions) {
            cookieStore.set({ name, value, ...options })
          },
          remove(name: string, options: CookieOptions) {
            cookieStore.delete({ name, ...options })
          },
        },
      }
    )
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      if (data?.user) {
        const isRecoveryOrEmailChange =
          flowType === 'recovery' ||
          flowType === 'email_change' ||
          safeNext.startsWith('/reset-password')

        // 이메일 변경 완료 시 Auth 이메일 → profiles.email 동기화 + 보안 알림 (비차단)
        await getMemberProfileForUser(data.user.id).catch(() => null)

        // 비밀번호 복구 및 이메일 변경 콜백에서는 가입 환영 메일을 중복 트리거하지 않는다.
        if (!isRecoveryOrEmailChange) {
          await triggerMemberWelcomeAndAdminEmailsSafe(data.user)
        }
      }
      const response = NextResponse.redirect(`${origin}${safeNext}`)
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
  }

  return NextResponse.redirect(`${origin}/login?error=auth-callback-failed`)
}
