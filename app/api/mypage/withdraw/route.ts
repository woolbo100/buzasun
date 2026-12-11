import { NextResponse } from 'next/server'
import { getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { NO_CACHE_HEADERS } from '@/lib/server/customer-download-repo'
import {
  checkMemberWithdrawalEligibility,
  executeSafeSoftWithdrawal,
  isAccountWithdrawn,
} from '@/lib/server/member-profile-service'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }
    if (await isAccountWithdrawn(user.id)) {
      return NextResponse.json(
        { ok: false, code: 'ACCOUNT_WITHDRAWN', message: '이미 탈퇴 처리된 계정입니다.' },
        { status: 403, headers: NO_CACHE_HEADERS }
      )
    }

    const eligibility = await checkMemberWithdrawalEligibility(user.id)
    return NextResponse.json({ ok: true, eligibility }, { headers: NO_CACHE_HEADERS })
  } catch (err) {
    console.error('[GET /api/mypage/withdraw] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '탈퇴 가능 여부를 확인하지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }

    const res = await executeSafeSoftWithdrawal(user.id)
    if (!res.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: res.code,
          message: res.message,
          ...(res.blockers ? { blockers: res.blockers } : {}),
        },
        { status: res.status, headers: NO_CACHE_HEADERS }
      )
    }

    return NextResponse.json({ ok: true }, { headers: NO_CACHE_HEADERS })
  } catch (err) {
    console.error('[POST /api/mypage/withdraw] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '회원 탈퇴 처리 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
