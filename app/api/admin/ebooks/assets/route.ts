import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseDeliveryAssetRepo,
  handleDeliveryAssetError,
} from '@/lib/server/delivery-assets-repo'
import { updateDeliveryAssetMeta } from '@/lib/server/delivery-assets-service'
import { isMultiFileEnabled } from '@/lib/server/feature-flags'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const { searchParams } = new URL(request.url)
    const productId = String(searchParams.get('productId') || '').trim()
    if (!productId) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_PRODUCT_ID', error: 'productId가 필요합니다.' },
        { status: 400 }
      )
    }

    if (!isMultiFileEnabled()) {
      return NextResponse.json({ ok: true, enabled: false, assets: [] })
    }
    const repo = createSupabaseDeliveryAssetRepo()
    const owner = await repo.resolveEbookOwnerByProductId(productId)
    if (!owner) {
      return NextResponse.json({ ok: true, enabled: true, assets: [] })
    }

    const assets = await repo.listAssetsByOwner('ebook', owner.ownerId)
    const versions = await repo.listAssetVersions(assets.map((a) => a.id))
    const versionsByAssetId = new Map<string, typeof versions>()
    for (const v of versions) {
      const list = versionsByAssetId.get(v.asset_id) || []
      list.push(v)
      versionsByAssetId.set(v.asset_id, list)
    }

    return NextResponse.json(
      {
        ok: true,
        enabled: true,
        assets: assets.map((a) => ({
          ...a,
          versions: versionsByAssetId.get(a.id) || [],
        })),
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, private',
          Pragma: 'no-cache',
        },
      }
    )
  } catch (err) {
    return handleDeliveryAssetError(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json()
    const repo = createSupabaseDeliveryAssetRepo()
    const updated = await updateDeliveryAssetMeta(repo, {
      adminUserId: adminUser.id,
      ownerType: 'ebook',
      productId: String(body?.productId || '').trim(),
      assetId: String(body?.assetId || '').trim(),
      displayName: body?.displayName !== undefined ? String(body.displayName) : undefined,
      sortOrder: body?.sortOrder !== undefined ? Number(body.sortOrder) : undefined,
      isActive: body?.isActive !== undefined ? Boolean(body.isActive) : undefined,
    })

    return NextResponse.json({ ok: true, asset: updated })
  } catch (err) {
    return handleDeliveryAssetError(err)
  }
}
