import { NextResponse } from 'next/server'
import { createSupabaseAdminClient, getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { toCustomerInquiryView, type InquiryRecord } from '@/lib/server/inquiries-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('inquiries')
      .select(
        'id, user_id, author_type, category, customer_name, customer_email, title, content, privacy_agreed, status, admin_reply_draft, admin_reply, answered_at, answer_email_sent_at, created_at, updated_at'
      )
      .eq('author_type', 'member')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(100)

    if (error) {
      const msg = error.message || ''
      if (error.code === '42P01' || msg.includes('does not exist') || msg.includes('Could not find the table')) {
        return NextResponse.json({ ok: true, inquiries: [] }, { status: 200, headers: NO_CACHE_HEADERS })
      }
      throw new Error(error.message)
    }

    const inquiries = ((data || []) as InquiryRecord[]).map(toCustomerInquiryView)
    return NextResponse.json(
      { ok: true, inquiries },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[GET /api/inquiries/my] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '내 문의를 불러오는 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
