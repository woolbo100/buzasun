import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import {
  resolveNoticeDisplayStatus,
  validateNoticeInput,
  type NoticeRecord,
} from '@/lib/server/notices-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    const id = (params.id || '').trim()
    if (!id) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_ID', message: '공지사항 식별자가 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const body = await request.json().catch(() => null)
    let validated
    try {
      validated = validateNoticeInput(body)
    } catch (e) {
      return NextResponse.json(
        { ok: false, code: 'VALIDATION_ERROR', message: e instanceof Error ? e.message : '입력값이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('notices')
      .update({
        ...validated,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .maybeSingle()

    if (error) {
      throw new Error(error.message)
    }
    if (!data) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: '수정할 공지사항을 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    return NextResponse.json(
      {
        ok: true,
        notice: {
          ...(data as NoticeRecord),
          displayStatus: resolveNoticeDisplayStatus(data as NoticeRecord),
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
    console.error('[PATCH /api/admin/notices/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '공지사항 수정 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    const id = (params.id || '').trim()
    if (!id) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_ID', message: '공지사항 식별자가 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('notices')
      .delete()
      .eq('id', id)
      .select('id')
      .maybeSingle()

    if (error) {
      throw new Error(error.message)
    }
    if (!data) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: '삭제할 공지사항을 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    return NextResponse.json(
      { ok: true, deletedId: id },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[DELETE /api/admin/notices/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '공지사항 삭제 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
