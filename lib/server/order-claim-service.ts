import crypto from 'crypto'
import { createSupabaseAdminClient } from './supabase-admin'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/order-claim-service must only be used on the server')
}

export type ClaimRequestType = 'cancel_unpaid' | 'cancel' | 'return_refund' | 'refund'

export type ClaimStatus =
  | 'requested'
  | 'approved'
  | 'return_requested'
  | 'return_received'
  | 'refund_processing'
  | 'completed'
  | 'rejected'

export type ClaimReasonCategory =
  | 'change_of_mind'
  | 'defect_or_damage'
  | 'wrong_item'
  | 'content_mismatch'
  | 'access_error'
  | 'duplicate_payment'
  | 'other'

export type ClaimResolutionType = 'cancel_only' | 'full_refund' | 'partial_refund' | 'free_exchange'

export const ACTIVE_CLAIM_STATUSES: ClaimStatus[] = [
  'requested',
  'approved',
  'return_requested',
  'return_received',
  'refund_processing',
]

export const SELLER_FAULT_REASON_CATEGORIES: ClaimReasonCategory[] = [
  'defect_or_damage',
  'wrong_item',
  'content_mismatch',
  'access_error',
]

export const DEFAULT_RETURN_ROUND_TRIP_SHIPPING_FEE = 6000

export class OrderClaimError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, status: number, message: string) {
    super(message)
    this.code = code
    this.status = status
  }
}

export interface ClaimOrderContext {
  id: string
  merchant_uid?: string | null
  payment_method?: string | null
  payment_status?: string | null
  order_status?: string | null
  refund_status?: string | null
  refund_amount?: number | null
  subtotal_amount?: number | null
  shipping_fee?: number | null
  total_amount?: number | null
  amount?: number | null
  shipping_status?: string | null
  report_status?: string | null
  report_review_status?: string | null
  report_delivered_at?: string | null
  is_legacy?: boolean | null
  is_test?: boolean | null
  order_items?: Array<{
    id?: string
    product_type?: string | null
    product_name?: string | null
    line_total?: number | null
    fulfillment_status?: string | null
  }>
  download_link_issued_count?: number
}

export interface CustomerClaimSummary {
  id: string
  claim_number: string
  order_id: string
  request_type: ClaimRequestType
  status: ClaimStatus
  reason_category: ClaimReasonCategory
  is_seller_fault: boolean
  reason_detail: string | null
  requested_amount: number
  deducted_shipping_fee: number
  approved_refund_amount: number | null
  actual_refunded_amount: number | null
  refund_bank_name: string | null
  refund_bank_account_masked: string | null
  refund_account_holder: string | null
  resolution_type: ClaimResolutionType | null
  reject_reason: string | null
  created_at: string
  approved_at: string | null
  return_received_at: string | null
  completed_at: string | null
  rejected_at: string | null
  due_at: string | null
}

export interface CustomerClaimEligibility {
  canApply: boolean
  buttonLabel: string | null
  requestType: ClaimRequestType | null
  requiresBankAccount: boolean
  isPhysicalShippedOrDelivered: boolean
  isDigitalProvided: boolean
  blockedReason: string | null
}

export interface RefundCalculationInput {
  subtotalAmount: number
  initialShippingFee: number
  totalAmount: number
  alreadyRefundedAmount: number
  requestType: ClaimRequestType
  isSellerFault: boolean
  defaultRoundTripShippingFee?: number
  separateReturnShippingPaidAmount?: number
  overrideDeductedShippingFee?: number | null
  overrideReason?: string | null
}

export interface RefundCalculationResult {
  subtotalAmount: number
  initialShippingFee: number
  totalAmount: number
  alreadyRefundedAmount: number
  remainingRefundableAmount: number
  separateReturnShippingPaidAmount: number
  defaultDeductedShippingFee: number
  deductedShippingFee: number
  expectedRefundAmount: number
  isPartialMoneyRefund: boolean
}

export function isActiveClaimStatus(status?: string | null): boolean {
  return ACTIVE_CLAIM_STATUSES.includes((status || '') as ClaimStatus)
}

