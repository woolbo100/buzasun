import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { isMissingNewsletterTableError } from '@/lib/server/newsletter-service'
import { CRM_BRAND } from '@/lib/crm'
import { NEWSLETTER_BRAND, ROYAL_REVERIE_DEFAULT_THEME } from '@/lib/newsletter'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
}

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 데이터가 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const internalTitle = String(body.internalTitle || '').trim().slice(0, 120)
    const subject = String(body.subject || '').trim().slice(0, 200)
    if (!internalTitle || !subject) {
      return NextResponse.json(
        { ok: false, code: 'VALIDATION_ERROR', message: '내부 관리용 제목과 이메일 발송 제목을 모두 입력해 주세요.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const preheader = String(body.preheader || '').trim().slice(0, 200)
    const senderName =
      String(body.senderName || NEWSLETTER_BRAND.senderNameDefault).trim().slice(0, 60) ||
      NEWSLETTER_BRAND.senderNameDefault
    const templateKey = String(body.templateKey || 'secret_letter').trim().slice(0, 60)
    const theme =
      body.theme && typeof body.theme === 'object'
        ? { ...ROYAL_REVERIE_DEFAULT_THEME, ...body.theme }
        : ROYAL_REVERIE_DEFAULT_THEME
    const blocks = Array.isArray(body.blocks) ? body.blocks : []
    const targetConfig =
      body.targetConfig && typeof body.targetConfig === 'object'
        ? body.targetConfig
        : { type: 'all_active' }
    const utmCampaign =
      String(body.utmCampaign || `nl_${Date.now().toString(36)}`)
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 60)

    const scheduledAt =
      typeof body.scheduledAt === 'string' && body.scheduledAt.trim() && Number.isFinite(Date.parse(body.scheduledAt))
        ? new Date(body.scheduledAt).toISOString()
        : null
    const status = scheduledAt ? 'scheduled' : 'draft'

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('newsletter_campaigns')
      .insert({
        brand: CRM_BRAND,
        internal_title: internalTitle,
        subject,
        preheader,
        sender_name: senderName,
        template_key: templateKey,
        theme,
        blocks,
        target_config: targetConfig,
        utm_campaign: utmCampaign,
        status,
        scheduled_at: scheduledAt,
        created_by: adminUser.id,
        updated_by: adminUser.id,
      })
      .select('*')
      .single()

    if (error) {
      if (isMissingNewsletterTableError(error)) {
        return NextResponse.json(
          { ok: false, code: 'MIGRATION_PENDING', message: '032번 뉴스레터 DB 마이그레이션 적용 후 저장할 수 있습니다.' },
          { status: 503, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }

    return NextResponse.json({ ok: true, campaign: data }, { status: 201, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[POST /api/admin/newsletter/campaigns] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '뉴스레터 저장 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
