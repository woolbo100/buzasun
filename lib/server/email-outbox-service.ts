if (typeof window !== 'undefined') {
  throw new Error('lib/server/email-outbox-service must only be used on the server')
}

import type { TransactionalEmailSender } from './email-sender'
import {
  renderAdminNewMemberEmail,
  renderMemberWelcomeEmail,
  renderOrderEmail,
  type OrderEmailType,
} from './email-templates'

export type EmailOutboxStatus =
  | 'pending'
  | 'processing'
  | 'accepted_by_provider'
  | 'retry_waiting'
  | 'provider_unconfigured'
  | 'failed_permanent'
  | 'failed_needs_review'
  | 'cancelled'

export interface EmailOutboxJob {
  id: string
  order_id: string | null
  user_id?: string | null
  email_type: OrderEmailType
  recipient_email: string
  is_test: boolean
  payment_id: string | null
  report_version_no: number | null
  idempotency_key: string
  status: EmailOutboxStatus
  attempt_count: number
  max_attempts: number
  next_retry_at: string
  processing_claim_token: string | null
  processing_started_at: string | null
  first_attempted_at?: string | null
  provider_message_id: string | null
  error_code: string | null
  error_message: string | null
  sent_at: string | null
  created_at: string
  updated_at: string
}

export interface OrderEmailContext {
  orderId: string
  merchantUid: string
  buyerType: string | null
  customerName: string
  recipientEmail: string | null
  isTest: boolean
  isLegacy: boolean
  orderStatus: string | null
  paymentStatus: string | null
  refundStatus: string | null
  paymentMethod: string | null
  totalAmount: number
  paidAt: string | null
  createdAt: string
  productName: string
  quantity?: number
  bundleEbookTitles?: string[]
  hasEbook: boolean
  hasReport: boolean
  hasPhysical?: boolean
  subtotalAmount?: number
  shippingFee?: number
  shippingStatus?: string | null
  courier?: string | null
  trackingNumber?: string | null
  shippedAt?: string | null
  shippingAddress?: {
    receiverName?: string | null
    receiverPhone?: string | null
    zipcode?: string | null
    address?: string | null
    detailAddress?: string | null
    deliveryNote?: string | null
  }
  latestPaymentId: string | null
  reportReviewStatus: string | null
  currentReportVersionNo: number | null
  bankSnapshot?: {
    bankName?: string | null
    bankAccount?: string | null
    accountHolder?: string | null
    depositorName?: string | null
    paymentNotice?: string | null
  }
  cancelOrRefundReason?: string | null
  refundAmount?: number | null
  refundProcessedAt?: string | null
  adminNotificationEmail?: string | null
  notifyNewOrder?: boolean
  notifyOrderCancelRefund?: boolean
  hasActiveClaim?: boolean
  claimCheckFailed?: boolean
  latestClaim?: {
    claimId?: string | null
    claimNumber?: string | null
    requestType?: string | null
    status?: string | null
    reasonLabel?: string | null
    reasonDetail?: string | null
    rejectReason?: string | null
    expectedRefundAmount?: number | null
    actualRefundedAmount?: number | null
    deductedShippingFee?: number | null
    targetProductSummary?: string | null
    targetQuantity?: number | null
    targetProductAmount?: number | null
    createdAt?: string | null
  } | null
}

export interface MemberEmailContext {
  userId: string
  email: string
  name?: string | null
  provider?: string | null
  joinedAt: string
  emailConfirmedAt: string | null
  adminNotificationEmail: string | null
  notifyNewMember: boolean
  signupIssuedCoupons?: Array<{
    name: string
    benefitLabel: string
    expiresLabel: string
  }>
}

export interface EmailOutboxRepository {
  loadOrderEmailContext(orderId: string): Promise<OrderEmailContext | null>
  loadMemberEmailContext?(userId: string): Promise<MemberEmailContext | null>
  enqueueJob(input: {
    orderId: string | null
    userId?: string | null
    emailType: OrderEmailType
    recipientEmail: string
    isTest: boolean
    paymentId: string | null
    reportVersionNo: number | null
    idempotencyKey: string
  }): Promise<{ job: EmailOutboxJob; deduplicated: boolean }>
  claimDueJobs(limit: number, targetJobId?: string | null): Promise<EmailOutboxJob[]>
  finishJob(input: {
    jobId: string
    claimToken: string
    status: EmailOutboxStatus
    attemptCount: number
    nextRetryAt?: string | null
    providerMessageId?: string | null
    errorCode?: string | null
    errorMessage?: string | null
  }): Promise<boolean>
  getJobById(jobId: string): Promise<EmailOutboxJob | null>
  requeueJobForManualRetry(jobId: string): Promise<EmailOutboxJob | null>
  insertAdminAuditLog(input: {
    adminUserId: string
    action: string
    targetId: string
    metadata: Record<string, unknown>
  }): Promise<void>
  findRecentMissingEmailTargets?: (limit: number) => Promise<
    Array<{
      orderId: string
      emailType: OrderEmailType
      paymentId?: string | null
      reportVersionNo?: number | null
    }>
  >
}

