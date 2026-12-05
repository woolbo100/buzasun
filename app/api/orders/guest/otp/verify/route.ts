import { NextResponse } from 'next/server'
import { verifyGuestOrderOtpService } from '@/lib/server/guest-otp-service'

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
    const email = typeof input.email === 'string' ? input.email : ''
    const otpCode = typeof input.otpCode === 'string' ? input.otpCode : ''
    const forwardedFor = request.headers.get('x-forwarded-for') || 'unknown'
    const clientIp = forwardedFor.split(',')[0].trim() || 'unknown'

    const result = await verifyGuestOrderOtpService({ merchantUid, email, otpCode, clientIp })

    return NextResponse.json(
      {
        ok: result.ok,
        code: result.code,
        message: result.message,
        ...(result.accessToken ? { accessToken: result.accessToken, expiresInSeconds: result.expiresInSeconds } : {}),
      },
      { status: result.httpStatus, headers: NO_CACHE_HEADERS }
    )
  } catch {
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '인증번호 확인 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
