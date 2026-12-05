import crypto from 'crypto'
import { sanitizePortOnePayload, type PortOneV1Payment } from './portone'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/payment-complete-service must only be used on the server')
}

export interface OrderForPaymentRecord {
  id: string
  merchant_uid: string
  user_id: string | null
  buyer_type: string | null
  payment_status: string
  order_status: string
  payment_method: string | null
  total_amount: number
  is_test: boolean | null
  is_legacy: boolean
}

export interface PaymentCompleteConfig {
  serverIsTestMode: boolean
  expectedPgProvider: string | null
  expectedPgId: string | null
}

export interface PaymentCompleteRepo {
  findOrderByMerchantUid(merchantUid: string): Promise<OrderForPaymentRecord | null>
  findGuestAccessTokenHash(orderId: string): Promise<string | null>
  fetchPortOnePayment(impUid: string): Promise<PortOneV1Payment | null>
  recordVerificationFailureAudit(params: {
    orderId: string
    reasonCode: string
    reasonDetail: string
    impUid: string
    merchantUid: string
    portoneAmount: number | null
    orderAmount: number
  }): Promise<void>
  applyVerifiedPayment(params: {
    orderId: string
    impUid: string
    merchantUid: string
    pgProvider: string
    payMethod: 'card' | 'easy_pay'
    paidAmount: number
    isTest: boolean
    sanitizedPayload: Record<string, unknown>
  }): Promise<void>
}

export class PaymentCompleteError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface CompletePaymentInput {
  impUid: string
  merchantUid: string
  guestAccessToken?: string
}

export interface CompletePaymentSuccess {
  ok: true
  orderId: string
  merchantUid: string
  paymentStatus: '결제완료'
  orderStatus: 'paid'
  isTest: boolean
}

const KNOWN_TEST_PG_IDS = new Set(['T0000', 'TC0ONETIME', 'INIpayTest'])
const EASY_PAY_METHODS = new Set([
  'easy_pay',
  'kakaopay',
  'naverpay',
  'tosspay',
  'payco',
  'ssgpay',
  'lpay',
  'samsung',
])

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex')
}

function normalizePayMethod(payment: PortOneV1Payment): 'card' | 'easy_pay' | null {
  const raw = (payment.pay_method || '').trim().toLowerCase()
  if (payment.emb_pg_provider || EASY_PAY_METHODS.has(raw)) {
    return 'easy_pay'
  }
  if (raw === 'card') {
    return 'card'
  }
  return null
}

function resolvePortOneTestMode(
  payment: PortOneV1Payment,
  config: PaymentCompleteConfig
): { ok: true; isTest: boolean } | { ok: false; code: string; message: string } {
  const hasSandbox = typeof payment.sandbox === 'boolean'
  const sandboxTest = hasSandbox ? (payment.sandbox as boolean) : null

  const pgId = (payment.pg_id || '').trim()
  let pgTest: boolean | null = null
  if (pgId && KNOWN_TEST_PG_IDS.has(pgId)) {
    pgTest = true
  } else if (config.expectedPgId && pgId === config.expectedPgId) {
    pgTest = config.serverIsTestMode
  }

  if (sandboxTest !== null && pgTest !== null && sandboxTest !== pgTest) {
    return {
      ok: false,
      code: 'TEST_LIVE_EVIDENCE_CONFLICT',
      message: '포트원 sandbox 정보와 PG 채널 정보가 서로 모순되어 결제 승인을 차단합니다.',
    }
  }

  if (sandboxTest !== null) {
    return { ok: true, isTest: sandboxTest }
  }
  if (pgTest !== null) {
    return { ok: true, isTest: pgTest }
  }

  return {
    ok: false,
    code: 'UNKNOWN_TEST_LIVE_MODE',
    message: '테스트 결제와 실결제 여부를 판별할 수 없어 결제 승인을 차단합니다.',
  }
}

export function resolvePaymentCompleteConfig(): PaymentCompleteConfig {
  const rawPgEnv = (process.env.NEXT_PUBLIC_PORTONE_PG_ID || '').trim()
  const [pgProviderPart, pgIdPart] = rawPgEnv.split('.')
  const expectedPgProvider =
    (process.env.PORTONE_EXPECTED_PG_PROVIDER || pgProviderPart || '').trim() || null
  const expectedPgId = (process.env.PORTONE_EXPECTED_PG_ID || pgIdPart || '').trim() || null
  const serverIsTestMode =
    process.env.PORTONE_TEST_MODE === 'true' ||
    process.env.NEXT_PUBLIC_PAYMENT_TEST_MODE === 'true'

  return {
    serverIsTestMode,
    expectedPgProvider,
    expectedPgId,
  }
}