export const RETRY_BACKOFF_SECONDS = [60, 300, 1800] as const

export function computeRetryDelaySeconds(
  attemptCountAfterFailure: number,
  retryAfterSeconds?: number
): number {
  const idx = Math.min(Math.max(attemptCountAfterFailure - 1, 0), RETRY_BACKOFF_SECONDS.length - 1)
  const base = RETRY_BACKOFF_SECONDS[idx]
  if (typeof retryAfterSeconds === 'number' && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return Math.max(base, Math.min(Math.ceil(retryAfterSeconds), 3600))
  }
  return base
}

export function buildEmailIdempotencyKey(params: {
  emailType: OrderEmailType
  orderId?: string | null
  userId?: string | null
  paymentId?: string | null
  reportVersionNo?: number | null
  fulfillmentId?: string | null
  claimId?: string | null
  refundKey?: string | null
}): string {
  switch (params.emailType) {
    case 'purchase_complete':
      return `purchase_complete:${params.orderId}:${params.paymentId || 'paid'}`
    case 'bank_deposit_guide':
      return `bank_deposit_guide:${params.orderId}`
    case 'report_ready':
      if (params.fulfillmentId) {
        return `report_ready:${params.orderId}:${params.fulfillmentId}:v${params.reportVersionNo ?? 1}`
      }
      return `report_ready:${params.orderId}:v${params.reportVersionNo ?? 1}`
    case 'order_cancelled':
      return `order_cancelled:${params.orderId}`
    case 'refund_complete':
      if (params.refundKey) {
        return `refund_complete:${params.orderId}:${params.refundKey}`
      }
      if (params.claimId) {
        return `refund_complete:${params.orderId}:claim:${params.claimId}`
      }
      return `refund_complete:${params.orderId}`
    case 'shipping_started':
      return `shipping_started:${params.orderId}`
    case 'admin_new_order':
      return `admin_new_order:${params.orderId}`
    case 'admin_order_cancelled_or_refunded':
      if (params.refundKey) {
        return `admin_order_cancelled_or_refunded:${params.orderId}:${params.refundKey}`
      }
      return `admin_order_cancelled_or_refunded:${params.orderId}`
    case 'claim_received':
      return `claim_received:${params.orderId}:${params.claimId || 'latest'}`
    case 'admin_claim_received':
      return `admin_claim_received:${params.orderId}:${params.claimId || 'latest'}`
    case 'claim_decided':
      return `claim_decided:${params.orderId}:${params.claimId || 'latest'}`
    case 'member_welcome':
      return `member_welcome:${params.userId}`
    case 'admin_new_member':
      return `admin_new_member:${params.userId}`
  }
}

export function isAdminOrderEmailType(emailType: OrderEmailType): boolean {
  return (
    emailType === 'admin_new_order' ||
    emailType === 'admin_order_cancelled_or_refunded' ||
    emailType === 'admin_claim_received'
  )
}

