import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { CRM_BRAND, type CrmSegmentFilters } from '@/lib/crm'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const description = typeof body?.description === 'string' ? body.description.trim().slice(0, 200) : ''
    const filters = (body?.filters && typeof body.filters === 'object' ? body.filters : {}) as CrmSegmentFilters

    if (!name || name.length > 80) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_SEGMENT_NAME', message: '세그먼트 이름은 1~80자 이내로 입력해 주세요.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('crm_segments')
      .insert({
        brand: CRM_BRAND,
        name,
        description: description || null,
        filters,
        is_system: false,
        created_by: adminUser.id,
      })
      .select('id, name, description, filters, is_system')
      .single()

    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true, segment: data }, { status: 201, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    console.error('[POST /api/admin/crm/segments] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '세그먼트 저장 중 오류가 발생했습니다.' }, { status: 500, headers: NO_CACHE_HEADERS })
  }
}
