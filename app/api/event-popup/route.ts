import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import {
  selectActivePopupForPage,
  type EventPopupRecord,
} from '@/lib/server/event-promotions-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const pageParam = (searchParams.get('page') || '').trim().toLowerCase()
    if (pageParam !== 'main' && pageParam !== 'shop') {
      return NextResponse.json({ ok: true, popup: null }, { status: 200, headers: NO_CACHE_HEADERS })
    }

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('event_popups')
      .select(
        'id, name, pc_image_url, mobile_image_url, alt_text, link_url, target_pages, hide_today_enabled, is_active, start_at, end_at, created_at, updated_at'
      )
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(50)

    if (error) {
      const msg = error.message || ''
      if (error.code === '42P01' || msg.includes('does not exist') || msg.includes('Could not find the table')) {
        return NextResponse.json({ ok: true, popup: null }, { status: 200, headers: NO_CACHE_HEADERS })
      }
      throw new Error(error.message)
    }

    const active = selectActivePopupForPage((data || []) as EventPopupRecord[], pageParam, Date.now())
    if (!active) {
      return NextResponse.json({ ok: true, popup: null }, { status: 200, headers: NO_CACHE_HEADERS })
    }

    return NextResponse.json(
      {
        ok: true,
        popup: {
          id: active.id,
          name: active.name,
          pc_image_url: active.pc_image_url,
          mobile_image_url: active.mobile_image_url,
          alt_text: active.alt_text,
          link_url: active.link_url,
          target_pages: active.target_pages,
          hide_today_enabled: active.hide_today_enabled,
        },
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[GET /api/event-popup] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, popup: null, message: '이벤트 팝업을 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