export function validateOrderEmailEligibility(
  ctx: OrderEmailContext,
  emailType: OrderEmailType,
  reportVersionNo?: number | null
): { eligible: boolean; reason?: string } {
  if (ctx.isLegacy) {
    return { eligible: false, reason: 'LEGACY_ORDER_EXCLUDED' }
  }

  if (isAdminOrderEmailType(emailType)) {
    if (!ctx.adminNotificationEmail || !ctx.adminNotificationEmail.includes('@')) {
      return { eligible: false, reason: 'ADMIN_NOTIFICATION_EMAIL_MISSING' }
    }
  } else if (!ctx.recipientEmail || !ctx.recipientEmail.includes('@')) {
    return { eligible: false, reason: 'RECIPIENT_EMAIL_MISSING' }
  }

  const isCancelled =
    ctx.orderStatus === 'cancelled' || ctx.paymentStatus === '취소완료'

  const isRefunded =
    ctx.orderStatus === 'refunded' || ctx.paymentStatus === '환불완료'

  const hasPendingOrCompletedRefund =
    ctx.refundStatus !== null && ctx.refundStatus !== undefined && ctx.refundStatus !== 'none'

  const isCancelledOrRefunded = isCancelled || isRefunded || hasPendingOrCompletedRefund

  const isPaid = ctx.orderStatus === 'paid' || ctx.paymentStatus === '결제완료'
  const isBankAwaiting =
    ctx.paymentMethod === 'bank_transfer_manual' &&
    (ctx.orderStatus === 'awaiting_deposit' ||
      ctx.orderStatus === 'pending' ||
      ctx.paymentStatus === '입금대기' ||
      ctx.paymentStatus === '결제대기')

  switch (emailType) {
    case 'purchase_complete':
      if (!isPaid || isCancelledOrRefunded) {
        return { eligible: false, reason: 'ORDER_NOT_ELIGIBLE_FOR_PURCHASE_EMAIL' }
      }
      return { eligible: true }

    case 'bank_deposit_guide':
      if (
        ctx.paymentMethod !== 'bank_transfer_manual' ||
        isCancelledOrRefunded ||
        isPaid ||
        (ctx.orderStatus !== 'awaiting_deposit' && ctx.paymentStatus !== '입금대기')
      ) {
        return { eligible: false, reason: 'ORDER_NOT_AWAITING_DEPOSIT' }
      }
      return { eligible: true }

    case 'report_ready':
      if (!isPaid || isCancelledOrRefunded) {
        return { eligible: false, reason: 'ORDER_NOT_PAID_FOR_REPORT_READY' }
      }
      if (ctx.claimCheckFailed) {
        return { eligible: false, reason: 'CLAIM_STATE_UNVERIFIED' }
      }
      if (ctx.hasActiveClaim) {
        return { eligible: false, reason: 'ORDER_HAS_ACTIVE_CLAIM' }
      }
      if (ctx.reportReviewStatus !== 'approved') {
        return { eligible: false, reason: 'REPORT_NOT_APPROVED' }
      }
      if (
        typeof reportVersionNo === 'number' &&
        typeof ctx.currentReportVersionNo === 'number' &&
        reportVersionNo !== ctx.currentReportVersionNo
      ) {
        return { eligible: false, reason: 'REPORT_VERSION_SUPERSEDED' }
      }
      return { eligible: true }

    case 'shipping_started':
      if (!isPaid || isCancelledOrRefunded) {
        return { eligible: false, reason: 'ORDER_NOT_PAID_FOR_SHIPPING_EMAIL' }
      }
      if (!ctx.hasPhysical) {
        return { eligible: false, reason: 'NO_PHYSICAL_ITEMS_FOR_SHIPPING_EMAIL' }
      }
      if (ctx.shippingStatus !== 'shipped') {
        return { eligible: false, reason: 'SHIPPING_STATUS_NOT_SHIPPED' }
      }
      if (!ctx.courier?.trim() || !ctx.trackingNumber?.trim()) {
        return { eligible: false, reason: 'SHIPPING_TRACKING_INCOMPLETE' }
      }
      return { eligible: true }

    case 'order_cancelled':
      if (!isCancelled || isRefunded) {
        return { eligible: false, reason: 'ORDER_NOT_CANCELLED' }
      }
      return { eligible: true }

    case 'refund_complete':
      if (
        !isRefunded &&
        ctx.refundStatus !== 'completed' &&
        ctx.refundStatus !== 'partial_refunded'
      ) {
        return { eligible: false, reason: 'ORDER_NOT_REFUNDED' }
      }
      if (ctx.refundStatus !== 'completed' && ctx.refundStatus !== 'partial_refunded') {
        return { eligible: false, reason: 'ORDER_NOT_REFUNDED' }
      }
      return { eligible: true }

    case 'claim_received':
      if (!ctx.latestClaim) {
        return { eligible: false, reason: 'CLAIM_NOT_FOUND' }
      }
      return { eligible: true }

    case 'admin_claim_received':
      if (ctx.notifyOrderCancelRefund === false) {
        return { eligible: false, reason: 'ADMIN_CANCEL_REFUND_NOTIFY_DISABLED' }
      }
      if (!ctx.latestClaim) {
        return { eligible: false, reason: 'CLAIM_NOT_FOUND' }
      }
      return { eligible: true }

    case 'claim_decided':
      if (
        !ctx.latestClaim ||
        !['approved', 'return_requested', 'rejected'].includes(ctx.latestClaim.status || '')
      ) {
        return { eligible: false, reason: 'CLAIM_NOT_DECIDED' }
      }
      return { eligible: true }

    case 'admin_new_order':
      if (ctx.notifyNewOrder === false) {
        return { eligible: false, reason: 'ADMIN_NEW_ORDER_NOTIFY_DISABLED' }
      }
      if (isCancelledOrRefunded) {
        return { eligible: false, reason: 'ORDER_CANCELLED_OR_REFUNDED' }
      }
      if (!isPaid && !isBankAwaiting) {
        return { eligible: false, reason: 'ORDER_NOT_CONFIRMED_FOR_ADMIN_ALERT' }
      }
      return { eligible: true }

    case 'admin_order_cancelled_or_refunded':
      if (ctx.notifyOrderCancelRefund === false) {
        return { eligible: false, reason: 'ADMIN_CANCEL_REFUND_NOTIFY_DISABLED' }
      }
      if (
        !isCancelled &&
        !(isRefunded && (ctx.refundStatus === 'completed' || ctx.refundStatus === 'partial_refunded')) &&
        ctx.refundStatus !== 'partial_refunded'
      ) {
        return { eligible: false, reason: 'ORDER_NOT_CANCELLED_OR_REFUNDED' }
      }
      return { eligible: true }

    default:
      return { eligible: false, reason: 'UNSUPPORTED_ORDER_EMAIL_TYPE' }
  }
}

