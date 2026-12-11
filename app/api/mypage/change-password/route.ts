import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { NO_CACHE_HEADERS } from '@/lib/server/customer-download-repo'
import {
  RECOVERY_COOKIE_NAME,
  changeMemberPasswordOnServer,
  verifySignedRecoveryToken,
} from '@/lib/server/member-profile-service'

export const dynamic = 'force-dynamic'

/**
 * 비밀번호 복구 전용 인증 쿠키 유효성 확인 (/reset-password 화면용).
 * 일반 로그인 세션만으로는 recoveryValid=false 를 반환하여 현재 비밀번호 없는 우회 변경을 차단한다.
 */
export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json(
        { ok: true, recoveryValid: false },
        { status: 200, headers: NO_CACHE_HEADERS }
      )
    }
    const cookieStore = cookies()
    const token = cookieStore.get(RECOVERY_COOKIE_NAME)?.value || null
    const recoveryValid = verifySignedRecoveryToken(token, user.id)
    return NextResponse.json({ ok: true, recoveryValid }, { headers: NO_CACHE_HEADERS })
  } catch {
    return NextResponse.json({ ok: true, recoveryValid: false }, { headers: NO_CACHE_HEADERS })
  }
}

/**
 * 서버 검증 비밀번호 변경·재설정 API.
 * 실제 비밀번호 변경이 서버에서 성공한 경우에만 보안 알림 이메일을 발송한다.
 */
export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user || !user.email) {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const mode: 'change' | 'recovery' = body?.mode === 'recovery' ? 'recovery' : 'change'
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : ''
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : ''

    const cookieStore = cookies()
    const recoveryCookieValue = cookieStore.get(RECOVERY_COOKIE_NAME)?.value || null

    const res = await changeMemberPasswordOnServer({
      userId: user.id,
      userEmail: user.email,
      mode,
      currentPassword,
      newPassword,
      recoveryCookieValue,
    })

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, code: res.code, message: res.message },
        { status: res.status, headers: NO_CACHE_HEADERS }
      )
    }

    const response = NextResponse.json(
      { ok: true, noticeSent: res.noticeSent },
      { headers: NO_CACHE_HEADERS }
    )
    if (mode === 'recovery') {
      response.cookies.set(RECOVERY_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 0,
      })
    }
    return response
  } catch (err) {
    console.error('[POST /api/mypage/change-password] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '비밀번호 변경 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
