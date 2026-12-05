import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminEbookBundleRepo,
  handleAdminEbookBundleError,
} from '@/lib/server/admin-ebook-bundle-repo'
import { createEbookSignedUpload } from '@/lib/server/admin-ebook-bundle-service'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json()

    const repo = createSupabaseAdminEbookBundleRepo()
    const result = await createEbookSignedUpload(repo, {
      adminUserId: adminUser.id,
      productId: String(body?.productId || '').trim(),
      fileName: String(body?.fileName || '').trim(),
      mimeType: String(body?.mimeType || '').trim(),
      fileSizeBytes: Number(body?.fileSizeBytes),
      expectedVersion: typeof body?.expectedVersion === 'string' ? body.expectedVersion : null,
    })

    return NextResponse.json(result)
  } catch (err) {
    return handleAdminEbookBundleError(err)
  }
}
