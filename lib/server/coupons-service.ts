import { createSupabaseAdminClient } from './supabase-admin'
import {
  calculateCouponDiscount,
  formatCouponBenefit,
  formatKstDateShort,
  normalizeCouponCode,
  type CouponApplyScope,
  type CouponDiscountItemInput,
  type CouponDiscountType,
  type CouponIssueType,
  type CouponItemAllocation,
  type CouponTargetAudience,
  type CouponValidityType,
  type UserCouponStatus,
} from '../coupon'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/coupons-service must only be used on the server')
}

export class CouponServiceError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface CouponRecord {
  id: string
  name: string
  code: string | null
  description: string | null
  discount_type: CouponDiscountType
  discount_value: number
  max_discount_amount: number | null
  min_order_amount: number
  issue_type: CouponIssueType
  target_audience: CouponTargetAudience
  apply_scope: CouponApplyScope
  applicable_product_ids: string[]
  applicable_product_types: string[]
  allow_sale_overlap: boolean
  allow_bundle: boolean
  allow_addon: boolean
  total_quantity: number | null
  per_user_limit: number
  validity_type: CouponValidityType
  starts_at: string | null
  ends_at: string | null
  valid_days: number | null
  restore_on_full_cancel: boolean
  is_active: boolean
  is_archived: boolean
  campaign_tag: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface UserCouponRecord {
  id: string
  coupon_id: string
  user_id: string
  issue_source: string
  status: UserCouponStatus
  issued_at: string
  expires_at: string | null
  reserved_order_id: string | null
  used_order_id: string | null
  used_at: string | null
  restored_at: string | null
  issued_by: string | null
  memo: string | null
  created_at: string
  updated_at: string
}

export interface ValidatedCouponPayload {
  name: string
  code: string | null
  description: string | null
  discount_type: CouponDiscountType
  discount_value: number
  max_discount_amount: number | null
  min_order_amount: number
  issue_type: CouponIssueType
  target_audience: CouponTargetAudience
  apply_scope: CouponApplyScope
  applicable_product_ids: string[]
  applicable_product_types: string[]
  allow_sale_overlap: boolean
  allow_bundle: boolean
  allow_addon: boolean
  total_quantity: number | null
  per_user_limit: number
  validity_type: CouponValidityType
  starts_at: string | null
  ends_at: string | null
  valid_days: number | null
  restore_on_full_cancel: boolean
  is_active: boolean
  campaign_tag: string | null
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const VALID_ISSUE_TYPES = new Set<CouponIssueType>([
  'code',
  'signup_auto',
  'first_purchase',
  'repurchase',
  'direct',
])
const VALID_APPLY_SCOPES = new Set<CouponApplyScope>(['all', 'products', 'product_types'])
const VALID_PRODUCT_TYPES = new Set(['digital_report', 'digital_ebook', 'bundle', 'physical'])

function parseOptionalIso(raw: unknown, label: string): string | null {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw !== 'string') {
    throw new CouponServiceError(400, 'INVALID_DATE', `${label} 형식이 올바르지 않습니다.`)
  }
  const trimmed = raw.trim()
  if (!trimmed) return null
  const ms = Date.parse(trimmed)
  if (!Number.isFinite(ms)) {
    throw new CouponServiceError(400, 'INVALID_DATE', `${label} 날짜 형식이 올바르지 않습니다.`)
  }
  return new Date(ms).toISOString()
}

export function validateCouponInput(raw: unknown): ValidatedCouponPayload {
  if (!raw || typeof raw !== 'object') {
    throw new CouponServiceError(400, 'INVALID_BODY', '요청 데이터가 올바르지 않습니다.')
  }
  const input = raw as Record<string, unknown>

  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 120) {
    throw new CouponServiceError(400, 'INVALID_NAME', '쿠폰 이름은 1자 이상 120자 이하로 입력해 주세요.')
  }

  const description =
    typeof input.description === 'string' && input.description.trim()
      ? input.description.trim().slice(0, 500)
      : null

  const discountType = input.discount_type === 'percent' ? 'percent' : input.discount_type === 'fixed' ? 'fixed' : null
  if (!discountType) {
    throw new CouponServiceError(400, 'INVALID_DISCOUNT_TYPE', '할인 방식(정액/정률)을 선택해 주세요.')
  }

  const discountValue = Number(input.discount_value)
  if (!Number.isInteger(discountValue) || discountValue <= 0) {
    throw new CouponServiceError(400, 'INVALID_DISCOUNT_VALUE', '할인 금액 또는 할인율은 1 이상의 정수로 입력해 주세요.')
  }
  if (discountType === 'percent' && discountValue > 100) {
    throw new CouponServiceError(400, 'INVALID_PERCENT', '정률 할인율은 1% ~ 100% 사이로 입력해 주세요.')
  }

  let maxDiscountAmount: number | null = null
  if (discountType === 'percent' && input.max_discount_amount !== null && input.max_discount_amount !== undefined && input.max_discount_amount !== '') {
    const parsedMax = Number(input.max_discount_amount)
    if (!Number.isInteger(parsedMax) || parsedMax <= 0) {
      throw new CouponServiceError(400, 'INVALID_MAX_DISCOUNT', '최대 할인 금액은 1원 이상의 정수로 입력해 주세요.')
    }
    maxDiscountAmount = parsedMax
  }