export interface VerifiedPortOneResult {
  normalizedPayMethod: 'card' | 'easy_pay'
  isTest: boolean
  sanitizedPayload: Record<string, unknown>
}

/**
 * 브라우저 결제 완료 API와 웹훅 API가 공유하는 단일 PortOne V1 검증 함수.
 * 검증 실패 시 실제 승인된(paid) 결제라면 관리자 감사 로그를 기록한다.
 */
export async function verifyPortOnePaymentAgainstOrder(
  order: OrderForPaymentRecord,
  payment: PortOneV1Payment,
  expectedImpUid: string,
  config: PaymentCompleteConfig,
  recordAudit: (params: {
    orderId: string
    reasonCode: string
    reasonDetail: string
    impUid: string
    merchantUid: string
    portoneAmount: number | null
    orderAmount: number
  }) => Promise<void>
): Promise<VerifiedPortOneResult> {
  const failVerification = async (code: string, message: string): Promise<never> => {
    if (payment.status === 'paid') {
      await recordAudit({
        orderId: order.id,
        reasonCode: code,
        reasonDetail: message,
        impUid: expectedImpUid,
        merchantUid: order.merchant_uid,
        portoneAmount: Number.isInteger(payment.amount) ? payment.amount : null,
        orderAmount: order.total_amount,
      })
    }
    throw new PaymentCompleteError(422, code, message)
  }

  if (payment.imp_uid !== expectedImpUid) {
    return await failVerification('IMP_UID_MISMATCH', '결제 고유번호(imp_uid)가 일치하지 않습니다.')
  }
  if (payment.merchant_uid !== order.merchant_uid) {
    return await failVerification('MERCHANT_UID_MISMATCH', '주문번호(merchant_uid)가 주문 정보와 일치하지 않습니다.')
  }
  if (payment.status !== 'paid') {
    throw new PaymentCompleteError(422, 'PAYMENT_NOT_PAID', `결제가 승인 완료(paid) 상태가 아닙니다. (현재: ${payment.status})`)
  }
  if ((payment.cancel_amount ?? 0) > 0 || (Array.isArray(payment.cancel_history) && payment.cancel_history.length > 0)) {
    return await failVerification('PARTIAL_CANCEL_NOT_ALLOWED', '부분 취소 이력이 있는 결제는 신규 정상 승인할 수 없습니다.')
  }
  if ((payment.currency || '').toUpperCase() !== 'KRW') {
    return await failVerification('INVALID_CURRENCY', `지원하지 않는 결제 통화입니다: ${payment.currency || 'UNKNOWN'}`)
  }
  if (!Number.isInteger(payment.amount) || payment.amount <= 0 || payment.amount !== order.total_amount) {
    return await failVerification('AMOUNT_MISMATCH', '실제 결제 금액과 서버 확정 주문 금액이 일치하지 않습니다.')
  }

  const normalizedPayMethod = normalizePayMethod(payment)
  if (!normalizedPayMethod || order.payment_method === 'bank_transfer_manual') {
    return await failVerification('PAY_METHOD_MISMATCH', '주문한 결제수단과 실제 결제수단이 일치하지 않습니다.')
  }
  if (order.payment_method === 'easy_pay' && normalizedPayMethod !== 'easy_pay') {
    return await failVerification('PAY_METHOD_MISMATCH', '간편결제 주문에 다른 결제수단이 사용되었습니다.')
  }

  if (config.expectedPgProvider && (payment.pg_provider || '').toLowerCase() !== config.expectedPgProvider.toLowerCase()) {
    return await failVerification('PG_PROVIDER_MISMATCH', '허용되지 않은 PG사 결제입니다.')
  }
  if (config.expectedPgId && payment.pg_id && payment.pg_id !== config.expectedPgId) {
    return await failVerification('PG_CHANNEL_MISMATCH', '가맹점 PG 채널 식별자가 일치하지 않습니다.')
  }

  const testModeResult = resolvePortOneTestMode(payment, config)
  if ('code' in testModeResult) {
    return await failVerification(testModeResult.code, testModeResult.message)
  }
  const isPortOneTest = testModeResult.isTest
  if (isPortOneTest !== config.serverIsTestMode) {
    return await failVerification('TEST_LIVE_MODE_MISMATCH', '테스트 결제와 실결제 환경이 일치하지 않습니다.')
  }
  if (order.is_test === null || order.is_test !== isPortOneTest) {
    return await failVerification('ORDER_TEST_MODE_MISMATCH', '주문의 테스트 여부와 결제 환경이 일치하지 않습니다.')
  }

  return {
    normalizedPayMethod,
    isTest: isPortOneTest,
    sanitizedPayload: sanitizePortOnePayload(payment),
  }
}

