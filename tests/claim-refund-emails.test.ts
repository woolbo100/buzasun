import assert from 'node:assert/strict'
import {
  buildEmailIdempotencyKey,
  enqueueOrderEmail,
  processEmailOutboxBatch,
  validateOrderEmailEligibility,
  type EmailOutboxJob,
  type EmailOutboxRepository,
  type OrderEmailContext,
} from '../lib/server/email-outbox-service'
import { renderOrderEmail } from '../lib/server/email-templates'
import { processPortOneWebhook, type PaymentWebhookRepo } from '../lib/server/payment-webhook-service'

function makeBaseContext(overrides: Partial<OrderEmailContext> = {}): OrderEmailContext {
  return {
    orderId: 'order-uuid-1234',
    merchantUid: 'BDH-20261211-0001',
    buyerType: 'member',
    customerName: '홍길동',
    recipientEmail: 'customer@example.com',
    isTest: false,
    isLegacy: false,
    orderStatus: 'paid',
    paymentStatus: '결제완료',
    refundStatus: 'none',
    paymentMethod: 'card',
    totalAmount: 79000,
    subtotalAmount: 76000,
    shippingFee: 3000,
    paidAt: '2026-12-11T01:00:00.000Z',
    createdAt: '2026-12-11T00:55:00.000Z',
    productName: '선천코드 연애리포트 외 1건',
    quantity: 2,
    hasEbook: false,
    hasReport: true,
    hasPhysical: true,
    latestPaymentId: 'pay-001',
    reportReviewStatus: 'pending',
    currentReportVersionNo: null,
    adminNotificationEmail: 'admin@baekdohwa.com',
    notifyNewOrder: true,
    notifyOrderCancelRefund: true,
    hasActiveClaim: true,
    claimCheckFailed: false,
    latestClaim: {
      claimId: 'claim-uuid-999',
      claimNumber: 'CLM-20261211-0001',
      requestType: 'return_refund',
      status: 'requested',
      reasonLabel: '단순 변심',
      reasonDetail: '색상 변경을 원합니다.',
      rejectReason: null,
      expectedRefundAmount: 30000,
      deductedShippingFee: 6000,
      targetProductSummary: '백도화 프리미엄 책갈피 (2개)',
      targetQuantity: 2,
      targetProductAmount: 36000,
      createdAt: '2026-12-11T02:00:00.000Z',
    },
    ...overrides,
  }
}