export function isSellerFaultReason(reasonCategory: ClaimReasonCategory): boolean {
  return SELLER_FAULT_REASON_CATEGORIES.includes(reasonCategory)
}

export function maskBankAccountNumber(raw?: string | null): string | null {
  const cleaned = (raw || '').replace(/\s+/g, '').trim()
  if (!cleaned) return null
  if (cleaned.length <= 4) {
    return '*'.repeat(cleaned.length)
  }
  const last4 = cleaned.slice(-4)
  return `${'*'.repeat(Math.min(cleaned.length - 4, 8))}${last4}`
}

const REFUND_ACCOUNT_ENC_V1_PREFIX = 'enc:v1:'
const REFUND_ACCOUNT_ENC_V2_PREFIX = 'enc:v2:'

function deriveAesKey(secret: string): Buffer {
  return crypto
    .createHash('sha256')
    .update(`baekdohwa:refund-bank-account:v1:${secret}`)
    .digest()
}

function resolveEncryptKeyWithPrefix(): { prefix: string; key: Buffer } {
  const dedicated = process.env.REFUND_ACCOUNT_ENCRYPTION_KEY?.trim()
  if (dedicated) {
    return { prefix: REFUND_ACCOUNT_ENC_V2_PREFIX, key: deriveAesKey(dedicated) }
  }
  const fallback =
    process.env.GUEST_OTP_HMAC_SECRET?.trim() ||
    (process.env.NODE_ENV === 'test' ? 'test-only-refund-account-enc-secret' : '')
  if (!fallback) {
    throw new OrderClaimError(
      'ENCRYPTION_KEY_NOT_CONFIGURED',
      503,
      '환불 계좌 암호화 키가 설정되지 않아 안전하게 저장할 수 없습니다.'
    )
  }
  return { prefix: REFUND_ACCOUNT_ENC_V1_PREFIX, key: deriveAesKey(fallback) }
}

/**
 * 무통장 환불 계좌번호 AES-256-GCM 암호화 (DB 평문 저장 방지, 키 버전 접두사 포함)
 * - REFUND_ACCOUNT_ENCRYPTION_KEY 설정 시 enc:v2:, 미설정 시 기존 서버 시크릿 기반 enc:v1: 사용
 */
export function encryptRefundBankAccount(plainAccount: string): string {
  const cleaned = plainAccount.trim()
  if (!cleaned) {
    throw new OrderClaimError('INVALID_BANK_ACCOUNT', 400, '환불 계좌번호가 비어 있습니다.')
  }
  const { prefix, key } = resolveEncryptKeyWithPrefix()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(cleaned, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `${prefix}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`
}

/**
 * 인증된 관리자 전용 무통장 환불 계좌번호 복호화 (향후 키 분리·교체 시 v1/v2 및 이전 키 호환)
 */
export function decryptRefundBankAccount(storedValue?: string | null): string | null {
  const raw = (storedValue || '').trim()
  if (!raw) return null

  let payload = ''
  const candidateSecrets: string[] = []
  if (raw.startsWith(REFUND_ACCOUNT_ENC_V2_PREFIX)) {
    payload = raw.slice(REFUND_ACCOUNT_ENC_V2_PREFIX.length)
    if (process.env.REFUND_ACCOUNT_ENCRYPTION_KEY?.trim()) {
      candidateSecrets.push(process.env.REFUND_ACCOUNT_ENCRYPTION_KEY.trim())
    }
    if (process.env.REFUND_ACCOUNT_ENCRYPTION_KEY_PREVIOUS?.trim()) {
      candidateSecrets.push(process.env.REFUND_ACCOUNT_ENCRYPTION_KEY_PREVIOUS.trim())
    }
  } else if (raw.startsWith(REFUND_ACCOUNT_ENC_V1_PREFIX)) {
    payload = raw.slice(REFUND_ACCOUNT_ENC_V1_PREFIX.length)
    if (process.env.GUEST_OTP_HMAC_SECRET?.trim()) {
      candidateSecrets.push(process.env.GUEST_OTP_HMAC_SECRET.trim())
    }
    if (process.env.NODE_ENV === 'test') {
      candidateSecrets.push('test-only-refund-account-enc-secret')
    }
  } else {
    return raw
  }

  const parts = payload.split(':')
  if (parts.length !== 3) return null
  const iv = Buffer.from(parts[0], 'hex')
  const authTag = Buffer.from(parts[1], 'hex')
  const ciphertext = Buffer.from(parts[2], 'hex')

  for (const secret of candidateSecrets) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', deriveAesKey(secret), iv)
      decipher.setAuthTag(authTag)
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
    } catch {
      // 다음 후보 키로 계속 시도
    }
  }
  return null
}

