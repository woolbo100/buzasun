import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import {
  selectActiveBannerForDisplay,
  type EventBannerRecord,
} from '@/lib/server/event-promotions-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
}

export async function GET() {
  try {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('event_banners')
      .select('id, name, pc_image_url, mobile_image_url, alt_text, link_url, is_active, start_at, end_at, created_at, updated_at')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(50)

    if (error) {
      // 마이그레이션 적용 전 테이블 미존재 시 고객 화면 장애 방지
      const msg = error.message || ''
      if (error.code === '42P01' || msg.includes('does not exist') || msg.includes('Could not find the table')) {
        return NextResponse.json({ ok: true, banner: null }, { status: 200, headers: NO_CACHE_HEADERS })
      }
      throw new Error(error.message)
    }

    const active = selectActiveBannerForDisplay((data || []) as EventBannerRecord[], Date.now())
    if (!active) {
      return NextResponse.json({ ok: true, banner: null }, { status: 200, headers: NO_CACHE_HEADERS })
    }

    return NextResponse.json(
      {
        ok: true,
        banner: {
          id: active.id,
          name: active.name,
          pc_image_url: active.pc_image_url,
          mobile_image_url: active.mobile_image_url,
          alt_text: active.alt_text,
          link_url: active.link_url,
        },
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[GET /api/shop/event-banner] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, banner: null, message: '이벤트 배너를 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