  let minOrderAmount = 0
  if (input.min_order_amount !== null && input.min_order_amount !== undefined && input.min_order_amount !== '') {
    const parsedMin = Number(input.min_order_amount)
    if (!Number.isInteger(parsedMin) || parsedMin < 0) {
      throw new CouponServiceError(400, 'INVALID_MIN_ORDER', '최소 구매 금액은 0원 이상의 정수로 입력해 주세요.')
    }
    minOrderAmount = parsedMin
  }

  const issueType = typeof input.issue_type === 'string' ? (input.issue_type as CouponIssueType) : null
  if (!issueType || !VALID_ISSUE_TYPES.has(issueType)) {
    throw new CouponServiceError(400, 'INVALID_ISSUE_TYPE', '올바른 쿠폰 발급 방식을 선택해 주세요.')
  }

  const rawCode = normalizeCouponCode(typeof input.code === 'string' ? input.code : '')
  if (issueType === 'code' && !rawCode) {
    throw new CouponServiceError(400, 'CODE_REQUIRED', '쿠폰 코드 방식은 쿠폰 코드를 입력하거나 자동 생성해 주세요.')
  }
  if (rawCode && !/^[A-Z0-9_-]{3,40}$/.test(rawCode)) {
    throw new CouponServiceError(
      400,
      'INVALID_CODE_FORMAT',
      '쿠폰 코드는 영문 대문자, 숫자, 하이픈(-), 밑줄(_)만 사용하여 3~40자로 입력해 주세요.'
    )
  }

  const rawAudience = input.target_audience === 'all' ? 'all' : 'member'
  if (rawAudience === 'all' && issueType !== 'code') {
    throw new CouponServiceError(
      400,
      'GUEST_ONLY_CODE_TYPE',
      '비회원 사용 가능 설정은 쿠폰 코드 방식에서만 선택할 수 있습니다.'
    )
  }

  const applyScope = typeof input.apply_scope === 'string' ? (input.apply_scope as CouponApplyScope) : 'all'
  if (!VALID_APPLY_SCOPES.has(applyScope)) {
    throw new CouponServiceError(400, 'INVALID_APPLY_SCOPE', '올바른 적용 상품 범위를 선택해 주세요.')
  }

  const applicableProductIds = Array.isArray(input.applicable_product_ids)
    ? Array.from(
        new Set(
          input.applicable_product_ids
            .map((v) => (typeof v === 'string' ? v.trim() : ''))
            .filter((v) => UUID_REGEX.test(v))
        )
      )
    : []

  const applicableProductTypes = Array.isArray(input.applicable_product_types)
    ? Array.from(
        new Set(
          input.applicable_product_types
            .map((v) => (typeof v === 'string' ? v.trim() : ''))
            .filter((v) => VALID_PRODUCT_TYPES.has(v))
        )
      )
    : []

  if (applyScope === 'products' && applicableProductIds.length === 0) {
    throw new CouponServiceError(400, 'PRODUCTS_REQUIRED', '적용할 상품을 1개 이상 선택해 주세요.')
  }
  if (applyScope === 'product_types' && applicableProductTypes.length === 0) {
    throw new CouponServiceError(400, 'PRODUCT_TYPES_REQUIRED', '적용할 상품 유형을 1개 이상 선택해 주세요.')
  }

