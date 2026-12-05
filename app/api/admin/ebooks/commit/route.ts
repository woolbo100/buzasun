import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminEbookBundleRepo,
  handleAdminEbookBundleError,
} from '@/lib/server/admin-ebook-bundle-repo'
import { commitEbookPdfUpload } from '@/lib/server/admin-ebook-bundle-service'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json()

    const repo = createSupabaseAdminEbookBundleRepo()
    const result = await commitEbookPdfUpload(repo, {
      adminUserId: adminUser.id,
      productId: String(body?.productId || '').trim(),
      storagePath: String(body?.storagePath || '').trim(),
      nextVersionNumber: Number(body?.nextVersionNumber),
      expectedVersion: typeof body?.expectedVersion === 'string' ? body.expectedVersion : null,
      uploadTicket: String(body?.uploadTicket || ''),
      note: typeof body?.note === 'string' ? body.note : null,
    })

    return NextResponse.json(result)
  } catch (err) {
    return handleAdminEbookBundleError(err)
  }
}