export async function enqueueOrderEmail(
  repo: EmailOutboxRepository,
  input: {
    orderId: string
    emailType: OrderEmailType
    paymentId?: string | null
    reportVersionNo?: number | null
    fulfillmentId?: string | null
    claimId?: string | null
  }
): Promise<{ enqueued: boolean; job?: EmailOutboxJob; deduplicated?: boolean; reason?: string }> {
  const ctx = await repo.loadOrderEmailContext(input.orderId)
  if (!ctx) {
    return { enqueued: false, reason: 'ORDER_NOT_FOUND' }
  }

  const effectivePaymentId = input.paymentId ?? ctx.latestPaymentId ?? null
  const effectiveVersion = input.reportVersionNo ?? ctx.currentReportVersionNo ?? null
  const effectiveClaimId = input.claimId ?? ctx.latestClaim?.claimId ?? null
  // 동일 주문에서 서로 다른 부분 환불이 여러 차례 발생할 때 누락되지 않도록
  // - 명시적 claimId가 있으면 claim 단위 키 사용
  // - claimId 없는 부분 환불(partial_refunded)이면 누적 환불액(cum:{amount})으로 회차 구분 (동일 회차 재시도·웹훅은 중복 차단)
  const effectiveRefundKey =
    input.emailType === 'refund_complete' || input.emailType === 'admin_order_cancelled_or_refunded'
      ? input.claimId
        ? `claim:${input.claimId}`
        : ctx.refundStatus === 'partial_refunded' && typeof ctx.refundAmount === 'number' && ctx.refundAmount > 0
        ? `cum:${ctx.refundAmount}`
        : null
      : null
  const eligibility = validateOrderEmailEligibility(ctx, input.emailType, effectiveVersion)
  if (!eligibility.eligible) {
    return { enqueued: false, reason: eligibility.reason }
  }

  const recipientEmail = isAdminOrderEmailType(input.emailType)
    ? ctx.adminNotificationEmail!
    : ctx.recipientEmail!

  const idempotencyKey = buildEmailIdempotencyKey({
    emailType: input.emailType,
    orderId: input.orderId,
    paymentId: effectivePaymentId,
    reportVersionNo: effectiveVersion,
    fulfillmentId: input.fulfillmentId ?? null,
    claimId: effectiveClaimId,
    refundKey: effectiveRefundKey,
  })

  const { job, deduplicated } = await repo.enqueueJob({
    orderId: input.orderId,
    userId: null,
    emailType: input.emailType,
    recipientEmail,
    isTest: ctx.isTest,
    paymentId: effectivePaymentId,
    reportVersionNo: input.emailType === 'report_ready' ? effectiveVersion : null,
    idempotencyKey,
  })

  return { enqueued: true, job, deduplicated }
}

