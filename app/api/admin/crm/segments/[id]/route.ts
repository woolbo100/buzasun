import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { CRM_BRAND } from '@/lib/crm'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    if (params.id.startsWith('sys_')) {
      return NextResponse.json(
        { ok: false, code: 'SYSTEM_SEGMENT_LOCKED', message: '기본 제공 세그먼트는 삭제할 수 없습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }
    const admin = createSupabaseAdminClient()
    const { error } = await admin
      .from('crm_segments')
      .delete()
      .eq('id', params.id)
      .eq('brand', CRM_BRAND)
      .eq('is_system', false)
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true }, { status: 200, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    console.error('[DELETE /api/admin/crm/segments/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '세그먼트 삭제 중 오류가 발생했습니다.' }, { status: 500, headers: NO_CACHE_HEADERS })
  }
}
