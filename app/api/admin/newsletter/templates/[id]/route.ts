import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { CRM_BRAND } from '@/lib/crm'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
}

export async function DELETE(request: Request, context: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    const id = (context.params.id || '').trim()
    const admin = createSupabaseAdminClient()
    const { error } = await admin
      .from('newsletter_templates')
      .delete()
      .eq('brand', CRM_BRAND)
      .eq('id', id)
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true }, { status: 200, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[DELETE /api/admin/newsletter/templates/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '템플릿 삭제 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
