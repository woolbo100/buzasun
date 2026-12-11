import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import {
  resolveNoticeDisplayStatus,
  sortNoticesForDisplay,
  validateNoticeInput,
  type NoticeRecord,
} from '@/lib/server/notices-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
}

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('notices')
      .select('id, title, content, image_url, is_pinned, is_published, publish_at, expire_at, created_by, created_at, updated_at')
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(500)

    if (error) {
      throw new Error(error.message)
    }

    const nowMs = Date.now()
    const sorted = sortNoticesForDisplay((data || []) as NoticeRecord[]).map((n) => ({
      ...n,
      displayStatus: resolveNoticeDisplayStatus(n, nowMs),
    }))

    return NextResponse.json(
      { ok: true, notices: sorted },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[GET /api/admin/notices] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '공지사항 목록 조회 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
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
      .insert({
        ...validated,
        created_by: adminUser.id,
      })
      .select('*')
      .single()

    if (error) {
      throw new Error(error.message)
    }

    return NextResponse.json(
      {
        ok: true,
        notice: {
          ...(data as NoticeRecord),
          displayStatus: resolveNoticeDisplayStatus(data as NoticeRecord),
        },
      },
      { status: 201, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[POST /api/admin/notices] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '공지사항 등록 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
