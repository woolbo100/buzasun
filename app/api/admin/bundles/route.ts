import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminEbookBundleRepo,
  handleAdminEbookBundleError,
} from '@/lib/server/admin-ebook-bundle-repo'
import { saveAdminBundleProduct } from '@/lib/server/admin-ebook-bundle-service'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json()

    const repo = createSupabaseAdminEbookBundleRepo()
    const result = await saveAdminBundleProduct(repo, {
      adminUserId: adminUser.id,
      bundleProductId: typeof body?.bundleProductId === 'string' ? body.bundleProductId : null,
      name: String(body?.name || ''),
      slug: String(body?.slug || ''),
      price: Number(body?.price),
      category: String(body?.category || 'SECRET METHOD'),
      shortDescription: String(body?.shortDescription || ''),
      description: String(body?.description || ''),
      mainImage: String(body?.mainImage || ''),
      paymentName: String(body?.paymentName || ''),
      isActive: Boolean(body?.isActive ?? true),
      ebookIds: Array.isArray(body?.ebookIds) ? body.ebookIds.map(String) : [],
    })

    return NextResponse.json(result)
  } catch (err) {
    return handleAdminEbookBundleError(err)
  }
}