async function runTests() {
  let passed = 0
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn()
    passed += 1
    console.log(`PASS: ${name}`)
  }

  // 1. admin_claim_received 필수 항목 및 민감정보 미포함, 주문 상세 직접 링크 검증
  await test('admin_claim_received contains all required fields, direct admin detail URL, and no PII', () => {
    const ctx = makeBaseContext({
      shippingAddress: {
        receiverName: '홍길동',
        receiverPhone: '010-1234-5678',
        zipcode: '12345',
        address: '서울시 강남구 테헤란로 999',
        detailAddress: '101동 202호',
      },
      bankSnapshot: {
        bankName: '카카오뱅크',
        bankAccount: '3333-01-9999999',
        accountHolder: '백도화',
      },
    })
    const rendered = renderOrderEmail({
      emailType: 'admin_claim_received',
      orderId: ctx.orderId,
      buyerType: ctx.buyerType,
      customerName: ctx.customerName,
      merchantUid: ctx.merchantUid,
      productName: ctx.productName,
      quantity: ctx.quantity,
      totalAmount: ctx.totalAmount,
      subtotalAmount: ctx.subtotalAmount,
      paymentMethod: ctx.paymentMethod,
      orderStatus: ctx.orderStatus,
      refundStatus: ctx.refundStatus,
      hasEbook: ctx.hasEbook,
      hasReport: ctx.hasReport,
      hasPhysical: ctx.hasPhysical,
      shippingAddress: ctx.shippingAddress,
      bankSnapshot: ctx.bankSnapshot,
      claimInfo: ctx.latestClaim,
    })

    // 필수 항목 포함 여부
    assert.ok(rendered.html.includes('BDH-20261211-0001'), '주문번호 포함')
    assert.ok(rendered.html.includes('홍길동'), '고객명 포함')
    assert.ok(rendered.html.includes('실물 반품·환불 신청'), '신청 유형 포함')
    assert.ok(rendered.html.includes('백도화 프리미엄 책갈피 (2개) (총 2개)'), '신청 대상 상품 및 수량 포함')
    assert.ok(rendered.html.includes('카드결제'), '결제 수단 포함')
    assert.ok(rendered.html.includes('₩36,000'), '신청 상품 금액 포함')
    assert.ok(rendered.html.includes('환불 확정 전 기준 금액'), '환불 확정 전 금액 명시')
    assert.ok(rendered.html.includes('최종 환불 확정 금액이 아닙니다'), '최종 환불액 오인 방지 문구')
    assert.ok(rendered.html.includes('단순 변심'), '신청 사유 포함')
    assert.ok(rendered.html.includes('색상 변경을 원합니다.'), '상세 사유 포함')
    assert.ok(rendered.html.includes('접수 완료 (관리자 검토 대기)'), '현재 처리 상태 포함')
    assert.ok(
      rendered.html.includes('/admin/orders/order-uuid-1234'),
      '해당 관리자 주문 상세 직접 이동 링크 포함'
    )

    // 민감정보 미포함 확인
    assert.ok(!rendered.html.includes('3333-01-9999999'), '계좌번호 미포함')
    assert.ok(!rendered.html.includes('테헤란로 999'), '전체 주소 미포함')
    assert.ok(!rendered.html.includes('010-1234-5678'), '전화번호 미포함')
  })

  // 2. claim_received & claim_decided: 신청/승인 상태와 환불 완료 분리 안내 검증
  await test('claim_received and claim_decided separate application/approval from refund completion', () => {
    const ctx = makeBaseContext()
    const received = renderOrderEmail({
      emailType: 'claim_received',
      orderId: ctx.orderId,
      buyerType: 'guest',
      customerName: ctx.customerName,
      merchantUid: ctx.merchantUid,
      productName: ctx.productName,
      totalAmount: ctx.totalAmount,
      paymentMethod: ctx.paymentMethod,
      hasEbook: false,
      hasReport: false,
      claimInfo: ctx.latestClaim,
    })
    assert.ok(received.html.includes('신청 접수만으로 즉시 취소나 환불이 완료되지 않습니다'))
    assert.ok(received.html.includes('/orders/guest'), '비회원 주문 조회 링크 사용')

    const approvedReturn = renderOrderEmail({
      emailType: 'claim_decided',
      orderId: ctx.orderId,
      buyerType: 'member',
      customerName: ctx.customerName,
      merchantUid: ctx.merchantUid,
      productName: ctx.productName,
      totalAmount: ctx.totalAmount,
      paymentMethod: ctx.paymentMethod,
      hasEbook: false,
      hasReport: false,
      claimInfo: { ...ctx.latestClaim!, status: 'return_requested' },
    })
    assert.ok(approvedReturn.html.includes('승인 (반품 회수 대기)'))
    assert.ok(approvedReturn.html.includes('실제 환불 완료 시 별도 안내 이메일이 발송됩니다'))
  })

  // 3. refund_complete: 전액 환불 vs 부분 환불 명확 구분 검증
  await test('refund_complete distinguishes partial refund from full refund', () => {
    const partial = renderOrderEmail({
      emailType: 'refund_complete',
      orderId: 'order-1',
      buyerType: 'member',
      customerName: '홍길동',
      merchantUid: 'BDH-PARTIAL',
      productName: '백도화 실물 세트',
      totalAmount: 50000,
      refundAmount: 44000,
      refundStatus: 'partial_refunded',
      paymentMethod: 'card',
      hasEbook: false,
      hasReport: false,
      refundProcessedAt: '2026-12-11T03:00:00.000Z',
    })
    assert.ok(partial.subject.includes('부분 환불'))
    assert.ok(partial.html.includes('부분 환불 완료'))
    assert.ok(partial.html.includes('₩44,000'))
    assert.ok(partial.html.includes('총 결제금액 ₩50,000 중 일부'))

    const full = renderOrderEmail({
      emailType: 'refund_complete',
      orderId: 'order-2',
      buyerType: 'member',
      customerName: '홍길동',
      merchantUid: 'BDH-FULL',
      productName: '연애비급',
      totalAmount: 29000,
      refundAmount: 29000,
      refundStatus: 'completed',
      paymentMethod: 'bank_transfer_manual',
      hasEbook: true,
      hasReport: false,
      refundProcessedAt: '2026-12-11T03:00:00.000Z',
    })
    assert.ok(full.html.includes('전액 환불 완료'))
    assert.ok(!full.html.includes('중 일부'))
    assert.ok(full.html.includes('무통장 환불 처리가 완료되었습니다'))
  })

  // 4. 발송 조건 검증: 단순 승인 상태에서는 refund_complete 차단, 외부 부분 환불은 admin 알림 허용
  await test('validateOrderEmailEligibility enforces strict state guards', () => {
    // 승인만 된 상태(refundStatus=none)에서는 refund_complete 차단
    const approvedOnlyCtx = makeBaseContext({
      orderStatus: 'paid',
      paymentStatus: '결제완료',
      refundStatus: 'none',
      latestClaim: { ...makeBaseContext().latestClaim!, status: 'approved' },
    })
    assert.equal(validateOrderEmailEligibility(approvedOnlyCtx, 'refund_complete').eligible, false)
    assert.equal(validateOrderEmailEligibility(approvedOnlyCtx, 'claim_decided').eligible, true)

    // 관리자 알림 비활성화 시 admin_claim_received 및 admin_order_cancelled_or_refunded 차단
    const disabledAdminCtx = makeBaseContext({
      notifyOrderCancelRefund: false,
      orderStatus: 'refunded',
      paymentStatus: '환불완료',
      refundStatus: 'completed',
    })
    assert.equal(validateOrderEmailEligibility(disabledAdminCtx, 'admin_claim_received').eligible, false)
    assert.equal(
      validateOrderEmailEligibility(disabledAdminCtx, 'admin_order_cancelled_or_refunded').eligible,
      false
    )

    // 외부 부분 환불(partial_refunded) 시 admin_order_cancelled_or_refunded 허용
    const partialRefundCtx = makeBaseContext({
      orderStatus: 'paid',
      paymentStatus: '결제완료',
      refundStatus: 'partial_refunded',
      notifyOrderCancelRefund: true,
    })
    assert.equal(
      validateOrderEmailEligibility(partialRefundCtx, 'admin_order_cancelled_or_refunded').eligible,
      true
    )
    assert.equal(validateOrderEmailEligibility(partialRefundCtx, 'refund_complete').eligible, true)
  })

  // 5. 중복 발송 방지(멱등성 키) 및 실패 시 retry_waiting 기록 검증
  await test('idempotency keys deduplicate per claim and failures are recorded non-blockingly as retry_waiting', async () => {
    const key1 = buildEmailIdempotencyKey({
      emailType: 'admin_claim_received',
      orderId: 'order-1',
      claimId: 'claim-1',
    })
    const key2 = buildEmailIdempotencyKey({
      emailType: 'admin_claim_received',
      orderId: 'order-1',
      claimId: 'claim-2',
    })
    assert.equal(key1, 'admin_claim_received:order-1:claim-1')
    assert.notEqual(key1, key2)

    const ctx = makeBaseContext()
    const jobs = new Map<string, EmailOutboxJob>()
    let finishPayload: { status: string; errorCode?: string | null } | null = null

    const fakeRepo: EmailOutboxRepository = {
      async loadOrderEmailContext() {
        return ctx
      },
      async enqueueJob(input) {
        const existing = jobs.get(input.idempotencyKey)
        if (existing) return { job: existing, deduplicated: true }
        const job: EmailOutboxJob = {
          id: `job-${jobs.size + 1}`,
          order_id: input.orderId,
          user_id: input.userId ?? null,
          email_type: input.emailType,
          recipient_email: input.recipientEmail,
          is_test: input.isTest,
          payment_id: input.paymentId ?? null,
          report_version_no: input.reportVersionNo ?? null,
          idempotency_key: input.idempotencyKey,
          status: 'pending',
          attempt_count: 0,
          max_attempts: 3,
          next_retry_at: new Date().toISOString(),
          processing_claim_token: 'tok-1',
          processing_started_at: new Date().toISOString(),
          provider_message_id: null,
          error_code: null,
          error_message: null,
          sent_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }
        jobs.set(input.idempotencyKey, job)
        return { job, deduplicated: false }
      },
      async claimDueJobs() {
        return Array.from(jobs.values())
      },
      async finishJob(input) {
        finishPayload = { status: input.status, errorCode: input.errorCode }
        return true
      },
      async getJobById() {
        return null
      },
      async requeueJobForManualRetry() {
        return null
      },
      async insertAdminAuditLog() {},
    }

    const first = await enqueueOrderEmail(fakeRepo, {
      orderId: ctx.orderId,
      emailType: 'admin_claim_received',
      claimId: 'claim-uuid-999',
    })
    const second = await enqueueOrderEmail(fakeRepo, {
      orderId: ctx.orderId,
      emailType: 'admin_claim_received',
      claimId: 'claim-uuid-999',
    })
    assert.equal(first.enqueued, true)
    assert.equal(first.deduplicated, false)
    assert.equal(second.deduplicated, true, '동일 신청에 대한 중복 큐 적재 차단')

    const batch = await processEmailOutboxBatch(fakeRepo, () => ({
      async sendTransactionalEmail() {
        return {
          sent: false,
          retryable: true,
          errorCode: 'EMAIL_NETWORK_ERROR',
          errorMessage: 'temporary network timeout',
        }
      },
    }))
    assert.equal(batch.retryWaiting, 1)
    assert.deepEqual(finishPayload, { status: 'retry_waiting', errorCode: 'EMAIL_NETWORK_ERROR' })
  })

  // 6. 외부 PG 웹훅 vs 관리자 직접 환불 후 지연 웹훅 구분 검증
  await test('webhook sets appliedExternalRefund=true only for external cancel, false for delayed webhook after admin refund', async () => {
    const makeWebhookRepo = (paymentStatus: string): PaymentWebhookRepo => ({
      async claimEvent() {
        return { action: 'process', event_id: 'evt-1', claim_token: 'tok-1', attempt_count: 1 }
      },
      async finishEvent() {
        return { updated: true, stale_claim: false, order_already_paid: paymentStatus === '결제완료' }
      },
      async findOrderByMerchantUid() {
        return {
          id: 'order-uuid-1',
          merchant_uid: 'BDH-HOOK-1',
          user_id: null,
          buyer_type: 'guest',
          payment_status: paymentStatus,
          order_status: paymentStatus === '환불완료' ? 'refunded' : 'paid',
          payment_method: 'card',
          total_amount: 39000,
          is_test: false,
          is_legacy: false,
        }
      },
      async fetchPortOnePayment() {
        return {
          imp_uid: 'imp_12345',
          merchant_uid: 'BDH-HOOK-1',
          status: 'cancelled',
          amount: 39000,
          cancel_amount: 39000,
          pay_method: 'card',
          pg_provider: 'html5_inicis',
          paid_at: 1700000000,
        }
      },
      async recordAuditLog() {},
      async applyVerifiedPayment() {},
      async applyVerifiedRefund() {},
    })

    // 외부 PG에서 결제완료 주문을 취소한 경우 -> appliedExternalRefund=true (관리자 알림 발송 대상)
    const externalCancelRes = await processPortOneWebhook(
      { imp_uid: 'imp_12345', merchant_uid: 'BDH-HOOK-1', status: 'cancelled' },
      makeWebhookRepo('결제완료')
    )
    assert.equal(externalCancelRes.outcome, 'CANCELLED_RECORDED')
    assert.equal(externalCancelRes.appliedExternalRefund, true)

    // 관리자가 이미 환불 완료한 주문에 뒤늦게 웹훅이 도착한 경우 -> appliedExternalRefund=false (관리자 중복 알림 차단)
    const delayedAfterAdminRes = await processPortOneWebhook(
      { imp_uid: 'imp_12345', merchant_uid: 'BDH-HOOK-1', status: 'cancelled' },
      makeWebhookRepo('환불완료')
    )
    assert.equal(delayedAfterAdminRes.outcome, 'CANCELLED_RECORDED')
    assert.equal(delayedAfterAdminRes.appliedExternalRefund, false)
  })

  // 7. 동일 주문에서 서로 다른 부분 환불이 여러 차례 발생하는 경우 누락 방지 + 동일 회차 재시도 차단 검증
  await test('multiple partial refunds on the same order get distinct idempotency keys while retries deduplicate', async () => {
    const jobs = new Map<string, EmailOutboxJob>()
    let currentCtx = makeBaseContext({
      orderStatus: 'paid',
      paymentStatus: '결제완료',
      refundStatus: 'partial_refunded',
      refundAmount: 10000,
      totalAmount: 50000,
    })

    const fakeRepo: EmailOutboxRepository = {
      async loadOrderEmailContext() {
        return currentCtx
      },
      async enqueueJob(input) {
        const existing = jobs.get(input.idempotencyKey)
        if (existing) return { job: existing, deduplicated: true }
        const job: EmailOutboxJob = {
          id: `job-${jobs.size + 1}`,
          order_id: input.orderId,
          user_id: null,
          email_type: input.emailType,
          recipient_email: input.recipientEmail,
          is_test: input.isTest,
          payment_id: input.paymentId ?? null,
          report_version_no: null,
          idempotency_key: input.idempotencyKey,
          status: 'pending',
          attempt_count: 0,
          max_attempts: 3,
          next_retry_at: new Date().toISOString(),
          processing_claim_token: null,
          processing_started_at: null,
          provider_message_id: null,
          error_code: null,
          error_message: null,
          sent_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }
        jobs.set(input.idempotencyKey, job)
        return { job, deduplicated: false }
      },
      async claimDueJobs() {
        return []
      },
      async finishJob() {
        return true
      },
      async getJobById() {
        return null
      },
      async requeueJobForManualRetry() {
        return null
      },
      async insertAdminAuditLog() {},
    }

    // 1차 부분 환불 (10,000원, claimId 없음)
    const first = await enqueueOrderEmail(fakeRepo, {
      orderId: currentCtx.orderId,
      emailType: 'refund_complete',
    })
    assert.equal(first.enqueued, true)
    assert.equal(first.deduplicated, false)
    assert.equal(first.job?.idempotency_key, 'refund_complete:order-uuid-1234:cum:10000')

    // 동일 1차 부분 환불 재시도/중복 호출 -> 중복 차단
    const firstRetry = await enqueueOrderEmail(fakeRepo, {
      orderId: currentCtx.orderId,
      emailType: 'refund_complete',
    })
    assert.equal(firstRetry.deduplicated, true)

    // 2차 부분 환불 (누적 30,000원, claimId 있음) -> 별도 키로 누락 없이 정상 큐 적재
    currentCtx = { ...currentCtx, refundAmount: 30000 }
    const second = await enqueueOrderEmail(fakeRepo, {
      orderId: currentCtx.orderId,
      emailType: 'refund_complete',
      claimId: 'claim-2nd',
    })
    assert.equal(second.enqueued, true)
    assert.equal(second.deduplicated, false)
    assert.equal(second.job?.idempotency_key, 'refund_complete:order-uuid-1234:claim:claim-2nd')
  })

  // 8. 2회 이상 부분 환불 시 이번 환불 금액과 누적 환불 금액 명확 분리 표기 검증
  await test('partial refund email clearly separates current refund amount and cumulative refund amount', () => {
    const rendered = renderOrderEmail({
      emailType: 'refund_complete',
      orderId: 'order-multi-partial',
      buyerType: 'member',
      customerName: '홍길동',
      merchantUid: 'BDH-MULTI-PARTIAL',
      productName: '백도화 실물 세트',
      totalAmount: 50000,
      refundAmount: 30000, // 누적 환불액
      refundStatus: 'partial_refunded',
      paymentMethod: 'card',
      hasEbook: false,
      hasReport: false,
      refundProcessedAt: '2026-12-11T04:00:00.000Z',
      claimInfo: {
        actualRefundedAmount: 20000, // 이번 환불액
        targetProductSummary: '백도화 프리미엄 책갈피',
      },
    })
    assert.ok(rendered.html.includes('이번 환불 금액:</strong> ₩20,000'), '이번 환불 금액 별도 표기')
    assert.ok(
      rendered.html.includes('누적 환불 금액:</strong> ₩30,000 (총 결제금액 ₩50,000 중 누적)'),
      '누적 환불 금액 별도 표기'
    )
    assert.ok(rendered.text.includes('이번 환불 금액: ₩20,000'))
    assert.ok(rendered.text.includes('누적 환불 금액: ₩30,000 (총 결제금액 ₩50,000 중 누적)'))
  })

  console.log(`\nALL ${passed} CLAIM/REFUND EMAIL TESTS PASSED`)
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err)
  process.exit(1)
})