export function generateClaimNumber(now = new Date()): string {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000)
  const y = kst.getUTCFullYear()
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0')
  const d = String(kst.getUTCDate()).padStart(2, '0')
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase()
  return `CLM-${y}${m}${d}-${rand}`
}

/**
 * 법정 환급 기한 참고용 영업일 계산 (주말 제외 기준 +3영업일)
 */
export function addBusinessDaysKst(fromDate: Date, businessDays = 3): Date {
  const result = new Date(fromDate.getTime())
  let added = 0
  while (added < businessDays) {
    result.setUTCDate(result.getUTCDate() + 1)
    const kstDay = new Date(result.getTime() + 9 * 60 * 60 * 1000).getUTCDay()
    if (kstDay !== 0 && kstDay !== 6) {
      added++
    }
  }
  return result
}

export function getClaimStatusLabel(status: ClaimStatus, requestType?: ClaimRequestType | null): string {
  switch (status) {
    case 'requested':
      return '신청 접수'
    case 'approved':
      return '신청 승인·처리 대기'
    case 'return_requested':
      return '반품 회수 대기'
    case 'return_received':
      return '반품 회수·검수 완료'
    case 'refund_processing':
      return '환불 처리 중'
    case 'completed':
      return requestType === 'cancel_unpaid' ? '취소 완료' : '환불 완료'
    case 'rejected':
      return '신청 거절'
  }
}

export function getClaimReasonLabel(category: ClaimReasonCategory): string {
  switch (category) {
    case 'change_of_mind':
      return '단순 변심'
    case 'defect_or_damage':
      return '상품 불량·파손'
    case 'wrong_item':
      return '오배송'
    case 'content_mismatch':
      return '상품 설명·계약 내용과 다름'
    case 'access_error':
      return '파일 오류·열람 불가'
    case 'duplicate_payment':
      return '중복 결제'
    case 'other':
      return '기타 사유'
  }
}

