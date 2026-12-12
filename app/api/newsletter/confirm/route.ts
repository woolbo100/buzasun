import { NextResponse } from 'next/server'
import {
  confirmGuestNewsletterSubscription,
  verifySignedNewsletterToken,
} from '@/lib/server/newsletter-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

/**
 * GET: 이메일 보안 스캐너(Safe Links 등)의 자동 링크 프리페치로 인한
 * 의도치 않은 구독 확정을 방지하기 위해 GET 요청에서는 절대 DB 상태를 변경하지 않는다.
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const token = (url.searchParams.get('token') || '').trim()
  const mode = url.searchParams.get('check')

  if (mode === '1') {
    const payload = verifySignedNewsletterToken(token, 'confirm')
    return NextResponse.json(
      { ok: true, valid: Boolean(payload) },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  }

  const origin = url.origin
  if (!token) {
    return NextResponse.redirect(`${origin}/newsletter/confirm?status=invalid`)
  }
  return NextResponse.redirect(`${origin}/newsletter/confirm?token=${encodeURIComponent(token)}`)
}

/**
 * POST: 사용자가 확인 페이지에서 직접 [구독 확정하기] 버튼을 클릭했을 때만 구독을 활성화한다.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null)
    const token = typeof body?.token === 'string' ? body.token.trim() : ''
    if (!token) {
      return NextResponse.json(
        { ok: false, code: 'MISSING_TOKEN', message: '유효한 확인 토큰이 필요합니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const result = await confirmGuestNewsletterSubscription(token)
    return NextResponse.json(
      result,
      { status: result.ok ? 200 : 400, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[POST /api/newsletter/confirm] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '구독 확인 처리 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
