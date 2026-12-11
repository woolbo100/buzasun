import crypto from 'crypto'
import { NextResponse } from 'next/server'
import { getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { getServerPaymentTestMode } from '@/lib/server/admin-report-repo'
import {
  createSupabaseCustomerDownloadRepo,
  handleCustomerDownloadError,
  NO_CACHE_HEADERS,
} from '@/lib/server/customer-download-repo'
import { issueCustomerEbookDownloadUrl } from '@/lib/server/customer-download-service'
import { checkRateLimit } from '@/lib/server/rate-limit'
import { isAccountWithdrawn } from '@/lib/server/member-profile-service'

export const dynamic = 'force-dynamic'

function hashGuestAccessToken(token: string): string {
  const secret = process.env.GUEST_OTP_HMAC_SECRET
  if (!secret) {
    throw new Error('GUEST_OTP_HMAC_SECRET is not configured')
  }
  return crypto.createHmac('sha256', secret).update(`guest_access:${token}`).digest('hex')
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null)
    const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : ''
    const ebookId = typeof body?.ebookId === 'string' ? body.ebookId.trim() : ''
    const assetId = typeof body?.assetId === 'string' && body.assetId.trim() ? body.assetId.trim() : null
    const guestMerchantUid = typeof body?.merchantUid === 'string' ? body.merchantUid.trim() : ''
    const guestAccessToken = typeof body?.accessToken === 'string' ? body.accessToken.trim() : ''

    if (!orderId || !ebookId) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_INPUT', message: '주문 ID와 전자책 ID가 필요합니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const user = await getAuthenticatedServerUser(request)
    if (user && (await isAccountWithdrawn(user.id))) {
      return NextResponse.json(
        { ok: false, code: 'ACCOUNT_WITHDRAWN', message: '탈퇴 처리된 계정에서는 다운로드할 수 없습니다.' },
        { status: 403, headers: NO_CACHE_HEADERS }
      )
    }
    if (!user && !guestMerchantUid && !guestAccessToken) {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다. 다시 로그인 후 이용해 주세요.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }

    const actorType: 'member' | 'guest' = user ? 'member' : 'guest'
    const actorKey = user ? `m:${user.id}` : `g:${guestMerchantUid || 'anon'}`

    const rl = checkRateLimit(`dl-ebook:${actorKey}`, 20, 60_000)
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, code: 'RATE_LIMITED', message: '다운로드 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' },
        { status: 429, headers: { ...NO_CACHE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
      )
    }

    const repo = createSupabaseCustomerDownloadRepo()
    const result = await issueCustomerEbookDownloadUrl(repo, {
      orderId,
      ebookId,
      assetId,
      actorType,
      memberUserId: user?.id || null,
      guestMerchantUid: guestMerchantUid || null,
      guestAccessTokenHash: !user && guestAccessToken ? hashGuestAccessToken(guestAccessToken) : null,
      serverIsTest: getServerPaymentTestMode(),
    })

    return NextResponse.json({ ok: true, ...result }, { status: 200, headers: NO_CACHE_HEADERS })
  } catch (err) {
    return handleCustomerDownloadError(err)
  }
}