export interface ProcessOutboxBatchSummary {
  claimed: number
  sent: number
  retryWaiting: number
  providerUnconfigured: number
  failedPermanent: number
  failedNeedsReview: number
  cancelled: number
}

export async function processEmailOutboxBatch(
  repo: EmailOutboxRepository,
  resolveSender: (isTest: boolean) => TransactionalEmailSender,
  options?: {
    limit?: number
    targetJobId?: string | null
    now?: () => Date
    allowExpiredIdempotencyRetry?: boolean
  }
): Promise<ProcessOutboxBatchSummary> {
  const nowFn = options?.now ?? (() => new Date())
  const claimedJobs = await repo.claimDueJobs(options?.limit ?? 10, options?.targetJobId ?? null)

  const summary: ProcessOutboxBatchSummary = {
    claimed: claimedJobs.length,
    sent: 0,
    retryWaiting: 0,
    providerUnconfigured: 0,
    failedPermanent: 0,
    failedNeedsReview: 0,
    cancelled: 0,
  }

  for (const job of claimedJobs) {
    const claimToken = job.processing_claim_token
    if (!claimToken) continue

    const isMemberJob = job.email_type === 'member_welcome' || job.email_type === 'admin_new_member'
    let rendered: { subject: string; html: string; text: string }
    let toEmail = job.recipient_email
    let isTestJob = job.is_test

    if (isMemberJob) {
      if (!job.user_id || !repo.loadMemberEmailContext) {
        await repo.finishJob({
          jobId: job.id,
          claimToken,
          status: 'cancelled',
          attemptCount: job.attempt_count,
          errorCode: 'MEMBER_CONTEXT_UNAVAILABLE',
          errorMessage: '회원 정보를 확인할 수 없어 발송이 취소되었습니다.',
        })
        summary.cancelled += 1
        continue
      }
      const memberCtx = await repo.loadMemberEmailContext(job.user_id)
      if (!memberCtx || !memberCtx.emailConfirmedAt) {
        await repo.finishJob({
          jobId: job.id,
          claimToken,
          status: 'cancelled',
          attemptCount: job.attempt_count,
          errorCode: 'MEMBER_NOT_ELIGIBLE',
          errorMessage: '이메일 인증 완료된 신규 회원만 발송 가능합니다.',
        })
        summary.cancelled += 1
        continue
      }
      if (job.email_type === 'admin_new_member') {
        if (!memberCtx.notifyNewMember || !memberCtx.adminNotificationEmail?.includes('@')) {
          await repo.finishJob({
            jobId: job.id,
            claimToken,
            status: 'cancelled',
            attemptCount: job.attempt_count,
            errorCode: 'ADMIN_NEW_MEMBER_NOTIFY_DISABLED',
            errorMessage: '관리자 신규 회원 알림이 비활성화되어 취소되었습니다.',
          })
          summary.cancelled += 1
          continue
        }
        toEmail = job.recipient_email || memberCtx.adminNotificationEmail
        rendered = renderAdminNewMemberEmail({
          memberEmail: memberCtx.email,
          provider: memberCtx.provider,
          joinedAt: memberCtx.joinedAt,
        })
      } else {
        toEmail = job.recipient_email || memberCtx.email
        rendered = renderMemberWelcomeEmail({
          memberEmail: memberCtx.email,
          memberName: memberCtx.name,
          issuedCoupons: memberCtx.signupIssuedCoupons,
        })
      }
      isTestJob = false
    } else {
      if (!job.order_id) {
        await repo.finishJob({
          jobId: job.id,
          claimToken,
          status: 'cancelled',
          attemptCount: job.attempt_count,
          errorCode: 'ORDER_ID_MISSING',
          errorMessage: '주문 식별자가 누락되어 발송이 취소되었습니다.',
        })
        summary.cancelled += 1
        continue
      }

      const ctx = await repo.loadOrderEmailContext(job.order_id)
      if (!ctx) {
        await repo.finishJob({
          jobId: job.id,
          claimToken,
          status: 'cancelled',
          attemptCount: job.attempt_count,
          errorCode: 'ORDER_NOT_FOUND',
          errorMessage: '주문 정보를 찾을 수 없어 발송이 취소되었습니다.',
        })
        summary.cancelled += 1
        continue
      }

      const eligibility = validateOrderEmailEligibility(ctx, job.email_type, job.report_version_no)
      if (!eligibility.eligible) {
        await repo.finishJob({
          jobId: job.id,
          claimToken,
          status: 'cancelled',
          attemptCount: job.attempt_count,
          errorCode: eligibility.reason || 'STATE_CHANGED_CANCELLED',
          errorMessage: '발송 시점 주문 상태가 변경되어 자동 취소되었습니다.',
        })
        summary.cancelled += 1
        continue
      }

      toEmail =
        job.recipient_email ||
        (isAdminOrderEmailType(job.email_type) ? ctx.adminNotificationEmail! : ctx.recipientEmail!)
      isTestJob = ctx.isTest
      rendered = renderOrderEmail({
        emailType: job.email_type,
        orderId: ctx.orderId,
        buyerType: ctx.buyerType,
        customerName: ctx.customerName,
        merchantUid: ctx.merchantUid,
        productName: ctx.productName,
        quantity: ctx.quantity,
        bundleEbookTitles: ctx.bundleEbookTitles,
        totalAmount: ctx.totalAmount,
        paymentMethod: ctx.paymentMethod,
        orderStatus: ctx.orderStatus,
        refundStatus: ctx.refundStatus,
        purchasedAt: ctx.paidAt ?? ctx.createdAt,
        hasEbook: ctx.hasEbook,
        hasReport: ctx.hasReport,
        hasPhysical: ctx.hasPhysical,
        subtotalAmount: ctx.subtotalAmount,
        shippingFee: ctx.shippingFee,
        shippingAddress: ctx.shippingAddress,
        shippingCarrier: ctx.courier,
        shippingTrackingNumber: ctx.trackingNumber,
        shippedAt: ctx.shippedAt,
        bankSnapshot: ctx.bankSnapshot,
        reportVersionNo: job.report_version_no ?? ctx.currentReportVersionNo,
        cancelOrRefundReason: ctx.cancelOrRefundReason,
        refundAmount: ctx.refundAmount,
        refundProcessedAt: ctx.refundProcessedAt,
        claimInfo: ctx.latestClaim,
      })
    }

    const RESEND_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000
    const anchorIso = job.first_attempted_at ?? job.created_at
    const anchorMs = Date.parse(anchorIso)
    const isIdempotencyWindowExpired =
      Number.isFinite(anchorMs) && nowFn().getTime() - anchorMs >= RESEND_IDEMPOTENCY_TTL_MS
    const hasUncertainPriorAttempt =
      job.error_code === 'EMAIL_NETWORK_ERROR' ||
      (job.attempt_count === 0 &&
        job.error_code !== 'EMAIL_PROVIDER_NOT_CONFIGURED' &&
        Boolean(job.first_attempted_at) &&
        isIdempotencyWindowExpired)
    if (
      !options?.allowExpiredIdempotencyRetry &&
      isIdempotencyWindowExpired &&
      (job.attempt_count > 0 || hasUncertainPriorAttempt)
    ) {
      await repo.finishJob({
        jobId: job.id,
        claimToken,
        status: 'failed_needs_review',
        attemptCount: job.attempt_count,
        errorCode: 'IDEMPOTENCY_WINDOW_EXPIRED_REVIEW',
        errorMessage:
          '최초 발송 시도 후 Resend 멱등성 키 유효기간(24시간)이 경과하여 중복 발송 방지를 위해 관리자 확인 상태로 전환되었습니다.',
      })
      summary.failedNeedsReview += 1
      continue
    }

    const sender = resolveSender(isTestJob)
    const sendResult = await sender.sendTransactionalEmail({
      toEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      idempotencyKey: job.idempotency_key,
    })

    if (sendResult.sent) {
      await repo.finishJob({
        jobId: job.id,
        claimToken,
        status: 'accepted_by_provider',
        attemptCount: job.attempt_count + 1,
        providerMessageId: sendResult.providerMessageId ?? null,
        errorCode: null,
        errorMessage: null,
      })
      summary.sent += 1
      continue
    }

    if (sendResult.errorCode === 'EMAIL_PROVIDER_NOT_CONFIGURED') {
      const retryAt = new Date(nowFn().getTime() + 300_000).toISOString()
      await repo.finishJob({
        jobId: job.id,
        claimToken,
        status: 'provider_unconfigured',
        attemptCount: job.attempt_count,
        nextRetryAt: retryAt,
        errorCode: sendResult.errorCode,
        errorMessage: sendResult.errorMessage ?? '이메일 발송 키가 설정되지 않았습니다.',
      })
      summary.providerUnconfigured += 1
      continue
    }

    const nextAttempt = job.attempt_count + 1
    if (sendResult.isPermanentFailure) {
      await repo.finishJob({
        jobId: job.id,
        claimToken,
        status: 'failed_permanent',
        attemptCount: nextAttempt,
        errorCode: sendResult.errorCode ?? 'EMAIL_PERMANENT_ERROR',
        errorMessage: sendResult.errorMessage ?? '영구 발송 오류',
      })
      summary.failedPermanent += 1
      continue
    }

    if (nextAttempt >= job.max_attempts) {
      await repo.finishJob({
        jobId: job.id,
        claimToken,
        status: 'failed_needs_review',
        attemptCount: nextAttempt,
        errorCode: sendResult.errorCode ?? 'EMAIL_MAX_ATTEMPTS_EXCEEDED',
        errorMessage: sendResult.errorMessage ?? '최대 재시도 횟수 초과',
      })
      summary.failedNeedsReview += 1
      continue
    }

    const delaySeconds = computeRetryDelaySeconds(nextAttempt, sendResult.retryAfterSeconds)
    const nextRetryAt = new Date(nowFn().getTime() + delaySeconds * 1000).toISOString()
    await repo.finishJob({
      jobId: job.id,
      claimToken,
      status: 'retry_waiting',
      attemptCount: nextAttempt,
      nextRetryAt,
      errorCode: sendResult.errorCode ?? 'EMAIL_RETRYABLE_ERROR',
      errorMessage: sendResult.errorMessage ?? '일시적 발송 실패로 재시도 예정',
    })
    summary.retryWaiting += 1
  }

  return summary
}