  let totalQuantity: number | null = null
  if (input.total_quantity !== null && input.total_quantity !== undefined && input.total_quantity !== '') {
    const parsedQty = Number(input.total_quantity)
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      throw new CouponServiceError(400, 'INVALID_TOTAL_QUANTITY', '발급 가능 수량은 1 이상의 정수이거나 비워 두어야 합니다.')
    }
    totalQuantity = parsedQty
  }

  const perUserLimit =
    input.per_user_limit === null || input.per_user_limit === undefined || input.per_user_limit === ''
      ? 1
      : Number(input.per_user_limit)
  if (!Number.isInteger(perUserLimit) || perUserLimit <= 0 || perUserLimit > 100) {
    throw new CouponServiceError(400, 'INVALID_PER_USER_LIMIT', '고객별 사용 가능 횟수는 1~100 사이 정수로 입력해 주세요.')
  }

  const validityType: CouponValidityType =
    input.validity_type === 'days_after_issue' ? 'days_after_issue' : 'fixed_period'

  if (validityType === 'days_after_issue' && rawAudience === 'all') {
    throw new CouponServiceError(
      400,
      'INVALID_VALIDITY_FOR_GUEST',
      '비회원 공용 쿠폰은 기간 고정 방식만 사용할 수 있습니다.'
    )
  }

  let startsAt: string | null = null
  let endsAt: string | null = null
  let validDays: number | null = null

  if (validityType === 'fixed_period') {
    startsAt = parseOptionalIso(input.starts_at, '사용 시작일')
    endsAt = parseOptionalIso(input.ends_at, '사용 종료일')
    if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
      throw new CouponServiceError(400, 'INVALID_PERIOD', '사용 종료일은 사용 시작일보다 이후여야 합니다.')
    }
  } else {
    const parsedDays = Number(input.valid_days)
    if (!Number.isInteger(parsedDays) || parsedDays <= 0 || parsedDays > 3650) {
      throw new CouponServiceError(400, 'INVALID_VALID_DAYS', '발급일 기준 유효기간은 1일 ~ 3,650일 사이 정수로 입력해 주세요.')
    }
    validDays = parsedDays
  }

  const campaignTag =
    typeof input.campaign_tag === 'string' && input.campaign_tag.trim()
      ? input.campaign_tag.trim().slice(0, 80)
      : null

  return {
    name,
    code: rawCode || null,
    description,
    discount_type: discountType,
    discount_value: discountValue,
    max_discount_amount: maxDiscountAmount,
    min_order_amount: minOrderAmount,
    issue_type: issueType,
    target_audience: rawAudience,
    apply_scope: applyScope,
    applicable_product_ids: applyScope === 'products' ? applicableProductIds : [],
    applicable_product_types: applyScope === 'product_types' ? applicableProductTypes : [],
    allow_sale_overlap: Boolean(input.allow_sale_overlap),
    allow_bundle: Boolean(input.allow_bundle),
    allow_addon: Boolean(input.allow_addon),
    total_quantity: totalQuantity,
    per_user_limit: perUserLimit,
    validity_type: validityType,
    starts_at: startsAt,
    ends_at: endsAt,
    valid_days: validDays,
    restore_on_full_cancel: input.restore_on_full_cancel === undefined ? true : Boolean(input.restore_on_full_cancel),
    is_active: input.is_active === undefined ? true : Boolean(input.is_active),
    campaign_tag: campaignTag,
  }
}

/**
 * 회원의 정상 결제 완료(미환불) 구매 건수 조회 — 첫 구매/재구매 서버 판별 기준
 */
export async function countCompletedPurchasesForUser(
  userId: string,
  serverIsTest: boolean
): Promise<number> {
  const admin = createSupabaseAdminClient()
  const { count, error } = await admin
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('is_test', serverIsTest)
    .in('order_status', ['paid', 'completed'])
    .not('refund_status', 'in', '(refunded,full_refunded)')

  if (error) {
    throw new Error(`Failed to check purchase history: ${error.message}`)
  }
  return count ?? 0
}

export interface EvaluatedCouponForOrder {
  couponId: string
  userCouponId: string | null
  couponName: string
  couponCode: string | null
  discountType: CouponDiscountType
  discountValue: number
  maxDiscountAmount: number | null
  eligibleSubtotal: number
  discountAmount: number
  finalTotalAmount: number
  itemAllocations: CouponItemAllocation[]
  isFirstPurchase: boolean
  isRepurchase: boolean
}

