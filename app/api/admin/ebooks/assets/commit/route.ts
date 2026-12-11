import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseDeliveryAssetRepo,
  handleDeliveryAssetError,
} from '@/lib/server/delivery-assets-repo'
import { commitDeliveryAssetUpload } from '@/lib/server/delivery-assets-service'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json()
    const repo = createSupabaseDeliveryAssetRepo()

    const result = await commitDeliveryAssetUpload(repo, {
      adminUserId: adminUser.id,
      ownerType: 'ebook',
      productId: String(body?.productId || '').trim(),
      assetId: String(body?.assetId || '').trim(),
      displayName: String(body?.displayName || '').trim(),
      sortOrder: body?.sortOrder !== undefined ? Number(body.sortOrder) : 100,
      isActive: body?.isActive !== undefined ? Boolean(body.isActive) : true,
      storagePath: String(body?.storagePath || '').trim(),
      fileExt: String(body?.fileExt || '').trim(),
      mimeType: String(body?.mimeType || '').trim(),
      nextVersionNumber: Number(body?.nextVersionNumber),
      expectedVersionNo: Number(body?.expectedVersionNo ?? 0),
      uploadTicket: String(body?.uploadTicket || ''),
      note: typeof body?.note === 'string' ? body.note : null,
    })

    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    return handleDeliveryAssetError(err)
  }
}
