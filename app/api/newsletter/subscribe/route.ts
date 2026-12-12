import { NextResponse } from 'next/server'
import { getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { checkSharedInquiryRateLimit } from '@/lib/server/inquiry-rate-limit'
import {
  NewsletterServiceError,
  requestNewsletterSubscription,
} from '@/lib/server/newsletter-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

function extractClientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  return request.headers.get('x-real-ip') || 'unknown'
}

export async function POST(request: Request) {
  try {
    const ip = extractClientIp(request)
    const ipLimit = await checkSharedInquiryRateLimit('newsletter_sub_ip', ip, 10, 600)
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: 'RATE_LIMITED',
          message: '잠시 후 다시 시도해 주세요. (요청 횟수 제한)',
        },
        { status: 429, headers: NO_CACHE_HEADERS }
      )
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 형식이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    if (body.marketingAgreed !== true) {
      return NextResponse.json(
        {
          ok: false,
          code: 'CONSENT_REQUIRED',
          message: '이메일 마케팅 정보 수신 동의에 체크해 주세요.',
        },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const user = await getAuthenticatedServerUser(request).catch(() => null)
    const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const targetEmail = user?.email ? user.email.trim().toLowerCase() : rawEmail

    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_EMAIL', message: '올바른 이메일 주소를 입력해 주세요.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const emailLimit = await checkSharedInquiryRateLimit('newsletter_sub_email', targetEmail, 5, 3600)
    if (!emailLimit.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: 'EMAIL_RATE_LIMITED',
          message: '동일한 이메일로 이미 확인 메일을 발송했습니다. 메일함(스팸함 포함)을 확인하거나 잠시 후 다시 시도해 주세요.',
        },
        { status: 429, headers: NO_CACHE_HEADERS }
      )
    }

    const origin = new URL(request.url).origin
    const source = typeof body.source === 'string' && body.source.trim() ? body.source.trim().slice(0, 40) : 'homepage'

    const result = await requestNewsletterSubscription({
      email: targetEmail,
      user: user ? { id: user.id, email: user.email } : null,
      source,
      utmSource: typeof body.utmSource === 'string' ? body.utmSource : null,
      utmMedium: typeof body.utmMedium === 'string' ? body.utmMedium : null,
      utmCampaign: typeof body.utmCampaign === 'string' ? body.utmCampaign : null,
      originUrl: origin,
    })

    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof NewsletterServiceError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[POST /api/newsletter/subscribe] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '구독 신청 처리 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
