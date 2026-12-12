import assert from 'node:assert/strict'
import { calculateCouponDiscount, normalizeCouponCode, type CouponDiscountPolicy } from '../lib/coupon'
import { validateCouponInput, CouponServiceError } from '../lib/server/coupons-service'
import { prepareOrder, OrderPrepareError, type OrderPrepareRepo } from '../lib/server/order-prepare-service'

const BASE_POLICY: CouponDiscountPolicy = {
  discountType: 'fixed',
  discountValue: 3000,
  maxDiscountAmount: null,
  minOrderAmount: 0,
  applyScope: 'all',
  applicableProductIds: [],
  applicableProductTypes: [],
  allowSaleOverlap: false,
  allowBundle: false,
  allowAddon: false,
}

async function runTests() {
  let passed = 0
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn()
    passed++
    console.log(`  PASS: ${name}`)
  }

  console.log('=== STEP 09 쿠폰 관리 시스템 단위 테스트 ===')

  await test('1. 정액 할인 계산 및 배송비 할인 제외', () => {
    const res = calculateCouponDiscount({
      policy: { ...BASE_POLICY, discountType: 'fixed', discountValue: 5000 },
      items: [
        {
          productId: 'p1',
          productName: '프리미엄 리포트',
          productType: 'digital_report',
          lineTotal: 39000,
          isSaleApplied: false,
          isBundle: false,
          isAddon: false,
        },
      ],
      subtotalAmount: 39000,
      shippingFee: 3000,
    })
    assert.equal(res.eligible, true)
    assert.equal(res.discountAmount, 5000)
    assert.equal(res.finalTotalAmount, 37000) // 39000 + 3000 - 5000
    assert.equal(res.itemAllocations[0].allocatedDiscount, 5000)
  })

  await test('2. 정률 할인 원 단위 절사 및 최대 할인 금액 상한 적용', () => {
    const res = calculateCouponDiscount({
      policy: {
        ...BASE_POLICY,
        discountType: 'percent',
        discountValue: 15,
        maxDiscountAmount: 5000,
      },
      items: [
        {
          productId: 'p1',
          productName: '궁합 리포트',
          productType: 'digital_report',
          lineTotal: 59000,
          isSaleApplied: false,
          isBundle: false,
          isAddon: false,
        },
      ],
      subtotalAmount: 59000,
      shippingFee: 0,
    })
    // 59000 * 15% = 8850 -> 최대 할인 5000원 적용
    assert.equal(res.eligible, true)
    assert.equal(res.discountAmount, 5000)
    assert.equal(res.finalTotalAmount, 54000)
  })

  await test('3. 기존 상품 할인 중복 OFF 차단 및 ON 허용(할인가 기준 계산)', () => {
    const blocked = calculateCouponDiscount({
      policy: { ...BASE_POLICY, allowSaleOverlap: false },
      items: [
        {
          productId: 'p1',
          productName: '할인 중 전자책',
          productType: 'digital_ebook',
          lineTotal: 15000,
          isSaleApplied: true,
          isBundle: false,
          isAddon: false,
        },
      ],
      subtotalAmount: 15000,
      shippingFee: 0,
    })
    assert.equal(blocked.eligible, false)
    assert.equal(blocked.reasonCode, 'SALE_OVERLAP_NOT_ALLOWED')

    const allowed = calculateCouponDiscount({
      policy: { ...BASE_POLICY, discountType: 'percent', discountValue: 10, allowSaleOverlap: true },
      items: [
        {
          productId: 'p1',
          productName: '할인 중 전자책',
          productType: 'digital_ebook',
          lineTotal: 15000,
          isSaleApplied: true,
          isBundle: false,
          isAddon: false,
        },
      ],
      subtotalAmount: 15000,
      shippingFee: 0,
    })
    assert.equal(allowed.eligible, true)
    assert.equal(allowed.discountAmount, 1500)
    assert.equal(allowed.finalTotalAmount, 13500)
  })

  await test('4. 묶음 상품 및 추가 구매 상품 기본 OFF 차단 / ON 허용', () => {
    const bundleBlocked = calculateCouponDiscount({
      policy: { ...BASE_POLICY, allowBundle: false },
      items: [
        {
          productId: 'b1',
          productName: '3종 묶음',
          productType: 'digital_ebook',
          lineTotal: 29000,
          isSaleApplied: false,
          isBundle: true,
          isAddon: false,
        },
      ],
      subtotalAmount: 29000,
      shippingFee: 0,
    })
    assert.equal(bundleBlocked.eligible, false)
    assert.equal(bundleBlocked.reasonCode, 'BUNDLE_NOT_ALLOWED')

    const addonBlocked = calculateCouponDiscount({
      policy: { ...BASE_POLICY, allowAddon: false },
      items: [
        {
          productId: 'a1',
          productName: '추가 구매 상품',
          productType: 'physical',
          lineTotal: 9900,
          isSaleApplied: false,
          isBundle: false,
          isAddon: true,
        },
      ],
      subtotalAmount: 9900,
      shippingFee: 3000,
    })
    assert.equal(addonBlocked.eligible, false)
    assert.equal(addonBlocked.reasonCode, 'ADDON_NOT_ALLOWED')
  })

  await test('5. 복수 상품 중 적용 대상 상품에만 할인 적용 및 비례 배분 합계 일치', () => {
    const res = calculateCouponDiscount({
      policy: {
        ...BASE_POLICY,
        discountType: 'fixed',
        discountValue: 5000,
        applyScope: 'products',
        applicableProductIds: ['p1', 'p2'],
      },
      items: [
        { productId: 'p1', productName: '상품A', productType: 'digital_ebook', lineTotal: 19000, isSaleApplied: false, isBundle: false, isAddon: false },
        { productId: 'p2', productName: '상품B', productType: 'digital_report', lineTotal: 39000, isSaleApplied: false, isBundle: false, isAddon: false },
        { productId: 'p3', productName: '제외상품C', productType: 'physical', lineTotal: 10000, isSaleApplied: false, isBundle: false, isAddon: false },
      ],
      subtotalAmount: 68000,
      shippingFee: 3000,
    })
    assert.equal(res.eligible, true)
    assert.equal(res.eligibleSubtotal, 58000)
    assert.equal(res.discountAmount, 5000)
    assert.equal(res.itemAllocations.length, 2)
    const sumAllocated = res.itemAllocations.reduce((s, a) => s + a.allocatedDiscount, 0)
    assert.equal(sumAllocated, 5000)
  })

  await test('6. 최소 구매 금액 미달 및 0원 이하 무료 주문 차단', () => {
    const minFail = calculateCouponDiscount({
      policy: { ...BASE_POLICY, minOrderAmount: 50000 },
      items: [
        { productId: 'p1', productName: '전자책', productType: 'digital_ebook', lineTotal: 19000, isSaleApplied: false, isBundle: false, isAddon: false },
      ],
      subtotalAmount: 19000,
      shippingFee: 0,
    })
    assert.equal(minFail.eligible, false)
    assert.equal(minFail.reasonCode, 'MIN_ORDER_NOT_MET')

    const zeroFail = calculateCouponDiscount({
      policy: { ...BASE_POLICY, discountType: 'fixed', discountValue: 20000 },
      items: [
        { productId: 'p1', productName: '전자책', productType: 'digital_ebook', lineTotal: 19000, isSaleApplied: false, isBundle: false, isAddon: false },
      ],
      subtotalAmount: 19000,
      shippingFee: 0,
    })
    assert.equal(zeroFail.eligible, false)
    assert.equal(zeroFail.reasonCode, 'ZERO_TOTAL_NOT_SUPPORTED')
  })

  await test('7. 관리자 쿠폰 입력 검증 (비회원 공용 제한, 코드 정규화, 유효기간 구분)', () => {
    assert.equal(normalizeCouponCode('  bdh-2026  '), 'BDH-2026')

    assert.throws(() => {
      validateCouponInput({
        name: '잘못된 비회원 쿠폰',
        discount_type: 'fixed',
        discount_value: 3000,
        issue_type: 'signup_auto',
        target_audience: 'all',
      })
    }, CouponServiceError)

    const valid = validateCouponInput({
      name: '신규 가입 환영 쿠폰',
      discount_type: 'percent',
      discount_value: 10,
      max_discount_amount: 5000,
      min_order_amount: 10000,
      issue_type: 'signup_auto',
      target_audience: 'member',
      apply_scope: 'all',
      validity_type: 'days_after_issue',
      valid_days: 30,
    })
    assert.equal(valid.valid_days, 30)
    assert.equal(valid.starts_at, null)
    assert.equal(valid.ends_at, null)
  })

  await test('8. prepareOrder 회귀: 쿠폰 미사용 주문 및 클라이언트 임의 discountAmount 조작 무시', async () => {
    let capturedDiscount = -1
    let capturedTotal = -1
    const mockRepo: OrderPrepareRepo = {
      async findProductByIdentifier() {
        return {
          id: '11111111-1111-4111-8111-111111111111',
          product_id: 'love-secret-ebook',
          slug: 'love-secret-ebook',
          name: '연애비급',
          price: 19000,
          type: 'digital_ebook',
          is_active: true,
        }
      },
      async findActiveEbookByProductId() {
        return {
          id: '22222222-2222-4222-8222-222222222222',
          slug: 'love-secret',
          product_id: '11111111-1111-4111-8111-111111111111',
          title: '연애비급',
          version: '1.0',
          is_active: true,
        }
      },
      async findBundleEbooksByProductId() {
        return []
      },
      async createOrderAtomic(params) {
        capturedDiscount = params.discount_amount
        capturedTotal = params.total_amount
        return {
          deduplicated: false,
          order_id: '33333333-3333-4333-8333-333333333333',
          merchant_uid: params.merchant_uid,
          payment_status: '결제대기',
          order_status: 'pending',
          subtotal_amount: params.subtotal_amount,
          shipping_fee: params.shipping_fee,
          total_amount: params.total_amount,
        }
      },
    }

    // 클라이언트가 악의적으로 discountAmount: 10000을 주입해도 서버는 무시하고 0원 할인/19000원 확정
    const res = await prepareOrder(
      {
        buyerType: 'member',
        paymentMethod: 'card',
        customerName: '테스터',
        customerEmail: 'tester@example.com',
        customerPhone: '01012345678',
        idempotencyKey: 'idem_test_no_coupon_12345678',
        discountAmount: 10000,
        items: [{ productId: 'love-secret-ebook', quantity: 1 }],
      } as any,
      { id: '44444444-4444-4444-8444-444444444444', email: 'tester@example.com' },
      mockRepo
    )
    assert.equal(res.ok, true)
    assert.equal(capturedDiscount, 0)
    assert.equal(capturedTotal, 19000)
  })

  await test('9. prepareOrder 회귀: 쿠폰 예약 실패 시 미결제 주문 즉시 롤백 및 차단', async () => {
    let rolledBackOrderId: string | null = null
    const mockRepo: OrderPrepareRepo = {
      async findProductByIdentifier() {
        return {
          id: '11111111-1111-4111-8111-111111111111',
          product_id: 'love-secret-ebook',
          slug: 'love-secret-ebook',
          name: '연애비급',
          price: 19000,
          type: 'digital_ebook',
          is_active: true,
        }
      },
      async findActiveEbookByProductId() {
        return {
          id: '22222222-2222-4222-8222-222222222222',
          slug: 'love-secret',
          product_id: '11111111-1111-4111-8111-111111111111',
          title: '연애비급',
          version: '1.0',
          is_active: true,
        }
      },
      async findBundleEbooksByProductId() {
        return []
      },
      async evaluateCoupon() {
        return {
          couponId: '55555555-5555-4555-8555-555555555555',
          userCouponId: '66666666-6666-4666-8666-666666666666',
          couponName: '3000원 할인',
          couponCode: null,
          discountType: 'fixed',
          discountValue: 3000,
          maxDiscountAmount: null,
          eligibleSubtotal: 19000,
          discountAmount: 3000,
          finalTotalAmount: 16000,
          itemAllocations: [{ productId: '11111111-1111-4111-8111-111111111111', productName: '연애비급', lineTotal: 19000, allocatedDiscount: 3000 }],
          isFirstPurchase: false,
          isRepurchase: true,
        }
      },
      async createOrderAtomic(params) {
        assert.equal(params.discount_amount, 3000)
        assert.equal(params.total_amount, 16000)
        return {
          deduplicated: false,
          order_id: '77777777-7777-4777-8777-777777777777',
          merchant_uid: params.merchant_uid,
          payment_status: '결제대기',
          order_status: 'pending',
          subtotal_amount: params.subtotal_amount,
          shipping_fee: params.shipping_fee,
          total_amount: params.total_amount,
        }
      },
      async reserveCoupon() {
        throw new CouponServiceError(409, 'COUPON_ALREADY_USED', '이미 사용 중이거나 사용한 쿠폰입니다.')
      },
      async rollbackUnpaidOrder(orderId: string) {
        rolledBackOrderId = orderId
      },
    }

    await assert.rejects(
      () =>
        prepareOrder(
          {
            buyerType: 'member',
            paymentMethod: 'bank_transfer_manual',
            depositorName: '홍길동',
            bankSnapshot: {
              bankName: '국민은행',
              bankAccount: '123-456',
              accountHolder: '이끌림',
              paymentNotice: '입금 안내',
            },
            customerName: '테스터',
            customerEmail: 'tester@example.com',
            customerPhone: '01012345678',
            idempotencyKey: 'idem_test_reserve_fail_12345678',
            userCouponId: '66666666-6666-4666-8666-666666666666',
            items: [{ productId: 'love-secret-ebook', quantity: 1 }],
          },
          { id: '44444444-4444-4444-8444-444444444444', email: 'tester@example.com' },
          mockRepo
        ),
      (err: unknown) => err instanceof OrderPrepareError && err.code === 'COUPON_ALREADY_USED'
    )
    assert.equal(rolledBackOrderId, '77777777-7777-4777-8777-777777777777')
  })

  // 10. 실물 + 디지털 혼합 주문 무료배송 기준(전체 상품 합계 50,000원 이상) 검증
  await test('10. prepareOrder 회귀: 실물+디지털 전체 상품 합계 50,000원 이상 무료배송 / 미만 3,000원', async () => {
    const mockCatalog: Record<string, any> = {
      'premium-bookmark': {
        id: 'aaaa1111-1111-4111-8111-111111111111',
        slug: 'premium-bookmark',
        name: '프리미엄 책갈피',
        price: 12000,
        type: 'physical',
        is_active: true,
      },
      'love-secret-ebook': {
        id: '11111111-1111-4111-8111-111111111111',
        slug: 'love-secret-ebook',
        name: '연애비급',
        price: 39000,
        type: 'digital_ebook',
        is_active: true,
      },
      'mini-ebook': {
        id: 'bbbb2222-2222-4222-8222-222222222222',
        slug: 'mini-ebook',
        name: '미니 전자책',
        price: 20000,
        type: 'digital_ebook',
        is_active: true,
      },
    }

    const capturedFees: number[] = []
    const mockRepo: OrderPrepareRepo = {
      async findProductByIdentifier(identifier: string) {
        return mockCatalog[identifier] || null
      },
      async findActiveEbookByProductId(productId: string) {
        return {
          id: '22222222-2222-4222-8222-222222222222',
          slug: productId,
          product_id: productId,
          title: '전자책',
          version: '1.0',
          is_active: true,
        }
      },
      async findBundleEbooksByProductId() {
        return []
      },
      async getShippingPolicy() {
        return {
          physicalSalesEnabled: true,
          shippingBaseFee: 3000,
          freeShippingThreshold: 50000,
          freeShippingEnabled: true,
          shippingNotice: null,
        }
      },
      async createOrderAtomic(params) {
        capturedFees.push(params.shipping_fee)
        return {
          deduplicated: false,
          order_id: '88888888-8888-4888-8888-888888888888',
          merchant_uid: params.merchant_uid,
          payment_status: '결제대기',
          order_status: 'pending',
          subtotal_amount: params.subtotal_amount,
          shipping_fee: params.shipping_fee,
          total_amount: params.total_amount,
        }
      },
    }

    // 케이스 A: 저가 실물(12,000) + 전자책(39,000) = 51,000원 (>= 50,000) -> 무료배송(0원)
    const resFree = await prepareOrder(
      {
        buyerType: 'member',
        paymentMethod: 'card',
        customerName: '테스터',
        customerEmail: 'tester@example.com',
        customerPhone: '01012345678',
        receiverName: '테스터',
        receiverPhone: '01012345678',
        zipcode: '06234',
        address: '서울특별시 강남구 테헤란로 1',
        detailAddress: '101호',
        idempotencyKey: 'idem_mixed_free_shipping_12345',
        items: [
          { productId: 'premium-bookmark', quantity: 1 },
          { productId: 'love-secret-ebook', quantity: 1 },
        ],
      },
      { id: '44444444-4444-4444-8444-444444444444', email: 'tester@example.com' },
      mockRepo
    )
    assert.equal(resFree.order.subtotalAmount, 51000)
    assert.equal(resFree.order.shippingFee, 0)
    assert.equal(resFree.order.totalAmount, 51000)

    // 케이스 B: 저가 실물(12,000) + 미니 전자책(20,000) = 32,000원 (< 50,000) -> 배송비 3,000원
    const resPaid = await prepareOrder(
      {
        buyerType: 'member',
        paymentMethod: 'card',
        customerName: '테스터',
        customerEmail: 'tester@example.com',
        customerPhone: '01012345678',
        receiverName: '테스터',
        receiverPhone: '01012345678',
        zipcode: '06234',
        address: '서울특별시 강남구 테헤란로 1',
        detailAddress: '101호',
        idempotencyKey: 'idem_mixed_paid_shipping_12345',
        items: [
          { productId: 'premium-bookmark', quantity: 1 },
          { productId: 'mini-ebook', quantity: 1 },
        ],
      },
      { id: '44444444-4444-4444-8444-444444444444', email: 'tester@example.com' },
      mockRepo
    )
    assert.equal(resPaid.order.subtotalAmount, 32000)
    assert.equal(resPaid.order.shippingFee, 3000)
    assert.equal(resPaid.order.totalAmount, 35000)

    // 케이스 C: 디지털 상품만(20,000) -> 배송비 0원
    const resDigitalOnly = await prepareOrder(
      {
        buyerType: 'member',
        paymentMethod: 'card',
        customerName: '테스터',
        customerEmail: 'tester@example.com',
        customerPhone: '01012345678',
        idempotencyKey: 'idem_digital_only_shipping_12345',
        items: [{ productId: 'mini-ebook', quantity: 1 }],
      },
      { id: '44444444-4444-4444-8444-444444444444', email: 'tester@example.com' },
      mockRepo
    )
    assert.equal(resDigitalOnly.order.subtotalAmount, 20000)
    assert.equal(resDigitalOnly.order.shippingFee, 0)
    assert.equal(resDigitalOnly.order.totalAmount, 20000)
    assert.deepEqual(capturedFees, [0, 3000, 0])
  })

  // 11. 경계값(49,999원 vs 50,000원), 쿠폰 할인 후 무료배송 유지, 실물+전자책+리포트 3종 복합 주문 & 복수 전자책 검증
  await test('11. 무료배송 경계값(49,999/50,000), 쿠폰 적용 후 무료배송 유지, 3종 복합 및 복수 전자책 주문', async () => {
    const mockCatalog: Record<string, any> = {
      'phys-10999': {
        id: 'aaaa1111-1111-4111-8111-111111111101',
        slug: 'phys-10999',
        name: '저가 실물 A',
        price: 10999,
        type: 'physical',
        is_active: true,
      },
      'phys-11000': {
        id: 'aaaa1111-1111-4111-8111-111111111102',
        slug: 'phys-11000',
        name: '저가 실물 B',
        price: 11000,
        type: 'physical',
        is_active: true,
      },
      'ebook-a': {
        id: 'bbbb2222-2222-4222-8222-222222222201',
        slug: 'ebook-a',
        name: '전자책 A',
        price: 39000,
        type: 'digital_ebook',
        is_active: true,
      },
      'ebook-b': {
        id: 'bbbb2222-2222-4222-8222-222222222202',
        slug: 'ebook-b',
        name: '전자책 B',
        price: 19000,
        type: 'digital_ebook',
        is_active: true,
      },
      'report-a': {
        id: 'cccc3333-3333-4333-8333-333333333301',
        slug: 'report-a',
        name: '프리미엄 리포트',
        price: 29000,
        type: 'digital_report',
        is_active: true,
      },
    }

    let lastCreatedItems: any[] = []
    const mockRepo: OrderPrepareRepo = {
      async findProductByIdentifier(identifier: string) {
        return mockCatalog[identifier] || null
      },
      async findActiveEbookByProductId(productId: string) {
        return {
          id: `eb-${productId.slice(-4)}`,
          slug: productId,
          product_id: productId,
          title: '전자책',
          version: '1.0',
          is_active: true,
        }
      },
      async findBundleEbooksByProductId() {
        return []
      },
      async getShippingPolicy() {
        return {
          physicalSalesEnabled: true,
          shippingBaseFee: 3000,
          freeShippingThreshold: 50000,
          freeShippingEnabled: true,
          shippingNotice: null,
        }
      },
      async evaluateCoupon(p) {
        return {
          couponId: '55555555-5555-4555-8555-555555555555',
          userCouponId: '66666666-6666-4666-8666-666666666666',
          couponName: '5000원 할인',
          couponCode: null,
          discountType: 'fixed',
          discountValue: 5000,
          maxDiscountAmount: null,
          eligibleSubtotal: p.subtotalAmount,
          discountAmount: 5000,
          finalTotalAmount: p.subtotalAmount + p.shippingFee - 5000,
          itemAllocations: [],
          isFirstPurchase: false,
          isRepurchase: true,
        }
      },
      async createOrderAtomic(params) {
        lastCreatedItems = params.items
        return {
          deduplicated: false,
          order_id: '99999999-9999-4999-8999-999999999999',
          merchant_uid: params.merchant_uid,
          payment_status: '결제대기',
          order_status: 'pending',
          subtotal_amount: params.subtotal_amount,
          shipping_fee: params.shipping_fee,
          total_amount: params.total_amount,
        }
      },
      async reserveCoupon() {
        return { redemptionId: 'redemp-1' }
      },
    }

    // (A) 경계값 49,999원 (10,999 + 39,000) -> 배송비 3,000원
    const res49999 = await prepareOrder(
      {
        buyerType: 'member',
        paymentMethod: 'card',
        customerName: '테스터',
        customerEmail: 'tester@example.com',
        customerPhone: '01012345678',
        receiverName: '테스터',
        receiverPhone: '01012345678',
        zipcode: '06234',
        address: '서울특별시 강남구 테헤란로 1',
        detailAddress: '101호',
        idempotencyKey: 'idem_boundary_49999_test',
        items: [
          { productId: 'phys-10999', quantity: 1 },
          { productId: 'ebook-a', quantity: 1 },
        ],
      },
      { id: '44444444-4444-4444-8444-444444444444', email: 'tester@example.com' },
      mockRepo
    )
    assert.equal(res49999.order.subtotalAmount, 49999)
    assert.equal(res49999.order.shippingFee, 3000)
    assert.equal(res49999.order.totalAmount, 52999)

    // (B) 경계값 50,000원 (11,000 + 39,000) + 쿠폰 5,000원 할인 -> 할인 후 45,000원이어도 무료배송(0원) 유지!
    const res50000Coupon = await prepareOrder(
      {
        buyerType: 'member',
        paymentMethod: 'card',
        customerName: '테스터',
        customerEmail: 'tester@example.com',
        customerPhone: '01012345678',
        receiverName: '테스터',
        receiverPhone: '01012345678',
        zipcode: '06234',
        address: '서울특별시 강남구 테헤란로 1',
        detailAddress: '101호',
        idempotencyKey: 'idem_boundary_50000_coupon_test',
        userCouponId: '66666666-6666-4666-8666-666666666666',
        items: [
          { productId: 'phys-11000', quantity: 1 },
          { productId: 'ebook-a', quantity: 1 },
        ],
      },
      { id: '44444444-4444-4444-8444-444444444444', email: 'tester@example.com' },
      mockRepo
    )
    assert.equal(res50000Coupon.order.subtotalAmount, 50000)
    assert.equal(res50000Coupon.order.shippingFee, 0)
    assert.equal(res50000Coupon.order.discountAmount, 5000)
    assert.equal(res50000Coupon.order.totalAmount, 45000)

    // (C) 실물(11,000) + 전자책 2권(39,000 + 19,000) + 리포트(29,000) 복합 주문 = 98,000원 -> 무료배송(0원) + 4개 품목 각각 스냅샷 보존
    const resComposite = await prepareOrder(
      {
        buyerType: 'member',
        paymentMethod: 'card',
        customerName: '테스터',
        customerEmail: 'tester@example.com',
        customerPhone: '01012345678',
        birthDate: '1990-01-01',
        birthTime: '12:00',
        gender: 'female',
        calendarType: 'solar',
        receiverName: '테스터',
        receiverPhone: '01012345678',
        zipcode: '06234',
        address: '서울특별시 강남구 테헤란로 1',
        detailAddress: '101호',
        idempotencyKey: 'idem_composite_4items_test',
        items: [
          { productId: 'phys-11000', quantity: 1 },
          { productId: 'ebook-a', quantity: 1 },
          { productId: 'ebook-b', quantity: 1 },
          { productId: 'report-a', quantity: 1 },
        ],
      },
      { id: '44444444-4444-4444-8444-444444444444', email: 'tester@example.com' },
      mockRepo
    )
    assert.equal(resComposite.order.subtotalAmount, 98000)
    assert.equal(resComposite.order.shippingFee, 0)
    assert.equal(resComposite.order.totalAmount, 98000)
    assert.equal(lastCreatedItems.length, 4)
    assert.equal(lastCreatedItems.filter((i) => i.product_type === 'digital_ebook').length, 2)
  })

  // 12. 무통장 입금 + 추가 구매 상품 특별가 + 필수 옵션 검증 + 쿠폰 + 무료배송 + 비활성 추가상품/복수 리포트 차단 회귀
  await test('12. 무통장 입금 추가 구매·옵션·쿠폰·무료배송·비활성 추가상품·복수 리포트 차단 회귀', async () => {
    const baseReportId = '631a5aa2-5f39-4f13-9a40-32d1cf3570f5'
    const secondReportId = 'a0314e9f-6dcf-4699-a8ec-d4a9d2686ace'
    const loveAddonId = 'bb61bbaa-365e-41d4-adc8-132f9043270d'
    const bookmarkAddonId = 'a36e938d-0a6d-407c-88cf-6d3b4d3b52cc'
    const inactiveAddonProdId = 'dddd4444-4444-4444-8444-444444444444'

    const catalog: Record<string, any> = {
      [baseReportId]: {
        id: baseReportId,
        slug: 'baekdohwa-report',
        product_id: 'baekdohwa-report',
        name: '선천코드 연애 리포트',
        price: 39000,
        type: 'digital_report',
        is_active: true,
      },
      'baekdohwa-report': {
        id: baseReportId,
        slug: 'baekdohwa-report',
        product_id: 'baekdohwa-report',
        name: '선천코드 연애 리포트',
        price: 39000,
        type: 'digital_report',
        is_active: true,
      },
      [secondReportId]: {
        id: secondReportId,
        slug: 'abundance-report',
        product_id: 'abundance-report',
        name: '선천코드 풍요 리포트',
        price: 39000,
        type: 'digital_report',
        is_active: true,
      },
      'abundance-report': {
        id: secondReportId,
        slug: 'abundance-report',
        product_id: 'abundance-report',
        name: '선천코드 풍요 리포트',
        price: 39000,
        type: 'digital_report',
        is_active: true,
      },
      [loveAddonId]: {
        id: loveAddonId,
        slug: 'love-secret-ebook',
        product_id: 'love-secret-ebook',
        name: '연애비급',
        price: 19000,
        type: 'digital_ebook',
        is_active: true,
      },
      'love-secret-ebook': {
        id: loveAddonId,
        slug: 'love-secret-ebook',
        product_id: 'love-secret-ebook',
        name: '연애비급',
        price: 19000,
        type: 'digital_ebook',
        is_active: true,
      },
      [bookmarkAddonId]: {
        id: bookmarkAddonId,
        slug: 'premium-bookmark',
        product_id: 'premium-bookmark',
        name: '프리미엄 플라워 북마크 세트',
        price: 1900,
        type: 'physical',
        is_active: true,
      },
      'premium-bookmark': {
        id: bookmarkAddonId,
        slug: 'premium-bookmark',
        product_id: 'premium-bookmark',
        name: '프리미엄 플라워 북마크 세트',
        price: 1900,
        type: 'physical',
        is_active: true,
      },
      [inactiveAddonProdId]: {
        id: inactiveAddonProdId,
        slug: 'unlinked-ebook',
        product_id: 'unlinked-ebook',
        name: '미연결 전자책',
        price: 19000,
        type: 'digital_ebook',
        is_active: true,
      },
    }

    let lastCreatedParams: any = null
    const mockBankRepo: OrderPrepareRepo = {
      async findProductByIdentifier(identifier: string) {
        return catalog[identifier] || null
      },
      async findActiveEbookByProductId(productId: string) {
        return {
          id: `eb-${productId.slice(0, 8)}`,
          slug: productId,
          product_id: productId,
          title: '전자책',
          version: '1.0',
          is_active: true,
        }
      },
      async findBundleEbooksByProductId() {
        return []
      },
      async findProductOptionsByProductId(productId: string) {
        if (productId === bookmarkAddonId) {
          return [
            {
              id: 'opt-rose-1',
              product_id: bookmarkAddonId,
              group_name: '색상',
              option_name: '로즈 골드',
              additional_price: 500,
              is_required: true,
              is_active: true,
              sort_order: 10,
              stock_quantity: 10,
            },
          ]
        }
        return []
      },
      async findActiveProductAddon(baseId: string, addonProdId: string) {
        if (baseId === baseReportId && addonProdId === loveAddonId) {
          return {
            id: 'addon-map-love',
            base_product_id: baseReportId,
            addon_product_id: loveAddonId,
            addon_price: 16000,
            is_active: true,
            sort_order: 10,
            notice: null,
            max_quantity: 1,
          }
        }
        if (baseId === baseReportId && addonProdId === bookmarkAddonId) {
          return {
            id: 'addon-map-bookmark',
            base_product_id: baseReportId,
            addon_product_id: bookmarkAddonId,
            addon_price: 1500,
            is_active: true,
            sort_order: 20,
            notice: null,
            max_quantity: 1,
          }
        }
        return null
      },
      async getShippingPolicy() {
        return {
          physicalSalesEnabled: true,
          shippingBaseFee: 3000,
          freeShippingThreshold: 50000,
          freeShippingEnabled: true,
          shippingNotice: null,
        }
      },
      async isMultiReportPurchaseEnabled() {
        return false
      },
      async evaluateCoupon(p) {
        return {
          couponId: '55555555-5555-4555-8555-555555555555',
          userCouponId: '66666666-6666-4666-8666-666666666666',
          couponName: '3000원 할인',
          couponCode: null,
          discountType: 'fixed',
          discountValue: 3000,
          maxDiscountAmount: null,
          eligibleSubtotal: p.subtotalAmount,
          discountAmount: 3000,
          finalTotalAmount: p.subtotalAmount + p.shippingFee - 3000,
          itemAllocations: [],
          isFirstPurchase: false,
          isRepurchase: true,
        }
      },
      async reserveCoupon() {
        return { redemptionId: 'redemp-bank-1' }
      },
      async createOrderAtomic(params) {
        lastCreatedParams = params
        return {
          deduplicated: false,
          order_id: '77777777-7777-4777-8777-777777777701',
          merchant_uid: params.merchant_uid,
          payment_status: '결제대기',
          order_status: 'pending',
          subtotal_amount: params.subtotal_amount,
          shipping_fee: params.shipping_fee,
          total_amount: params.total_amount,
        }
      },
    }

    const baseBankPayload = {
      buyerType: 'member' as const,
      paymentMethod: 'bank_transfer_manual' as const,
      depositorName: '홍길동',
      bankSnapshot: {
        bankName: '국민은행',
        bankAccount: '123-456',
        accountHolder: '이끌림',
        paymentNotice: '입금 안내',
      },
      customerName: '테스터',
      customerEmail: 'tester@example.com',
      customerPhone: '01012345678',
      birthDate: '1990-01-01',
      birthTime: '12:00',
      gender: 'female',
      calendarType: 'solar' as const,
      receiverName: '테스터',
      receiverPhone: '01012345678',
      zipcode: '06234',
      address: '서울특별시 강남구 테헤란로 1',
      detailAddress: '101호',
    }

    // (1) 정상 무통장 입금: 연애 리포트(39,000) + 연애비급 추가특가(16,000) + 북마크 추가특가(1,500 + 옵션 500) = 57,000원 (>= 50,000 무료배송) - 쿠폰 3,000원 = 54,000원
    const okRes = await prepareOrder(
      {
        ...baseBankPayload,
        idempotencyKey: 'idem_bank_addon_ok_12345',
        userCouponId: '66666666-6666-4666-8666-666666666666',
        items: [
          { productId: baseReportId, quantity: 1 },
          { productId: loveAddonId, quantity: 1, isAddon: true, parentProductId: baseReportId, addonId: 'addon-map-love' },
          { productId: bookmarkAddonId, quantity: 1, isAddon: true, parentProductId: baseReportId, addonId: 'addon-map-bookmark', optionId: 'opt-rose-1' },
        ],
      },
      { id: '44444444-4444-4444-8444-444444444444', email: 'tester@example.com' },
      mockBankRepo
    )
    assert.equal(okRes.order.paymentStatus, '결제대기') // 입금 확인 전 결제대기 유지 (권한 미지급)
    assert.equal(okRes.order.subtotalAmount, 57000)
    assert.equal(okRes.order.shippingFee, 0)
    assert.equal(okRes.order.discountAmount, 3000)
    assert.equal(okRes.order.totalAmount, 54000)
    assert.equal(lastCreatedParams.items.length, 3)
    assert.equal(lastCreatedParams.items[1].unit_price, 16000)
    assert.equal(lastCreatedParams.items[2].unit_price, 2000) // 1,500 + 옵션 500
    assert.equal(lastCreatedParams.items[2].option_id, 'opt-rose-1')

    // (2) 필수 옵션 미선택 차단
    await assert.rejects(
      () =>
        prepareOrder(
          {
            ...baseBankPayload,
            idempotencyKey: 'idem_bank_missing_opt_12345',
            items: [
              { productId: baseReportId, quantity: 1 },
              { productId: bookmarkAddonId, quantity: 1, isAddon: true, parentProductId: baseReportId, addonId: 'addon-map-bookmark' },
            ],
          },
          { id: '44444444-4444-4444-8444-444444444444', email: 'tester@example.com' },
          mockBankRepo
        ),
      (err: unknown) => err instanceof OrderPrepareError && err.code === 'REQUIRED_OPTION_MISSING'
    )

    // (3) 비활성/미연결 추가 구매 상품 차단
    await assert.rejects(
      () =>
        prepareOrder(
          {
            ...baseBankPayload,
            idempotencyKey: 'idem_bank_unlinked_addon_12345',
            items: [
              { productId: baseReportId, quantity: 1 },
              { productId: inactiveAddonProdId, quantity: 1, isAddon: true, parentProductId: baseReportId },
            ],
          },
          { id: '44444444-4444-4444-8444-444444444444', email: 'tester@example.com' },
          mockBankRepo
        ),
      (err: unknown) => err instanceof OrderPrepareError && err.code === 'ADDON_NOT_AVAILABLE'
    )

    // (4) 복수 리포트 구매 OFF 설정 유지 확인
    await assert.rejects(
      () =>
        prepareOrder(
          {
            ...baseBankPayload,
            idempotencyKey: 'idem_bank_multi_report_blocked_12345',
            items: [
              { productId: baseReportId, quantity: 1 },
              { productId: secondReportId, quantity: 1 },
            ],
          },
          { id: '44444444-4444-4444-8444-444444444444', email: 'tester@example.com' },
          mockBankRepo
        ),
      (err: unknown) => err instanceof OrderPrepareError && err.code === 'MULTIPLE_REPORTS_NOT_SUPPORTED'
    )
  })

  console.log(`\n총 ${passed}건 테스트 통과`)
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err)
  process.exit(1)
})
