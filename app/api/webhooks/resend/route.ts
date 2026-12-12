import { NextResponse } from 'next/server'
import {
  processResendWebhookEvent,
  verifyResendWebhookSignature,
} from '@/lib/server/newsletter-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.text()
    const svixId = request.headers.get('svix-id')
    const svixTimestamp = request.headers.get('svix-timestamp')
    const svixSignature = request.headers.get('svix-signature')

    const valid = verifyResendWebhookSignature({
      rawBody,
      svixId,
      svixTimestamp,
      svixSignature,
    })

    if (!valid) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_SIGNATURE', message: 'Unauthorized webhook signature' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }

    let parsed: { type?: string; data?: Record<string, unknown> } | null = null
    try {
      parsed = JSON.parse(rawBody)
    } catch {
      return NextResponse.json(
        { ok: false, code: 'INVALID_JSON' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const eventType = typeof parsed?.type === 'string' ? parsed.type.trim() : ''
    const data = parsed?.data && typeof parsed.data === 'object' ? parsed.data : {}
    if (!eventType || !svixId) {
      return NextResponse.json(
        { ok: false, code: 'MISSING_EVENT_FIELDS' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const result = await processResendWebhookEvent({
      providerEventId: svixId,
      eventType,
      data,
    })

    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[POST /api/webhooks/resend] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
