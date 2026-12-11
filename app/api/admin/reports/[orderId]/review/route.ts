import { NextResponse } from 'next/server'
import { triggerOrderEmailSafe } from '@/lib/server/email-outbox-repo'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminReportRepo,
  getServerPaymentTestMode,
  handleAdminReportError,
} from '@/lib/server/admin-report-repo'
import { reviewReportPdf } from '@/lib/server/admin-report-service'

export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  { params }: { params: { orderId: string } }
) {
  try {
    const adminUser = await requireAdminUser(request)
    const orderId = String(params?.orderId || '').trim()
    const body = await request.json()

    const decision = body?.decision === 'approve' || body?.decision === 'reject' ? body.decision : null
    if (!decision) {
      return NextResponse.json({ ok: false, code: 'INVALID_DECISION', message: 'approve 또는 reject만 허용됩니다.' }, { status: 400 })
    }
    const fulfillmentId =
      typeof body?.fulfillmentId === 'string' && body.fulfillmentId.trim() ? body.fulfillmentId.trim() : null

    const repo = createSupabaseAdminReportRepo()
    const result = fulfillmentId
      ? await repo.reviewAndApproveReport({
          adminUserId: adminUser.id,
          orderId,
          decision,
          expectedVersion: Number(body?.expectedVersion),
          rejectedReason: typeof body?.rejectedReason === 'string' ? body.rejectedReason : null,
          serverIsTest: getServerPaymentTestMode(),
          fulfillmentId,
        })
      : await reviewReportPdf(repo, {
          adminUserId: adminUser.id,
          orderId,
          decision,
          expectedVersion: Number(body?.expectedVersion),
          rejectedReason: typeof body?.rejectedReason === 'string' ? body.rejectedReason : null,
          serverIsTest: getServerPaymentTestMode(),
        })

    if (decision === 'approve' && result.report_review_status === 'approved') {
      await triggerOrderEmailSafe({
        orderId,
        emailType: 'report_ready',
        reportVersionNo: result.version_no,
        fulfillmentId: result.fulfillment_id ?? fulfillmentId ?? null,
      })
    }

    return NextResponse.json({ ok: true, ...result })
  } catch (err) {
    return handleAdminReportError(err)
  }
}
