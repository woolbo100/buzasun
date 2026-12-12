import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import {
  isReviewVisibleOnMain,
  sortReviewsForDisplay,
  toPublicMainReview,
  type ReviewRecord,
} from '@/lib/server/reviews-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
}

export async function GET() {
  try {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('reviews')
      .select(
        'id, customer_name, product_id, product_name, rating, content, is_public, show_on_main, is_anonymous, consent_confirmed, review_type, sort_order, created_at'
      )
      .eq('is_public', true)
      .eq('show_on_main', true)
      .eq('consent_confirmed', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false })
      .limit(24)

    if (error) {
      const msg = error.message || ''
      if (error.code === '42703' || error.code === '42P01' || msg.includes('does not exist')) {
        // 025번 마이그레이션 적용 전에는 동의 확인 컬럼이 없으므로 개인정보 보호를 위해 안전하게 빈 목록 반환
        return NextResponse.json({ ok: true, reviews: [] }, { status: 200, headers: NO_CACHE_HEADERS })
      }
      throw new Error(error.message)
    }

    const visible = sortReviewsForDisplay(
      ((data || []) as ReviewRecord[]).filter(isReviewVisibleOnMain)
    ).map(toPublicMainReview)

    return NextResponse.json(
      { ok: true, reviews: visible },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[GET /api/reviews/main] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, reviews: [] },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
