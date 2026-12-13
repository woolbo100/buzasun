import { NextResponse } from 'next/server'
import { triggerOrderEmailSafe } from '@/lib/server/email-outbox-repo'
import { isServerPaymentEnabled, getPaymentMaintenanceResponse } from '@/lib/server/payment-config'
import { createSupabaseAdminClient, getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import {
  BankAccountValidationError,
  getBankTransferConfig,
  resolveOrderBankSnapshot,
} from '@/lib/server/bank-settings'
import { getShippingPolicy } from '@/lib/server/shipping-policy-repo'
import { isMultiReportPurchaseActive } from '@/lib/server/report-fulfillment-service'
import {
  listProductOptionsByProductIds,
  type ProductAddonRecord,
} from '@/lib/server/product-options-addons-service'
import { checkRateLimit } from '@/lib/server/rate-limit'
import {
  evaluateCouponForCheckout,
  reserveCouponForOrder,
} from '@/lib/server/coupons-service'
import { AFFILIATE_COOKIE_NAME } from '@/lib/affiliate'
import {
  attachAffiliateToPreparedOrder,
  extractCookieValueFromHeader,
} from '@/lib/server/affiliate-service'
import { recordPreparedOrderCheckoutFunnelSafe } from '@/lib/server/marketing-funnel-service'
import { resolvePaymentCompleteConfig } from '@/lib/server/payment-complete-service'
import {
  prepareOrder,
  OrderPrepareError,
  type OrderPrepareRepo,
  type ProductRecord,
  type EbookRecord,
  type AtomicCreateOrderParams,
  type AtomicCreateOrderResult,
} from '@/lib/server/order-prepare-service'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function createBankTransferOrderRepo(): OrderPrepareRepo {
  const admin = createSupabaseAdminClient()

  return {
    async findProductByIdentifier(identifier: string): Promise<ProductRecord | null> {
      const colsWithPartner = 'id, product_id, slug, name, price, sale_price, is_sale_active, sale_start_at, sale_end_at, type, is_active, options, requires_partner_info'
      const colsWithSale = 'id, product_id, slug, name, price, sale_price, is_sale_active, sale_start_at, sale_end_at, type, is_active, options'
      const colsBase = 'id, product_id, slug, name, price, type, is_active, options'

      const runQuery = async (cols: string) => {
        if (UUID_REGEX.test(identifier)) {
          const { data, error } = await admin.from('products').select(cols).eq('id', identifier).maybeSingle()
          if (error) return { data: null, error }
          if (data) return { data, error: null }
        }
        return await admin
          .from('products')
          .select(cols)
          .or(`product_id.eq.${identifier},slug.eq.${identifier}`)
          .limit(1)
          .maybeSingle()
      }

      let res = await runQuery(colsWithPartner)
      if (res.error && res.error.message.includes('does not exist')) {
        res = await runQuery(colsWithSale)
      }
      if (res.error && res.error.message.includes('does not exist')) {
        res = await runQuery(colsBase)
      }
      if (res.error) throw new Error(res.error.message)
      return (res.data as unknown as ProductRecord | null) ?? null
    },

    async findActiveEbookByProductId(productId: string): Promise<EbookRecord | null> {
      const { data, error } = await admin
        .from('ebooks')
        .select('id, slug, product_id, title, version, is_active')
        .eq('product_id', productId)
        .eq('is_active', true)
        .limit(1)
        .maybeSingle()
      if (error) throw new Error(error.message)
      return (data as EbookRecord | null) ?? null
    },

    async findBundleEbooksByProductId(bundleProductId: string): Promise<EbookRecord[]> {
      const { data, error } = await admin
        .from('product_bundle_items')
        .select('ebooks ( id, slug, product_id, title, version, is_active )')
        .eq('bundle_product_id', bundleProductId)
      if (error) throw new Error(error.message)
      const rows = (data || []) as Array<{ ebooks: EbookRecord | EbookRecord[] | null }>
      const ebooks: EbookRecord[] = []
      for (const row of rows) {
        if (!row.ebooks) continue
        if (Array.isArray(row.ebooks)) ebooks.push(...row.ebooks)
        else ebooks.push(row.ebooks)
      }
      return ebooks
    },

    async findProductOptionsByProductId(productId: string) {
      const map = await listProductOptionsByProductIds([productId])
      return map.get(productId) || []
    },

    async findActiveProductAddon(baseProductId: string, addonProductId: string): Promise<ProductAddonRecord | null> {
      const { data, error } = await admin
        .from('product_addons')
        .select('id, base_product_id, addon_product_id, addon_price, is_active, sort_order, notice, max_quantity')
        .eq('base_product_id', baseProductId)
        .eq('addon_product_id', addonProductId)
        .eq('is_active', true)
        .maybeSingle()
      if (error) {
        if (error.message.includes('does not exist') || error.message.includes('schema cache')) {
          return null
        }
        throw new Error(error.message)
      }
      return (data as ProductAddonRecord | null) ?? null
    },

    async getShippingPolicy() {
      return await getShippingPolicy()
    },

    async isMultiReportPurchaseEnabled() {
      return await isMultiReportPurchaseActive()
    },

    async evaluateCoupon(params) {
      return await evaluateCouponForCheckout(params)
    },

    async reserveCoupon(params) {
      return await reserveCouponForOrder(params)
    },

    async rollbackUnpaidOrder(orderId: string) {
      await admin
        .from('orders')
        .update({ order_status: 'cancelled', payment_status: '취소완료' })
        .eq('id', orderId)
        .eq('order_status', 'pending')
    },

    async createOrderAtomic(params: AtomicCreateOrderParams): Promise<AtomicCreateOrderResult> {
      const rpcParams: Record<string, unknown> = {
        p_merchant_uid: params.merchant_uid,
        p_idempotency_key: params.idempotency_key,
        p_request_hash: params.request_hash,
        p_user_id: params.user_id,
        p_buyer_type: params.buyer_type,
        p_customer_name: params.customer_name,
        p_customer_email: params.customer_email,
        p_customer_phone: params.customer_phone,
        p_payment_method: params.payment_method,
        p_subtotal_amount: params.subtotal_amount,
        p_shipping_fee: params.shipping_fee,
        p_discount_amount: params.discount_amount,
        p_total_amount: params.total_amount,
        p_is_test: params.is_test,
        p_product_id: params.product_id,
        p_product_name: params.product_name,
        p_product_title: params.product_title,
        p_payment_name: params.payment_name,
        p_birth_date: params.birth_date,
        p_birth_time: params.birth_time,
        p_gender: params.gender,
        p_partner_info: params.partner_info,
        p_shipping_memo: params.shipping_memo,
        p_guest_proof_hash: params.guest_proof_hash,
        p_guest_access_token_hash: params.guest_access_token_hash,
        p_items: params.items,
        p_depositor_name: params.depositor_name,
        p_bank_name: params.bank_name,
        p_bank_account: params.bank_account,
        p_account_holder: params.account_holder,
        p_bank_payment_notice: params.bank_payment_notice,
      }
      if (params.receiver_name || params.zipcode || params.address) {
        rpcParams.p_receiver_name = params.receiver_name
        rpcParams.p_receiver_phone = params.receiver_phone
        rpcParams.p_zipcode = params.zipcode
        rpcParams.p_address = params.address
        rpcParams.p_detail_address = params.detail_address
        rpcParams.p_delivery_note = params.delivery_note
      }

      const { data, error } = await admin.rpc('prepare_order_v2', rpcParams)
      if (error) {
        if (error.message.includes('Forbidden:')) {
          throw new OrderPrepareError(403, 'FORBIDDEN_ORDER_ACCESS', '해당 주문 요청에 대한 접근 권한이 없습니다.')
        }
        if (error.message.includes('Conflict: idempotency_key already used with different payload')) {
          throw new OrderPrepareError(409, 'IDEMPOTENCY_PAYLOAD_MISMATCH', '동일한 요청 키로 다른 상품 또는 수량을 요청할 수 없습니다.')
        }
        if (error.message.includes('Conflict: existing order test/live mode mismatch')) {
          throw new OrderPrepareError(409, 'TEST_LIVE_MODE_MISMATCH', '기존 주문의 테스트 여부와 현재 서버 결제 환경이 일치하지 않습니다.')
        }
        if (error.message.includes('Concurrent product modification detected')) {
          throw new OrderPrepareError(409, 'CONCURRENT_PRODUCT_MODIFICATION', '상품 가격 또는 구성 정보가 변경되었습니다. 다시 시도해 주세요.')
        }
        if (error.message.includes('Physical product sales are currently disabled')) {
          throw new OrderPrepareError(422, 'PHYSICAL_SALES_DISABLED', '현재 실물 상품 판매가 비활성화되어 있어 주문하실 수 없습니다.')
        }
        if (error.message.includes('Remote/Jeju area shipping')) {
          throw new OrderPrepareError(422, 'REMOTE_AREA_SHIPPING_UNSUPPORTED', '현재 제주·도서산간 지역 추가 배송비 정책이 확정되기 전까지 해당 지역 배송 주문은 제한됩니다. 고객센터로 문의해 주세요.')
        }
        if (error.message.includes('Shipping fee mismatch')) {
          throw new OrderPrepareError(409, 'PRICE_CHANGED', '배송비 정책이 변경되었습니다. 확인 후 다시 시도해 주세요.')
        }
        throw new Error(`prepare_order_v2 RPC failed: ${error.message}`)
      }
      return data as AtomicCreateOrderResult
    },
  }
}

export async function POST(request: Request) {
  if (!isServerPaymentEnabled()) {
    return NextResponse.json(getPaymentMaintenanceResponse(), { status: 503 })
  }

  const forwardedFor = request.headers.get('x-forwarded-for') || 'unknown'
  const clientIp = forwardedFor.split(',')[0].trim() || 'unknown'
  const rl = checkRateLimit(`orders:bank-transfer:${clientIp}`, 15, 60_000)
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, code: 'RATE_LIMITED', message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
    )
  }

  let body: Record<string, unknown>
  try {
    const parsed = await request.json()
    if (!parsed || typeof parsed !== 'object') throw new Error('invalid')
    body = parsed as Record<string, unknown>
  } catch {
    return NextResponse.json(
      { ok: false, code: 'INVALID_JSON', message: '유효한 JSON 요청 본문이 필요합니다.' },
      { status: 400 }
    )
  }

  try {
    const selectedBankAccountId =
      typeof body.selectedBankAccountId === 'string' ? body.selectedBankAccountId.trim() : null
    const bankConfig = await getBankTransferConfig()
    const bankSnapshot = resolveOrderBankSnapshot(bankConfig, selectedBankAccountId)

    const authenticatedUser = await getAuthenticatedServerUser(request)
    const repo = createBankTransferOrderRepo()

    const result = await prepareOrder(
      {
        ...body,
        paymentMethod: 'bank_transfer_manual',
        bankSnapshot,
      },
      authenticatedUser,
      repo
    )

    if (result.ok && result.order?.orderId) {
      const rawAffiliateCookie = extractCookieValueFromHeader(
        request.headers.get('cookie'),
        AFFILIATE_COOKIE_NAME
      )
      await attachAffiliateToPreparedOrder({
        orderId: result.order.orderId,
        merchantUid: result.order.merchantUid,
        isTestOrder: resolvePaymentCompleteConfig().serverIsTestMode,
        buyerType: body.buyerType === 'member' && authenticatedUser ? 'member' : 'guest',
        userId: authenticatedUser?.id || null,
        buyerEmail: typeof body.customerEmail === 'string' ? body.customerEmail : null,
        buyerPhone: typeof body.customerPhone === 'string' ? body.customerPhone : null,
        rawCookieValue: rawAffiliateCookie,
        items: (result.order.items || []).map((it) => ({
          productId: it.product_id,
          productName: it.product_name,
          productType: it.product_type,
          lineTotal: it.line_total,
        })),
        orderDiscountAmount: Number(result.order.discountAmount || 0),
        orderShippingFee: Number(result.order.shippingFee || 0),
      })
      const userAgent = (request.headers.get('user-agent') || '').slice(0, 120)
      await recordPreparedOrderCheckoutFunnelSafe({
        orderId: result.order.orderId,
        isTestOrder: resolvePaymentCompleteConfig().serverIsTestMode,
        userId: authenticatedUser?.id || null,
        buyerType: body.buyerType === 'member' && authenticatedUser ? 'member' : 'guest',
        visitorSeed: authenticatedUser?.id ? `user:${authenticatedUser.id}` : `${clientIp}|${userAgent}`,
        productId: result.order.items?.[0]?.product_id || null,
        amount: Number(result.order.totalAmount || 0),
        rawAttributionHeader: request.headers.get('x-bdh-attribution'),
      })
      await triggerOrderEmailSafe({
        orderId: result.order.orderId,
        emailType: 'bank_deposit_guide',
      })
      await triggerOrderEmailSafe({
        orderId: result.order.orderId,
        emailType: 'admin_new_order',
      })
    }

    return NextResponse.json(
      {
        ...result,
        bankTransfer: {
          accountId: bankSnapshot.id,
          depositorName: typeof body.depositorName === 'string' ? body.depositorName.trim().slice(0, 60) : '',
          bankName: bankSnapshot.bankName,
          bankAccount: bankSnapshot.bankAccount,
          accountHolder: bankSnapshot.accountHolder,
          paymentNotice: bankSnapshot.paymentNotice,
        },
      },
      { status: result.status }
    )
  } catch (err) {
    if (err instanceof BankAccountValidationError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status }
      )
    }
    if (err instanceof OrderPrepareError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status }
      )
    }
    console.error('[POST /api/orders/bank-transfer] Unexpected error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '무통장 입금 주문 생성 중 오류가 발생했습니다.' },
      { status: 500 }
    )
  }
}
