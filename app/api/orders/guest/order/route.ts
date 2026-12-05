import { NextResponse } from 'next/server'
import { getGuestOrderWithTokenService } from '@/lib/server/guest-otp-service'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function POST(request: Request) {
  try {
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

    const result = await getGuestOrderWithTokenService({ merchantUid, accessToken })
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, code: result.code, message: result.message },
        { status: result.httpStatus, headers: NO_CACHE_HEADERS }
      )
    }

    return NextResponse.json(
      { ok: true, order: result.order },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch {
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '비회원 주문 조회 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