export function determineCustomerClaimEligibility(
  order: ClaimOrderContext,
  activeClaim?: { id: string; status: string } | null
): CustomerClaimEligibility {
  if (order.is_legacy) {
    return {
      canApply: false,
      buttonLabel: null,
      requestType: null,
      requiresBankAccount: false,
      isPhysicalShippedOrDelivered: false,
      isDigitalProvided: false,
      blockedReason: 'LEGACY_ORDER_UNSUPPORTED',
    }
  }

  if (activeClaim && isActiveClaimStatus(activeClaim.status)) {
    return {
      canApply: false,
      buttonLabel: null,
      requestType: null,
      requiresBankAccount: false,
      isPhysicalShippedOrDelivered: false,
      isDigitalProvided: false,
      blockedReason: 'ACTIVE_CLAIM_EXISTS',
    }
  }

  const payStatus = (order.payment_status || '').trim()
  const orderStatus = (order.order_status || '').trim()
  const refundStatus = (order.refund_status || 'none').trim()

  if (
    ['취소완료', '환불완료', '결제실패'].includes(payStatus) ||
    ['cancelled', 'refunded', 'failed'].includes(orderStatus) ||
    ['processing', 'completed', 'partial_refunded'].includes(refundStatus)
  ) {
    return {
      canApply: false,
      buttonLabel: null,
      requestType: null,
      requiresBankAccount: false,
      isPhysicalShippedOrDelivered: false,
      isDigitalProvided: false,
      blockedReason: 'ORDER_ALREADY_CLOSED_OR_REFUNDING',
    }
  }

  // 1) 미입금 무통장 주문: 즉시 취소 금지, "주문 취소 신청"만 가능 (환불 계좌 미수집)
  if (order.payment_method === 'bank_transfer_manual' && payStatus === '결제대기') {
    return {
      canApply: true,
      buttonLabel: '주문 취소 신청',
      requestType: 'cancel_unpaid',
      requiresBankAccount: false,
      isPhysicalShippedOrDelivered: false,
      isDigitalProvided: false,
      blockedReason: null,
    }
  }

  if (payStatus !== '결제완료') {
    return {
      canApply: false,
      buttonLabel: null,
      requestType: null,
      requiresBankAccount: false,
      isPhysicalShippedOrDelivered: false,
      isDigitalProvided: false,
      blockedReason: 'ORDER_NOT_ELIGIBLE_STATE',
    }
  }

  const items = order.order_items || []
  const hasPhysical = items.some((i) => i.product_type === 'physical')
  const hasReport = items.some((i) => i.product_type === 'digital_report')
  const hasEbook = items.some((i) =>
    ['digital_ebook', 'bundle', 'digital_bundle'].includes(i.product_type || '')
  )

  const requiresBankAccount = order.payment_method === 'bank_transfer_manual'
  const shippingStatus = (order.shipping_status || 'pending').trim()

  // 2) 실물 상품 포함 주문
  if (hasPhysical) {
    const shippedOrDelivered = shippingStatus === 'shipped' || shippingStatus === 'delivered'
    if (shippedOrDelivered) {
      return {
        canApply: true,
        buttonLabel: '반품·환불 신청',
        requestType: 'return_refund',
        requiresBankAccount,
        isPhysicalShippedOrDelivered: true,
        isDigitalProvided: false,
        blockedReason: null,
      }
    }
    return {
      canApply: true,
      buttonLabel: '주문 취소 신청',
      requestType: 'cancel',
      requiresBankAccount,
      isPhysicalShippedOrDelivered: false,
      isDigitalProvided: false,
      blockedReason: null,
    }
  }

  // 3) 전자책 / 개인 맞춤 리포트 (제공 이후에도 법적 예외 신청을 위해 버튼 유지)
  const reportProvided =
    hasReport &&
    (order.report_review_status === 'approved' ||
      order.report_status === '발송완료' ||
      Boolean(order.report_delivered_at))
  const ebookProvided = hasEbook && (order.download_link_issued_count || 0) > 0
  const isDigitalProvided = Boolean(reportProvided || ebookProvided)

  return {
    canApply: true,
    buttonLabel: isDigitalProvided ? '환불 신청' : '취소·환불 신청',
    requestType: 'refund',
    requiresBankAccount,
    isPhysicalShippedOrDelivered: false,
    isDigitalProvided,
    blockedReason: null,
  }
}

/**
 * 실제 환불 예정액 계산 (서버 검증 공용)
 * - 배송 전 취소 / 판매자 귀책 반품 / 전자책·리포트: 배송비 차감 0원
 * - 배송 후 단순 변심 반품: 무료배송 여부와 무관하게 왕복 배송비(기본 6,000원) 1회 차감
 *   (최초 결제 배송비가 이미 총 결제금액에 포함된 경우 별도 중복 차감 금지)
 * - 고객이 반품 배송비를 별도 납부한 경우 중복 차감 금지
 */