export async function retryFailedOutboxJobByAdmin(
  repo: EmailOutboxRepository,
  resolveSender: (isTest: boolean) => TransactionalEmailSender,
  input: {
    orderId: string
    jobId: string
    adminUserId: string
  }
): Promise<{ ok: boolean; reason?: string; summary?: ProcessOutboxBatchSummary }> {
  const job = await repo.getJobById(input.jobId)
  if (!job || job.order_id !== input.orderId) {
    return { ok: false, reason: 'EMAIL_JOB_NOT_FOUND' }
  }

  if (job.status === 'accepted_by_provider') {
    return { ok: false, reason: 'ALREADY_ACCEPTED_BY_PROVIDER' }
  }
  if (job.status === 'cancelled') {
    return { ok: false, reason: 'CANCELLED_JOB_CANNOT_RETRY' }
  }
  if (job.status === 'processing') {
    return { ok: false, reason: 'JOB_CURRENTLY_PROCESSING' }
  }

  const requeued = await repo.requeueJobForManualRetry(job.id)
  if (!requeued) {
    return { ok: false, reason: 'REQUEUE_FAILED' }
  }

  await repo.insertAdminAuditLog({
    adminUserId: input.adminUserId,
    action: 'email_outbox_manual_retry',
    targetId: job.id,
    metadata: {
      order_id: input.orderId,
      email_type: job.email_type,
      previous_status: job.status,
      previous_attempt_count: job.attempt_count,
    },
  })

  const summary = await processEmailOutboxBatch(repo, resolveSender, {
    limit: 1,
    targetJobId: job.id,
    allowExpiredIdempotencyRetry: true,
  })

  return { ok: true, summary }
}

/**
 * 비즈니스 상태 변경 직후 서버 종료/네트워크 오류 등으로 email_outbox 등록이 누락된
 * 신규 정상 주문(is_legacy = false)을 조회해 대기열에 보충 등록한다.
 * 기존 미검증 레거시 주문(is_legacy = true)은 절대 포함하지 않는다.
 */
export async function reconcileMissingOrderEmails(
  repo: EmailOutboxRepository,
  limit = 20
): Promise<{ checked: number; recovered: number }> {
  if (!repo.findRecentMissingEmailTargets) {
    return { checked: 0, recovered: 0 }
  }
  const targets = await repo.findRecentMissingEmailTargets(limit)
  let recovered = 0
  for (const target of targets) {
    const res = await enqueueOrderEmail(repo, target)
    if (res.enqueued && !res.deduplicated) {
      recovered += 1
    }
  }
  return { checked: targets.length, recovered }
}
