import { NextResponse } from 'next/server'
import { resolveEmailSender } from '@/lib/server/email-sender'
import { requestGuestOrderOtpService, GuestOtpConfigError } from '@/lib/server/guest-otp-service'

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
    const forwardedFor = request.headers.get('x-forwarded-for') || 'unknown'
    const clientIp = forwardedFor.split(',')[0].trim() || 'unknown'

    const result = await requestGuestOrderOtpService(
      { merchantUid, email, clientIp },
      { emailSender: resolveEmailSender() }
    )

    return NextResponse.json(
      {
        ok: result.ok,
        code: result.code,
        message: result.message,
        ...(result.cooldownSeconds ? { cooldownSeconds: result.cooldownSeconds } : {}),
        ...(result.ttlSeconds ? { ttlSeconds: result.ttlSeconds } : {}),
      },
      { status: result.httpStatus, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof GuestOtpConfigError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '인증번호 요청 처리 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
