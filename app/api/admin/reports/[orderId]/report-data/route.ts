import { NextResponse } from 'next/server'
import { requireAdminUser } from '@/lib/server/admin-auth'
import {
  createSupabaseAdminReportRepo,
  getServerPaymentTestMode,
  handleAdminReportError,
} from '@/lib/server/admin-report-repo'
import { findReportFulfillmentForOrder } from '@/lib/server/report-fulfillment-service'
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
    const fulfillmentId =
      typeof body?.fulfillmentId === 'string' && body.fulfillmentId.trim() ? body.fulfillmentId.trim() : null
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

    const { fulfillment, totalCount } = await findReportFulfillmentForOrder(orderId, fulfillmentId)
    if (fulfillmentId && !fulfillment) {
      return NextResponse.json(
        { ok: false, code: 'FULFILLMENT_NOT_FOUND', message: '해당 주문의 리포트 제작 항목을 찾을 수 없습니다.' },
        { status: 404 }
      )
    }
    if (!fulfillmentId && totalCount > 1) {
      return NextResponse.json(
        { ok: false, code: 'FULFILLMENT_ID_REQUIRED', message: '복수 리포트 주문은 저장할 리포트를 선택해 주세요.' },
        { status: 400 }
      )
    }

    const basePayload = {
      order_id: orderId,
      user_id: order.user_id,
      product_id: fulfillment?.product_id || order.product_id,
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

    // fulfillment_id가 있으면 해당 리포트 항목별로 독립 저장하여 다른 리포트 만세력 데이터 덮어쓰기 원천 방지
    if (fulfillment) {
      const existingRes = await admin
        .from('report_data')
        .select('id')
        .eq('fulfillment_id', fulfillment.id)
        .maybeSingle()

      if (existingRes.error && existingRes.error.message.includes('fulfillment_id')) {
        const { error: upsertErr } = await admin.from('report_data').upsert(basePayload, { onConflict: 'order_id' })
        if (upsertErr) throw new Error(upsertErr.message)
      } else if (existingRes.data?.id) {
        const { error: updateErr } = await admin
          .from('report_data')
          .update({ ...basePayload, fulfillment_id: fulfillment.id })
          .eq('id', existingRes.data.id)
        if (updateErr) throw new Error(updateErr.message)
      } else {
        const { error: insertErr } = await admin
          .from('report_data')
          .insert({ ...basePayload, fulfillment_id: fulfillment.id })
        if (insertErr) throw new Error(insertErr.message)
      }
    } else {
      const { error: upsertErr } = await admin.from('report_data').upsert(basePayload, { onConflict: 'order_id' })
      if (upsertErr) throw new Error(upsertErr.message)
    }

    const currentStatus = fulfillment ? fulfillment.report_status : order.report_status
    if (currentStatus === '접수완료') {
      const repo = createSupabaseAdminReportRepo()
      await repo
        .startReportWriting({
          orderId,
          adminUserId: adminUser.id,
          serverIsTest: getServerPaymentTestMode(),
          fulfillmentId: fulfillment?.id ?? null,
        })
        .catch(() => undefined)
    }

    return NextResponse.json({ ok: true, fulfillmentId: fulfillment?.id ?? null })
  } catch (err) {
    return handleAdminReportError(err)
  }
}
