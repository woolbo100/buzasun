import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminReportRepo,
  getServerPaymentTestMode,
  handleAdminReportError,
} from '@/lib/server/admin-report-repo'
import {
  createReportSignedUpload,
  REPORT_PRIVATE_BUCKET,
} from '@/lib/server/admin-report-service'
import {
  EBOOK_UPLOAD_TICKET_TTL_MS,
  signUploadTicket,
  validatePdfUploadMetadata,
} from '@/lib/server/admin-ebook-bundle-service'
import {
  buildReportStoragePath,
  findActiveClaimBlockingReport,
  findReportFulfillmentForOrder,
} from '@/lib/server/report-fulfillment-service'

export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  { params }: { params: { orderId: string } }
) {
  try {
    const adminUser = await requireAdminUser(request)
    const orderId = String(params?.orderId || '').trim()
    const body = await request.json()
    const fulfillmentId =
      typeof body?.fulfillmentId === 'string' && body.fulfillmentId.trim() ? body.fulfillmentId.trim() : null

    const repo = createSupabaseAdminReportRepo()

    if (fulfillmentId) {
      const { fulfillment, totalCount } = await findReportFulfillmentForOrder(orderId, fulfillmentId)
      if (!fulfillment) {
        return NextResponse.json(
          { ok: false, code: 'FULFILLMENT_NOT_FOUND', message: '해당 주문의 리포트 제작 항목을 찾을 수 없습니다.' },
          { status: 404 }
        )
      }
      const blockingClaim = await findActiveClaimBlockingReport(orderId, fulfillment.order_item_id)
      if (blockingClaim) {
        return NextResponse.json(
          { ok: false, code: 'ACTIVE_CLAIM_EXISTS', message: '환불 신청이 진행 중인 리포트는 새 PDF를 업로드할 수 없습니다.' },
          { status: 409 }
        )
      }

      const fileName = String(body?.fileName || '').trim()
      const mimeType = String(body?.mimeType || '').trim()
      const fileSizeBytes = Number(body?.fileSizeBytes)
      validatePdfUploadMetadata({ fileName, mimeType, fileSizeBytes })

      const expectedVersionNo = Number(body?.expectedVersionNo ?? fulfillment.file_version ?? 0)
      if (expectedVersionNo !== (fulfillment.file_version || 0)) {
        return NextResponse.json(
          { ok: false, code: 'VERSION_CONFLICT', message: '리포트 버전이 변경되었습니다. 새로고침 후 다시 시도해 주세요.' },
          { status: 409 }
        )
      }

      const nextVersionNumber = (fulfillment.file_version || 0) + 1
      const storagePath = buildReportStoragePath({
        orderId,
        fulfillmentId: fulfillment.id,
        versionNo: nextVersionNumber,
        fileName,
        isMultiReportOrder: totalCount > 1 || Boolean(fulfillmentId),
      })
      const signed = await repo.createSignedUploadUrl(REPORT_PRIVATE_BUCKET, storagePath)
      const uploadTicket = signUploadTicket({
        adminUserId: adminUser.id,
        productId: `${orderId}:${fulfillment.id}`,
        storagePath: signed.path,
        nextVersionNumber,
        expectedVersion: expectedVersionNo > 0 ? `v${expectedVersionNo}` : null,
        serverIsTest: getServerPaymentTestMode(),
        exp: Date.now() + EBOOK_UPLOAD_TICKET_TTL_MS,
      })

      return NextResponse.json({
        ok: true,
        bucket: REPORT_PRIVATE_BUCKET,
        storagePath: signed.path,
        signedUrl: signed.signedUrl,
        token: signed.token,
        nextVersionNumber,
        expectedVersionNo,
        uploadTicket,
        fulfillmentId: fulfillment.id,
      })
    }

    const result = await createReportSignedUpload(repo, {
      adminUserId: adminUser.id,
      orderId,
      fileName: String(body?.fileName || '').trim(),
      mimeType: String(body?.mimeType || '').trim(),
      fileSizeBytes: Number(body?.fileSizeBytes),
      expectedVersionNo: Number(body?.expectedVersionNo ?? 0),
      serverIsTest: getServerPaymentTestMode(),
    })

    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    return handleAdminReportError(err)
  }
}
