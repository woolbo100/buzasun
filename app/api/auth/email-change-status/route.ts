import { NextResponse } from 'next/server'
import { createSupabaseAdminClient, getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { NO_CACHE_HEADERS } from '@/lib/server/customer-download-repo'
import { getMemberProfileForUser } from '@/lib/server/member-profile-service'

export const dynamic = 'force-dynamic'

/**
 * 이메일 변경 인증의 실제 서버 상태를 조회한다.
 * URL 파라미터를 신뢰하지 않고 Supabase Auth(auth.users)와 profiles를 서버에서 직접 대조한다.
 */
export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json(
        { ok: true, status: 'unauthenticated' as const },
        { status: 200, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data: authRes, error } = await admin.auth.admin.getUserById(user.id)
    if (error || !authRes?.user) {
      return NextResponse.json(
        { ok: true, status: 'unauthenticated' as const },
        { status: 200, headers: NO_CACHE_HEADERS }
      )
    }

    const authUser = authRes.user
    const pendingNewEmail = (authUser.new_email || '').trim()
    const currentEmail = (authUser.email || '').trim()

    // 1) 기존/신규 중 한쪽만 인증된 상태 (Supabase Secure Email Change 대기 중)
    if (pendingNewEmail && pendingNewEmail.toLowerCase() !== currentEmail.toLowerCase()) {
      return NextResponse.json(
        {
          ok: true,
          status: 'pending_second_confirmation' as const,
          currentEmail,
          pendingNewEmail,
        },
        { headers: NO_CACHE_HEADERS }
      )
    }

    // 2) 양쪽 인증이 모두 완료된 경우 profiles.email 동기화 및 보안 알림 보장
    await getMemberProfileForUser(user.id).catch(() => null)

    return NextResponse.json(
      {
        ok: true,
        status: 'completed' as const,
        currentEmail,
      },
      { headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[GET /api/auth/email-change-status] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, status: 'error' as const, message: '인증 상태를 확인하지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
