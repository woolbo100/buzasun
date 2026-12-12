if (typeof window !== 'undefined') {
  throw new Error('lib/server/email-outbox-repo must only be used on the server')
}

import { resolveTransactionalEmailSender } from './email-sender'
import {
  enqueueOrderEmail,
  processEmailOutboxBatch,
  type EmailOutboxJob,
  type EmailOutboxRepository,
  type EmailOutboxStatus,
  type MemberEmailContext,
  type OrderEmailContext,
} from './email-outbox-service'
import type { OrderEmailType } from './email-templates'
import { createSupabaseAdminClient } from './supabase-admin'
import {
  getClaimReasonLabel,
  isActiveClaimStatus,
  type ClaimReasonCategory,
} from './order-claim-service'

function isBundleSnapshotContaining(snapshot: unknown, targetType: 'ebook' | 'digital_report'): boolean {
  if (!Array.isArray(snapshot)) return false
  return snapshot.some((entry) => {
    if (!entry || typeof entry !== 'object') return false
    const obj = entry as { product_type?: unknown; ebook_id?: unknown }
    if (obj.product_type === targetType) return true
    if (targetType === 'ebook' && typeof obj.ebook_id === 'string' && obj.ebook_id.trim().length > 0) {
      return true
    }
    return false
  })
}

function extractBundleEbookTitles(snapshot: unknown): string[] {
  if (!Array.isArray(snapshot)) return []
  const titles: string[] = []
  for (const entry of snapshot) {
    if (!entry || typeof entry !== 'object') continue
    const obj = entry as { title?: unknown; ebook_title?: unknown; name?: unknown }
    const rawTitle =
      typeof obj.title === 'string'
        ? obj.title
        : typeof obj.ebook_title === 'string'
        ? obj.ebook_title
        : typeof obj.name === 'string'
        ? obj.name
        : ''
    const trimmed = rawTitle.trim()
    if (trimmed && !titles.includes(trimmed)) {
      titles.push(trimmed)
    }
  }
  return titles
}

interface AdminNotificationConfig {
  adminNotificationEmail: string
  notifyNewMember: boolean
  notifyNewOrder: boolean
  notifyOrderCancelRefund: boolean
}

async function loadAdminNotificationSettings(
  admin: ReturnType<typeof createSupabaseAdminClient>
): Promise<AdminNotificationConfig> {
  const { data, error } = await admin
    .from('settings')
    .select('admin_email, admin_notification_email, notify_new_member, notify_new_order, notify_order_cancel_refund')
    .limit(1)
    .maybeSingle()

  if (!error && data) {
    const email =
      (typeof data.admin_notification_email === 'string' && data.admin_notification_email.trim()) ||
      (typeof data.admin_email === 'string' && data.admin_email.trim()) ||
      'buzasun@naver.com'
    return {
      adminNotificationEmail: email,
      notifyNewMember: data.notify_new_member !== false,
      notifyNewOrder: data.notify_new_order !== false,
      notifyOrderCancelRefund: data.notify_order_cancel_refund !== false,
    }
  }

  const { data: fallback } = await admin.from('settings').select('admin_email').limit(1).maybeSingle()
  const fallbackEmail =
    (typeof fallback?.admin_email === 'string' && fallback.admin_email.trim()) || 'buzasun@naver.com'
  return {
    adminNotificationEmail: fallbackEmail,
    notifyNewMember: true,
    notifyNewOrder: true,
    notifyOrderCancelRefund: true,
  }
}

