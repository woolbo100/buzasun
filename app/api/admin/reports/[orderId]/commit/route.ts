import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminReportRepo,
  getServerPaymentTestMode,
  handleAdminReportError,
} from '@/lib/server/admin-report-repo'
import { commitReportPdfUpload, REPORT_PRIVATE_BUCKET } from '@/lib/server/admin-report-service'
import { MAX_EBOOK_PDF_BYTES, verifyUploadTicket } from '@/lib/server/admin-ebook-bundle-service'
import {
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
      const { fulfillment } = await findReportFulfillmentForOrder(orderId, fulfillmentId)
      if (!fulfillment) {
        return NextResponse.json(
          { ok: false, code: 'FULFILLMENT_NOT_FOUND', message: '해당 주문의 리포트 제작 항목을 찾을 수 없습니다.' },
          { status: 404 }
        )
      }
      const blockingClaim = await findActiveClaimBlockingReport(orderId, fulfillment.order_item_id)
      if (blockingClaim) {
        return NextResponse.json(
          { ok: false, code: 'ACTIVE_CLAIM_EXISTS', message: '환불 신청이 진행 중인 리포트는 PDF를 확정할 수 없습니다.' },
          { status: 409 }
        )
      }

      const storagePath = String(body?.storagePath || '').trim()
      const nextVersionNumber = Number(body?.nextVersionNumber)
      const expectedVersionNo = Number(body?.expectedVersionNo ?? 0)
      const uploadTicket = String(body?.uploadTicket || '')

      verifyUploadTicket(uploadTicket, {
        adminUserId: adminUser.id,
        productId: `${orderId}:${fulfillment.id}`,
        storagePath,
        nextVersionNumber,
        expectedVersion: expectedVersionNo > 0 ? `v${expectedVersionNo}` : null,
        serverIsTest: getServerPaymentTestMode(),
      })

      const inspected = await repo.inspectStoragePdf(REPORT_PRIVATE_BUCKET, storagePath, MAX_EBOOK_PDF_BYTES)
      if (!inspected.exists || !inspected.hasPdfHeader || !inspected.hasPdfEof || inspected.exceededMaxBytes) {
        await repo.removeStorageFile(REPORT_PRIVATE_BUCKET, storagePath).catch(() => undefined)
        return NextResponse.json(
          { ok: false, code: 'INVALID_PDF', message: '업로드된 파일이 유효한 PDF 형식이 아니거나 50MB를 초과했습니다.' },
          { status: 400 }
        )
      }

      const result = await repo.recordReportPdfUpload({
        orderId,
        adminUserId: adminUser.id,
        storagePath,
        serverIsTest: getServerPaymentTestMode(),
        fileSha256: inspected.sha256,
        fileSizeBytes: inspected.sizeBytes,
        fulfillmentId: fulfillment.id,
      })

      return NextResponse.json({ ok: true, ...result })
    }

    const result = await commitReportPdfUpload(repo, {
      adminUserId: adminUser.id,
      orderId,
      storagePath: String(body?.storagePath || '').trim(),
      nextVersionNumber: Number(body?.nextVersionNumber),
      expectedVersionNo: Number(body?.expectedVersionNo ?? 0),
      uploadTicket: String(body?.uploadTicket || ''),
      serverIsTest: getServerPaymentTestMode(),
    })

    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    return handleAdminReportError(err)
  }
}
