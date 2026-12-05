import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminReportRepo,
  getServerPaymentTestMode,
  handleAdminReportError,
} from '@/lib/server/admin-report-repo'
import { getAdminReportPreviewSignedUrl } from '@/lib/server/admin-report-service'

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
