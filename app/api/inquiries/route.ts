import { NextResponse } from 'next/server'
import { createSupabaseAdminClient, getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { checkSharedInquiryRateLimit } from '@/lib/server/inquiry-rate-limit'
import {
  InquiryValidationError,
  toCustomerInquiryView,
  validateCreateInquiryInput,
  type InquiryRecord,
} from '@/lib/server/inquiries-service'
import { dispatchNewInquiryEmails } from '@/lib/server/inquiry-emails'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

function getClientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for') || ''
  return fwd.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'unknown'
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request)
    const rl = await checkSharedInquiryRateLimit('inq_create_ip', ip, 6, 60)
    if (!rl.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: 'RATE_LIMITED',
          message: `잠시 후 다시 시도해 주세요. (${rl.retryAfterSec}초 후 가능)`,
        },
        { status: 429, headers: NO_CACHE_HEADERS }
      )
    }

    const body = await request.json().catch(() => null)
    const sessionUser = await getAuthenticatedServerUser(request).catch(() => null)

    const rawReqId =
      body && typeof body === 'object' && typeof (body as Record<string, unknown>).client_request_id === 'string'
        ? String((body as Record<string, unknown>).client_request_id).trim()
        : ''
    const clientRequestId =
      rawReqId.length >= 8 && rawReqId.length <= 100 && /^[a-zA-Z0-9_-]+$/.test(rawReqId)
        ? rawReqId
        : null

    let validated
    try {
      validated = validateCreateInquiryInput(body, sessionUser?.id || null)
    } catch (e) {
      if (e instanceof InquiryValidationError) {
        return NextResponse.json(
          { ok: false, code: e.code, message: e.message },
          { status: e.status, headers: NO_CACHE_HEADERS }
        )
      }
      throw e
    }

    const admin = createSupabaseAdminClient()

    // 서버 측 멱등성 검사: 동일 client_request_id로 이미 등록된 문의가 있으면 중복 생성·중복 이메일 발송 차단
    if (clientRequestId) {
      const { data: existingDup } = await admin
        .from('inquiries')
        .select(
          'id, user_id, author_type, category, customer_name, customer_email, title, content, privacy_agreed, status, admin_reply_draft, admin_reply, answered_at, answer_email_sent_at, created_at, updated_at'
        )
        .eq('client_request_id', clientRequestId)
        .maybeSingle()

      if (existingDup) {
        return NextResponse.json(
          {
            ok: true,
            deduplicated: true,
            inquiry: toCustomerInquiryView(existingDup as InquiryRecord),
          },
          { status: 200, headers: NO_CACHE_HEADERS }
        )
      }
    }

    const { data, error } = await admin
      .from('inquiries')
      .insert({
        client_request_id: clientRequestId,
        user_id: validated.user_id,
        author_type: validated.author_type,
        category: validated.category,
        customer_name: validated.customer_name,
        customer_email: validated.customer_email,
        title: validated.title,
        content: validated.content,
        password_hash: validated.password_hash,
        privacy_agreed: validated.privacy_agreed,
        status: 'received',
      })
      .select(
        'id, user_id, author_type, category, customer_name, customer_email, title, content, privacy_agreed, status, admin_reply_draft, admin_reply, answered_at, answer_email_sent_at, created_at, updated_at'
      )
      .single()

    if (error) {
      // 동시 중복 요청으로 unique 위반(23505) 발생 시 기존 등록 건 안전 반환
      if (error.code === '23505' && clientRequestId) {
        const { data: existingAfterRace } = await admin
          .from('inquiries')
          .select(
            'id, user_id, author_type, category, customer_name, customer_email, title, content, privacy_agreed, status, admin_reply_draft, admin_reply, answered_at, answer_email_sent_at, created_at, updated_at'
          )
          .eq('client_request_id', clientRequestId)
          .maybeSingle()
        if (existingAfterRace) {
          return NextResponse.json(
            {
              ok: true,
              deduplicated: true,
              inquiry: toCustomerInquiryView(existingAfterRace as InquiryRecord),
            },
            { status: 200, headers: NO_CACHE_HEADERS }
          )
        }
      }
      const msg = error.message || ''
      if (error.code === '42P01' || msg.includes('does not exist') || msg.includes('Could not find the table')) {
        return NextResponse.json(
          {
            ok: false,
            code: 'SERVICE_PREPARING',
            message: '1:1 문의 기능을 준비 중입니다. 잠시 후 다시 시도하거나 카카오톡 채널로 문의해 주세요.',
          },
          { status: 503, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }

    const saved = data as InquiryRecord

    // 문의 저장 성공 후 이메일 자동 발송 (실패해도 문의 데이터 보존)
    await dispatchNewInquiryEmails({
      inquiryId: saved.id,
      category: saved.category,
      customerEmail: saved.customer_email,
      createdAt: saved.created_at,
    })

    return NextResponse.json(
      {
        ok: true,
        inquiry: toCustomerInquiryView(saved),
      },
      { status: 201, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[POST /api/inquiries] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '문의 접수 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
