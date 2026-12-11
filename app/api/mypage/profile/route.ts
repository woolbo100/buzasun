import { NextResponse } from 'next/server'
import { getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { NO_CACHE_HEADERS } from '@/lib/server/customer-download-repo'
import {
  deleteMemberShippingAddressForUser,
  getMemberProfileForUser,
  updateMemberProfileForUser,
  updateMemberShippingAddressForUser,
} from '@/lib/server/member-profile-service'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }

    const res = await getMemberProfileForUser(user.id)
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, code: res.code, message: res.message },
        { status: res.status, headers: NO_CACHE_HEADERS }
      )
    }

    return NextResponse.json({ ok: true, profile: res.profile }, { headers: NO_CACHE_HEADERS })
  } catch (err) {
    console.error('[GET /api/mypage/profile] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '회원 정보를 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 형식이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    // 기본 배송지 수정 요청과 일반 회원 정보 수정 요청을 명확히 구분
    const section = typeof body.section === 'string' ? body.section : 'profile'
    const res =
      section === 'shipping'
        ? await updateMemberShippingAddressForUser(
            user.id,
            (body.shippingAddress as Record<string, unknown>) || body
          )
        : await updateMemberProfileForUser(user.id, body)

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, code: res.code, message: res.message },
        { status: res.status, headers: NO_CACHE_HEADERS }
      )
    }

    return NextResponse.json({ ok: true, profile: res.profile }, { headers: NO_CACHE_HEADERS })
  } catch (err) {
    console.error('[PATCH /api/mypage/profile] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '회원 정보를 저장하지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }

    const { searchParams } = new URL(request.url)
    if (searchParams.get('section') !== 'shipping') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_SECTION', message: '기본 배송지 삭제만 지원합니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const res = await deleteMemberShippingAddressForUser(user.id)
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, code: res.code, message: res.message },
        { status: res.status, headers: NO_CACHE_HEADERS }
      )
    }

    return NextResponse.json({ ok: true, profile: res.profile }, { headers: NO_CACHE_HEADERS })
  } catch (err) {
    console.error('[DELETE /api/mypage/profile] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '기본 배송지를 삭제하지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