export async function evaluateCouponForCheckout(params: {
  buyerType: 'member' | 'guest'
  userId: string | null
  couponCode?: string | null
  userCouponId?: string | null
  items: CouponDiscountItemInput[]
  subtotalAmount: number
  shippingFee: number
  serverIsTest: boolean
}): Promise<EvaluatedCouponForOrder> {
  const admin = createSupabaseAdminClient()
  const nowMs = Date.now()

  const normalizedCode = normalizeCouponCode(params.couponCode)
  const cleanUserCouponId =
    typeof params.userCouponId === 'string' && UUID_REGEX.test(params.userCouponId.trim())
      ? params.userCouponId.trim()
      : null

  if (!normalizedCode && !cleanUserCouponId) {
    throw new CouponServiceError(400, 'COUPON_REQUIRED', '쿠폰 코드를 입력하거나 보유 쿠폰을 선택해 주세요.')
  }

  let coupon: CouponRecord | null = null
  let userCoupon: UserCouponRecord | null = null

  if (cleanUserCouponId) {
    if (params.buyerType !== 'member' || !params.userId) {
      throw new CouponServiceError(401, 'MEMBER_REQUIRED', '보유 쿠폰은 로그인한 회원만 사용할 수 있습니다.')
    }

    const { data: ucRow, error: ucErr } = await admin
      .from('user_coupons')
      .select('*')
      .eq('id', cleanUserCouponId)
      .maybeSingle()

    if (ucErr) throw new Error(ucErr.message)
    if (!ucRow || ucRow.user_id !== params.userId) {
      throw new CouponServiceError(404, 'COUPON_NOT_FOUND', '보유 중인 쿠폰을 찾을 수 없습니다.')
    }

    userCoupon = ucRow as UserCouponRecord
    if (userCoupon.status === 'used') {
      throw new CouponServiceError(400, 'COUPON_ALREADY_USED', '이미 사용한 쿠폰입니다.')
    }
    if (userCoupon.status === 'reserved') {
      throw new CouponServiceError(400, 'COUPON_RESERVED', '현재 다른 결제에서 사용 중인 쿠폰입니다.')
    }
    if (userCoupon.status === 'revoked') {
      throw new CouponServiceError(400, 'COUPON_REVOKED', '사용이 중지된 쿠폰입니다.')
    }
    if (userCoupon.status === 'expired' || (userCoupon.expires_at && Date.parse(userCoupon.expires_at) <= nowMs)) {
      throw new CouponServiceError(400, 'COUPON_EXPIRED', '사용 기간이 종료된 쿠폰입니다.')
    }

    const { data: cRow, error: cErr } = await admin
      .from('coupons')
      .select('*')
      .eq('id', userCoupon.coupon_id)
      .maybeSingle()
    if (cErr) throw new Error(cErr.message)
    coupon = (cRow as CouponRecord | null) ?? null
  } else {
    const { data: cRow, error: cErr } = await admin
      .from('coupons')
      .select('*')
      .ilike('code', normalizedCode)
      .maybeSingle()
    if (cErr) throw new Error(cErr.message)
    coupon = (cRow as CouponRecord | null) ?? null

    if (coupon && params.buyerType === 'member' && params.userId) {
      // 회원이 코드를 입력했을 때 해당 쿠폰의 사용 가능한 발급본이 있으면 자동 연결
      const { data: existingUc } = await admin
        .from('user_coupons')
        .select('*')
        .eq('coupon_id', coupon.id)
        .eq('user_id', params.userId)
        .eq('status', 'available')
        .order('expires_at', { ascending: true, nullsFirst: false })
        .limit(1)
        .maybeSingle()
      if (existingUc) {
        userCoupon = existingUc as UserCouponRecord
      }
    }
  }

  if (!coupon) {
    throw new CouponServiceError(404, 'COUPON_NOT_FOUND', '유효하지 않은 쿠폰입니다. 쿠폰 코드를 다시 확인해 주세요.')
  }

  if (!coupon.is_active || coupon.is_archived) {
    throw new CouponServiceError(400, 'COUPON_INACTIVE', '현재 사용할 수 없는 쿠폰입니다.')
  }

  // 비회원 사용 권한 검증
  if (params.buyerType === 'guest') {
    if (coupon.target_audience !== 'all' || coupon.issue_type !== 'code') {
      throw new CouponServiceError(403, 'MEMBER_ONLY_COUPON', '회원 전용 쿠폰입니다. 로그인 후 이용해 주세요.')
    }
  }

  // 발급 전용 쿠폰(신규가입 자동 / 직접 발급)은 보유 발급본(user_coupon)이 있어야 사용 가능
  if ((coupon.issue_type === 'signup_auto' || coupon.issue_type === 'direct') && !userCoupon) {
    throw new CouponServiceError(403, 'COUPON_NOT_ISSUED', '발급받은 회원만 사용할 수 있는 쿠폰입니다.')
  }

  // 기간 검증
  if (coupon.validity_type === 'fixed_period') {
    if (coupon.starts_at && nowMs < Date.parse(coupon.starts_at)) {
      throw new CouponServiceError(400, 'COUPON_NOT_STARTED', '아직 사용 기간이 시작되지 않은 쿠폰입니다.')
    }
    if (coupon.ends_at && nowMs >= Date.parse(coupon.ends_at)) {
      throw new CouponServiceError(400, 'COUPON_EXPIRED', '사용 기간이 종료된 쿠폰입니다.')
    }
  } else if (userCoupon?.expires_at && nowMs >= Date.parse(userCoupon.expires_at)) {
    throw new CouponServiceError(400, 'COUPON_EXPIRED', '사용 기간이 종료된 쿠폰입니다.')
  }

  // 총 수량 제한 검증 (예약 + 사용 완료)
  if (coupon.total_quantity !== null) {
    const { count: totalUsedCount, error: qtyErr } = await admin
      .from('coupon_redemptions')
      .select('id', { count: 'exact', head: true })
      .eq('coupon_id', coupon.id)
      .in('status', ['reserved', 'used'])
    if (qtyErr) throw new Error(qtyErr.message)
    if ((totalUsedCount ?? 0) >= coupon.total_quantity) {
      throw new CouponServiceError(400, 'COUPON_EXHAUSTED', '선착순 사용 수량이 모두 소진된 쿠폰입니다.')
    }
  }

  // 회원별 사용 횟수 및 첫 구매/재구매 자격 검증
  let isFirstPurchase = false
  let isRepurchase = false

  if (params.buyerType === 'member' && params.userId) {
    const { count: userUsedCount, error: userCntErr } = await admin
      .from('coupon_redemptions')
      .select('id', { count: 'exact', head: true })
      .eq('coupon_id', coupon.id)
      .eq('user_id', params.userId)
      .in('status', ['reserved', 'used'])
    if (userCntErr) throw new Error(userCntErr.message)
    if ((userUsedCount ?? 0) >= coupon.per_user_limit) {
      throw new CouponServiceError(400, 'COUPON_ALREADY_USED', '이미 사용한 쿠폰입니다.')
    }

    const completedCount = await countCompletedPurchasesForUser(params.userId, params.serverIsTest)
    isFirstPurchase = completedCount === 0
    isRepurchase = completedCount >= 1

    if (coupon.issue_type === 'first_purchase' && !isFirstPurchase) {
      throw new CouponServiceError(400, 'NOT_FIRST_PURCHASE', '첫 구매 고객만 사용할 수 있는 쿠폰입니다.')
    }
    if (coupon.issue_type === 'repurchase' && !isRepurchase) {
      throw new CouponServiceError(400, 'NOT_REPURCHASE', '기존 구매 이력이 있는 재구매 고객만 사용할 수 있는 쿠폰입니다.')
    }
  } else {
    if (coupon.issue_type === 'first_purchase' || coupon.issue_type === 'repurchase') {
      throw new CouponServiceError(403, 'MEMBER_ONLY_COUPON', '회원 로그인 후 사용할 수 있는 쿠폰입니다.')
    }
  }

  // 할인 금액 계산
  const calc = calculateCouponDiscount({
    policy: {
      discountType: coupon.discount_type,
      discountValue: coupon.discount_value,
      maxDiscountAmount: coupon.max_discount_amount,
      minOrderAmount: coupon.min_order_amount,
      applyScope: coupon.apply_scope,
      applicableProductIds: coupon.applicable_product_ids || [],
      applicableProductTypes: coupon.applicable_product_types || [],
      allowSaleOverlap: coupon.allow_sale_overlap,
      allowBundle: coupon.allow_bundle,
      allowAddon: coupon.allow_addon,
    },
    items: params.items,
    subtotalAmount: params.subtotalAmount,
    shippingFee: params.shippingFee,
  })

  if (!calc.eligible) {
    throw new CouponServiceError(400, calc.reasonCode || 'COUPON_INELIGIBLE', calc.reasonMessage || '쿠폰을 적용할 수 없습니다.')
  }

  return {
    couponId: coupon.id,
    userCouponId: userCoupon?.id ?? null,
    couponName: coupon.name,
    couponCode: coupon.code,
    discountType: coupon.discount_type,
    discountValue: coupon.discount_value,
    maxDiscountAmount: coupon.max_discount_amount,
    eligibleSubtotal: calc.eligibleSubtotal,
    discountAmount: calc.discountAmount,
    finalTotalAmount: calc.finalTotalAmount,
    itemAllocations: calc.itemAllocations,
    isFirstPurchase,
    isRepurchase,
  }
}

