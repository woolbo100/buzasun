import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminReportRepo,
  getServerPaymentTestMode,
  handleAdminReportError,
} from '@/lib/server/admin-report-repo'
import { getAdminReportPreviewSignedUrl } from '@/lib/server/admin-report-service'
import {
  createSupabaseDeliveryAssetRepo,
  handleDeliveryAssetError,
} from '@/lib/server/delivery-assets-repo'
import { getAdminDeliveryAssetPreviewSignedUrl } from '@/lib/server/delivery-assets-service'

export const dynamic = 'force-dynamic'

export async function GET(
  request: Request,
  { params }: { params: { orderId: string } }
) {
  try {
    await requireAdminUser(request)
    const orderId = String(params?.orderId || '').trim()
    const { searchParams } = new URL(request.url)
    const storagePath = searchParams.get('storagePath')
    const assetId = String(searchParams.get('assetId') || '').trim()
    const versionId = String(searchParams.get('versionId') || '').trim() || null

    if (assetId) {
      try {
        const assetRepo = createSupabaseDeliveryAssetRepo()
        const result = await getAdminDeliveryAssetPreviewSignedUrl(assetRepo, {
          ownerType: 'report',
          orderId,
          assetId,
          versionId,
          serverIsTest: getServerPaymentTestMode(),
        })
        return NextResponse.json({ ok: true, ...result })
      } catch (assetErr) {
        return handleDeliveryAssetError(assetErr)
      }
    }

    const repo = createSupabaseAdminReportRepo()
    const result = await getAdminReportPreviewSignedUrl(repo, {
      orderId,
      storagePath,
      serverIsTest: getServerPaymentTestMode(),
    })

    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    return handleAdminReportError(err)
  }
}
