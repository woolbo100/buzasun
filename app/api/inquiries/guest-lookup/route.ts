import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { checkSharedInquiryRateLimit } from '@/lib/server/inquiry-rate-limit'
import {
  filterMatchingGuestInquiries,
  InquiryValidationError,
  validateGuestLookupInput,
  type InquiryRecord,
} from '@/lib/server/inquiries-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

const GENERIC_AUTH_ERROR = {
  ok: false,
  code: 'INVALID_CREDENTIALS',
  message: '이메일 또는 문의 비밀번호를 다시 확인해 주세요.',
}

function getClientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for') || ''
  return fwd.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown'
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request)
    const ipRl = await checkSharedInquiryRateLimit('inq_guest_ip', ip, 10, 60)
    if (!ipRl.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: 'RATE_LIMITED',
          message: `요청이 너무 많습니다. ${ipRl.retryAfterSec}초 후 다시 시도해 주세요.`,
        },
        { status: 429, headers: NO_CACHE_HEADERS }
      )
    }

    const body = await request.json().catch(() => null)
    let creds
    try {
      creds = validateGuestLookupInput(body)
    } catch (e) {
      if (e instanceof InquiryValidationError) {
        return NextResponse.json(GENERIC_AUTH_ERROR, { status: 401, headers: NO_CACHE_HEADERS })
      }
      throw e
    }

    const emailRl = await checkSharedInquiryRateLimit('inq_guest_email', creds.email, 8, 60)
    if (!emailRl.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: 'RATE_LIMITED',
          message: `조회 시도가 너무 많습니다. ${emailRl.retryAfterSec}초 후 다시 시도해 주세요.`,
        },
        { status: 429, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    // 회원 문의(author_type='member')는 비회원 조회에서 원천 제외
    const { data, error } = await admin
      .from('inquiries')
      .select(
        'id, user_id, author_type, category, customer_name, customer_email, title, content, password_hash, privacy_agreed, status, admin_reply_draft, admin_reply, answered_at, answer_email_sent_at, created_at, updated_at'
      )
      .eq('author_type', 'guest')
      .ilike('customer_email', creds.email)
      .order('created_at', { ascending: false })
      .limit(50)

    if (error) {
      const msg = error.message || ''
      if (error.code === '42P01' || msg.includes('does not exist') || msg.includes('Could not find the table')) {
        return NextResponse.json(GENERIC_AUTH_ERROR, { status: 401, headers: NO_CACHE_HEADERS })
      }
      throw new Error(error.message)
    }

    const matched = filterMatchingGuestInquiries(
      (data || []) as InquiryRecord[],
      creds.email,
      creds.password
    )

    if (matched.length === 0) {
      // 이메일 존재 여부와 비밀번호 불일치를 구분하지 않고 동일한 오류 반환
      return NextResponse.json(GENERIC_AUTH_ERROR, { status: 401, headers: NO_CACHE_HEADERS })
    }

    return NextResponse.json(
      { ok: true, inquiries: matched },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[POST /api/inquiries/guest-lookup] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '문의 조회 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
