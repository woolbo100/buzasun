import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { maskReviewerName } from '@/lib/review-privacy'
import {
  ReviewValidationError,
  validateAdminReviewInput,
  type ReviewRecord,
} from '@/lib/server/reviews-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  const msg = err.message || ''
  return err.code === '42703' || msg.includes('does not exist')
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    const id = String(params.id || '').trim()
    if (!id) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_ID', message: '후기 식별자가 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const body = await request.json().catch(() => null)
    let validated
    try {
      validated = validateAdminReviewInput(body)
    } catch (e) {
      if (e instanceof ReviewValidationError) {
        return NextResponse.json(
          { ok: false, code: e.code, message: e.message },
          { status: e.status, headers: NO_CACHE_HEADERS }
        )
      }
      throw e
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('reviews')
      .update({
        ...validated,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .maybeSingle()

    if (error) {
      if (isMissingColumnError(error)) {
        return NextResponse.json(
          {
            ok: false,
            code: 'MIGRATION_REQUIRED',
            message: '후기 개인정보 보호 DB 마이그레이션(025번)이 아직 적용되지 않았습니다.',
          },
          { status: 503, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }
    if (!data) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: '수정할 후기를 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    const record = data as ReviewRecord
    return NextResponse.json(
      {
        ok: true,
        review: {
          ...record,
          masked_name: maskReviewerName(record.customer_name, Boolean(record.is_anonymous)),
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
    console.error('[PATCH /api/admin/reviews/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '후기 수정 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    const id = String(params.id || '').trim()
    if (!id) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_ID', message: '후기 식별자가 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('reviews')
      .delete()
      .eq('id', id)
      .select('id')
      .maybeSingle()

    if (error) throw new Error(error.message)
    if (!data) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: '삭제할 후기를 찾을 수 없습니다.' },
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
    console.error('[DELETE /api/admin/reviews/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '후기 삭제 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
