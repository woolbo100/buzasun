import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { CrmServiceError, getAdminCrmCustomerDetail } from '@/lib/server/crm-service'
import { CRM_BRAND } from '@/lib/crm'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function GET(request: Request, { params }: { params: { key: string } }) {
  try {
    await requireAdminUser(request)
    const detail = await getAdminCrmCustomerDetail(params.key)
    return NextResponse.json({ ok: true, ...detail }, { status: 200, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof CrmServiceError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[GET /api/admin/crm/customers/[key]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '고객 상세 정보를 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

/**
 * 관리자 고객 메모 및 태그 지정 저장
 * - 주의: 고객의 마케팅 수신 동의 상태는 관리자가 임의로 생성·덮어쓰기할 수 없으므로 이 API에서 절대 수정하지 않는다.
 */
export async function PUT(request: Request, { params }: { params: { key: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const customerKey = decodeURIComponent(params.key || '').trim()
    if (!customerKey.startsWith('member:') && !customerKey.startsWith('guest:')) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_CUSTOMER_KEY', message: '유효하지 않은 고객 식별자입니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 본문이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const input = body as Record<string, unknown>
    const admin = createSupabaseAdminClient()

    if (typeof input.adminNote === 'string') {
      const note = input.adminNote.slice(0, 2000)
      const { error: noteErr } = await admin.from('crm_customer_notes').upsert(
        {
          brand: CRM_BRAND,
          customer_key: customerKey,
          note,
          updated_by: adminUser.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'brand,customer_key' }
      )
      if (noteErr) throw new Error(noteErr.message)
    }

    if (Array.isArray(input.tagIds)) {
      const cleanTagIds = Array.from(
        new Set(
          input.tagIds
            .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            .map((v) => v.trim())
        )
      )

      const { error: delErr } = await admin
        .from('crm_customer_tags')
        .delete()
        .eq('brand', CRM_BRAND)
        .eq('customer_key', customerKey)
      if (delErr) throw new Error(delErr.message)

      if (cleanTagIds.length > 0) {
        const rows = cleanTagIds.map((tagId) => ({
          brand: CRM_BRAND,
          customer_key: customerKey,
          tag_id: tagId,
          assigned_by: adminUser.id,
        }))
        const { error: insErr } = await admin.from('crm_customer_tags').insert(rows)
        if (insErr) throw new Error(insErr.message)
      }
    }

    const updated = await getAdminCrmCustomerDetail(customerKey)
    return NextResponse.json({ ok: true, ...updated }, { status: 200, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof CrmServiceError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[PUT /api/admin/crm/customers/[key]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '고객 정보 저장 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
