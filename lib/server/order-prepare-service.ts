import crypto from 'crypto'
import {
  calculateShippingFee,
  DEFAULT_SHIPPING_POLICY,
  resolveEffectiveProductPricing,
  type ShippingPolicy,
} from '../pricing'
import {
  ProductOptionAddonError,
  resolveProductOptionChoice,
  type ProductAddonRecord,
  type ProductOptionRecord,
} from './product-options-addons-service'
import type { CouponDiscountItemInput } from '../coupon'
import { CouponServiceError, type EvaluatedCouponForOrder } from './coupons-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/order-prepare-service must only be used on the server')
}

export interface ProductRecord {
  id: string
  product_id: string | null
  slug: string | null
  name: string
  price: number
  sale_price?: number | null
  is_sale_active?: boolean | null
  sale_start_at?: string | null
  sale_end_at?: string | null
  type: string
  is_active: boolean
  options?: unknown
  requires_partner_info?: boolean | null
}

export interface EbookRecord {
  id: string
  slug: string
  product_id: string | null
  title: string
  version: string
  is_active: boolean
}

export interface BundleItemSnapshot {
  ebook_id: string
  slug: string
  title: string
  version: string
}

export interface OrderItemInput {
  productId: string
  quantity: number
  optionName?: string
  optionId?: string
  bundleProductId?: string
  isAddon?: boolean
  parentProductId?: string
  addonId?: string
}

export interface ShippingAddressInput {
  receiverName: string
  receiverPhone?: string
  zipcode: string
  address: string
  detailAddress?: string
  deliveryNote?: string
}

export interface PrepareOrderInput {
  buyerType: 'member' | 'guest'
  paymentMethod?: 'card' | 'easy_pay' | 'bank_transfer_manual'
  customerName: string
  customerEmail: string
  customerPhone: string
  birthDate?: string
  birthTime?: string
  gender?: string
  calendarType?: 'solar' | 'lunar'
  isLeapMonth?: boolean
  partnerInfo?: Record<string, unknown> | null
  shippingMemo?: string
  shippingAddress?: ShippingAddressInput | null
  receiverName?: string
  receiverPhone?: string
  zipcode?: string
  address?: string
  detailAddress?: string
  deliveryNote?: string
  idempotencyKey?: string
  guestProof?: string
  depositorName?: string
  bankSnapshot?: {
    bankName: string
    bankAccount: string
    accountHolder: string
    paymentNotice: string
  } | null
  items: OrderItemInput[]
  expectedTotalAmount?: number
  couponCode?: string | null
  userCouponId?: string | null
}

export interface PreparedOrderItemSnapshot {
  product_id: string
  product_slug: string
  product_name: string
  product_type: string
  option_name: string | null
  option_id?: string | null
  option_price_delta?: number
  is_addon?: boolean
  parent_product_id?: string | null
  addon_id?: string | null
  original_unit_price?: number
  unit_price: number
  quantity: number
  line_total: number
  bundle_snapshot: BundleItemSnapshot[] | null
}

export interface AtomicCreateOrderParams {
  merchant_uid: string
  idempotency_key: string
  request_hash: string
  user_id: string | null
  buyer_type: 'member' | 'guest'
  customer_name: string
  customer_email: string
  customer_phone: string
  payment_method: 'card' | 'easy_pay' | 'bank_transfer_manual'
  subtotal_amount: number
  shipping_fee: number
  discount_amount: number
  total_amount: number
  is_test: boolean
  depositor_name: string | null
  bank_name: string | null
  bank_account: string | null
  account_holder: string | null
  bank_payment_notice: string | null
  product_id: string
  product_name: string
  product_title: string
  payment_name: string
  birth_date: string | null
  birth_time: string | null
  gender: string | null
  partner_info: Record<string, unknown> | null
  shipping_memo: string | null
  receiver_name: string | null
  receiver_phone: string | null
  zipcode: string | null
  address: string | null
  detail_address: string | null
  delivery_note: string | null
  guest_proof_hash: string | null
  guest_access_token_hash: string | null
  items: PreparedOrderItemSnapshot[]
}

export interface AtomicCreateOrderResult {
  deduplicated: boolean
  order_id: string
  merchant_uid: string
  payment_status: string
  order_status: string
  subtotal_amount: number
  shipping_fee: number
  total_amount: number
}

