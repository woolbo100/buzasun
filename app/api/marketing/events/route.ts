import { NextResponse } from 'next/server'
import {
  CLIENT_ALLOWED_FUNNEL_EVENTS,
  type ClientAllowedFunnelEventType,
} from '@/lib/marketing-funnel'
import { recordMarketingFunnelEventSafe } from '@/lib/server/marketing-funnel-service'
import { checkRateLimit } from '@/lib/server/rate-limit'
import { getAuthenticatedServerUser } from '@/lib/server/supabase-admin'

export const dynamic = 'force-dynamic'

const NO_CACHE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

function asStr(val: unknown, maxLen: number): string | null {
  if (typeof val !== 'string') return null
  const clean = val.trim()
  return clean ? clean.slice(0, maxLen) : null
}

/**
 * 비차단 마케팅 퍼널 이벤트 수집 API.
 * - 클라이언트에서는 content_view, cta_click, content_share, product_view, add_to_cart, begin_checkout 6종만 허용한다.
 * - purchase_complete는 클라이언트 위조를 막기 위해 서버 검증 결제 완료 훅에서만 기록하며, 이 API에서는 차단한다.
 * - 개인정보(이메일·전화번호·이름)를 받지 않으며, 마케팅 수신 동의를 변경하지 않는다.
 */
export async function POST(request: Request) {
  const forwardedFor = request.headers.get('x-forwarded-for') || 'unknown'
  const clientIp = forwardedFor.split(',')[0].trim() || 'unknown'

  const rl = checkRateLimit(`marketing:events:${clientIp}`, 60, 60_000)
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, recorded: false, code: 'RATE_LIMITED' },
      { status: 429, headers: { ...NO_CACHE, 'Retry-After': String(rl.retryAfterSec) } }
    )
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: true, recorded: false }, { headers: NO_CACHE })
  }

  const rawType = String(body.eventType || '').trim()
  if (!CLIENT_ALLOWED_FUNNEL_EVENTS.has(rawType as ClientAllowedFunnelEventType)) {
    return NextResponse.json(
      { ok: false, recorded: false, code: 'UNSUPPORTED_CLIENT_EVENT' },
      { status: 400, headers: NO_CACHE }
    )
  }

  const user = await getAuthenticatedServerUser(request).catch(() => null)
  const userAgent = (request.headers.get('user-agent') || '').slice(0, 120)
  const visitorSeed = user?.id ? `user:${user.id}` : `${clientIp}|${userAgent}`

  const amountVal =
    typeof body.amount === 'number' && Number.isFinite(body.amount) && body.amount >= 0
      ? Math.floor(body.amount)
      : null

  const res = await recordMarketingFunnelEventSafe({
    eventType: rawType as ClientAllowedFunnelEventType,
    visitorSeed,
    userId: user?.id || null,
    buyerType: user?.id ? 'member' : 'guest',
    path: asStr(body.path, 200) || '/',
    contentSlug: asStr(body.contentSlug, 100),
    productId: asStr(body.productId, 100),
    ctaId: asStr(body.ctaId, 120),
    ctaType: asStr(body.ctaType, 40),
    shareMethod: asStr(body.shareMethod, 30),
    utmSource: asStr(body.utmSource, 60),
    utmMedium: asStr(body.utmMedium, 60),
    utmCampaign: asStr(body.utmCampaign, 80),
    utmContent: asStr(body.utmContent, 80),
    utmTerm: asStr(body.utmTerm, 80),
    lumoraTestKey: asStr(body.lumoraTestKey, 60),
    referralCode: asStr(body.referralCode, 40),
    referrerHost: asStr(body.referrerHost, 80),
    amount: amountVal,
  })

  return NextResponse.json(
    {
      ok: true,
      recorded: res.recorded,
      deduplicated: Boolean(res.deduplicated),
      ...(res.disabled ? { reason: 'disabled' } : {}),
    },
    { headers: NO_CACHE }
  )
}
