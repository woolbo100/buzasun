import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminReportRepo,
  getServerPaymentTestMode,
  handleAdminReportError,
} from '@/lib/server/admin-report-repo'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'

export const dynamic = 'force-dynamic'

export async function POST(
  request: Request,
  { params }: { params: { orderId: string } }
) {
  try {
    const adminUser = await requireAdminUser(request)
    const orderId = String(params?.orderId || '').trim()
    const body = await request.json()
    const admin = createSupabaseAdminClient()

    const { data: order, error: orderErr } = await admin
      .from('orders')
      .select('id, user_id, product_id, birth_date, birth_time, gender, report_status')
      .eq('id', orderId)
      .maybeSingle()

    if (orderErr) throw new Error(orderErr.message)
    if (!order) {
      return NextResponse.json({ ok: false, code: 'ORDER_NOT_FOUND', message: '주문을 찾을 수 없습니다.' }, { status: 404 })
    }

    const payload = {
      order_id: orderId,
      user_id: order.user_id,
      product_id: order.product_id,
      birth_date: order.birth_date,
      birth_time: order.birth_time,
      gender: order.gender,
      raw_result: body?.raw_result,
      year_pillar: body?.year_pillar,
      month_pillar: body?.month_pillar,
      day_pillar: body?.day_pillar,
      hour_pillar: body?.hour_pillar,
      day_master: body?.day_master,
      summary: body?.summary,
      updated_at: new Date().toISOString(),
    }

    const { error: upsertErr } = await admin
      .from('report_data')
      .upsert(payload, { onConflict: 'order_id' })

    if (upsertErr) throw new Error(upsertErr.message)

    if (order.report_status === '접수완료') {
      const repo = createSupabaseAdminReportRepo()
      await repo.startReportWriting({
        orderId,
        adminUserId: adminUser.id,
        serverIsTest: getServerPaymentTestMode(),
      }).catch(() => undefined)
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    return handleAdminReportError(err)
  }
}
