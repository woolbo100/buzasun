import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { CRM_BRAND } from '@/lib/crm'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
}

export async function PATCH(request: Request, context: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const id = (context.params.id || '').trim()
    const body = await request.json().catch(() => null)
    if (!id || !body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_REQUEST', message: '요청이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const { data: existing, error: fetchErr } = await admin
      .from('newsletter_campaigns')
      .select('id, status')
      .eq('brand', CRM_BRAND)
      .eq('id', id)
      .maybeSingle()

    if (fetchErr || !existing) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: '뉴스레터를 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    // 발송 중단 / 예약 취소 처리
    if (body.action === 'pause' && existing.status === 'sending') {
      const { data, error } = await admin
        .from('newsletter_campaigns')
        .update({ status: 'paused', updated_by: adminUser.id, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select('*')
        .single()
      if (error) throw new Error(error.message)

      await admin
        .from('newsletter_campaign_recipients')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('campaign_id', id)
        .eq('status', 'queued')

      await admin
        .from('newsletter_action_logs')
        .insert({
          brand: CRM_BRAND,
          action_type: 'campaign_paused',
          campaign_id: id,
          actor_user_id: adminUser.id,
        })
        .then(() => null, () => null)

      return NextResponse.json({ ok: true, campaign: data }, { status: 200, headers: NO_CACHE_HEADERS })
    }

    if (body.action === 'cancel_schedule' && existing.status === 'scheduled') {
      const { data, error } = await admin
        .from('newsletter_campaigns')
        .update({
          status: 'cancelled',
          scheduled_at: null,
          updated_by: adminUser.id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select('*')
        .single()
      if (error) throw new Error(error.message)

      await admin
        .from('newsletter_action_logs')
        .insert({
          brand: CRM_BRAND,
          action_type: 'campaign_cancelled',
          campaign_id: id,
          actor_user_id: adminUser.id,
        })
        .then(() => null, () => null)

      return NextResponse.json({ ok: true, campaign: data }, { status: 200, headers: NO_CACHE_HEADERS })
    }

    // 이미 발송 완료된 캠페인은 이력 불변성 보장을 위해 내용 수정 차단 (복제해서 새로 작성해야 함)
    if (existing.status === 'sent' || existing.status === 'sending') {
      return NextResponse.json(
        {
          ok: false,
          code: 'IMMUTABLE_CAMPAIGN',
          message: '이미 발송되었거나 발송 중인 뉴스레터는 수정할 수 없습니다. 복제 기능을 사용해 새 초안을 만들어 주세요.',
        },
        { status: 409, headers: NO_CACHE_HEADERS }
      )
    }

    const patch: Record<string, unknown> = {
      updated_by: adminUser.id,
      updated_at: new Date().toISOString(),
    }
    if (typeof body.internalTitle === 'string' && body.internalTitle.trim()) {
      patch.internal_title = body.internalTitle.trim().slice(0, 120)
    }
    if (typeof body.subject === 'string' && body.subject.trim()) {
      patch.subject = body.subject.trim().slice(0, 200)
    }
    if (typeof body.preheader === 'string') {
      patch.preheader = body.preheader.trim().slice(0, 200)
    }
    if (typeof body.senderName === 'string' && body.senderName.trim()) {
      patch.sender_name = body.senderName.trim().slice(0, 60)
    }
    if (typeof body.templateKey === 'string' && body.templateKey.trim()) {
      patch.template_key = body.templateKey.trim().slice(0, 60)
    }
    if (body.theme && typeof body.theme === 'object') {
      patch.theme = body.theme
    }
    if (Array.isArray(body.blocks)) {
      patch.blocks = body.blocks
    }
    if (body.targetConfig && typeof body.targetConfig === 'object') {
      patch.target_config = body.targetConfig
    }
    if (typeof body.utmCampaign === 'string') {
      patch.utm_campaign = body.utmCampaign.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60)
    }
    if ('scheduledAt' in body) {
      if (body.scheduledAt && Number.isFinite(Date.parse(String(body.scheduledAt)))) {
        patch.scheduled_at = new Date(String(body.scheduledAt)).toISOString()
        patch.status = 'scheduled'
      } else {
        patch.scheduled_at = null
        patch.status = 'draft'
      }
    }

    const { data, error } = await admin
      .from('newsletter_campaigns')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single()

    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true, campaign: data }, { status: 200, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[PATCH /api/admin/newsletter/campaigns/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '뉴스레터 수정 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function DELETE(request: Request, context: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    const id = (context.params.id || '').trim()
    const admin = createSupabaseAdminClient()

    const { data: existing } = await admin
      .from('newsletter_campaigns')
      .select('id, status')
      .eq('brand', CRM_BRAND)
      .eq('id', id)
      .maybeSingle()

    if (!existing) {
      return NextResponse.json(
        { ok: false, code: 'NOT_FOUND', message: '뉴스레터를 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }
    if (existing.status === 'sent' || existing.status === 'sending') {
      return NextResponse.json(
        { ok: false, code: 'CANNOT_DELETE_SENT', message: '발송 완료 또는 발송 중인 뉴스레터 이력은 삭제할 수 없습니다.' },
        { status: 409, headers: NO_CACHE_HEADERS }
      )
    }

    const { error } = await admin.from('newsletter_campaigns').delete().eq('id', id)
    if (error) throw new Error(error.message)
    return NextResponse.json({ ok: true }, { status: 200, headers: NO_CACHE_HEADERS })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[DELETE /api/admin/newsletter/campaigns/[id]] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '뉴스레터 삭제 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
