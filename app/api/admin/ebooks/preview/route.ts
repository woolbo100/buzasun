import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminEbookBundleRepo,
  handleAdminEbookBundleError,
} from '@/lib/server/admin-ebook-bundle-repo'
import { getAdminEbookPreviewSignedUrl } from '@/lib/server/admin-ebook-bundle-service'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const { searchParams } = new URL(request.url)
    const productId = String(searchParams.get('productId') || '').trim()

    const repo = createSupabaseAdminEbookBundleRepo()
    const result = await getAdminEbookPreviewSignedUrl(repo, productId)
    return NextResponse.json(result)
  } catch (err) {
    return handleAdminEbookBundleError(err)
  }
}