export interface OrderPrepareRepo {
  findProductByIdentifier(identifier: string): Promise<ProductRecord | null>
  findActiveEbookByProductId(productId: string): Promise<EbookRecord | null>
  findBundleEbooksByProductId(bundleProductId: string): Promise<EbookRecord[]>
  findProductOptionsByProductId?(productId: string): Promise<ProductOptionRecord[]>
  findActiveProductAddon?(baseProductId: string, addonProductId: string): Promise<ProductAddonRecord | null>
  getShippingPolicy?(): Promise<ShippingPolicy>
  getPhysicalShippingFeePolicy?(): Promise<number | null>
  isMultiReportPurchaseEnabled?(): Promise<boolean>
  evaluateCoupon?(params: {
    buyerType: 'member' | 'guest'
    userId: string | null
    couponCode?: string | null
    userCouponId?: string | null
    items: CouponDiscountItemInput[]
    subtotalAmount: number
    shippingFee: number
    serverIsTest: boolean
  }): Promise<EvaluatedCouponForOrder>
  reserveCoupon?(params: {
    orderId: string
    evaluated: EvaluatedCouponForOrder
    userId: string | null
    buyerType: 'member' | 'guest'
    customerEmail: string
  }): Promise<unknown>
  rollbackUnpaidOrder?(orderId: string): Promise<void>
  createOrderAtomic(params: AtomicCreateOrderParams): Promise<AtomicCreateOrderResult>
}

export class OrderPrepareError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface PrepareOrderSuccess {
  ok: true
  status: number
  deduplicated: boolean
  order: {
    orderId: string
    merchantUid: string
    paymentStatus: string
    orderStatus: string
    subtotalAmount: number
    shippingFee: number
    discountAmount?: number
    totalAmount: number
    appliedCoupon?: {
      couponId: string
      couponName: string
      couponCode: string | null
      discountAmount: number
    } | null
    items: PreparedOrderItemSnapshot[]
    guestAccessToken?: string
  }
}

export function generateMerchantUid(now = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase()
  return `BDH-${y}${m}${d}-${rand}`
}

