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

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('event_popups')
      .select(
        'id, name, pc_image_url, mobile_image_url, alt_text, link_url, target_pages, hide_today_enabled, is_active, start_at, end_at, created_by, created_at, updated_at'
      )
      .order('created_at', { ascending: false })
      .limit(200)

    if (error) {
      if (error.code === '23P01') {
        return NextResponse.json(
          { ok: false, code: 'SCHEDULE_OVERLAP', message: error.message },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }

    const nowMs = Date.now()
    const popups = ((data || []) as EventPopupRecord[]).map((p) => ({
      ...p,
      displayStatus: resolveEventDisplayStatus(p, nowMs),
    }))

    return NextResponse.json(
      { ok: true, popups },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[GET /api/admin/popups] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '이벤트 팝업 목록 조회 중 오류가 발생했습니다.' },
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
        >[]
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
      .insert({
        ...validated,
        created_by: adminUser.id,
      })
      .select('*')
      .single()

    if (error) {
      if (error.code === '23P01') {
        return NextResponse.json(
          { ok: false, code: 'SCHEDULE_OVERLAP', message: error.message },
          { status: 409, headers: NO_CACHE_HEADERS }
        )
      }
      throw new Error(error.message)
    }

    return NextResponse.json(
      {
        ok: true,
        popup: {
          ...(data as EventPopupRecord),
          displayStatus: resolveEventDisplayStatus(data as EventPopupRecord),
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
    console.error('[POST /api/admin/popups] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '이벤트 팝업 등록 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
