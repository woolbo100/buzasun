import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import {
  InquiryValidationError,
  toAdminInquiryView,
  validateAdminReplyInput,
  type InquiryRecord,
} from '@/lib/server/inquiries-service'
import { dispatchInquiryAnsweredEmail } from '@/lib/server/inquiry-emails'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    const id = String(params.id || '').trim()
    if (!id) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_ID', message: '문의 식별자가 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('inquiries')
      .select(
        'id, user_id, author_type, category, customer_name, customer_email, title, content, privacy_agreed, status, admin_reply_draft, admin_reply, answered_at, answer_email_sent_at, created_at, updated_at'
      )
      .eq('id', id)
      .maybeSingle()

    if (error) throw new Error(error.message)
    if (!data) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: '문의를 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    return NextResponse.json(
      { ok: true, inquiry: toAdminInquiryView(data as InquiryRecord) },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[GET /api/admin/inquiries/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '문의 상세 조회 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const id = String(params.id || '').trim()
    if (!id) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_ID', message: '문의 식별자가 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const body = await request.json().catch(() => null)
    let validated
    try {
      validated = validateAdminReplyInput(body)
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
    const { data: existing, error: fetchErr } = await admin
      .from('inquiries')
      .select(
        'id, user_id, author_type, category, customer_name, customer_email, title, content, privacy_agreed, status, admin_reply_draft, admin_reply, answered_at, answer_email_sent_at, created_at, updated_at'
      )
      .eq('id', id)
      .maybeSingle()

    if (fetchErr) throw new Error(fetchErr.message)
    if (!existing) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: '수정할 문의를 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    const prev = existing as InquiryRecord
    const nowIso = new Date().toISOString()

    // 작성 중(received / in_progress)은 admin_reply_draft에만 저장하여 고객에게 비공개 유지
    // 답변 완료(answered)일 때만 admin_reply에 공개 저장하고 answered_at 기록
    const updatePayload: Record<string, unknown> = {
      status: validated.status,
      updated_at: nowIso,
    }

    if (validated.status === 'answered') {
      updatePayload.admin_reply = validated.replyText
      updatePayload.admin_reply_draft = validated.replyText
      updatePayload.answered_at = prev.answered_at || nowIso
      updatePayload.answered_by = adminUser.id
    } else {
      updatePayload.admin_reply_draft = validated.replyText || null
    }

    const { data: updated, error: updateErr } = await admin
      .from('inquiries')
      .update(updatePayload)
      .eq('id', id)
      .select(
        'id, user_id, author_type, category, customer_name, customer_email, title, content, privacy_agreed, status, admin_reply_draft, admin_reply, answered_at, answer_email_sent_at, created_at, updated_at'
      )
      .single()

    if (updateErr) throw new Error(updateErr.message)
    const saved = updated as InquiryRecord

    // 최초 답변 완료 시에만 고객 이메일 발송 (답변 완료 후 단순 수정 시 반복 발송 방지)
    let emailDispatched = false
    if (validated.status === 'answered' && !prev.answer_email_sent_at) {
      const sent = await dispatchInquiryAnsweredEmail({
        inquiryId: saved.id,
        category: saved.category,
        customerEmail: saved.customer_email,
        answeredAt: saved.answered_at || nowIso,
      })
      emailDispatched = sent
      if (sent) {
        await admin
          .from('inquiries')
          .update({ answer_email_sent_at: nowIso })
          .eq('id', id)
        saved.answer_email_sent_at = nowIso
      }
    }

    return NextResponse.json(
      {
        ok: true,
        emailDispatched,
        inquiry: toAdminInquiryView(saved),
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
    console.error('[PATCH /api/admin/inquiries/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '문의 답변 저장 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
