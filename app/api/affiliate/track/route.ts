import { NextResponse } from 'next/server'
import { AFFILIATE_COOKIE_NAME, normalizeReferralCode } from '@/lib/affiliate'
import {
  buildAffiliateCookieOptions,
  extractCookieValueFromHeader,
  recordAffiliateClick,
  syncAffiliateAttributionForUser,
} from '@/lib/server/affiliate-service'
import { checkRateLimit } from '@/lib/server/rate-limit'
import { getAuthenticatedServerUser } from '@/lib/server/supabase-admin'

export const dynamic = 'force-dynamic'

function sanitizeShort(val: unknown, maxLen: number): string | null {
  if (typeof val !== 'string') return null
  const trimmed = val.trim()
  return trimmed ? trimmed.slice(0, maxLen) : null
}

/**
 * 공개 페이지 추천 링크(?ref=코드) 클릭 추적 및 서명 쿠키 발급 API.
 * - 활성 파트너 코드만 서버에서 검증 후 HttpOnly·Secure·SameSite 서명 쿠키를 발급한다.
 * - 잘못된 코드·비활성 파트너·안전 스위치 OFF 시 기존 유효 쿠키를 건드리지 않는다.
 * - 추천 링크 방문만으로 마케팅 수신 동의를 변경하지 않는다.
 */
export async function POST(request: Request) {
  const forwardedFor = request.headers.get('x-forwarded-for') || 'unknown'
  const clientIp = forwardedFor.split(',')[0].trim() || 'unknown'

  // 비정상 반복 요청 방지 (IP 기준 분당 30회)
  const rl = checkRateLimit(`affiliate:track:${clientIp}`, 30, 60_000)
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, tracked: false, code: 'RATE_LIMITED' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    )
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: true, tracked: false })
  }

  const rawRef = sanitizeShort(body.ref ?? body.referralCode, 40)
  const normalizedCode = normalizeReferralCode(rawRef)
  if (!normalizedCode) {
    return NextResponse.json({ ok: true, tracked: false })
  }

  const existingCookieValue = extractCookieValueFromHeader(
    request.headers.get('cookie'),
    AFFILIATE_COOKIE_NAME
  )
  const userAgent = (request.headers.get('user-agent') || '').slice(0, 120)
  const visitorSeed = `${clientIp}|${userAgent}`

  const authenticatedUser = await getAuthenticatedServerUser(request).catch(() => null)

  const result = await recordAffiliateClick({
    rawReferralCode: normalizedCode,
    existingCookieValue,
    currentUserId: authenticatedUser?.id || null,
    landingPath: sanitizeShort(body.landingPath, 200) || '/',
    utmSource: sanitizeShort(body.utmSource, 60),
    utmMedium: sanitizeShort(body.utmMedium, 60),
    utmCampaign: sanitizeShort(body.utmCampaign, 80),
    referrerHost: sanitizeShort(body.referrerHost, 80),
    visitorSeed,
  })

  if (!result.tracked || !result.signedCookieValue || !result.expiresAtMs) {
    // 잘못된 코드·비활성 파트너·안전 스위치 OFF 시 기존 유효 쿠키를 유지하고 조용히 종료
    return NextResponse.json({ ok: true, tracked: false })
  }

  // 이미 로그인된 사용자가 새 추천 링크를 클릭한 경우 서버 귀속도 즉시 동기화
  let finalCookieValue = result.signedCookieValue
  let finalExpiresAtMs = result.expiresAtMs
  if (authenticatedUser?.id) {
    const syncRes = await syncAffiliateAttributionForUser({
      userId: authenticatedUser.id,
      rawCookieValue: result.signedCookieValue,
    })
    if (syncRes.signedCookieValue && syncRes.expiresAtMs) {
      finalCookieValue = syncRes.signedCookieValue
      finalExpiresAtMs = syncRes.expiresAtMs
    }
  }

  const response = NextResponse.json({
    ok: true,
    tracked: true,
    deduplicatedClick: Boolean(result.deduplicatedClick),
  })
  response.cookies.set(
    AFFILIATE_COOKIE_NAME,
    finalCookieValue,
    buildAffiliateCookieOptions(finalExpiresAtMs)
  )
  return response
}
