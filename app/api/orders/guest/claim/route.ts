import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { claimGuestOrderToMemberService } from '@/lib/server/guest-otp-service'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get('authorization') || ''
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    if (!bearerToken) {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '회원 로그인이 필요합니다.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data: userRes, error: authErr } = await admin.auth.getUser(bearerToken)
    if (authErr || !userRes?.user) {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '유효한 회원 세션을 확인할 수 없습니다.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 형식이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const input = body as Record<string, unknown>
    const merchantUid = typeof input.merchantUid === 'string' ? input.merchantUid : ''
    const accessToken = typeof input.accessToken === 'string' ? input.accessToken : ''

    const res = await claimGuestOrderToMemberService({
      merchantUid,
      accessToken,
      userId: userRes.user.id,
    })

    return NextResponse.json(res, { status: res.httpStatus, headers: NO_CACHE_HEADERS })
  } catch (err) {
    const msg = err instanceof Error ? err.message : '회원 주문 전환 중 오류가 발생했습니다.'
    const status = msg.includes('another member') ? 409 : msg.includes('token') ? 401 : 400
    return NextResponse.json(
      { ok: false, code: 'CLAIM_FAILED', message: msg },
      { status, headers: NO_CACHE_HEADERS }
    )
  }
}
