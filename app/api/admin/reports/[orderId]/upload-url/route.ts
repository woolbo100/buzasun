import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminReportRepo,
  getServerPaymentTestMode,
  handleAdminReportError,
} from '@/lib/server/admin-report-repo'
import { createReportSignedUpload } from '@/lib/server/admin-report-service'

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
