import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { isMissingNewsletterTableError } from '@/lib/server/newsletter-service'
import { CRM_BRAND } from '@/lib/crm'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
}

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    const name = String(body?.name || '').trim().slice(0, 80)
    if (!name) {
      return NextResponse.json(
        { ok: false, code: 'VALIDATION_ERROR', message: '템플릿 이름을 입력해 주세요.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('newsletter_templates')
      .insert({
        brand: CRM_BRAND,
        base_preset_key: String(body?.basePresetKey || 'secret_letter').trim().slice(0, 40),
        name,
        description: typeof body?.description === 'string' ? body.description.trim().slice(0, 200) : null,
        theme: body?.theme && typeof body.theme === 'object' ? body.theme : {},
        blocks: Array.isArray(body?.blocks) ? body.blocks : [],
        created_by: adminUser.id,
      })
      .select('*')
      .single()

    if (error) {
      if (isMissingNewsletterTableError(error)) {
        return NextResponse.json(
          { ok: false, code: 'MIGRATION_PENDING', message: '032번 뉴스레터 DB 적용 후 템플릿을 저장할 수 있습니다.' },
          { status: 503, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }

    return NextResponse.json({ ok: true, template: data }, { status: 201, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[POST /api/admin/newsletter/templates] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '템플릿 저장 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