export function hashGuestToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export function computeOrderRequestHash(payload: {
  buyerType: string
  customerEmail: string
  paymentMethod: string
  items: Array<{ product_id: string; quantity: number; option_name: string | null }>
  totalAmount: number
  couponId?: string | null
  discountAmount?: number
  shippingAddress?: {
    receiver_name: string
    zipcode: string
    address: string
    detail_address: string | null
  } | null
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex')
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function normalizePhone(phone: string): string {
  return phone.replace(/[^0-9]/g, '')
}

function isBundleProductType(type: string): boolean {
  return type === 'bundle' || type === 'digital_bundle'
}

export function isRestrictedRemoteShippingArea(zipcode: string, address: string): boolean {
  const cleanZip = zipcode.replace(/\s+/g, '')
  const cleanAddr = address.trim()
  if (/^(63\d{3}|402\d{2})$/.test(cleanZip)) {
    return true
  }
  return /(제주|울릉|도서산간)/.test(cleanAddr)
}

export async function prepareOrder(
  rawInput: unknown,
  authenticatedUser: { id: string; email?: string } | null,
  repo: OrderPrepareRepo
): Promise<PrepareOrderSuccess> {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new OrderPrepareError(400, 'INVALID_BODY', '요청 본문이 올바르지 않습니다.')
  }

  const input = rawInput as Partial<PrepareOrderInput>
  const buyerType = input.buyerType === 'member' ? 'member' : input.buyerType === 'guest' ? 'guest' : null
  if (!buyerType) {
    throw new OrderPrepareError(400, 'INVALID_BUYER_TYPE', '구매자 유형(member 또는 guest)이 올바르지 않습니다.')
  }

  // 회원 주문은 반드시 서버에서 인증된 사용자 ID만 사용
  if (buyerType === 'member' && !authenticatedUser) {
    throw new OrderPrepareError(401, 'UNAUTHORIZED', '회원 주문은 로그인 후 이용할 수 있습니다.')
  }

  const customerName = typeof input.customerName === 'string' ? input.customerName.trim() : ''
  const customerEmail = typeof input.customerEmail === 'string' ? input.customerEmail.trim() : ''
  const customerPhone = typeof input.customerPhone === 'string' ? normalizePhone(input.customerPhone) : ''

  if (!customerName || customerName.length > 80) {
    throw new OrderPrepareError(400, 'INVALID_CUSTOMER_NAME', '주문자 이름을 올바르게 입력해 주세요.')
  }
  if (!customerEmail || !isValidEmail(customerEmail)) {
    throw new OrderPrepareError(400, 'INVALID_CUSTOMER_EMAIL', '유효한 이메일 주소를 입력해 주세요.')
  }
  if (customerPhone.length < 9 || customerPhone.length > 12) {
    throw new OrderPrepareError(400, 'INVALID_CUSTOMER_PHONE', '유효한 연락처를 입력해 주세요.')
  }

  const paymentMethod = input.paymentMethod ?? 'card'
  if (!['card', 'easy_pay', 'bank_transfer_manual'].includes(paymentMethod)) {
    throw new OrderPrepareError(400, 'INVALID_PAYMENT_METHOD', '지원하지 않는 결제수단입니다.')
  }

  let depositorName: string | null = null
  let bankName: string | null = null
  let bankAccount: string | null = null
  let accountHolder: string | null = null
  let bankPaymentNotice: string | null = null

  if (paymentMethod === 'bank_transfer_manual') {
    depositorName = typeof input.depositorName === 'string' ? input.depositorName.trim().slice(0, 60) : ''
    if (!depositorName) {
      throw new OrderPrepareError(400, 'MISSING_DEPOSITOR_NAME', '무통장 입금자명을 입력해 주세요.')
    }
    const snap = input.bankSnapshot
    if (!snap || !snap.bankName?.trim() || !snap.bankAccount?.trim() || !snap.accountHolder?.trim()) {
      throw new OrderPrepareError(
        422,
        'BANK_TRANSFER_NOT_CONFIGURED',
        '무통장 입금 계좌가 설정되지 않아 주문을 생성할 수 없습니다.'
      )
    }
    bankName = snap.bankName.trim()
    bankAccount = snap.bankAccount.trim()
    accountHolder = snap.accountHolder.trim()
    bankPaymentNotice = snap.paymentNotice?.trim() || null
  }

  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 30) {
    throw new OrderPrepareError(400, 'INVALID_ITEMS', '주문 상품 목록이 올바르지 않습니다.')
  }

  const idempotencyKey =
    typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim()
      ? input.idempotencyKey.trim().slice(0, 128)
      : crypto.randomUUID()

  // 비회원 주문 멱등 재요청 시 별도 소유권 증명(guestProof) 필수
  let guestProofHash: string | null = null
  if (buyerType === 'guest') {
    const rawProof = typeof input.guestProof === 'string' ? input.guestProof.trim() : ''
    if (!rawProof || rawProof.length < 16) {
      throw new OrderPrepareError(
        400,
        'MISSING_GUEST_PROOF',
        '비회원 주문 요청에는 유효한 세션 증명(guestProof)이 필요합니다.'
      )
    }
    guestProofHash = hashGuestToken(rawProof)
  }

  const preparedItems: PreparedOrderItemSnapshot[] = []
  const couponDiscountItems: CouponDiscountItemInput[] = []
  let hasPhysicalProduct = false
  let reportItemCount = 0
  const reportProductIds = new Set<string>()
  let requiresPartnerInfoAny = false
  const multiReportEnabled = repo.isMultiReportPurchaseEnabled
    ? await repo.isMultiReportPurchaseEnabled()
    : false
  const addonCumulativeQty = new Map<string, number>()

  for (const rawItem of input.items) {
    if (!rawItem || typeof rawItem !== 'object') {
      throw new OrderPrepareError(400, 'INVALID_ITEM', '상품 항목 형식이 올바르지 않습니다.')
    }

    const rawProductId = typeof rawItem.productId === 'string' ? rawItem.productId.trim() : ''
    const rawBundleProductId =
      typeof rawItem.bundleProductId === 'string' ? rawItem.bundleProductId.trim() : ''
    const targetIdentifier = rawBundleProductId || rawProductId

    if (!targetIdentifier) {
      throw new OrderPrepareError(400, 'MISSING_PRODUCT_ID', '상품 ID가 누락되었습니다.')
    }

    const quantity = Number(rawItem.quantity)
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new OrderPrepareError(400, 'INVALID_QUANTITY', '수량은 1 이상 99 이하의 정수여야 합니다.')
    }

    const product = await repo.findProductByIdentifier(targetIdentifier)
    if (!product) {
      throw new OrderPrepareError(404, 'PRODUCT_NOT_FOUND', `존재하지 않는 상품입니다: ${targetIdentifier}`)
    }
    if (!product.is_active) {
      throw new OrderPrepareError(400, 'PRODUCT_INACTIVE', `현재 판매 중지된 상품입니다: ${product.name.trim()}`)
    }
    if (!Number.isInteger(product.price) || product.price <= 0) {
      throw new OrderPrepareError(422, 'INVALID_PRODUCT_PRICE', '상품 가격 정보가 올바르지 않습니다.')
    }

    if (product.type === 'physical') {
      hasPhysicalProduct = true
    }

    if (product.type === 'digital_report') {
      if (quantity !== 1) {
        throw new OrderPrepareError(
          422,
          'INVALID_REPORT_QUANTITY',
          '맞춤형 리포트는 항목당 1개만 구매할 수 있습니다.'
        )
      }
      if (reportProductIds.has(product.id)) {
        throw new OrderPrepareError(
          422,
          'DUPLICATE_REPORT_IN_ORDER',
          `동일한 리포트(${product.name.trim()})는 한 주문에 중복 선택할 수 없습니다. 다른 분의 리포트는 별도로 주문해 주세요.`
        )
      }
      reportProductIds.add(product.id)
      reportItemCount += 1
      if (reportItemCount > 1 && !multiReportEnabled) {
        throw new OrderPrepareError(
          422,
          'MULTIPLE_REPORTS_NOT_SUPPORTED',
          '맞춤형 리포트는 주문당 1종만 구매할 수 있습니다. 전자책과의 혼합 구매는 가능합니다.'
        )
      }
      if (product.requires_partner_info) {
        requiresPartnerInfoAny = true
      }
    }

    // 번들 또는 전자책 구성 검증 (미등록 시 임의 구성 금지, 주문 차단)
    let bundleSnapshot: BundleItemSnapshot[] | null = null
    const bundleEbooks = await repo.findBundleEbooksByProductId(product.id)

    if (isBundleProductType(product.type) || bundleEbooks.length > 0 || rawBundleProductId) {
      if (bundleEbooks.length === 0) {
        throw new OrderPrepareError(
          422,
          'BUNDLE_NOT_CONFIGURED',
          `번들 구성이 아직 등록되지 않아 주문할 수 없습니다: ${product.name.trim()}`
        )
      }
      const inactiveEbook = bundleEbooks.find((e) => !e.is_active)
      if (inactiveEbook) {
        throw new OrderPrepareError(
          422,
          'BUNDLE_ITEM_INACTIVE',
          `번들에 비활성 전자책이 포함되어 주문할 수 없습니다: ${inactiveEbook.title}`
        )
      }
      bundleSnapshot = bundleEbooks.map((e) => ({
        ebook_id: e.id,
        slug: e.slug,
        title: e.title,
        version: e.version,
      }))
    } else if (product.type === 'digital_ebook') {
      const ebook = await repo.findActiveEbookByProductId(product.id)
      if (!ebook) {
        throw new OrderPrepareError(
          422,
          'EBOOK_NOT_CONFIGURED',
          `전자책 파일 매핑이 아직 등록되지 않아 주문할 수 없습니다: ${product.name.trim()}`
        )
      }
      // 단품 전자책도 주문 당시 구매 대상을 스냅샷으로 확정
      bundleSnapshot = [
        {
          ebook_id: ebook.id,
          slug: ebook.slug,
          title: ebook.title,
          version: ebook.version,
        },
      ]
    }

    const pricing = resolveEffectiveProductPricing(product)
    const normalEffectivePrice = pricing.effectivePrice
    const isAddon = Boolean(rawItem.isAddon)
    let baseItemPrice = normalEffectivePrice
    let resolvedParentProductId: string | null = null
    let resolvedAddonId: string | null = null

    // 1) 추가 구매 상품 검증 (기본 상품 동반 필수, 자기 자신·연쇄 추가 구매 차단)
    if (isAddon) {
      const rawParentId = typeof rawItem.parentProductId === 'string' ? rawItem.parentProductId.trim() : ''
      if (!rawParentId) {
        throw new OrderPrepareError(
          400,
          'ADDON_REQUIRES_BASE_PRODUCT',
          `${product.name.trim()} 상품은 기본 상품과 함께 추가 구매해야 합니다.`
        )
      }
      const parentProduct = await repo.findProductByIdentifier(rawParentId)
      if (!parentProduct || !parentProduct.is_active) {
        throw new OrderPrepareError(
          400,
          'ADDON_BASE_PRODUCT_INVALID',
          '추가 구매의 기준이 되는 기본 상품을 확인할 수 없습니다.'
        )
      }
      if (parentProduct.id === product.id) {
        throw new OrderPrepareError(
          400,
          'SELF_ADDON_FORBIDDEN',
          '자기 자신을 추가 구매 상품으로 구매할 수 없습니다.'
        )
      }

      // 동일 주문 내에 해당 기본 상품이 일반(비-추가구매) 상품으로 실제 포함되었는지 확인
      let hasMatchingBaseInOrder = false
      for (const candidate of input.items) {
        if (candidate.isAddon) continue
        const candId =
          typeof candidate.bundleProductId === 'string' && candidate.bundleProductId.trim()
            ? candidate.bundleProductId.trim()
            : typeof candidate.productId === 'string'
            ? candidate.productId.trim()
            : ''
        if (!candId) continue
        if (
          candId === parentProduct.id ||
          candId === parentProduct.slug ||
          candId === parentProduct.product_id?.trim()
        ) {
          hasMatchingBaseInOrder = true
          break
        }
        const resolvedCand = await repo.findProductByIdentifier(candId)
        if (resolvedCand && resolvedCand.id === parentProduct.id) {
          hasMatchingBaseInOrder = true
          break
        }
      }

      if (!hasMatchingBaseInOrder) {
        throw new OrderPrepareError(
          400,
          'ADDON_REQUIRES_BASE_PRODUCT',
          `${product.name.trim()} 상품은 기본 상품(${parentProduct.name.trim()}) 없이 추가 구매 전용 가격으로 단독 결제할 수 없습니다.`
        )
      }

      const addonMapping = repo.findActiveProductAddon
        ? await repo.findActiveProductAddon(parentProduct.id, product.id)
        : null
      if (!addonMapping || !addonMapping.is_active) {
        throw new OrderPrepareError(
          422,
          'ADDON_NOT_AVAILABLE',
          `${product.name.trim()} 상품은 현재 추가 구매가 비활성화되었거나 연결이 해제되었습니다.`
        )
      }
      const rawAddonId = typeof rawItem.addonId === 'string' && rawItem.addonId.trim() ? rawItem.addonId.trim() : null
      if (rawAddonId && rawAddonId !== addonMapping.id) {
        throw new OrderPrepareError(400, 'ADDON_ID_MISMATCH', '추가 구매 상품 설정이 일치하지 않습니다.')
      }
      const addonQtyKey = `${parentProduct.id}:${product.id}`
      const nextAddonQty = (addonCumulativeQty.get(addonQtyKey) ?? 0) + quantity
      if (nextAddonQty > addonMapping.max_quantity) {
        throw new OrderPrepareError(
          400,
          'ADDON_MAX_QUANTITY_EXCEEDED',
          `${product.name.trim()} 추가 구매는 최대 ${addonMapping.max_quantity}개까지 선택할 수 있습니다.`
        )
      }
      addonCumulativeQty.set(addonQtyKey, nextAddonQty)

      resolvedParentProductId = parentProduct.id
      resolvedAddonId = addonMapping.id
      baseItemPrice = addonMapping.addon_price
    }

    // 2) 상품 옵션 검증 (기본 상품 및 추가 구매 상품 자체 옵션 모두 지원)
    const productOptions = repo.findProductOptionsByProductId
      ? await repo.findProductOptionsByProductId(product.id)
      : []

    let resolvedOption: { optionId: string | null; optionName: string | null; optionPriceDelta: number }
    try {
      resolvedOption = resolveProductOptionChoice({
        productName: product.name.trim(),
        productId: product.id,
        productOptions,
        legacyJsonbOptions: product.options,
        selectedOptionId: rawItem.optionId ?? null,
        selectedOptionName: rawItem.optionName ?? null,
        quantity,
      })
    } catch (err) {
      if (err instanceof ProductOptionAddonError) {
        throw new OrderPrepareError(err.status, err.code, err.message)
      }
      throw err
    }

    const unitPrice = baseItemPrice + resolvedOption.optionPriceDelta
    const lineTotal = unitPrice * quantity

    couponDiscountItems.push({
      productId: product.id,
      productName: product.name.trim(),
      productType: product.type,
      lineTotal,
      isSaleApplied: pricing.isSaleApplied,
      isBundle: isBundleProductType(product.type) || bundleEbooks.length > 0 || Boolean(rawBundleProductId),
      isAddon,
    })

    preparedItems.push({
      product_id: product.id,
      product_slug: (product.slug || product.product_id || product.id).trim(),
      product_name: product.name.trim(),
      product_type: product.type,
      option_name: resolvedOption.optionName,
      option_id: resolvedOption.optionId,
      option_price_delta: resolvedOption.optionPriceDelta,
      is_addon: isAddon,
      parent_product_id: resolvedParentProductId,
      addon_id: resolvedAddonId,
      original_unit_price: normalEffectivePrice + resolvedOption.optionPriceDelta,
      unit_price: unitPrice,
      quantity,
      line_total: lineTotal,
      bundle_snapshot: bundleSnapshot,
    })
  }

  // 상대방 출생정보가 필요한 리포트(궁합 등)가 포함된 경우 상대방 출생정보 필수 검증
  if (requiresPartnerInfoAny) {
    const partnerObj =
      input.partnerInfo && typeof input.partnerInfo === 'object'
        ? (input.partnerInfo as Record<string, unknown>)
        : null
    const partnerBirth =
      (typeof partnerObj?.birthDate === 'string' && partnerObj.birthDate.trim()) ||
      (typeof partnerObj?.partnerBirthDate === 'string' && partnerObj.partnerBirthDate.trim()) ||
      ''
    if (!partnerBirth) {
      throw new OrderPrepareError(
        400,
        'MISSING_PARTNER_INFO',
        '상대방 출생정보가 필요한 리포트가 포함되어 있습니다. 상대방 생년월일을 입력해 주세요.'
      )
    }
  }

  const subtotalAmount = preparedItems.reduce((sum, item) => sum + item.line_total, 0)
  const physicalSubtotal = preparedItems
    .filter((item) => item.product_type === 'physical')
    .reduce((sum, item) => sum + item.line_total, 0)

  let shippingFee = 0
  let normalizedShippingAddress: {
    receiver_name: string
    receiver_phone: string
    zipcode: string
    address: string
    detail_address: string | null
    delivery_note: string | null
  } | null = null

  if (hasPhysicalProduct) {
    let shippingPolicy: ShippingPolicy = { ...DEFAULT_SHIPPING_POLICY }
    if (repo.getShippingPolicy) {
      shippingPolicy = await repo.getShippingPolicy()
    } else if (repo.getPhysicalShippingFeePolicy) {
      const legacyFee = await repo.getPhysicalShippingFeePolicy()
      if (legacyFee === null) {
        throw new OrderPrepareError(
          422,
          'SHIPPING_POLICY_UNCONFIGURED',
          '실물 상품 배송비 정책이 아직 서버에 확정되지 않아 주문을 생성할 수 없습니다.'
        )
      }
      shippingPolicy = {
        ...DEFAULT_SHIPPING_POLICY,
        physicalSalesEnabled: true,
        shippingBaseFee: legacyFee,
        freeShippingEnabled: false,
      }
    }

    if (!shippingPolicy.physicalSalesEnabled) {
      throw new OrderPrepareError(
        422,
        'PHYSICAL_SALES_DISABLED',
        '현재 실물 상품 판매가 비활성화되어 있어 주문하실 수 없습니다.'
      )
    }

    const rawAddr = input.shippingAddress && typeof input.shippingAddress === 'object' ? input.shippingAddress : null
    const receiverName =
      typeof (rawAddr?.receiverName ?? input.receiverName) === 'string'
        ? String(rawAddr?.receiverName ?? input.receiverName).trim().slice(0, 80)
        : ''
    const rawReceiverPhone =
      typeof (rawAddr?.receiverPhone ?? input.receiverPhone) === 'string'
        ? normalizePhone(String(rawAddr?.receiverPhone ?? input.receiverPhone))
        : ''
    const receiverPhone = rawReceiverPhone || customerPhone
    const zipcode =
      typeof (rawAddr?.zipcode ?? input.zipcode) === 'string'
        ? String(rawAddr?.zipcode ?? input.zipcode).trim().slice(0, 20)
        : ''
    const address =
      typeof (rawAddr?.address ?? input.address) === 'string'
        ? String(rawAddr?.address ?? input.address).trim().slice(0, 200)
        : ''
    const detailAddress =
      typeof (rawAddr?.detailAddress ?? input.detailAddress) === 'string'
        ? String(rawAddr?.detailAddress ?? input.detailAddress).trim().slice(0, 200) || null
        : null
    const deliveryNote =
      typeof (rawAddr?.deliveryNote ?? input.deliveryNote ?? input.shippingMemo) === 'string'
        ? String(rawAddr?.deliveryNote ?? input.deliveryNote ?? input.shippingMemo).trim().slice(0, 300) || null
        : null

    if (!receiverName || !zipcode || !address) {
      throw new OrderPrepareError(
        400,
        'INVALID_SHIPPING_ADDRESS',
        '실물 상품 배송을 위해 수령인 이름, 우편번호, 주소를 모두 입력해 주세요.'
      )
    }
    if (isRestrictedRemoteShippingArea(zipcode, address)) {
      throw new OrderPrepareError(
        422,
        'REMOTE_AREA_SHIPPING_UNSUPPORTED',
        '현재 제주·도서산간 지역 추가 배송비 정책이 확정되기 전까지 해당 지역 배송 주문은 제한됩니다. 고객센터로 문의해 주세요.'
      )
    }
    if (receiverPhone.length < 9 || receiverPhone.length > 12) {
      throw new OrderPrepareError(
        400,
        'INVALID_RECEIVER_PHONE',
        '수령인 연락처를 올바르게 입력해 주세요.'
      )
    }

    normalizedShippingAddress = {
      receiver_name: receiverName,
      receiver_phone: receiverPhone,
      zipcode,
      address,
      detail_address: detailAddress,
      delivery_note: deliveryNote,
    }
    shippingFee = calculateShippingFee(physicalSubtotal, shippingPolicy)
  }

  const isTest =
    process.env.PORTONE_TEST_MODE === 'true' ||
    process.env.NEXT_PUBLIC_PAYMENT_TEST_MODE === 'true'

  let discountAmount = 0
  let evaluatedCoupon: EvaluatedCouponForOrder | null = null
  const requestedCouponCode = typeof input.couponCode === 'string' ? input.couponCode.trim() : ''
  const requestedUserCouponId = typeof input.userCouponId === 'string' ? input.userCouponId.trim() : ''

  if ((requestedCouponCode || requestedUserCouponId) && repo.evaluateCoupon) {
    try {
      evaluatedCoupon = await repo.evaluateCoupon({
        buyerType,
        userId: buyerType === 'member' ? authenticatedUser!.id : null,
        couponCode: requestedCouponCode || null,
        userCouponId: requestedUserCouponId || null,
        items: couponDiscountItems,
        subtotalAmount,
        shippingFee,
        serverIsTest: isTest,
      })
      discountAmount = evaluatedCoupon.discountAmount
    } catch (err) {
      if (err instanceof CouponServiceError) {
        throw new OrderPrepareError(err.status, err.code, err.message)
      }
      throw err
    }
  }

  const totalAmount = subtotalAmount + shippingFee - discountAmount
  if (totalAmount <= 0) {
    throw new OrderPrepareError(
      400,
      'ZERO_TOTAL_NOT_SUPPORTED',
      '최종 결제금액이 0원이 되는 무료 주문은 현재 지원되지 않습니다.'
    )
  }

  if (
    typeof input.expectedTotalAmount === 'number' &&
    Number.isFinite(input.expectedTotalAmount) &&
    input.expectedTotalAmount !== totalAmount
  ) {
    throw new OrderPrepareError(
      409,
      'PRICE_CHANGED',
      `상품 가격이 변경되었습니다(변경된 결제 금액: ${totalAmount.toLocaleString()}원). 확인 후 다시 결제를 진행해 주세요.`
    )
  }

  // 맞춤형 리포트 주문 시 생년월일·성별·양력/음력·윤달·상대방 정보(궁합) 서버 검증
  let normalizedPartnerInfo: Record<string, unknown> | null =
    input.partnerInfo && typeof input.partnerInfo === 'object' ? { ...input.partnerInfo } : null

  if (reportItemCount > 0) {
    const birthDateClean = typeof input.birthDate === 'string' ? input.birthDate.trim() : ''
    if (!birthDateClean || !/^\d{4}-?\d{2}-?\d{2}$/.test(birthDateClean)) {
      throw new OrderPrepareError(
        400,
        'INVALID_REPORT_BIRTH_DATE',
        '맞춤형 리포트 주문 시 본인 생년월일(8자리)을 정확히 입력해 주세요.'
      )
    }

    const genderClean = typeof input.gender === 'string' ? input.gender.trim() : ''
    if (genderClean !== 'female' && genderClean !== 'male') {
      throw new OrderPrepareError(
        400,
        'INVALID_REPORT_GENDER',
        '맞춤형 리포트 주문 시 본인 성별을 선택해 주세요.'
      )
    }

    const rawCal =
      input.calendarType ??
      (normalizedPartnerInfo && typeof normalizedPartnerInfo.calendar_type === 'string'
        ? normalizedPartnerInfo.calendar_type
        : undefined)
    if (rawCal !== 'solar' && rawCal !== 'lunar') {
      throw new OrderPrepareError(
        400,
        'INVALID_CALENDAR_TYPE',
        '맞춤형 리포트 주문 시 양력 또는 음력을 선택해 주세요.'
      )
    }

    const rawLeap =
      typeof input.isLeapMonth === 'boolean'
        ? input.isLeapMonth
        : Boolean(normalizedPartnerInfo?.is_leap_month)
    if (rawCal === 'solar' && rawLeap) {
      throw new OrderPrepareError(
        400,
        'INVALID_LEAP_MONTH',
        '양력을 선택한 경우 윤달을 지정할 수 없습니다.'
      )
    }

    normalizedPartnerInfo = {
      ...(normalizedPartnerInfo ?? {}),
      calendar_type: rawCal,
      is_leap_month: rawCal === 'lunar' ? rawLeap : false,
    }

    const hasCompatibilityReport = preparedItems.some(
      (i) => i.product_type === 'digital_report' && i.product_slug === 'premium-compatibility-report'
    )
    if (hasCompatibilityReport) {
      const pName = typeof normalizedPartnerInfo.name === 'string' ? normalizedPartnerInfo.name.trim() : ''
      const pBirth = typeof normalizedPartnerInfo.birth_date === 'string' ? normalizedPartnerInfo.birth_date.trim() : ''
      const pGender = typeof normalizedPartnerInfo.gender === 'string' ? normalizedPartnerInfo.gender.trim() : ''
      const pCal =
        typeof normalizedPartnerInfo.partner_calendar_type === 'string'
          ? normalizedPartnerInfo.partner_calendar_type
          : 'solar'
      const pLeap = Boolean(normalizedPartnerInfo.partner_is_leap_month)

      if (!pName || !pBirth || !/^\d{4}-?\d{2}-?\d{2}$/.test(pBirth)) {
        throw new OrderPrepareError(
          400,
          'INVALID_PARTNER_INFO',
          '프리미엄 궁합 리포트는 상대방 이름과 생년월일(8자리)이 필요합니다.'
        )
      }
      if (pGender !== 'female' && pGender !== 'male') {
        throw new OrderPrepareError(
          400,
          'INVALID_PARTNER_GENDER',
          '상대방 성별을 선택해 주세요.'
        )
      }
      if (pCal !== 'solar' && pCal !== 'lunar') {
        throw new OrderPrepareError(
          400,
          'INVALID_PARTNER_CALENDAR_TYPE',
          '상대방 생년월일의 양력 또는 음력을 선택해 주세요.'
        )
      }
      if (pCal === 'solar' && pLeap) {
        throw new OrderPrepareError(
          400,
          'INVALID_PARTNER_LEAP_MONTH',
          '상대방 생년월일이 양력인 경우 윤달을 지정할 수 없습니다.'
        )
      }
      normalizedPartnerInfo = {
        ...normalizedPartnerInfo,
        name: pName,
        birth_date: pBirth,
        gender: pGender,
        partner_calendar_type: pCal,
        partner_is_leap_month: pCal === 'lunar' ? pLeap : false,
      }
    }
  }
  const merchantUid = generateMerchantUid()

  const firstItem = preparedItems[0]
  const summaryName =
    preparedItems.length === 1
      ? firstItem.product_name
      : `${firstItem.product_name} 외 ${preparedItems.length - 1}건`

  // 비회원 주문은 평문 토큰을 응답에 1회 반환하고, DB에는 해시만 저장
  const guestAccessToken =
    buyerType === 'guest' ? crypto.randomBytes(24).toString('hex') : undefined
  const guestAccessTokenHash = guestAccessToken ? hashGuestToken(guestAccessToken) : null
  const requestHash = computeOrderRequestHash({
    buyerType,
    customerEmail,
    paymentMethod,
    items: preparedItems.map((i) => ({
      product_id: i.product_id,
      quantity: i.quantity,
      option_name: i.option_name,
    })),
    totalAmount,
    ...(evaluatedCoupon
      ? {
          couponId: evaluatedCoupon.couponId,
          discountAmount,
        }
      : {}),
    ...(normalizedShippingAddress
      ? {
          shippingAddress: {
            receiver_name: normalizedShippingAddress.receiver_name,
            zipcode: normalizedShippingAddress.zipcode,
            address: normalizedShippingAddress.address,
            detail_address: normalizedShippingAddress.detail_address,
          },
        }
      : {}),
  })

  const result = await repo.createOrderAtomic({
    merchant_uid: merchantUid,
    idempotency_key: idempotencyKey,
    request_hash: requestHash,
    user_id: buyerType === 'member' ? authenticatedUser!.id : null,
    buyer_type: buyerType,
    customer_name: customerName,
    customer_email: customerEmail,
    customer_phone: customerPhone,
    payment_method: paymentMethod,
    subtotal_amount: subtotalAmount,
    shipping_fee: shippingFee,
    discount_amount: discountAmount,
    total_amount: totalAmount,
    is_test: isTest,
    depositor_name: depositorName,
    bank_name: bankName,
    bank_account: bankAccount,
    account_holder: accountHolder,
    bank_payment_notice: bankPaymentNotice,
    product_id: firstItem.product_id,
    product_name: summaryName,
    product_title: summaryName,
    payment_name: summaryName,
    birth_date: typeof input.birthDate === 'string' ? input.birthDate.trim() || null : null,
    birth_time: typeof input.birthTime === 'string' ? input.birthTime.trim() || null : null,
    gender: typeof input.gender === 'string' ? input.gender.trim() || null : null,
    partner_info: normalizedPartnerInfo,
    shipping_memo:
      normalizedShippingAddress?.delivery_note ??
      (typeof input.shippingMemo === 'string' ? input.shippingMemo.trim().slice(0, 300) || null : null),
    receiver_name: normalizedShippingAddress?.receiver_name ?? null,
    receiver_phone: normalizedShippingAddress?.receiver_phone ?? null,
    zipcode: normalizedShippingAddress?.zipcode ?? null,
    address: normalizedShippingAddress?.address ?? null,
    detail_address: normalizedShippingAddress?.detail_address ?? null,
    delivery_note: normalizedShippingAddress?.delivery_note ?? null,
    guest_proof_hash: guestProofHash,
    guest_access_token_hash: guestAccessTokenHash,
    items: preparedItems,
  })

  // 쿠폰이 적용된 주문이면 원자적으로 쿠폰 예약 (예약 실패 시 미결제 신규 주문 롤백)
  if (evaluatedCoupon && repo.reserveCoupon) {
    try {
      await repo.reserveCoupon({
        orderId: result.order_id,
        evaluated: evaluatedCoupon,
        userId: buyerType === 'member' ? authenticatedUser!.id : null,
        buyerType,
        customerEmail,
      })
    } catch (err) {
      if (!result.deduplicated && repo.rollbackUnpaidOrder) {
        await repo.rollbackUnpaidOrder(result.order_id).catch(() => null)
      }
      if (err instanceof CouponServiceError) {
        throw new OrderPrepareError(err.status, err.code, err.message)
      }
      throw err
    }
  }

  return {
    ok: true,
    status: result.deduplicated ? 200 : 201,
    deduplicated: result.deduplicated,
    order: {
      orderId: result.order_id,
      merchantUid: result.merchant_uid,
      paymentStatus: result.payment_status,
      orderStatus: result.order_status,
      subtotalAmount: result.subtotal_amount,
      shippingFee: result.shipping_fee,
      discountAmount,
      totalAmount: result.total_amount,
      appliedCoupon: evaluatedCoupon
        ? {
            couponId: evaluatedCoupon.couponId,
            couponName: evaluatedCoupon.couponName,
            couponCode: evaluatedCoupon.couponCode,
            discountAmount: evaluatedCoupon.discountAmount,
          }
        : null,
      items: preparedItems,
      ...(guestAccessToken && !result.deduplicated ? { guestAccessToken } : {}),
    },
  }
}
