import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminReportRepo,
  getServerPaymentTestMode,
  handleAdminReportError,
} from '@/lib/server/admin-report-repo'

export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  { params }: { params: { orderId: string } }
) {
  try {
    const adminUser = await requireAdminUser(request)
    const orderId = String(params?.orderId || '').trim()
    const body = await request.json().catch(() => ({}))
    const fulfillmentId =
      typeof body?.fulfillmentId === 'string' && body.fulfillmentId.trim() ? body.fulfillmentId.trim() : null
    const repo = createSupabaseAdminReportRepo()

    const result = await repo.startReportWriting({
      orderId,
      adminUserId: adminUser.id,
      serverIsTest: getServerPaymentTestMode(),
      fulfillmentId,
    })

    return NextResponse.json({ ok: true, result })
  } catch (err) {
    return handleAdminReportError(err)
  }
}
