import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import { retryFailedAffiliateSyncEvents } from '@/lib/server/affiliate-service'
import { checkRateLimit } from '@/lib/server/rate-limit'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

function isValidCronSecret(request: Request): boolean {
  const secret = process.env.EMAIL_CRON_SECRET?.trim() || process.env.CRON_SECRET?.trim()
  if (!secret) return false

  const authHeader = request.headers.get('authorization') || ''
  if (!authHeader.startsWith('Bearer ')) return false

  const token = authHeader.slice('Bearer '.length).trim()
  if (!token) return false

  const expectedBuf = Buffer.from(secret, 'utf8')
  const actualBuf = Buffer.from(token, 'utf8')
  if (expectedBuf.length !== actualBuf.length) return false
  return timingSafeEqual(expectedBuf, actualBuf)
}

/**
 * 추천인 비차단 훅 실행 중 기록된 실패 이벤트(affiliate_sync_events)를
 * 당시 주문 귀속·수수료 스냅샷 기준으로 안전하게 재처리하는 내부/관리자 전용 엔드포인트.
 */
async function handleRetry(request: Request) {
  try {
    if (!isValidCronSecret(request)) {
      await requireAdminUser(request)
    }

    const rate = checkRateLimit('internal_affiliate_sync_retry', 20, 60_000)
    if (!rate.allowed) {
      return NextResponse.json(
        { ok: false, code: 'RATE_LIMITED', message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' },
        { status: 429 }
      )
    }

    let limit = 20
    if (request.method === 'POST') {
      const body = await request.json().catch(() => ({}))
      if (typeof body?.limit === 'number' && Number.isFinite(body.limit)) {
        limit = Math.max(1, Math.min(Math.trunc(body.limit), 50))
      }
    }

    const summary = await retryFailedAffiliateSyncEvents({ limit })
    return NextResponse.json({ ok: true, summary })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '추천인 실패 이벤트 재처리 중 오류가 발생했습니다.' },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  return handleRetry(request)
}

export async function GET(request: Request) {
  return handleRetry(request)
}