export async function completeVerifiedPayment(
  rawInput: unknown,
  authenticatedUser: { id: string } | null,
  repo: PaymentCompleteRepo,
  config: PaymentCompleteConfig = resolvePaymentCompleteConfig()
): Promise<CompletePaymentSuccess> {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new PaymentCompleteError(400, 'INVALID_BODY', '요청 본문이 올바르지 않습니다.')
  }

  const input = rawInput as Partial<CompletePaymentInput>
  const impUid = typeof input.impUid === 'string' ? input.impUid.trim() : ''
  const merchantUid = typeof input.merchantUid === 'string' ? input.merchantUid.trim() : ''

  if (!impUid || !merchantUid) {
    throw new PaymentCompleteError(400, 'MISSING_PAYMENT_IDENTIFIERS', '결제 고유번호(impUid)와 주문번호(merchantUid)가 필요합니다.')
  }

  // 1) 주문 조회 및 레거시/취소·환불 차단
  const order = await repo.findOrderByMerchantUid(merchantUid)
  if (!order) {
    throw new PaymentCompleteError(404, 'ORDER_NOT_FOUND', '해당 주문을 찾을 수 없습니다.')
  }
  if (order.is_legacy) {
    throw new PaymentCompleteError(403, 'LEGACY_ORDER_BLOCKED', '기존 레거시 주문은 신규 결제 승인 대상이 아닙니다.')
  }
  if (
    order.payment_status === '환불완료' ||
    order.payment_status === '취소완료' ||
    order.order_status === 'cancelled' ||
    order.order_status === 'refunded'
  ) {
    throw new PaymentCompleteError(409, 'ORDER_CANCELLED_OR_REFUNDED', '이미 취소 또는 환불된 주문입니다.')
  }

  // 2) 회원 주문 소유권 / 비회원 주문 접근 권한 확인
  if (order.buyer_type === 'member') {
    if (!authenticatedUser || !order.user_id || authenticatedUser.id !== order.user_id) {
      throw new PaymentCompleteError(403, 'FORBIDDEN_ORDER_ACCESS', '본인의 주문만 결제 승인할 수 있습니다.')
    }
  } else {
    const token = typeof input.guestAccessToken === 'string' ? input.guestAccessToken.trim() : ''
    const storedHash = await repo.findGuestAccessTokenHash(order.id)
    if (!token || !storedHash || sha256(token) !== storedHash) {
      throw new PaymentCompleteError(403, 'FORBIDDEN_GUEST_ACCESS', '비회원 주문 접근 권한이 확인되지 않았습니다.')
    }
  }

  // 3) PortOne V1 REST API 실제 결제 정보 조회
  const payment = await repo.fetchPortOnePayment(impUid)
  if (!payment) {
    throw new PaymentCompleteError(404, 'PORTONE_PAYMENT_NOT_FOUND', '포트원에서 해당 결제 내역을 찾을 수 없습니다.')
  }

  // 4) 공통 결제 검증 수행
  const verified = await verifyPortOnePaymentAgainstOrder(
    order,
    payment,
    impUid,
    config,
    (auditParams) => repo.recordVerificationFailureAudit(auditParams)
  )

  // 5) 원자적 결제 확정 RPC 호출
  await repo.applyVerifiedPayment({
    orderId: order.id,
    impUid,
    merchantUid: order.merchant_uid,
    pgProvider: payment.pg_provider,
    payMethod: verified.normalizedPayMethod,
    paidAmount: payment.amount,
    isTest: verified.isTest,
    sanitizedPayload: verified.sanitizedPayload,
  })

  return {
    ok: true,
    orderId: order.id,
    merchantUid: order.merchant_uid,
    paymentStatus: '결제완료',
    orderStatus: 'paid',
    isTest: verified.isTest,
  }
}
