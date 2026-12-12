import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { buildUnifiedCrmCustomersPure, loadCrmRawDataset } from '@/lib/server/crm-service'
import {
  evaluateNewsletterAudiencePure,
  isMissingNewsletterTableError,
  loadAdminNewsletterOverview,
  type NewsletterSubscriberRow,
  type NewsletterTargetConfig,
} from '@/lib/server/newsletter-service'
import { CRM_BRAND } from '@/lib/crm'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function GET(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const overview = await loadAdminNewsletterOverview()
    return NextResponse.json(
      {
        ok: true,
        adminEmail: adminUser.email || '',
        ...overview,
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[GET /api/admin/newsletter/overview] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '뉴스레터 데이터를 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

/**
 * POST: 선택한 발송 대상(세그먼트/태그/상품/전체)의 실시간 발송 가능 인원 및 제외 사유 미리보기
 */
export async function POST(request: Request) {
  try {
    await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    const targetConfig: NewsletterTargetConfig =
      body?.targetConfig && typeof body.targetConfig === 'object'
        ? body.targetConfig
        : { type: 'all_active' }

    const admin = createSupabaseAdminClient()
    const [crmRaw, subsRes] = await Promise.all([
      loadCrmRawDataset(),
      admin
        .from('newsletter_subscribers')
        .select('email, subscriber_type, user_id, status, suppression_reason')
        .eq('brand', CRM_BRAND)
        .limit(5000),
    ])

    const subscribers = isMissingNewsletterTableError(subsRes.error)
      ? []
      : ((subsRes.data || []) as Pick<
          NewsletterSubscriberRow,
          'email' | 'subscriber_type' | 'user_id' | 'status' | 'suppression_reason'
        >[])

    const crmCustomers = buildUnifiedCrmCustomersPure(crmRaw)
    const evaluated = evaluateNewsletterAudiencePure({
      crmCustomers,
      subscribers,
      targetConfig,
      customSegments: crmRaw.customSegments.map((s) => ({
        id: s.id,
        filters: s.filters as Record<string, unknown>,
      })),
    })

    return NextResponse.json(
      {
        ok: true,
        audience: {
          totalCandidates: evaluated.totalCandidates,
          eligibleCount: evaluated.eligibleRecipients.length,
          excludedCount: evaluated.excludedCount,
          exclusionBreakdown: evaluated.exclusionBreakdown,
        },
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[POST /api/admin/newsletter/overview] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '발송 대상 검증 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