export function calculateRefundBreakdown(input: RefundCalculationInput): RefundCalculationResult {
  const totalAmount = Math.max(0, Math.trunc(Number(input.totalAmount || 0)))
  const subtotalAmount = Math.max(0, Math.trunc(Number(input.subtotalAmount || totalAmount)))
  const initialShippingFee = Math.max(0, Math.trunc(Number(input.initialShippingFee || 0)))
  const alreadyRefundedAmount = Math.max(0, Math.trunc(Number(input.alreadyRefundedAmount || 0)))
  const remainingRefundableAmount = Math.max(0, totalAmount - alreadyRefundedAmount)
  const roundTripFee = Math.max(
    0,
    Math.trunc(Number(input.defaultRoundTripShippingFee ?? DEFAULT_RETURN_ROUND_TRIP_SHIPPING_FEE))
  )
  const separatePaid = Math.trunc(Number(input.separateReturnShippingPaidAmount ?? 0))
  if (!Number.isFinite(separatePaid) || separatePaid < 0) {
    throw new OrderClaimError(
      'INVALID_SEPARATE_SHIPPING_PAID',
      400,
      '고객 별도 납부 배송비는 0원 이상의 정수여야 합니다.'
    )
  }

  if (input.requestType === 'cancel_unpaid') {
    return {
      subtotalAmount,
      initialShippingFee,
      totalAmount,
      alreadyRefundedAmount,
      remainingRefundableAmount: 0,
      separateReturnShippingPaidAmount: 0,
      defaultDeductedShippingFee: 0,
      deductedShippingFee: 0,
      expectedRefundAmount: 0,
      isPartialMoneyRefund: false,
    }
  }

  let defaultDeductedShippingFee = 0
  if (input.requestType === 'return_refund' && !input.isSellerFault) {
    // 왕복 배송비 기본 부담액(6,000원)에서 고객이 별도로 납부한 금액만큼만 차감액을 줄임
    defaultDeductedShippingFee = Math.max(0, roundTripFee - separatePaid)
  }

  let deductedShippingFee = defaultDeductedShippingFee
  if (input.overrideDeductedShippingFee !== undefined && input.overrideDeductedShippingFee !== null) {
    const parsedOverride = Math.trunc(Number(input.overrideDeductedShippingFee))
    if (!Number.isFinite(parsedOverride) || parsedOverride < 0) {
      throw new OrderClaimError('INVALID_SHIPPING_DEDUCTION', 400, '차감 배송비는 0원 이상의 정수여야 합니다.')
    }
    if (parsedOverride !== defaultDeductedShippingFee && !(input.overrideReason || '').trim()) {
      throw new OrderClaimError(
        'MISSING_SHIPPING_OVERRIDE_REASON',
        400,
        '기본 배송비 차감 금액을 변경하는 경우 변경 사유를 반드시 입력해 주세요.'
      )
    }
    deductedShippingFee = parsedOverride
  }

  if (deductedShippingFee > remainingRefundableAmount) {
    throw new OrderClaimError(
      'DEDUCTION_EXCEEDS_REFUNDABLE',
      400,
      '차감 배송비가 잔여 환불 가능 금액을 초과할 수 없습니다.'
    )
  }

  const expectedRefundAmount = remainingRefundableAmount - deductedShippingFee
  if (expectedRefundAmount < 0 || expectedRefundAmount > remainingRefundableAmount) {
    throw new OrderClaimError('INVALID_REFUND_AMOUNT', 400, '계산된 환불 금액이 유효하지 않습니다.')
  }

  return {
    subtotalAmount,
    initialShippingFee,
    totalAmount,
    alreadyRefundedAmount,
    remainingRefundableAmount,
    separateReturnShippingPaidAmount: separatePaid,
    defaultDeductedShippingFee,
    deductedShippingFee,
    expectedRefundAmount,
    isPartialMoneyRefund: expectedRefundAmount > 0 && expectedRefundAmount < remainingRefundableAmount,
  }
}

