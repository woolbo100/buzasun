import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { ResendEmailSender } from '@/lib/server/email-sender'
import { isNewsletterLiveSendingEnabled } from '@/lib/server/feature-flags'
import { checkSharedInquiryRateLimit } from '@/lib/server/inquiry-rate-limit'
import { isApprovedNewsletterTestRecipient } from '@/lib/server/newsletter-service'
import { CRM_BRAND } from '@/lib/crm'
import {
  renderNewsletterEmail,
  type NewsletterBlock,
  type NewsletterTheme,
} from '@/lib/newsletter'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
}

export async function POST(request: Request, context: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const campaignId = (context.params.id || '').trim()
    const body = await request.json().catch(() => null)
    const mode = body?.mode === 'live' ? 'live' : 'test'

    const admin = createSupabaseAdminClient()
    const { data: campaign, error: fetchErr } = await admin
      .from('newsletter_campaigns')
      .select('*')
      .eq('brand', CRM_BRAND)
      .eq('id', campaignId)
      .maybeSingle()

    if (fetchErr || !campaign) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: '뉴스레터를 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    // 1) 테스트 발송 (전역 스위치 OFF 상태에서도 승인된 관리자 주소로만 허용 + 횟수 제한)
    if (mode === 'test') {
      const testEmail = String(body?.testEmail || adminUser.email || '').trim().toLowerCase()
      if (!isApprovedNewsletterTestRecipient(testEmail, adminUser.email)) {
        return NextResponse.json(
          {
            ok: false,
            code: 'TEST_RECIPIENT_NOT_APPROVED',
            message: `테스트 발송은 현재 로그인된 관리자 이메일(${adminUser.email || '확인 불가'}) 또는 허용 목록 주소로만 발송할 수 있습니다.`,
          },
          { status: 403, headers: NO_CACHE_HEADERS }
        )
      }

      const limit = await checkSharedInquiryRateLimit('newsletter_test_admin', adminUser.id, 10, 3600)
      if (!limit.allowed) {
        return NextResponse.json(
          {
            ok: false,
            code: 'RATE_LIMITED',
            message: '시간당 테스트 발송 한도(10회)를 초과했습니다. 잠시 후 다시 시도해 주세요.',
          },
          { status: 429, headers: NO_CACHE_HEADERS }
        )
      }

      const origin = new URL(request.url).origin

      // 테스트 발송의 수신 거부 링크는 preview 모드로 연결하여
      // 관리자가 테스트 메일 링크를 클릭해도 실제 고객/회원의 동의 상태를 변경하지 않도록 격리한다.
      const rendered = renderNewsletterEmail({
        subject: `[테스트] ${campaign.subject}`,
        preheader: campaign.preheader || '',
        senderName: campaign.sender_name || '백도화의 비밀편지',
        theme: (campaign.theme || {}) as Partial<NewsletterTheme>,
        blocks: (Array.isArray(campaign.blocks) ? campaign.blocks : []) as NewsletterBlock[],
        utmCampaign: campaign.utm_campaign || `nl_${campaign.id.slice(0, 8)}`,
        unsubscribeUrl: `${origin}/newsletter/unsubscribe?preview=1&test=1`,
        isAdvertisement: true,
      })

      const sender = new ResendEmailSender()
      const sendRes = await sender.sendTransactionalEmail({
        toEmail: testEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey: `nl_test_${campaign.id.slice(0, 8)}_${Date.now()}`,
      })

      await admin
        .from('newsletter_action_logs')
        .insert({
          brand: CRM_BRAND,
          action_type: 'test_sent',
          email: testEmail,
          campaign_id: campaign.id,
          actor_user_id: adminUser.id,
          detail: {
            sent: sendRes.sent,
            providerMessageId: sendRes.providerMessageId || null,
            errorCode: sendRes.errorCode || null,
          },
        })
        .then(() => null, () => null)

      if (!sendRes.sent) {
        return NextResponse.json(
          {
            ok: false,
            code: sendRes.errorCode || 'TEST_SEND_FAILED',
            message: `테스트 발송에 실패했습니다: ${sendRes.errorMessage || '이메일 설정을 확인해 주세요.'}`,
          },
          { status: 502, headers: NO_CACHE_HEADERS }
        )
      }

      return NextResponse.json(
        {
          ok: true,
          mode: 'test',
          message: `승인된 테스트 주소(${testEmail})로 테스트 메일을 발송했습니다.`,
          providerMessageId: sendRes.providerMessageId || null,
        },
        { status: 200, headers: NO_CACHE_HEADERS }
      )
    }

    // 2) 실제 고객 발송 — 서버 전역 스위치가 OFF이면 무조건 차단 (MAIL-09)
    if (!isNewsletterLiveSendingEnabled()) {
      return NextResponse.json(
        {
          ok: false,
          code: 'LIVE_SENDING_DISABLED',
          message:
            '현재 광고성 뉴스레터 실제 고객 발송 전역 스위치가 OFF 상태입니다. 개인정보·광고성 정보 요건 및 실운영 검수 완료 후 대표자 승인으로 활성화할 수 있습니다.',
        },
        { status: 403, headers: NO_CACHE_HEADERS }
      )
    }

    // 추후 전역 스위치 ON 시에도 중복 발송 방지
    if (campaign.status === 'sent' || campaign.status === 'sending') {
      return NextResponse.json(
        { ok: false, code: 'ALREADY_SENT', message: '이미 발송되었거나 발송 진행 중인 캠페인입니다.' },
        { status: 409, headers: NO_CACHE_HEADERS }
      )
    }

    return NextResponse.json(
      {
        ok: false,
        code: 'LIVE_BATCH_APPROVAL_REQUIRED',
        message: '실제 대량 발송 실행은 별도 실운영 승인 절차 후 활성화됩니다.',
      },
      { status: 403, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[POST /api/admin/newsletter/campaigns/[id]/send] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '뉴스레터 발송 요청 처리 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
