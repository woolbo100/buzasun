import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { filterIndexNowUrls, notifyIndexNow } from '@/lib/indexnow'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    await requireAdminUser(request)
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, message: err.message },
        { status: err.status },
      )
    }
    return NextResponse.json(
      { ok: false, message: '관리자 인증이 필요합니다.' },
      { status: 401 },
    )
  }

  try {
    const body = await request.json().catch(() => ({}))
    const rawUrls = Array.isArray(body?.urls)
      ? body.urls.map((u: unknown) => String(u || '').trim()).filter(Boolean)
      : []

    const { valid } = filterIndexNowUrls(rawUrls)

    revalidatePath('/sitemap.xml')
    for (const url of valid) {
      try {
        const pathname = new URL(url).pathname
        if (pathname) revalidatePath(pathname)
      } catch {
        // ignore invalid path
      }
    }

    const result = await notifyIndexNow(valid)
    return NextResponse.json({ ok: true, result })
  } catch (err) {
    console.error('[Admin IndexNow] Non-fatal error:', err)
    return NextResponse.json({
      ok: false,
      message: 'IndexNow 통지 중 오류가 발생했으나 기존 저장에는 영향이 없습니다.',
    })
  }
}