export function createSupabaseEmailOutboxRepo(): EmailOutboxRepository {
  const admin = createSupabaseAdminClient()

  return {
    async loadOrderEmailContext(orderId: string): Promise<OrderEmailContext | null> {
      const { data: order, error } = await admin
        .from('orders')
        .select(
          'id, merchant_uid, user_id, buyer_type, customer_name, customer_email, is_test, is_legacy, order_status, payment_status, refund_status, payment_method, subtotal_amount, shipping_fee, total_amount, updated_at, created_at, product_name, report_review_status, report_file_version, bank_name, bank_account, account_holder, depositor_name, receiver_name, receiver_phone, zipcode, address, detail_address, delivery_note, shipping_status, courier, tracking_number, shipped_at, refund_reason, refund_amount, refund_completed_at'
        )
        .eq('id', orderId)
        .maybeSingle()

      if (error) {
        console.error('[email-outbox] loadOrderEmailContext query error:', error.message)
        return null
      }
      if (!order) {
        return null
      }

      const [{ data: items }, { data: payment }, adminNotif, latestClaimRes] = await Promise.all([
        admin
          .from('order_items')
          .select('id, product_name, product_type, quantity, line_total, bundle_snapshot')
          .eq('order_id', orderId),
        admin
          .from('payments')
          .select('id, status, amount, verified_at, created_at')
          .eq('order_id', orderId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        loadAdminNotificationSettings(admin),
        admin
          .from('order_claim_requests')
          .select(
            'id, claim_number, request_type, status, reason_category, reason_detail, reject_reason, approved_refund_amount, actual_refunded_amount, requested_amount, deducted_shipping_fee, target_order_item_id, target_item_ids, created_at'
          )
          .eq('order_id', orderId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ])

      const itemRows = (items ?? []) as Array<{
        id?: string | null
        product_name?: string | null
        product_type?: string | null
        quantity?: number | null
        line_total?: number | null
        bundle_snapshot?: unknown
      }>

      const claimCheckFailed = Boolean(latestClaimRes.error)
      const latestClaimRow = latestClaimRes.error ? null : (latestClaimRes.data as Record<string, unknown> | null)
      const hasActiveClaim = latestClaimRow ? isActiveClaimStatus(String(latestClaimRow.status || '')) : false

      // 신청 대상 상품·수량·상품 금액(환불 확정 전 기준) 산출
      let targetProductSummary: string | null = null
      let targetQuantity: number | null = null
      let targetProductAmount: number | null = null
      if (latestClaimRow) {
        const rawTargetIds = Array.isArray(latestClaimRow.target_item_ids)
          ? (latestClaimRow.target_item_ids as unknown[]).filter(
              (v): v is string => typeof v === 'string' && v.trim().length > 0
            )
          : []
        const singleTargetId =
          typeof latestClaimRow.target_order_item_id === 'string' && latestClaimRow.target_order_item_id.trim()
            ? latestClaimRow.target_order_item_id.trim()
            : null
        const targetIdSet = new Set<string>(rawTargetIds)
        if (singleTargetId) targetIdSet.add(singleTargetId)

        const matchedItems =
          targetIdSet.size > 0
            ? itemRows.filter((row) => typeof row.id === 'string' && targetIdSet.has(row.id))
            : itemRows

        if (matchedItems.length > 0) {
          const names = matchedItems
            .map((row) => {
              const nm = typeof row.product_name === 'string' && row.product_name.trim() ? row.product_name.trim() : null
              const qty = typeof row.quantity === 'number' && row.quantity > 0 ? row.quantity : 1
              if (!nm) return null
              return qty > 1 ? `${nm} (${qty}개)` : nm
            })
            .filter((v): v is string => Boolean(v))
          targetProductSummary =
            names.length > 0
              ? names.join(', ')
              : typeof order.product_name === 'string'
              ? order.product_name
              : '백도화 상품'
          targetQuantity = matchedItems.reduce(
            (sum, row) => sum + (typeof row.quantity === 'number' && row.quantity > 0 ? row.quantity : 1),
            0
          )
          const sumLineTotal = matchedItems.reduce(
            (sum, row) => sum + (typeof row.line_total === 'number' && Number.isFinite(row.line_total) ? row.line_total : 0),
            0
          )
          targetProductAmount =
            sumLineTotal > 0
              ? sumLineTotal
              : typeof order.subtotal_amount === 'number'
              ? order.subtotal_amount
              : Number(order.total_amount ?? 0)
        } else {
          targetProductSummary = typeof order.product_name === 'string' ? order.product_name : '백도화 상품'
          targetQuantity = 1
          targetProductAmount =
            typeof order.subtotal_amount === 'number' ? order.subtotal_amount : Number(order.total_amount ?? 0)
        }
      }

      const latestClaim = latestClaimRow
        ? {
            claimId: String(latestClaimRow.id),
            claimNumber: String(latestClaimRow.claim_number || ''),
            requestType: String(latestClaimRow.request_type || ''),
            status: String(latestClaimRow.status || ''),
            reasonLabel: getClaimReasonLabel(latestClaimRow.reason_category as ClaimReasonCategory),
            reasonDetail:
              typeof latestClaimRow.reason_detail === 'string' ? latestClaimRow.reason_detail : null,
            rejectReason:
              typeof latestClaimRow.reject_reason === 'string' ? latestClaimRow.reject_reason : null,
            expectedRefundAmount:
              typeof latestClaimRow.approved_refund_amount === 'number'
                ? latestClaimRow.approved_refund_amount
                : typeof latestClaimRow.requested_amount === 'number'
                ? latestClaimRow.requested_amount
                : null,
            actualRefundedAmount:
              typeof latestClaimRow.actual_refunded_amount === 'number'
                ? latestClaimRow.actual_refunded_amount
                : null,
            deductedShippingFee:
              typeof latestClaimRow.deducted_shipping_fee === 'number'
                ? latestClaimRow.deducted_shipping_fee
                : null,
            targetProductSummary,
            targetQuantity,
            targetProductAmount,
            createdAt: String(latestClaimRow.created_at || ''),
          }
        : null

      let hasEbook = false
      let hasReport = false
      let hasPhysical = false
      let totalQuantity = 0
      const bundleEbookTitles: string[] = []
      for (const item of items ?? []) {
        totalQuantity += typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1
        if (item.product_type === 'ebook' || item.product_type === 'digital_ebook') hasEbook = true
        if (item.product_type === 'digital_report' || item.product_type === 'report') hasReport = true
        if (item.product_type === 'physical') hasPhysical = true
        if (item.product_type === 'bundle' || item.product_type === 'digital_bundle') {
          if (isBundleSnapshotContaining(item.bundle_snapshot, 'ebook')) hasEbook = true
          if (isBundleSnapshotContaining(item.bundle_snapshot, 'digital_report')) hasReport = true
          for (const t of extractBundleEbookTitles(item.bundle_snapshot)) {
            if (!bundleEbookTitles.includes(t)) bundleEbookTitles.push(t)
          }
        }
      }

      return {
        orderId: String(order.id),
        merchantUid: String(order.merchant_uid ?? order.id),
        buyerType: typeof order.buyer_type === 'string' ? order.buyer_type : null,
        customerName: typeof order.customer_name === 'string' ? order.customer_name : '고객',
        recipientEmail: typeof order.customer_email === 'string' ? order.customer_email.trim() : null,
        isTest: Boolean(order.is_test),
        isLegacy: Boolean(order.is_legacy),
        orderStatus: typeof order.order_status === 'string' ? order.order_status : null,
        paymentStatus: typeof order.payment_status === 'string' ? order.payment_status : null,
        refundStatus: typeof order.refund_status === 'string' ? order.refund_status : null,
        paymentMethod: typeof order.payment_method === 'string' ? order.payment_method : null,
        totalAmount: Number(order.total_amount ?? 0),
        paidAt:
          (typeof payment?.verified_at === 'string' ? payment.verified_at : null) ??
          (typeof order.updated_at === 'string' ? order.updated_at : null),
        createdAt: String(order.created_at ?? new Date().toISOString()),
        productName: typeof order.product_name === 'string' ? order.product_name : '백도화 상품',
        quantity: totalQuantity || 1,
        bundleEbookTitles,
        hasEbook,
        hasReport,
        hasPhysical,
        subtotalAmount:
          typeof order.subtotal_amount === 'number' ? order.subtotal_amount : Number(order.total_amount ?? 0),
        shippingFee: typeof order.shipping_fee === 'number' ? order.shipping_fee : 0,
        shippingStatus: typeof order.shipping_status === 'string' ? order.shipping_status : null,
        courier: typeof order.courier === 'string' ? order.courier : null,
        trackingNumber: typeof order.tracking_number === 'string' ? order.tracking_number : null,
        shippedAt: typeof order.shipped_at === 'string' ? order.shipped_at : null,
        shippingAddress: hasPhysical
          ? {
              receiverName: typeof order.receiver_name === 'string' ? order.receiver_name : null,
              receiverPhone: typeof order.receiver_phone === 'string' ? order.receiver_phone : null,
              zipcode: typeof order.zipcode === 'string' ? order.zipcode : null,
              address: typeof order.address === 'string' ? order.address : null,
              detailAddress: typeof order.detail_address === 'string' ? order.detail_address : null,
              deliveryNote: typeof order.delivery_note === 'string' ? order.delivery_note : null,
            }
          : undefined,
        latestPaymentId: typeof payment?.id === 'string' ? payment.id : null,
        reportReviewStatus:
          typeof order.report_review_status === 'string' ? order.report_review_status : null,
        currentReportVersionNo:
          typeof order.report_file_version === 'number' ? order.report_file_version : null,
        bankSnapshot: {
          bankName: typeof order.bank_name === 'string' ? order.bank_name : null,
          bankAccount: typeof order.bank_account === 'string' ? order.bank_account : null,
          accountHolder: typeof order.account_holder === 'string' ? order.account_holder : null,
          depositorName: typeof order.depositor_name === 'string' ? order.depositor_name : null,
        },
        cancelOrRefundReason:
          typeof order.refund_reason === 'string' && order.refund_reason ? order.refund_reason : null,
        refundAmount:
          typeof order.refund_amount === 'number' && order.refund_amount > 0
            ? order.refund_amount
            : Number(order.total_amount ?? 0),
        refundProcessedAt:
          typeof order.refund_completed_at === 'string' ? order.refund_completed_at : null,
        adminNotificationEmail: adminNotif.adminNotificationEmail,
        notifyNewOrder: adminNotif.notifyNewOrder,
        notifyOrderCancelRefund: adminNotif.notifyOrderCancelRefund,
        hasActiveClaim,
        claimCheckFailed,
        latestClaim,
      }
    },

    async loadMemberEmailContext(userId: string): Promise<MemberEmailContext | null> {
      const [{ data, error }, adminNotif] = await Promise.all([
        admin.auth.admin.getUserById(userId),
        loadAdminNotificationSettings(admin),
      ])
      if (error || !data?.user?.email) {
        return null
      }
      const u = data.user
      const userEmail = data.user.email
      const meta = (u.user_metadata ?? {}) as Record<string, unknown>
      const appMeta = (u.app_metadata ?? {}) as Record<string, unknown>
      const name =
        (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
        (typeof meta.name === 'string' && meta.name.trim()) ||
        null
      // 신규 회원 환영 이메일은 기존 가입 안내를 유지하며, 광고성 쿠폰 안내는 STEP 12 CRM 수신 동의 연동 전까지 미포함
      return {
        userId: u.id,
        email: userEmail,
        name,
        provider: typeof appMeta.provider === 'string' ? appMeta.provider : 'email',
        joinedAt: u.created_at,
        emailConfirmedAt: typeof u.email_confirmed_at === 'string' ? u.email_confirmed_at : null,
        adminNotificationEmail: adminNotif.adminNotificationEmail,
        notifyNewMember: adminNotif.notifyNewMember,
        signupIssuedCoupons: [],
      }
    },

    async enqueueJob(input) {
      const { data: inserted, error } = await admin
        .from('email_outbox')
        .upsert(
          {
            order_id: input.orderId,
            user_id: input.userId ?? null,
            email_type: input.emailType,
            recipient_email: input.recipientEmail,
            is_test: input.isTest,
            payment_id: input.paymentId,
            report_version_no: input.reportVersionNo,
            idempotency_key: input.idempotencyKey,
            status: 'pending',
          },
          {
            onConflict: 'idempotency_key',
            ignoreDuplicates: true,
          }
        )
        .select('*')
        .maybeSingle()

      if (error) {
        throw new Error(`Failed to enqueue email_outbox: ${error.message}`)
      }

      if (inserted) {
        return { job: inserted as EmailOutboxJob, deduplicated: false }
      }

      const { data: existing, error: fetchErr } = await admin
        .from('email_outbox')
        .select('*')
        .eq('idempotency_key', input.idempotencyKey)
        .single()

      if (fetchErr || !existing) {
        throw new Error(`Failed to load deduplicated email_outbox row: ${fetchErr?.message ?? 'missing'}`)
      }
      return { job: existing as EmailOutboxJob, deduplicated: true }
    },

    async claimDueJobs(limit: number, targetJobId?: string | null): Promise<EmailOutboxJob[]> {
      const { data, error } = await admin.rpc('claim_email_outbox_jobs', {
        p_limit: limit,
        p_target_job_id: targetJobId ?? null,
        p_stale_lock_seconds: 300,
      })

      if (error) {
        throw new Error(`claim_email_outbox_jobs failed: ${error.message}`)
      }
      return (data ?? []) as EmailOutboxJob[]
    },

    async finishJob(input: {
      jobId: string
      claimToken: string
      status: EmailOutboxStatus
      attemptCount: number
      nextRetryAt?: string | null
      providerMessageId?: string | null
      errorCode?: string | null
      errorMessage?: string | null
    }): Promise<boolean> {
      const { data, error } = await admin.rpc('finish_email_outbox_job', {
        p_job_id: input.jobId,
        p_claim_token: input.claimToken,
        p_status: input.status,
        p_attempt_count: input.attemptCount,
        p_next_retry_at: input.nextRetryAt ?? null,
        p_provider_message_id: input.providerMessageId ?? null,
        p_error_code: input.errorCode ?? null,
        p_error_message: input.errorMessage ?? null,
      })

      if (error) {
        throw new Error(`finish_email_outbox_job failed: ${error.message}`)
      }
      return Boolean(data)
    },

    async getJobById(jobId: string): Promise<EmailOutboxJob | null> {
      const { data, error } = await admin
        .from('email_outbox')
        .select('*')
        .eq('id', jobId)
        .maybeSingle()

      if (error || !data) return null
      return data as EmailOutboxJob
    },

    async requeueJobForManualRetry(jobId: string): Promise<EmailOutboxJob | null> {
      const existing = await this.getJobById(jobId)
      if (!existing) return null

      const nextMaxAttempts = Math.max(existing.max_attempts, existing.attempt_count + 1)
      const { data, error } = await admin
        .from('email_outbox')
        .update({
          status: 'pending',
          max_attempts: nextMaxAttempts,
          next_retry_at: new Date().toISOString(),
          processing_claim_token: null,
          processing_started_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', jobId)
        .neq('status', 'accepted_by_provider')
        .select('*')
        .maybeSingle()

      if (error || !data) return null
      return data as EmailOutboxJob
    },

    async insertAdminAuditLog(input) {
      const { error } = await admin.from('admin_audit_logs').insert({
        admin_user_id: input.adminUserId,
        action: input.action,
        target_table: 'email_outbox',
        target_id: input.targetId,
        after_summary: input.metadata,
        note: `관리자 이메일 수동 재발송 (${String(input.metadata.email_type ?? '')})`,
      })
      if (error) {
        throw new Error(`Failed to insert admin_audit_logs: ${error.message}`)
      }
    },

    async findRecentMissingEmailTargets(limit: number) {
      const safeLimit = Math.max(1, Math.min(limit, 50))
      const sinceIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()

      const { data: orders, error } = await admin
        .from('orders')
        .select('id, order_status, payment_status, refund_status, payment_method, report_review_status, report_file_version')
        .eq('is_legacy', false)
        .in('order_status', ['awaiting_deposit', 'paid', 'cancelled', 'refunded'])
        .or(`updated_at.gte.${sinceIso},refund_completed_at.gte.${sinceIso}`)
        .order('updated_at', { ascending: false })
        .limit(safeLimit)

      if (error || !orders || orders.length === 0) return []

      const orderIds = orders.map((o) => String(o.id))
      const { data: existingJobs } = await admin
        .from('email_outbox')
        .select('order_id, email_type, report_version_no')
        .in('order_id', orderIds)

      const existingSet = new Set(
        (existingJobs ?? []).map(
          (j) => `${j.order_id}:${j.email_type}:${j.report_version_no ?? ''}`
        )
      )

      const targets: Array<{
        orderId: string
        emailType: OrderEmailType
        reportVersionNo?: number | null
      }> = []

      for (const o of orders) {
        const oid = String(o.id)
        if (o.order_status === 'awaiting_deposit' && o.payment_method === 'bank_transfer_manual' && o.refund_status === 'none') {
          if (!existingSet.has(`${oid}:bank_deposit_guide:`)) {
            targets.push({ orderId: oid, emailType: 'bank_deposit_guide' })
          }
        } else if (o.order_status === 'paid' && o.refund_status === 'none') {
          if (!existingSet.has(`${oid}:purchase_complete:`)) {
            targets.push({ orderId: oid, emailType: 'purchase_complete' })
          }
          if (o.report_review_status === 'approved' && typeof o.report_file_version === 'number') {
            if (!existingSet.has(`${oid}:report_ready:${o.report_file_version}`)) {
              targets.push({
                orderId: oid,
                emailType: 'report_ready',
                reportVersionNo: o.report_file_version,
              })
            }
          }
        } else if (o.order_status === 'cancelled' || o.payment_status === '취소완료') {
          if (!existingSet.has(`${oid}:order_cancelled:`)) {
            targets.push({ orderId: oid, emailType: 'order_cancelled' })
          }
        } else if (
          (o.order_status === 'refunded' || o.payment_status === '환불완료') &&
          o.refund_status === 'completed'
        ) {
          if (!existingSet.has(`${oid}:refund_complete:`)) {
            targets.push({ orderId: oid, emailType: 'refund_complete' })
          }
        }
      }

      return targets
    },
  }
}

export interface SafeOrderEmailTriggerResult {
  triggered: boolean
  enqueued?: boolean
  jobId?: string
  status?: string
  reason?: string
}

/**
 * 주문/결제/리포트 승인 등 핵심 비즈니스 트랜잭션 이후 비차단 방식으로 이메일을 대기열에 넣고 즉시 1회 발송 시도한다.
 * 이메일 발송 또는 대기열 오류가 발생해도 호출자 트랜잭션을 절대 실패시키지 않는다.
 */
export async function triggerOrderEmailSafe(input: {
  orderId: string
  emailType: OrderEmailType
  paymentId?: string | null
  reportVersionNo?: number | null
  fulfillmentId?: string | null
  claimId?: string | null
}): Promise<SafeOrderEmailTriggerResult> {
  try {
    const repo = createSupabaseEmailOutboxRepo()
    const enqueued = await enqueueOrderEmail(repo, input)
    if (!enqueued.enqueued || !enqueued.job) {
      return {
        triggered: false,
        enqueued: false,
        reason: enqueued.reason,
      }
    }

    if (enqueued.job.status === 'accepted_by_provider') {
      return {
        triggered: true,
        enqueued: false,
        jobId: enqueued.job.id,
        status: enqueued.job.status,
      }
    }

    const summary = await processEmailOutboxBatch(repo, resolveTransactionalEmailSender, {
      limit: 1,
      targetJobId: enqueued.job.id,
    })

    return {
      triggered: true,
      enqueued: !enqueued.deduplicated,
      jobId: enqueued.job.id,
      status: summary.sent > 0 ? 'accepted_by_provider' : 'queued_or_retry',
    }
  } catch (err) {
    console.error('[email-outbox] non-blocking trigger error', {
      orderId: input.orderId,
      emailType: input.emailType,
      message: err instanceof Error ? err.message.slice(0, 160) : 'unknown_error',
    })
    return {
      triggered: false,
      reason: 'EMAIL_OUTBOX_ERROR',
    }
  }
}

export async function triggerOrderEmailByMerchantUidSafe(input: {
  merchantUid: string
  emailType: OrderEmailType
  paymentId?: string | null
  reportVersionNo?: number | null
}): Promise<SafeOrderEmailTriggerResult> {
  try {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('orders')
      .select('id')
      .eq('merchant_uid', input.merchantUid)
      .maybeSingle()

    if (error || !data?.id) {
      return { triggered: false, reason: 'ORDER_NOT_FOUND_BY_MERCHANT_UID' }
    }

    return await triggerOrderEmailSafe({
      orderId: String(data.id),
      emailType: input.emailType,
      paymentId: input.paymentId,
      reportVersionNo: input.reportVersionNo,
    })
  } catch (err) {
    console.error('[email-outbox] non-blocking merchant_uid lookup error', {
      merchantUid: input.merchantUid,
      emailType: input.emailType,
      message: err instanceof Error ? err.message.slice(0, 160) : 'unknown_error',
    })
    return { triggered: false, reason: 'EMAIL_OUTBOX_LOOKUP_ERROR' }
  }
}

export interface SanitizedAdminEmailLog {
  id: string
  email_type: OrderEmailType
  recipient_email: string
  is_test: boolean
  report_version_no: number | null
  status: EmailOutboxStatus
  attempt_count: number
  max_attempts: number
  next_retry_at: string
  provider_message_id: string | null
  error_code: string | null
  error_message: string | null
  sent_at: string | null
  created_at: string
  updated_at: string
}

export async function listOrderEmailOutboxLogs(orderId: string): Promise<SanitizedAdminEmailLog[]> {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('email_outbox')
    .select(
      'id, email_type, recipient_email, is_test, report_version_no, status, attempt_count, max_attempts, next_retry_at, provider_message_id, error_code, error_message, sent_at, created_at, updated_at'
    )
    .eq('order_id', orderId)
    .order('created_at', { ascending: false })
    .limit(50)

  if (error) {
    throw new Error(`Failed to load email_outbox logs: ${error.message}`)
  }
  return (data ?? []) as SanitizedAdminEmailLog[]
}

// 배포 시점(2026-12-08 18:00 KST) 이후 신규 가입·인증 완료 회원에게만 발송 (소급 발송 차단)
const MEMBER_WELCOME_CUTOFF_MS = Date.parse('2026-12-08T09:00:00.000Z')

export async function triggerMemberWelcomeAndAdminEmailsSafe(user: {
  id: string
  email?: string | null
  created_at?: string | null
  email_confirmed_at?: string | null
  app_metadata?: { provider?: string | null } | null
}): Promise<{ welcomeTriggered: boolean; adminTriggered: boolean; reason?: string }> {
  try {
    const email = (user.email || '').trim()
    if (!user.id || !email || !email.includes('@')) {
      return { welcomeTriggered: false, adminTriggered: false, reason: 'MISSING_USER_EMAIL' }
    }
    // 이메일 인증이 비활성화된 일반(email) 가입은 이메일 소유권이 보장되지 않으므로
    // 타인 이메일 도용·반복 가입 발송 악용 방지를 위해 OAuth(Google/Kakao) 검증 가입만 허용한다.
    const provider = String(user.app_metadata?.provider || '').toLowerCase()
    if (provider !== 'google' && provider !== 'kakao') {
      return { welcomeTriggered: false, adminTriggered: false, reason: 'UNVERIFIED_PROVIDER_EXCLUDED' }
    }
    if (!user.email_confirmed_at) {
      return { welcomeTriggered: false, adminTriggered: false, reason: 'EMAIL_NOT_CONFIRMED' }
    }

    const createdMs = Date.parse(user.created_at || '')
    const confirmedMs = Date.parse(user.email_confirmed_at)
    if (
      !Number.isFinite(createdMs) ||
      !Number.isFinite(confirmedMs) ||
      createdMs < MEMBER_WELCOME_CUTOFF_MS ||
      confirmedMs < MEMBER_WELCOME_CUTOFF_MS
    ) {
      return { welcomeTriggered: false, adminTriggered: false, reason: 'RETROACTIVE_USER_EXCLUDED' }
    }

    const admin = createSupabaseAdminClient()
    const repo = createSupabaseEmailOutboxRepo()
    const adminNotif = await loadAdminNotificationSettings(admin)

    let welcomeTriggered = false
    let adminTriggered = false

    const welcomeRes = await repo.enqueueJob({
      orderId: null,
      userId: user.id,
      emailType: 'member_welcome',
      recipientEmail: email,
      isTest: false,
      paymentId: null,
      reportVersionNo: null,
      idempotencyKey: `member_welcome:${user.id}`,
    })
    if (!welcomeRes.deduplicated && welcomeRes.job.status !== 'accepted_by_provider') {
      await processEmailOutboxBatch(repo, resolveTransactionalEmailSender, {
        limit: 1,
        targetJobId: welcomeRes.job.id,
      })
      welcomeTriggered = true
    }

    if (adminNotif.notifyNewMember && adminNotif.adminNotificationEmail.includes('@')) {
      const adminRes = await repo.enqueueJob({
        orderId: null,
        userId: user.id,
        emailType: 'admin_new_member',
        recipientEmail: adminNotif.adminNotificationEmail,
        isTest: false,
        paymentId: null,
        reportVersionNo: null,
        idempotencyKey: `admin_new_member:${user.id}`,
      })
      if (!adminRes.deduplicated && adminRes.job.status !== 'accepted_by_provider') {
        await processEmailOutboxBatch(repo, resolveTransactionalEmailSender, {
          limit: 1,
          targetJobId: adminRes.job.id,
        })
        adminTriggered = true
      }
    }

    return { welcomeTriggered, adminTriggered }
  } catch (err) {
    console.error('[email-outbox] non-blocking member welcome trigger error', {
      userId: user.id,
      message: err instanceof Error ? err.message.slice(0, 160) : 'unknown_error',
    })
    return { welcomeTriggered: false, adminTriggered: false, reason: 'MEMBER_EMAIL_ERROR' }
  }
}

export async function reconcileRecentVerifiedOAuthMembers(limit = 20): Promise<{
  checked: number
  recovered: number
}> {
  try {
    const admin = createSupabaseAdminClient()
    const safeLimit = Math.max(1, Math.min(limit, 50))
    const cutoffMs = Math.max(MEMBER_WELCOME_CUTOFF_MS, Date.now() - 24 * 60 * 60 * 1000)
    const sinceIso = new Date(cutoffMs).toISOString()

    const { data: recentProfiles, error } = await admin
      .from('profiles')
      .select('id, created_at')
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(safeLimit)

    if (error || !recentProfiles || recentProfiles.length === 0) {
      return { checked: 0, recovered: 0 }
    }

    const userIds = recentProfiles.map((p) => String(p.id))
    const { data: existingJobs } = await admin
      .from('email_outbox')
      .select('user_id, email_type')
      .in('user_id', userIds)
      .in('email_type', ['member_welcome', 'admin_new_member'])

    const hasWelcomeSet = new Set<string>()
    const hasAdminSet = new Set<string>()
    for (const j of existingJobs ?? []) {
      if (!j.user_id) continue
      if (j.email_type === 'member_welcome') hasWelcomeSet.add(String(j.user_id))
      if (j.email_type === 'admin_new_member') hasAdminSet.add(String(j.user_id))
    }

    let recovered = 0
    for (const uid of userIds) {
      if (hasWelcomeSet.has(uid) && hasAdminSet.has(uid)) continue
      const { data: userData } = await admin.auth.admin.getUserById(uid)
      if (!userData?.user) continue
      const res = await triggerMemberWelcomeAndAdminEmailsSafe(userData.user)
      if (res.welcomeTriggered || res.adminTriggered) {
        recovered += 1
      }
    }

    return { checked: userIds.length, recovered }
  } catch (err) {
    console.error('[email-outbox] reconcileRecentVerifiedOAuthMembers error:', err instanceof Error ? err.message : 'unknown')
    return { checked: 0, recovered: 0 }
  }
}