export async function reserveCouponForOrder(params: {
  orderId: string
  evaluated: EvaluatedCouponForOrder
  userId: string | null
  buyerType: 'member' | 'guest'
  customerEmail: string
}) {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin.rpc('reserve_coupon_for_order', {
    p_order_id: params.orderId,
    p_coupon_id: params.evaluated.couponId,
    p_user_coupon_id: params.evaluated.userCouponId,
    p_user_id: params.userId,
    p_buyer_type: params.buyerType,
    p_customer_email: params.customerEmail,
    p_discount_amount: params.evaluated.discountAmount,
    p_final_total_amount: params.evaluated.finalTotalAmount,
    p_item_allocations: params.evaluated.itemAllocations,
    p_is_first_purchase: params.evaluated.isFirstPurchase,
    p_is_repurchase: params.evaluated.isRepurchase,
  })

  if (error) {
    const msg = error.message || ''
    if (msg.includes('COUPON_QUANTITY_EXHAUSTED')) {
      throw new CouponServiceError(409, 'COUPON_EXHAUSTED', '선착순 사용 수량이 모두 소진된 쿠폰입니다.')
    }
    if (msg.includes('FIRST_PURCHASE_COUPON_ALREADY_USED')) {
      throw new CouponServiceError(409, 'FIRST_PURCHASE_COUPON_ALREADY_USED', '첫 구매 전용 쿠폰은 이미 다른 주문에서 사용 중이거나 사용 완료되었습니다.')
    }
    if (msg.includes('COUPON_USER_LIMIT_REACHED') || msg.includes('USER_COUPON_UNAVAILABLE')) {
      throw new CouponServiceError(409, 'COUPON_ALREADY_USED', '이미 사용 중이거나 사용한 쿠폰입니다.')
    }
    if (msg.includes('COUPON_EXPIRED')) {
      throw new CouponServiceError(400, 'COUPON_EXPIRED', '사용 기간이 종료된 쿠폰입니다.')
    }
    if (msg.includes('COUPON_INACTIVE')) {
      throw new CouponServiceError(400, 'COUPON_INACTIVE', '현재 사용할 수 없는 쿠폰입니다.')
    }
    throw new Error(`reserve_coupon_for_order failed: ${msg}`)
  }

  return data
}

export async function confirmCouponForOrderSafe(orderId: string): Promise<void> {
  try {
    const admin = createSupabaseAdminClient()
    const { error } = await admin.rpc('confirm_coupon_for_order', { p_order_id: orderId })
    if (error && !error.message.includes('Could not find the function')) {
      console.error('[confirmCouponForOrderSafe] RPC error:', error.message)
    }
  } catch (err) {
    console.error('[confirmCouponForOrderSafe] Unexpected error:', err instanceof Error ? err.message : 'unknown')
  }
}