export function sanitizeClaimForCustomer(row: Record<string, unknown>): CustomerClaimSummary {
  return {
    id: String(row.id),
    claim_number: String(row.claim_number || ''),
    order_id: String(row.order_id),
    request_type: row.request_type as ClaimRequestType,
    status: row.status as ClaimStatus,
    reason_category: row.reason_category as ClaimReasonCategory,
    is_seller_fault: Boolean(row.is_seller_fault),
    reason_detail: typeof row.reason_detail === 'string' ? row.reason_detail : null,
    requested_amount: Number(row.requested_amount || 0),
    deducted_shipping_fee: Number(row.deducted_shipping_fee || 0),
    approved_refund_amount:
      typeof row.approved_refund_amount === 'number' ? row.approved_refund_amount : null,
    actual_refunded_amount:
      typeof row.actual_refunded_amount === 'number' ? row.actual_refunded_amount : null,
    refund_bank_name: typeof row.refund_bank_name === 'string' ? row.refund_bank_name : null,
    refund_bank_account_masked:
      typeof row.refund_bank_account_masked === 'string'
        ? row.refund_bank_account_masked
        : maskBankAccountNumber(typeof row.refund_bank_account === 'string' ? row.refund_bank_account : null),
    refund_account_holder:
      typeof row.refund_account_holder === 'string' ? row.refund_account_holder : null,
    resolution_type: (row.resolution_type as ClaimResolutionType | null) || null,
    reject_reason: typeof row.reject_reason === 'string' ? row.reject_reason : null,
    created_at: String(row.created_at || ''),
    approved_at: typeof row.approved_at === 'string' ? row.approved_at : null,
    return_received_at: typeof row.return_received_at === 'string' ? row.return_received_at : null,
    completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
    rejected_at: typeof row.rejected_at === 'string' ? row.rejected_at : null,
    due_at: typeof row.due_at === 'string' ? row.due_at : null,
  }
}

/**
 * settings.return_round_trip_shipping_fee 조회 (마이그레이션 적용 전에도 6,000원 안전 폴백)
 */
export async function getReturnRoundTripShippingFee(): Promise<number> {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('settings')
    .select('return_round_trip_shipping_fee')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    return DEFAULT_RETURN_ROUND_TRIP_SHIPPING_FEE
  }
  const val = Number((data as { return_round_trip_shipping_fee?: unknown } | null)?.return_round_trip_shipping_fee)
  return Number.isFinite(val) && val >= 0 ? Math.trunc(val) : DEFAULT_RETURN_ROUND_TRIP_SHIPPING_FEE
}

/**
 * 특정 주문에 진행 중인 취소·반품·환불 신청이 있는지 확인한다.
 * - failClosed=true(기본값): 리포트 승인·전달·이메일·실물 출고 등 보안/금전 처리에서는
 *   DB 오류나 테이블 미존재를 "신청 없음"으로 오인하지 않고 예외를 발생시켜 실행을 차단한다.
 * - failClosed=false: 단순 화면 조회용(읽기 전용 배너 등)에서만 사용.
 */
export async function findActiveClaimForOrder(
  orderId: string,
  options: { failClosed?: boolean } = { failClosed: true }
): Promise<Record<string, unknown> | null> {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('order_claim_requests')
    .select('id, claim_number, order_id, request_type, status, reason_category, is_seller_fault, created_at')
    .eq('order_id', orderId)
    .in('status', ACTIVE_CLAIM_STATUSES)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    const msg = error.message || ''
    if (options.failClosed === false && (msg.includes('does not exist') || msg.includes('schema cache'))) {
      return null
    }
    throw new OrderClaimError(
      'CLAIM_STATE_UNVERIFIED',
      503,
      '취소·환불 신청 상태를 확인할 수 없어 안전을 위해 처리를 중단했습니다.'
    )
  }
  return (data as Record<string, unknown> | null) ?? null
}

/**
 * 여러 주문의 최신/진행중 신청 내역을 일괄 조회한다 (마이페이지·관리자 목록 공용, N+1 방지).
 */
export async function listClaimsByOrderIds(
  orderIds: string[]
): Promise<Map<string, Array<Record<string, unknown>>>> {
  const map = new Map<string, Array<Record<string, unknown>>>()
  if (!orderIds.length) return map

  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('order_claim_requests')
    .select('*')
    .in('order_id', orderIds)
    .order('created_at', { ascending: false })

  if (error) {
    const msg = error.message || ''
    if (msg.includes('does not exist') || msg.includes('schema cache')) {
      return map
    }
    throw new Error(msg)
  }

  for (const row of (data || []) as Array<Record<string, unknown>>) {
    const oid = String(row.order_id)
    const list = map.get(oid) || []
    list.push(row)
    map.set(oid, list)
  }
  return map
}
