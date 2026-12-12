import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { CRM_BRAND, CRM_TAG_COLORS } from '@/lib/crm'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

const VALID_COLORS = new Set<string>(CRM_TAG_COLORS.map((c) => c.id))

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const color = typeof body?.color === 'string' && VALID_COLORS.has(body.color) ? body.color : undefined
    const description =
      typeof body?.description === 'string' ? body.description.trim().slice(0, 200) || null : undefined

    if (!name || name.length > 40) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_TAG_NAME', message: '태그 이름은 1~40자 이내로 입력해 주세요.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const updatePayload: Record<string, unknown> = {
      name,
      updated_at: new Date().toISOString(),
    }
    if (color) updatePayload.color = color
    if (description !== undefined) updatePayload.description = description

    const { data, error } = await admin
      .from('crm_tags')
      .update(updatePayload)
      .eq('id', params.id)
      .eq('brand', CRM_BRAND)
      .select('id, name, color, description, created_at')
      .single()

    if (error) {
      if (error.code === '23505') {
        return NextResponse.json(
          { ok: false, code: 'DUPLICATE_TAG', message: '이미 동일한 이름의 태그가 존재합니다.' },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }

    return NextResponse.json({ ok: true, tag: data }, { status: 200, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    console.error('[PATCH /api/admin/crm/tags/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '태그 수정 중 오류가 발생했습니다.' }, { status: 500, headers: NO_CACHE_HEADERS })
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    const admin = createSupabaseAdminClient()
    const { error } = await admin.from('crm_tags').delete().eq('id', params.id).eq('brand', CRM_BRAND)
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true }, { status: 200, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    console.error('[DELETE /api/admin/crm/tags/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '태그 삭제 중 오류가 발생했습니다.' }, { status: 500, headers: NO_CACHE_HEADERS })
  }
}
