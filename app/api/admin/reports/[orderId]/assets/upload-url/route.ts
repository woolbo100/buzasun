import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import { getServerPaymentTestMode } from '@/lib/server/admin-report-repo'
import {
  createSupabaseDeliveryAssetRepo,
  handleDeliveryAssetError,
} from '@/lib/server/delivery-assets-repo'
import { createDeliveryAssetSignedUpload } from '@/lib/server/delivery-assets-service'

export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  { params }: { params: { orderId: string } }
) {
  try {
    const adminUser = await requireAdminUser(request)
    const orderId = String(params?.orderId || '').trim()
    const body = await request.json()
    const repo = createSupabaseDeliveryAssetRepo()

    const result = await createDeliveryAssetSignedUpload(repo, {
      adminUserId: adminUser.id,
      ownerType: 'report',
      orderId,
      assetId: typeof body?.assetId === 'string' && body.assetId.trim() ? body.assetId.trim() : null,
      displayName: String(body?.displayName || '').trim(),
      fileName: String(body?.fileName || '').trim(),
      mimeType: String(body?.mimeType || '').trim(),
      fileSizeBytes: Number(body?.fileSizeBytes),
      expectedVersionNo: Number(body?.expectedVersionNo ?? 0),
      serverIsTest: getServerPaymentTestMode(),
    })

    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    return handleDeliveryAssetError(err)
  }
}
