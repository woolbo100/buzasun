import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { toAdminInquiryView, type InquiryRecord } from '@/lib/server/inquiries-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const { searchParams } = new URL(request.url)
    const statusFilter = (searchParams.get('status') || 'all').trim()
    const categoryFilter = (searchParams.get('category') || 'all').trim()
    const authorFilter = (searchParams.get('authorType') || 'all').trim()
    const q = (searchParams.get('q') || '').trim().toLowerCase()
    const page = Math.max(1, Math.trunc(Number(searchParams.get('page') || '1') || 1))
    const pageSize = Math.min(50, Math.max(1, Math.trunc(Number(searchParams.get('pageSize') || '20') || 20)))

    const admin = createSupabaseAdminClient()
    // password_hash는 관리자 조회에서도 SELECT하지 않음
    const { data, error } = await admin
      .from('inquiries')
      .select(
        'id, user_id, author_type, category, customer_name, customer_email, title, content, privacy_agreed, status, admin_reply_draft, admin_reply, answered_at, answer_email_sent_at, created_at, updated_at'
      )
      .order('created_at', { ascending: false })
      .limit(1000)

    if (error) {
      const msg = error.message || ''
      if (error.code === '42P01' || msg.includes('does not exist') || msg.includes('Could not find the table')) {
        return NextResponse.json(
          {
            ok: true,
            migrationPending: true,
            inquiries: [],
            summary: { total: 0, unanswered: 0, received: 0, inProgress: 0, answered: 0 },
            pagination: { page: 1, pageSize, totalCount: 0, totalPages: 1 },
          },
          { status: 200, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }

    const all = ((data || []) as InquiryRecord[]).map(toAdminInquiryView)
    const summary = {
      total: all.length,
      unanswered: all.filter((i) => i.status === 'received' || i.status === 'in_progress').length,
      received: all.filter((i) => i.status === 'received').length,
      inProgress: all.filter((i) => i.status === 'in_progress').length,
      answered: all.filter((i) => i.status === 'answered').length,
    }

    const filtered = all.filter((item) => {
      if (statusFilter === 'unanswered') {
        if (item.status !== 'received' && item.status !== 'in_progress') return false
      } else if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false
      }
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false
      if (authorFilter !== 'all' && item.authorType !== authorFilter) return false
      if (q) {
        const hay = `${item.customerName} ${item.customerEmail} ${item.title}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    const totalCount = filtered.length
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
    const safePage = Math.min(page, totalPages)
    const startIdx = (safePage - 1) * pageSize
    const pageItems = filtered.slice(startIdx, startIdx + pageSize)

    return NextResponse.json(
      {
        ok: true,
        migrationPending: false,
        inquiries: pageItems,
        summary,
        pagination: {
          page: safePage,
          pageSize,
          totalCount,
          totalPages,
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
    console.error('[GET /api/admin/inquiries] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '1:1 문의 목록을 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
