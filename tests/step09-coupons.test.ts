import assert from 'node:assert/strict'
import { calculateCouponDiscount, normalizeCouponCode, type CouponDiscountPolicy } from '../lib/coupon'
import { validateCouponInput, CouponServiceError } from '../lib/server/coupons-service'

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

  console.log(`\n총 ${passed}건 테스트 통과`)
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err)
  process.exit(1)
})