export async function releaseCouponForOrderSafe(orderId: string, reason = 'payment_cancelled'): Promise<void> {
  try {
    const admin = createSupabaseAdminClient()
    const { error } = await admin.rpc('release_coupon_for_order', {
      p_order_id: orderId,
      p_reason: reason,
    })
    if (error && !error.message.includes('Could not find the function')) {
      console.error('[releaseCouponForOrderSafe] RPC error:', error.message)
    }
  } catch (err) {
    console.error('[releaseCouponForOrderSafe] Unexpected error:', err instanceof Error ? err.message : 'unknown')
  }
}

export async function restoreCouponOnFullRefundSafe(orderId: string, reason = 'full_refund'): Promise<void> {
  try {
    const admin = createSupabaseAdminClient()
    const { error } = await admin.rpc('restore_coupon_on_full_refund', {
      p_order_id: orderId,
      p_reason: reason,
    })
    if (error && !error.message.includes('Could not find the function')) {
      console.error('[restoreCouponOnFullRefundSafe] RPC error:', error.message)
    }
  } catch (err) {
    console.error('[restoreCouponOnFullRefundSafe] Unexpected error:', err instanceof Error ? err.message : 'unknown')
  }
}

function computeUserCouponExpiresAt(coupon: Pick<CouponRecord, 'validity_type' | 'ends_at' | 'valid_days'>, issuedAtMs: number): string | null {
  if (coupon.validity_type === 'days_after_issue' && coupon.valid_days) {
    return new Date(issuedAtMs + coupon.valid_days * 24 * 60 * 60 * 1000).toISOString()
  }
  return coupon.ends_at ?? null
}

/**
 * 신규 회원가입 완료 시 활성화된 signup_auto 쿠폰 자동 발급 (비차단 · 멱등)
 * - 기존 회원 소급 발급 금지: 회원 가입일(user.created_at)이 쿠폰 생성일 이후이고, 최근 24시간 이내 가입한 신규 회원에게만 발급
 * - DB uq_user_coupons_signup_auto 유니크 인덱스로 중복 발급 100% 차단
 */
export async function issueSignupAutoCouponsSafe(user: {
  id: string
  created_at?: string | null
}): Promise<{
  issuedCount: number
  issuedCoupons: Array<{ name: string; benefitLabel: string; expiresLabel: string }>
}> {
  try {
    if (!user?.id) return { issuedCount: 0, issuedCoupons: [] }

    const admin = createSupabaseAdminClient()
    const nowMs = Date.now()
    let resolvedCreatedAt = user.created_at || null
    if (!resolvedCreatedAt) {
      const { data: authUser } = await admin.auth.admin.getUserById(user.id).catch(() => ({ data: null }))
      resolvedCreatedAt = authUser?.user?.created_at || null
    }
    const userCreatedMs = resolvedCreatedAt ? Date.parse(resolvedCreatedAt) : nowMs
    // 24시간 이전 가입 회원은 기존 회원으로 간주하여 소급 발급하지 않음
    if (Number.isFinite(userCreatedMs) && nowMs - userCreatedMs > 24 * 60 * 60 * 1000) {
      return { issuedCount: 0, issuedCoupons: [] }
    }

    const { data: coupons, error } = await admin
      .from('coupons')
      .select('*')
      .eq('issue_type', 'signup_auto')
      .eq('is_active', true)
      .eq('is_archived', false)

    if (error) {
      if (error.message.includes('does not exist') || error.message.includes('schema cache')) {
        return { issuedCount: 0, issuedCoupons: [] }
      }
      console.error('[issueSignupAutoCouponsSafe] query error:', error.message)
      return { issuedCount: 0, issuedCoupons: [] }
    }

    let issuedCount = 0
    const issuedCoupons: Array<{ name: string; benefitLabel: string; expiresLabel: string }> = []
    for (const raw of (coupons || []) as CouponRecord[]) {
      // 기존 회원 소급 발급 차단: 쿠폰 생성 시각 이전 가입자는 제외
      const couponCreatedMs = Date.parse(raw.created_at)
      if (Number.isFinite(userCreatedMs) && Number.isFinite(couponCreatedMs) && userCreatedMs < couponCreatedMs) {
        continue
      }
      // 기간 고정 쿠폰이 이미 종료되었거나 아직 시작 전이면 제외
      if (raw.validity_type === 'fixed_period') {
        if (raw.starts_at && nowMs < Date.parse(raw.starts_at)) continue
        if (raw.ends_at && nowMs >= Date.parse(raw.ends_at)) continue
      }

      // 총 발급 수량 제한 확인
      if (raw.total_quantity !== null) {
        const { count: issuedTotal } = await admin
          .from('user_coupons')
          .select('id', { count: 'exact', head: true })
          .eq('coupon_id', raw.id)
        if ((issuedTotal ?? 0) >= raw.total_quantity) continue
      }

      const expiresAt = computeUserCouponExpiresAt(raw, nowMs)
      const { error: insertErr } = await admin.from('user_coupons').insert({
        coupon_id: raw.id,
        user_id: user.id,
        issue_source: 'signup_auto',
        status: 'available',
        issued_at: new Date(nowMs).toISOString(),
        expires_at: expiresAt,
      })

      if (!insertErr) {
        issuedCount++
        issuedCoupons.push({
          name: raw.name,
          benefitLabel: formatCouponBenefit(raw.discount_type, raw.discount_value, raw.max_discount_amount),
          expiresLabel: expiresAt ? `${formatKstDateShort(expiresAt)} 까지` : '기한 제한 없음',
        })
      } else if (!insertErr.message.includes('duplicate key') && !insertErr.message.includes('uq_user_coupons_signup_auto')) {
        console.error('[issueSignupAutoCouponsSafe] insert error:', insertErr.message)
      }
    }

    return { issuedCount, issuedCoupons }
  } catch (err) {
    console.error('[issueSignupAutoCouponsSafe] unexpected error:', err instanceof Error ? err.message : 'unknown')
    return { issuedCount: 0, issuedCoupons: [] }
  }
}

