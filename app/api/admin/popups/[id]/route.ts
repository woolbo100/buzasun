import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import {
  findOverlappingActivePopup,
  resolveEventDisplayStatus,
  validateEventPopupInput,
  type EventPopupRecord,
} from '@/lib/server/event-promotions-service'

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
        { ok: false, code: 'INVALID_ID', message: '팝업 식별자가 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const body = await request.json().catch(() => null)
    let validated
    try {
      validated = validateEventPopupInput(body)
    } catch (e) {
      return NextResponse.json(
        {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: e instanceof Error ? e.message : '입력값이 올바르지 않습니다.',
        },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()

    if (validated.is_active) {
      const { data: existing, error: fetchErr } = await admin
        .from('event_popups')
        .select('id, name, is_active, target_pages, start_at, end_at')
        .eq('is_active', true)
        .limit(200)

      if (fetchErr) {
        throw new Error(fetchErr.message)
      }

      const conflict = findOverlappingActivePopup(
        validated,
        (existing || []) as Pick<
          EventPopupRecord,
          'id' | 'name' | 'is_active' | 'target_pages' | 'start_at' | 'end_at'
        >[],
        id
      )
      if (conflict) {
        return NextResponse.json(
          {
            ok: false,
            code: 'SCHEDULE_OVERLAP',
            message: `동일 노출 대상에서 활성 게시 기간이 기존 팝업("${conflict.name}")와 겹칩니다. 기간이나 노출 대상을 조정하거나 기존 팝업을 비활성화해 주세요.`,
          },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }
    }

    const { data, error } = await admin
      .from('event_popups')
      .update({
        ...validated,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .maybeSingle()

    if (error) {
      if (error.code === '23P01') {
        return NextResponse.json(
          { ok: false, code: 'SCHEDULE_OVERLAP', message: error.message },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }
    if (!data) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: '수정할 이벤트 팝업을 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    return NextResponse.json(
      {
        ok: true,
        popup: {
          ...(data as EventPopupRecord),
          displayStatus: resolveEventDisplayStatus(data as EventPopupRecord),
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
    console.error('[PATCH /api/admin/popups/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '이벤트 팝업 수정 중 오류가 발생했습니다.' },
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
        { ok: false, code: 'INVALID_ID', message: '팝업 식별자가 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('event_popups')
      .delete()
      .eq('id', id)
      .select('id')
      .maybeSingle()

    if (error) {
      if (error.code === '23P01') {
        return NextResponse.json(
          { ok: false, code: 'SCHEDULE_OVERLAP', message: error.message },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }
    if (!data) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: '삭제할 이벤트 팝업을 찾을 수 없습니다.' },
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
    console.error('[DELETE /api/admin/popups/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '이벤트 팝업 삭제 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
