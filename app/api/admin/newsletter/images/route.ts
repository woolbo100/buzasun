import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
}

const BUCKET = 'product-images'
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_BYTES = 2 * 1024 * 1024 // 이메일용 이미지 최대 2MB (권장 800KB 이하)

/**
 * 실제 파일 바이너리 헤더(매직 바이트)를 검사하여 위조된 MIME, SVG, HTML, 스크립트 업로드를 원천 차단한다.
 */
function detectVerifiedImageMime(buf: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length < 12) return null
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png'
  }
  // WebP: RIFF .... WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp'
  }
  return null
}

/**
 * GET: 기존 업로드된 뉴스레터 아트워크 이미지 목록 조회 (재사용 라이브러리)
 */
export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const admin = createSupabaseAdminClient()
    const { data: files, error } = await admin.storage.from(BUCKET).list('newsletter', {
      limit: 60,
      sortBy: { column: 'created_at', order: 'desc' },
    })

    if (error) {
      return NextResponse.json({ ok: true, images: [] }, { status: 200, headers: NO_CACHE_HEADERS })
    }

    const images = (files || [])
      .filter((f) => f.name && !f.name.startsWith('.'))
      .map((f) => {
        const path = `newsletter/${f.name}`
        const { data: pub } = admin.storage.from(BUCKET).getPublicUrl(path)
        return {
          name: f.name,
          path,
          url: pub.publicUrl,
          createdAt: f.created_at || null,
        }
      })

    return NextResponse.json({ ok: true, images }, { status: 200, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[GET /api/admin/newsletter/images] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '이미지 목록 조회 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

/**
 * POST: 뉴스레터 아트워크 이미지 업로드 (기존 product-images/newsletter/ 재사용)
 */
export async function POST(request: Request) {
  try {
    await requireAdminUser(request)
    const formData = await request.formData()
    const file = formData.get('file')
    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { ok: false, code: 'NO_FILE', message: '업로드할 이미지 파일을 선택해 주세요.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    if (!ALLOWED_MIME.has(file.type)) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_MIME', message: 'JPG, PNG, WebP 이미지만 업로드할 수 있습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { ok: false, code: 'FILE_TOO_LARGE', message: '이메일용 이미지는 2MB 이하로 업로드해 주세요.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const arrayBuffer = await file.arrayBuffer()
    const bytes = new Uint8Array(arrayBuffer)
    const verifiedMime = detectVerifiedImageMime(bytes)
    if (!verifiedMime) {
      return NextResponse.json(
        {
          ok: false,
          code: 'INVALID_IMAGE_SIGNATURE',
          message: '실제 JPG, PNG, WebP 이미지 파일만 업로드할 수 있습니다. (SVG·HTML·위조 파일 차단)',
        },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const ext = verifiedMime === 'image/png' ? 'png' : verifiedMime === 'image/webp' ? 'webp' : 'jpg'
    const safeName = `artwork-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
    const path = `newsletter/${safeName}`

    const admin = createSupabaseAdminClient()
    const { error: uploadErr } = await admin.storage.from(BUCKET).upload(path, bytes, {
      contentType: verifiedMime,
      upsert: false,
      cacheControl: '31536000',
    })

    if (uploadErr) {
      throw new Error(uploadErr.message)
    }

    const { data: pub } = admin.storage.from(BUCKET).getPublicUrl(path)
    return NextResponse.json(
      {
        ok: true,
        image: {
          name: safeName,
          path,
          url: pub.publicUrl,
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
    console.error('[POST /api/admin/newsletter/images] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '이미지 업로드 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
