import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import {
  isNoticeVisibleNow,
  paginateNotices,
  type NoticeRecord,
} from '@/lib/server/notices-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const page = Number(searchParams.get('page') || '1')
    const pageSize = Number(searchParams.get('pageSize') || '10')

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('notices')
      .select('id, title, content, image_url, is_pinned, is_published, publish_at, expire_at, created_at, updated_at')
      .eq('is_published', true)
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(500)

    if (error) {
      throw new Error(error.message)
    }

    const nowMs = Date.now()
    const visible = ((data || []) as NoticeRecord[]).filter((n) => isNoticeVisibleNow(n, nowMs))
    const paginated = paginateNotices(visible, page, pageSize)

    return NextResponse.json(
      {
        ok: true,
        notices: paginated.items,
        pagination: {
          page: paginated.page,
          pageSize: paginated.pageSize,
          totalCount: paginated.totalCount,
          totalPages: paginated.totalPages,
        },
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[GET /api/notices] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'NOTICES_LOAD_ERROR', message: '공지사항을 불러오는 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
