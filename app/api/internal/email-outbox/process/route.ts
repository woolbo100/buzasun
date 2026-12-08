import { NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseEmailOutboxRepo,
  reconcileRecentVerifiedOAuthMembers,
} from '@/lib/server/email-outbox-repo'
import {
  processEmailOutboxBatch,
  reconcileMissingOrderEmails,
} from '@/lib/server/email-outbox-service'
import { resolveTransactionalEmailSender } from '@/lib/server/email-sender'
import { checkRateLimit } from '@/lib/server/rate-limit'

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

async function handleProcess(request: Request) {
  try {
    if (!isValidCronSecret(request)) {
      await requireAdminUser(request)
    }

    const rate = checkRateLimit('internal_email_outbox_process', 20, 60_000)
    if (!rate.allowed) {
      return NextResponse.json(
        { ok: false, code: 'RATE_LIMITED', message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' },
        { status: 429 }
      )
    }

    let limit = 10
    if (request.method === 'POST') {
      const body = await request.json().catch(() => ({}))
      if (typeof body?.limit === 'number' && Number.isFinite(body.limit)) {
        limit = Math.max(1, Math.min(Math.trunc(body.limit), 50))
      }
    }

    const repo = createSupabaseEmailOutboxRepo()
    const reconciled = await reconcileMissingOrderEmails(repo, limit)
    const memberReconciled = await reconcileRecentVerifiedOAuthMembers(limit)
    const summary = await processEmailOutboxBatch(repo, resolveTransactionalEmailSender, { limit })

    return NextResponse.json({
      ok: true,
      reconciled,
      memberReconciled,
      summary,
    })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '이메일 대기열 처리 중 오류가 발생했습니다.' },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  return handleProcess(request)
}

export async function GET(request: Request) {
  return handleProcess(request)
}