/**
 * 관리자 특정 회원 직접 발급 (단일/복수 회원)
 */
export async function issueCouponToMembers(params: {
  couponId: string
  userIds: string[]
  adminUserId: string
  issueSource?: 'direct' | 'repurchase' | 'campaign'
  memo?: string | null
}) {
  const admin = createSupabaseAdminClient()
  const uniqueUserIds = Array.from(new Set(params.userIds.filter((id) => UUID_REGEX.test(id))))
  if (uniqueUserIds.length === 0) {
    throw new CouponServiceError(400, 'NO_USERS_SELECTED', '쿠폰을 발급할 회원을 1명 이상 선택해 주세요.')
  }

  const { data: cRow, error: cErr } = await admin
    .from('coupons')
    .select('*')
    .eq('id', params.couponId)
    .maybeSingle()

  if (cErr) throw new Error(cErr.message)
  if (!cRow) {
    throw new CouponServiceError(404, 'COUPON_NOT_FOUND', '쿠폰을 찾을 수 없습니다.')
  }
  const coupon = cRow as CouponRecord
  if (!coupon.is_active || coupon.is_archived) {
    throw new CouponServiceError(400, 'COUPON_INACTIVE', '비활성화되었거나 보관된 쿠폰은 발급할 수 없습니다.')
  }

  const nowMs = Date.now()
  if (coupon.validity_type === 'fixed_period' && coupon.ends_at && nowMs >= Date.parse(coupon.ends_at)) {
    throw new CouponServiceError(400, 'COUPON_EXPIRED', '사용 기간이 이미 종료된 쿠폰은 발급할 수 없습니다.')
  }

  // 첫 구매 / 재구매 전용 쿠폰은 서버에서 실제 구매 이력 자격을 검증 (정책 우회 차단)
  if (coupon.issue_type === 'first_purchase' || coupon.issue_type === 'repurchase') {
    const serverIsTest =
      process.env.PORTONE_TEST_MODE === 'true' ||
      process.env.NEXT_PUBLIC_PAYMENT_TEST_MODE === 'true'
    for (const uid of uniqueUserIds) {
      const completedCount = await countCompletedPurchasesForUser(uid, serverIsTest)
      if (coupon.issue_type === 'first_purchase' && completedCount > 0) {
        throw new CouponServiceError(
          400,
          'NOT_FIRST_PURCHASE',
          '선택한 회원 중 이미 구매 이력이 있는 회원이 포함되어 있어 첫 구매 전용 쿠폰을 발급할 수 없습니다.'
        )
      }
      if (coupon.issue_type === 'repurchase' && completedCount === 0) {
        throw new CouponServiceError(
          400,
          'NOT_REPURCHASE',
          '선택한 회원 중 기존 구매 이력이 없는 회원이 포함되어 있어 재구매 전용 쿠폰을 발급할 수 없습니다.'
        )
      }
    }
  }

  // 기존 미사용(available/reserved) 보유 중복 방지
  const { data: existingRows } = await admin
    .from('user_coupons')
    .select('user_id')
    .eq('coupon_id', coupon.id)
    .in('user_id', uniqueUserIds)
    .in('status', ['available', 'reserved'])

  const alreadyHolding = new Set((existingRows || []).map((r: { user_id: string }) => r.user_id))
  const toIssue = uniqueUserIds.filter((uid) => !alreadyHolding.has(uid))

  if (toIssue.length === 0) {
    return { issuedCount: 0, skippedCount: uniqueUserIds.length, coupon, issuedRows: [] }
  }

  if (coupon.total_quantity !== null) {
    const { count: currentIssued } = await admin
      .from('user_coupons')
      .select('id', { count: 'exact', head: true })
      .eq('coupon_id', coupon.id)
    if ((currentIssued ?? 0) + toIssue.length > coupon.total_quantity) {
      throw new CouponServiceError(
        400,
        'QUANTITY_EXCEEDED',
        `발급 가능 수량(${coupon.total_quantity}개)을 초과하여 발급할 수 없습니다.`
      )
    }
  }

  const expiresAt = computeUserCouponExpiresAt(coupon, nowMs)
  const rowsToInsert = toIssue.map((uid) => ({
    coupon_id: coupon.id,
    user_id: uid,
    issue_source: params.issueSource || (coupon.issue_type === 'repurchase' ? 'repurchase' : 'direct'),
    status: 'available',
    issued_at: new Date(nowMs).toISOString(),
    expires_at: expiresAt,
    issued_by: params.adminUserId,
    memo: params.memo ? params.memo.trim().slice(0, 200) : null,
  }))

  const { data: insertedRows, error: insertErr } = await admin
    .from('user_coupons')
    .insert(rowsToInsert)
    .select('id, user_id, expires_at')
  if (insertErr) throw new Error(insertErr.message)

  return {
    issuedCount: (insertedRows || []).length,
    skippedCount: uniqueUserIds.length - (insertedRows || []).length,
    coupon,
    issuedRows: ((insertedRows || []) as Array<{ id: string; user_id: string; expires_at: string | null }>).map(
      (r) => ({
        userCouponId: r.id,
        userId: r.user_id,
        expiresAt: r.expires_at,
      })
    ),
  }
}

