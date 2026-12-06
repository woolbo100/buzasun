import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminEbookBundleRepo,
  handleAdminEbookBundleError,
} from '@/lib/server/admin-ebook-bundle-repo'
import { commitEbookPdfUpload } from '@/lib/server/admin-ebook-bundle-service'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json()

    const productId = String(body?.productId || '').trim()
    const storagePath = String(body?.storagePath || '').trim()

    const repo = createSupabaseAdminEbookBundleRepo()
    const result = await commitEbookPdfUpload(repo, {
      adminUserId: adminUser.id,
      productId,
      storagePath,
      nextVersionNumber: Number(body?.nextVersionNumber),
      expectedVersion: typeof body?.expectedVersion === 'string' ? body.expectedVersion : null,
      uploadTicket: String(body?.uploadTicket || ''),
      note: typeof body?.note === 'string' ? body.note : null,
    })

    // 실제 DB(ebooks 테이블)에 저장된 최신 경로와 버전이 일치하는지 최종 확인
    const admin = createSupabaseAdminClient()
    const { data: savedEbook, error: verifyErr } = await admin
      .from('ebooks')
      .select('id, product_id, version, storage_path, file_size_bytes, uploaded_at')
      .eq('product_id', productId)
      .maybeSingle()

    if (verifyErr || !savedEbook || savedEbook.storage_path !== storagePath) {
      return NextResponse.json(
        {
          error: 'PDF 업로드는 완료되었으나 DB 반영 확인에 실패했습니다. 새로고침 후 다시 확인해 주세요.',
          code: 'EBOOK_DB_VERIFY_FAILED',
        },
        { status: 500 }
      )
    }

    return NextResponse.json({
      ...result,
      verified: true,
      ebook: savedEbook,
    })
  } catch (err) {
    return handleAdminEbookBundleError(err)
  }
}
