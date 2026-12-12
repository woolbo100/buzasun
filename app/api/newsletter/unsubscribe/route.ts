import { NextResponse } from 'next/server'
import {
  processNewsletterUnsubscribe,
  verifySignedNewsletterToken,
} from '@/lib/server/newsletter-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

/**
 * GET: 토큰 유효성만 확인 (이메일 주소·고객 정보 절대 반환 금지!)
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const token = (searchParams.get('token') || '').trim()
  const preview = searchParams.get('preview') === '1'

  if (preview) {
    return NextResponse.json(
      { ok: true, valid: true, preview: true },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  }

  const payload = verifySignedNewsletterToken(token, 'unsubscribe')
  return NextResponse.json(
    { ok: true, valid: Boolean(payload) },
    { status: 200, headers: NO_CACHE_HEADERS }
  )
}

/**
 * POST: 로그인 없는 무료 수신 거부 즉시 실행 (중복 요청에도 안전, 개인정보 미반환)
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null)
    const token = typeof body?.token === 'string' ? body.token.trim() : ''
    if (!token) {
      return NextResponse.json(
        { ok: false, code: 'MISSING_TOKEN', message: '유효한 수신 거부 링크가 필요합니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const result = await processNewsletterUnsubscribe(token)
    return NextResponse.json(
      result,
      { status: result.ok ? 200 : 400, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[POST /api/newsletter/unsubscribe] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '수신 거부 처리 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