export interface MyCouponViewItem {
  userCouponId: string
  couponId: string
  name: string
  code: string | null
  description: string | null
  discountType: CouponDiscountType
  discountValue: number
  maxDiscountAmount: number | null
  minOrderAmount: number
  applyScope: CouponApplyScope
  applicableProductNames: string[]
  applicableProductTypes: string[]
  allowSaleOverlap: boolean
  allowBundle: boolean
  allowAddon: boolean
  issueType: CouponIssueType
  issueSource: string
  status: UserCouponStatus
  issuedAt: string
  startsAt: string | null
  expiresAt: string | null
  usedAt: string | null
}

const STATUS_SORT_ORDER: Record<UserCouponStatus, number> = {
  available: 0,
  reserved: 1,
  used: 2,
  expired: 3,
  revoked: 4,
}

export async function listMyCoupons(userId: string): Promise<MyCouponViewItem[]> {
  const admin = createSupabaseAdminClient()
  const nowMs = Date.now()

  const { data: ucRows, error: ucErr } = await admin
    .from('user_coupons')
    .select('*')
    .eq('user_id', userId)
    .order('issued_at', { ascending: false })
    .limit(200)

  if (ucErr) {
    if (ucErr.message.includes('does not exist') || ucErr.message.includes('schema cache')) {
      return []
    }
    throw new Error(ucErr.message)
  }

  const rows = (ucRows || []) as UserCouponRecord[]
  if (rows.length === 0) return []

  const couponIds = Array.from(new Set(rows.map((r) => r.coupon_id)))
  const { data: couponRows, error: cErr } = await admin
    .from('coupons')
    .select('*')
    .in('id', couponIds)
  if (cErr) throw new Error(cErr.message)

  const couponMap = new Map<string, CouponRecord>()
  const allProductIds = new Set<string>()
  for (const c of (couponRows || []) as CouponRecord[]) {
    couponMap.set(c.id, c)
    for (const pid of c.applicable_product_ids || []) {
      allProductIds.add(pid)
    }
  }

  const productNameMap = new Map<string, string>()
  if (allProductIds.size > 0) {
    const { data: prodRows } = await admin
      .from('products')
      .select('id, name')
      .in('id', Array.from(allProductIds))
    for (const p of (prodRows || []) as Array<{ id: string; name: string }>) {
      productNameMap.set(p.id, p.name)
    }
  }

  const result: MyCouponViewItem[] = []
  for (const uc of rows) {
    const c = couponMap.get(uc.coupon_id)
    if (!c) continue

    let effectiveStatus: UserCouponStatus = uc.status
    const effectiveExpiresAt =
      uc.expires_at ?? (c.validity_type === 'fixed_period' ? c.ends_at : null)

    if (effectiveStatus === 'available') {
      if (!c.is_active || c.is_archived) {
        effectiveStatus = 'revoked'
      } else if (effectiveExpiresAt && Date.parse(effectiveExpiresAt) <= nowMs) {
        effectiveStatus = 'expired'
      }
    }

    result.push({
      userCouponId: uc.id,
      couponId: c.id,
      name: c.name,
      code: c.code,
      description: c.description,
      discountType: c.discount_type,
      discountValue: c.discount_value,
      maxDiscountAmount: c.max_discount_amount,
      minOrderAmount: c.min_order_amount,
      applyScope: c.apply_scope,
      applicableProductNames: (c.applicable_product_ids || [])
        .map((pid) => productNameMap.get(pid))
        .filter((v): v is string => Boolean(v)),
      applicableProductTypes: c.applicable_product_types || [],
      allowSaleOverlap: c.allow_sale_overlap,
      allowBundle: c.allow_bundle,
      allowAddon: c.allow_addon,
      issueType: c.issue_type,
      issueSource: uc.issue_source,
      status: effectiveStatus,
      issuedAt: uc.issued_at,
      startsAt: c.validity_type === 'fixed_period' ? c.starts_at : null,
      expiresAt: effectiveExpiresAt,
      usedAt: uc.used_at,
    })
  }

  result.sort((a, b) => {
    const orderDiff = STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status]
    if (orderDiff !== 0) return orderDiff
    return Date.parse(b.issuedAt) - Date.parse(a.issuedAt)
  })

  return result
}
