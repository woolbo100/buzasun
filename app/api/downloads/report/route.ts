import crypto from 'crypto'
import { NextResponse } from 'next/server'
import { getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { getServerPaymentTestMode } from '@/lib/server/admin-report-repo'
import {
  createSupabaseCustomerDownloadRepo,
  handleCustomerDownloadError,
  NO_CACHE_HEADERS,
} from '@/lib/server/customer-download-repo'
import { issueCustomerReportDownloadUrl } from '@/lib/server/customer-download-service'
import { findActiveClaimBlockingReport, findReportFulfillmentForOrder } from '@/lib/server/report-fulfillment-service'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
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
    const fulfillmentId =
      typeof body?.fulfillmentId === 'string' && body.fulfillmentId.trim() ? body.fulfillmentId.trim() : null
    const assetId = typeof body?.assetId === 'string' && body.assetId.trim() ? body.assetId.trim() : null
    const guestMerchantUid = typeof body?.merchantUid === 'string' ? body.merchantUid.trim() : ''
    const guestAccessToken = typeof body?.accessToken === 'string' ? body.accessToken.trim() : ''

    if (!orderId) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_INPUT', message: '주문 ID가 필요합니다.' },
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

    const rl = checkRateLimit(`dl-report:${actorKey}`, 20, 60_000)
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, code: 'RATE_LIMITED', message: '다운로드 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' },
        { status: 429, headers: { ...NO_CACHE_HEADERS, 'Retry-After': String(rl.retryAfterSec) } }
      )
    }

    const { fulfillment, totalCount } = await findReportFulfillmentForOrder(orderId, fulfillmentId)
    if (fulfillmentId && !fulfillment) {
      return NextResponse.json(
        { ok: false, code: 'FULFILLMENT_NOT_FOUND', message: '해당 주문의 리포트 제작 항목을 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }
    if (!fulfillmentId && totalCount > 1) {
      return NextResponse.json(
        { ok: false, code: 'FULFILLMENT_ID_REQUIRED', message: '복수 리포트 주문은 다운로드할 리포트를 선택해 주세요.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    // 전체 주문 환불 신청 또는 해당 리포트(order_item_id) 환불 신청 시 차단 (정상 타 리포트는 허용)
    const blockingClaim = await findActiveClaimBlockingReport(orderId, fulfillment?.order_item_id ?? null)
    if (blockingClaim) {
      return NextResponse.json(
        {
          ok: false,
          code: 'REPORT_DOWNLOAD_BLOCKED_BY_ACTIVE_CLAIM',
          message: '현재 환불 신청이 진행 중인 리포트는 다운로드 링크를 새로 발급할 수 없습니다.',
        },
        { status: 409, headers: NO_CACHE_HEADERS }
      )
    }

    // 복수 리포트 주문(또는 fulfillmentId 지정)은 개별 fulfillment 기준으로 권한·승인·파일 경로 검증
    if (fulfillment && totalCount > 1) {
      const admin = createSupabaseAdminClient()
      const { data: orderRow, error: orderErr } = await admin
        .from('orders')
        .select('id, merchant_uid, user_id, buyer_type, payment_status, order_status, refund_status, is_test, is_legacy')
        .eq('id', orderId)
        .maybeSingle()
      if (orderErr || !orderRow) {
        return NextResponse.json({ ok: false, code: 'ORDER_NOT_FOUND', message: '주문을 찾을 수 없습니다.' }, { status: 404, headers: NO_CACHE_HEADERS })
      }
      if (orderRow.is_legacy || orderRow.is_test !== getServerPaymentTestMode()) {
        return NextResponse.json({ ok: false, code: 'FORBIDDEN', message: '접근 권한이 없습니다.' }, { status: 403, headers: NO_CACHE_HEADERS })
      }
      if (actorType === 'member') {
        if (orderRow.user_id !== user?.id) {
          return NextResponse.json({ ok: false, code: 'FORBIDDEN', message: '본인 주문의 리포트만 다운로드할 수 있습니다.' }, { status: 403, headers: NO_CACHE_HEADERS })
        }
      } else {
        if (!guestMerchantUid || !guestAccessToken || orderRow.merchant_uid !== guestMerchantUid) {
          return NextResponse.json({ ok: false, code: 'FORBIDDEN', message: '비회원 인증 정보가 일치하지 않습니다.' }, { status: 403, headers: NO_CACHE_HEADERS })
        }
        const tokenHash = hashGuestAccessToken(guestAccessToken)
        const { data: verif } = await admin
          .from('guest_order_verifications')
          .select('id')
          .eq('order_id', orderId)
          .eq('access_token_hash', tokenHash)
          .gt('access_token_expires_at', new Date().toISOString())
          .limit(1)
          .maybeSingle()
        if (!verif) {
          return NextResponse.json({ ok: false, code: 'UNAUTHORIZED', message: '비회원 인증이 만료되었습니다. 다시 인증해 주세요.' }, { status: 401, headers: NO_CACHE_HEADERS })
        }
      }

      if (orderRow.payment_status !== '결제완료' || orderRow.refund_status !== 'none') {
        return NextResponse.json({ ok: false, code: 'ORDER_NOT_ELIGIBLE', message: '결제가 완료된 정상 주문만 다운로드할 수 있습니다.' }, { status: 403, headers: NO_CACHE_HEADERS })
      }

      const { count: entCount } = await admin
        .from('user_entitlements')
        .select('*', { count: 'exact', head: true })
        .eq('order_id', orderId)
        .eq('order_item_id', fulfillment.order_item_id)
        .eq('entitlement_type', 'report')
        .eq('status', 'active')
      if (!entCount) {
        return NextResponse.json({ ok: false, code: 'ENTITLEMENT_REVOKED', message: '해당 리포트의 열람 권한이 활성화되어 있지 않습니다.' }, { status: 403, headers: NO_CACHE_HEADERS })
      }

      if (fulfillment.review_status !== 'approved' || !fulfillment.file_version || !fulfillment.file_path) {
        return NextResponse.json({ ok: false, code: 'REPORT_NOT_READY', message: '아직 최종 승인이 완료되지 않은 리포트입니다.' }, { status: 409, headers: NO_CACHE_HEADERS })
      }

      let bucket = 'report-files'
      let storagePath = fulfillment.file_path
      let fileName = `${fulfillment.product_name}_v${fulfillment.file_version}.pdf`

      if (assetId) {
        const { data: asset } = await admin
          .from('delivery_assets')
          .select('id, order_id, fulfillment_id, display_name, storage_bucket, storage_path, file_ext, is_active')
          .eq('id', assetId)
          .eq('owner_type', 'report')
          .maybeSingle()
        if (
          !asset ||
          !asset.is_active ||
          asset.order_id !== orderId ||
          asset.fulfillment_id !== fulfillment.id ||
          !asset.storage_path
        ) {
          return NextResponse.json({ ok: false, code: 'ASSET_NOT_FOUND', message: '요청한 추가 파일을 찾을 수 없습니다.' }, { status: 404, headers: NO_CACHE_HEADERS })
        }
        bucket = asset.storage_bucket || 'report-files'
        storagePath = asset.storage_path
        fileName = asset.file_ext ? `${asset.display_name}.${asset.file_ext}` : asset.display_name
      }

      const { data: signed, error: signErr } = await admin.storage.from(bucket).createSignedUrl(storagePath, 60)
      if (signErr || !signed?.signedUrl) {
        return NextResponse.json({ ok: false, code: 'SIGN_FAILED', message: '다운로드 링크를 발급하지 못했습니다.' }, { status: 500, headers: NO_CACHE_HEADERS })
      }

      await admin.from('download_link_logs').insert({
        order_id: orderId,
        target_type: 'report',
        actor_type: actorType,
        actor_user_id: user?.id || null,
        storage_bucket: bucket,
        storage_path: storagePath,
        expires_in_seconds: 60,
      }).then(() => undefined, () => undefined)

      return NextResponse.json(
        {
          ok: true,
          signedUrl: signed.signedUrl,
          expiresInSeconds: 60,
          fileName,
          fulfillmentId: fulfillment.id,
          versionNo: fulfillment.file_version,
        },
        { status: 200, headers: NO_CACHE_HEADERS }
      )
    }

    const repo = createSupabaseCustomerDownloadRepo()
    const result = await issueCustomerReportDownloadUrl(repo, {
      orderId,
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
