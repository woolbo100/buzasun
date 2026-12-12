import { NextResponse } from 'next/server'
import { createSupabaseAdminClient, getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { upsertCustomerMarketingConsent } from '@/lib/server/crm-service'
import { CRM_BRAND, CRM_MARKETING_CONSENT_VERSION, type MarketingConsentStatus } from '@/lib/crm'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json({ ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' }, { status: 401, headers: NO_CACHE_HEADERS })
    }

    const admin = createSupabaseAdminClient()
    const customerKey = `member:${user.id}`
    const { data, error } = await admin
      .from('crm_marketing_consents')
      .select('email, status, consent_source, consent_version, agreed_at, withdrawn_at, updated_at')
      .eq('brand', CRM_BRAND)
      .eq('customer_key', customerKey)
      .eq('channel', 'email')
      .maybeSingle()

    if (error) {
      const msg = (error.message || '').toLowerCase()
      if (error.code === '42P01' || error.code === 'PGRST205' || msg.includes('does not exist') || msg.includes('schema cache')) {
        return NextResponse.json(
          {
            ok: true,
            migrationPending: true,
            consent: {
              status: 'no_history' as MarketingConsentStatus,
              agreed: false,
              updatedAt: null,
              consentVersion: CRM_MARKETING_CONSENT_VERSION,
              emailChangedReconsentRequired: false,
            },
          },
          { status: 200, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }

    const currentEmail = (user.email || '').trim().toLowerCase()
    const consentedEmail = (data?.email || '').trim().toLowerCase()
    const emailChangedReconsentRequired =
      data?.status === 'agreed' && Boolean(consentedEmail) && Boolean(currentEmail) && consentedEmail !== currentEmail

    const status: MarketingConsentStatus = emailChangedReconsentRequired
      ? 'no_history'
      : (data?.status as MarketingConsentStatus) || 'no_history'

    return NextResponse.json(
      {
        ok: true,
        migrationPending: false,
        consent: {
          status,
          agreed: status === 'agreed',
          agreedAt: emailChangedReconsentRequired ? null : data?.agreed_at || null,
          withdrawnAt: data?.withdrawn_at || null,
          updatedAt: emailChangedReconsentRequired ? null : data?.updated_at || null,
          consentVersion: data?.consent_version || CRM_MARKETING_CONSENT_VERSION,
          emailChangedReconsentRequired,
        },
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[GET /api/mypage/marketing-consent] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '마케팅 수신 동의 정보를 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json({ ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' }, { status: 401, headers: NO_CACHE_HEADERS })
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body.agreed !== 'boolean') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '동의 여부(agreed) 값이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const email = (user.email || '').trim().toLowerCase()
    if (!email) {
      return NextResponse.json(
        { ok: false, code: 'MISSING_EMAIL', message: '등록된 이메일 정보를 확인할 수 없습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const result = await upsertCustomerMarketingConsent({
      userId: user.id,
      email,
      agreed: body.agreed,
      source: 'mypage',
    })

    if (result.migrationPending) {
      return NextResponse.json(
        { ok: false, code: 'MIGRATION_PENDING', message: '마케팅 수신 동의 저장 기능이 아직 활성화되지 않았습니다.' },
        { status: 503, headers: NO_CACHE_HEADERS }
      )
    }

    // 뉴스레터 구독 테이블 및 대기 중 예약 발송 수신자 상태도 즉시 일관성 동기화 (032 미적용 시 안전 무시)
    const admin = createSupabaseAdminClient()
    const nowIso = new Date().toISOString()
    if (!body.agreed) {
      await admin
        .from('newsletter_subscribers')
        .update({
          status: 'unsubscribed',
          unsubscribed_at: nowIso,
          suppression_reason: '마이페이지 수신 철회',
          updated_at: nowIso,
        })
        .eq('brand', CRM_BRAND)
        .eq('email', email)
        .then(() => null, () => null)

      await admin
        .from('newsletter_campaign_recipients')
        .update({
          status: 'skipped_unsubscribed',
          unsubscribed_at: nowIso,
          updated_at: nowIso,
        })
        .eq('brand', CRM_BRAND)
        .eq('email', email)
        .eq('status', 'queued')
        .then(() => null, () => null)
    } else {
      const nextReconfirm = new Date()
      nextReconfirm.setUTCFullYear(nextReconfirm.getUTCFullYear() + 2)
      await admin
        .from('newsletter_subscribers')
        .update({
          status: 'active',
          confirmed_at: nowIso,
          unsubscribed_at: null,
          suppression_reason: null,
          last_reconfirmed_at: nowIso,
          next_reconfirm_due_at: nextReconfirm.toISOString(),
          updated_at: nowIso,
        })
        .eq('brand', CRM_BRAND)
        .eq('email', email)
        .in('status', ['pending_confirmation', 'unsubscribed'])
        .then(() => null, () => null)
    }

    return NextResponse.json(
      {
        ok: true,
        consent: {
          status: result.status,
          agreed: result.status === 'agreed',
          updatedAt: result.updatedAt,
          consentVersion: CRM_MARKETING_CONSENT_VERSION,
        },
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[POST /api/mypage/marketing-consent] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '마케팅 수신 동의 변경 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
