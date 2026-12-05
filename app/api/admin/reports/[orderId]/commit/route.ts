import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminReportRepo,
  getServerPaymentTestMode,
  handleAdminReportError,
} from '@/lib/server/admin-report-repo'
import { commitReportPdfUpload } from '@/lib/server/admin-report-service'

export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  { params }: { params: { orderId: string } }
) {
  try {
    const adminUser = await requireAdminUser(request)
    const orderId = String(params?.orderId || '').trim()
    const body = await request.json()

    const repo = createSupabaseAdminReportRepo()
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
