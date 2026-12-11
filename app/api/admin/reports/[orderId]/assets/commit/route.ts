import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import { getServerPaymentTestMode } from '@/lib/server/admin-report-repo'
import {
  createSupabaseDeliveryAssetRepo,
  handleDeliveryAssetError,
} from '@/lib/server/delivery-assets-repo'
import { commitDeliveryAssetUpload } from '@/lib/server/delivery-assets-service'
import { findActiveClaimForOrder } from '@/lib/server/order-claim-service'

export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  { params }: { params: { orderId: string } }
) {
  try {
    const adminUser = await requireAdminUser(request)
    const orderId = String(params?.orderId || '').trim()
    const activeClaim = await findActiveClaimForOrder(orderId)
    if (activeClaim) {
      return NextResponse.json(
        {
          ok: false,
          code: 'REPORT_ASSET_BLOCKED_BY_ACTIVE_CLAIM',
          message: '진행 중인 환불 신청이 있어 신규 리포트 파일 전달을 차단했습니다.',
        },
        { status: 409 }
      )
    }
    const body = await request.json()
    const repo = createSupabaseDeliveryAssetRepo()

    const result = await commitDeliveryAssetUpload(repo, {
      adminUserId: adminUser.id,
      ownerType: 'report',
      orderId,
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
      serverIsTest: getServerPaymentTestMode(),
    })

    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    return handleDeliveryAssetError(err)
  }
}
