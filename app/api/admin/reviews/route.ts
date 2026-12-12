import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { maskReviewerName } from '@/lib/review-privacy'
import {
  ReviewValidationError,
  sortReviewsForDisplay,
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

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const admin = createSupabaseAdminClient()

    let migrationPending = false
    let res = await admin
      .from('reviews')
      .select(
        'id, customer_name, product_id, product_name, rating, content, is_public, show_on_main, is_anonymous, consent_confirmed, review_type, sort_order, created_at, updated_at'
      )
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false })
      .limit(500)

    if (isMissingColumnError(res.error)) {
      migrationPending = true
      const fallback = await admin
        .from('reviews')
        .select('id, customer_name, product_id, product_name, rating, content, is_public, show_on_main, created_at')
        .order('created_at', { ascending: false })
        .limit(500)
      res = {
        ...fallback,
        data: (fallback.data || []).map((r: any) => ({
          ...r,
          is_anonymous: false,
          consent_confirmed: false,
          review_type: 'verified_purchase',
          sort_order: 100,
          updated_at: r.created_at,
        })),
      } as typeof res
    }

    if (res.error) throw new Error(res.error.message)

    const { data: products } = await admin
      .from('products')
      .select('id, name, slug')
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true })

    const sorted = sortReviewsForDisplay((res.data || []) as ReviewRecord[]).map((r) => ({
      ...r,
      masked_name: maskReviewerName(r.customer_name, Boolean(r.is_anonymous)),
    }))

    return NextResponse.json(
      {
        ok: true,
        migrationPending,
        reviews: sorted,
        products: (products || []).map((p: any) => ({
          id: p.id,
          name: (p.name || '').trim(),
          slug: (p.slug || '').trim(),
        })),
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
    console.error('[GET /api/admin/reviews] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '후기 목록을 불러오는 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function POST(request: Request) {
  try {
    await requireAdminUser(request)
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
      .insert({
        ...validated,
        updated_at: new Date().toISOString(),
      })
      .select('*')
      .single()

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

    const record = data as ReviewRecord
    return NextResponse.json(
      {
        ok: true,
        review: {
          ...record,
          masked_name: maskReviewerName(record.customer_name, Boolean(record.is_anonymous)),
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
    console.error('[POST /api/admin/reviews] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '후기 등록 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
