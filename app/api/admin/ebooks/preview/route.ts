import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminEbookBundleRepo,
  handleAdminEbookBundleError,
} from '@/lib/server/admin-ebook-bundle-repo'
import { getAdminEbookPreviewSignedUrl } from '@/lib/server/admin-ebook-bundle-service'
import {
  createSupabaseDeliveryAssetRepo,
  handleDeliveryAssetError,
} from '@/lib/server/delivery-assets-repo'
import { getAdminDeliveryAssetPreviewSignedUrl } from '@/lib/server/delivery-assets-service'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const { searchParams } = new URL(request.url)
    const productId = String(searchParams.get('productId') || '').trim()
    const assetId = String(searchParams.get('assetId') || '').trim()
    const versionId = String(searchParams.get('versionId') || '').trim() || null

    if (assetId) {
      try {
        const assetRepo = createSupabaseDeliveryAssetRepo()
        const result = await getAdminDeliveryAssetPreviewSignedUrl(assetRepo, {
          ownerType: 'ebook',
          productId,
          assetId,
          versionId,
        })
        return NextResponse.json({ ok: true, ...result })
      } catch (assetErr) {
        return handleDeliveryAssetError(assetErr)
      }
    }

    const repo = createSupabaseAdminEbookBundleRepo()
    const result = await getAdminEbookPreviewSignedUrl(repo, productId)
    return NextResponse.json(result)
  } catch (err) {
    return handleAdminEbookBundleError(err)
  }
}
