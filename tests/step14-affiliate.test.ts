import assert from 'node:assert/strict'
import {
  DEFAULT_AFFILIATE_SETTINGS,
  buildAffiliateReferralUrl,
  calculateOrderAffiliateCommissionPure,
  calculatePartnerMonthlySettlementPure,
  detectSelfReferralPure,
  normalizeReferralCode,
  recalculateCommissionAfterRefundPure,
  resolveLastClickAttributionPure,
  verifyOrdersBeforePayoutPure,
} from '../lib/affiliate'
import {
  createSignedAffiliateCookieValue,
  verifySignedAffiliateCookieValue,
} from '../lib/server/affiliate-service'

function runTest(name: string, fn: () => void) {
  try {
    fn()
    console.log(`PASS: ${name}`)
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

const DAY_MS = 86_400_000
const T0 = Date.parse('2026-12-01T00:00:00Z')

// 1. Last Click + 30일 귀속 규칙
runTest('1. Last Click 30일 규칙이 직접 방문 시 기존 추천을 유지하고 다른 파트너 클릭 시 갱신한다', () => {
  const first = resolveLastClickAttributionPure({
    existing: null,
    incomingValidPartner: { partnerId: 'p1', referralCode: 'PARTNER1' },
    attributionWindowDays: 30,
    nowMs: T0,
  })
  assert.ok(first)
  assert.equal(first.partnerId, 'p1')
  assert.equal(first.expiresAtMs, T0 + 30 * DAY_MS)

  const direct = resolveLastClickAttributionPure({
    existing: first,
    incomingValidPartner: null,
    attributionWindowDays: 30,
    nowMs: T0 + 10 * DAY_MS,
  })
  assert.ok(direct)
  assert.equal(direct.partnerId, 'p1')
  assert.equal(direct.expiresAtMs, T0 + 30 * DAY_MS)

  const switched = resolveLastClickAttributionPure({
    existing: direct,
    incomingValidPartner: { partnerId: 'p2', referralCode: 'PARTNER2' },
    attributionWindowDays: 30,
    nowMs: T0 + 15 * DAY_MS,
  })
  assert.ok(switched)
  assert.equal(switched.partnerId, 'p2')
  assert.equal(switched.expiresAtMs, T0 + 45 * DAY_MS)

  const expired = resolveLastClickAttributionPure({
    existing: switched,
    incomingValidPartner: null,
    attributionWindowDays: 30,
    nowMs: T0 + 46 * DAY_MS,
  })
  assert.equal(expired, null)
})

// 2. 서명 쿠키 위변조·만료·브랜드 분리 검증
runTest('2. 추천인 서명 쿠키가 정상 요청만 통과시키고 변조·만료·타 브랜드 쿠키를 차단한다', () => {
  const cookie = createSignedAffiliateCookieValue(
    {
      partnerId: 'p1',
      referralCode: 'BDH001',
      firstClickedAtMs: T0,
      lastClickedAtMs: T0,
      expiresAtMs: T0 + 30 * DAY_MS,
    },
    'baekdohwa'
  )

  const ok = verifySignedAffiliateCookieValue(cookie, 'baekdohwa', T0 + 1000)
  assert.ok(ok)
  assert.equal(ok.partnerId, 'p1')
  assert.equal(verifySignedAffiliateCookieValue(`${cookie}x`, 'baekdohwa', T0 + 1000), null)
  assert.equal(verifySignedAffiliateCookieValue(cookie, 'jmschool', T0 + 1000), null)
  assert.equal(verifySignedAffiliateCookieValue(cookie, 'baekdohwa', T0 + 31 * DAY_MS), null)
})

// 3. 자기 추천 차단 검증
runTest('3. 파트너 본인 계정·이메일·전화번호 일치 시 자기 추천을 자동 차단한다', () => {
  const partner = {
    linkedUserId: 'user-partner-1',
    contactEmail: 'Partner@Example.com',
    contactPhone: '010-1234-5678',
  }
  assert.equal(detectSelfReferralPure({ partner, buyer: { userId: 'user-partner-1' } }).blocked, true)
  assert.equal(detectSelfReferralPure({ partner, buyer: { email: 'partner@example.com' } }).blocked, true)
  assert.equal(detectSelfReferralPure({ partner, buyer: { phone: '01012345678' } }).blocked, true)
  assert.equal(
    detectSelfReferralPure({
      partner,
      buyer: { userId: 'other-user', email: 'buyer@example.com', phone: '010-9999-8888' },
    }).blocked,
    false
  )
})

// 4. 수수료 계산: 쿠폰 안분(원 단위 오차 방지) + 배송비 제외 + 제외 상품 + 상품별 차등 수수료율
runTest('4. 배송비 제외·쿠폰 할인 원 단위 정밀 안분·제외 상품·파트너별 차등 요율이 정확하다', () => {
  const result = calculateOrderAffiliateCommissionPure({
    items: [
      { productId: 'prod-report', productName: '선천코드 리포트', lineTotal: 60000 },
      { productId: 'prod-ebook', productName: '전자책', lineTotal: 40000 },
      { productId: 'prod-excluded', productName: '제외 실물 상품', lineTotal: 20000 },
    ],
    orderDiscountAmount: 12000,
    orderShippingFee: 3500,
    partnerId: 'p1',
    partnerDefaultRateBps: 3000,
    settings: DEFAULT_AFFILIATE_SETTINGS,
    productRules: [
      { partnerId: null, productId: 'prod-excluded', isExcluded: true, commissionRateBps: null },
      { partnerId: 'p1', productId: 'prod-ebook', isExcluded: false, commissionRateBps: 2000 },
    ],
  })
  assert.equal(result.orderSubtotalAmount, 120000)
  assert.equal(result.orderShippingFee, 3500)
  assert.equal(result.eligibleProductAmount, 90000)
  assert.equal(result.commissionAmount, 23400)

  // 나누어떨어지지 않는 쿠폰(10,000원 / 3개 동일 상품)도 합계 오차 0원 보장
  const oddCoupon = calculateOrderAffiliateCommissionPure({
    items: [
      { productId: 'a', productName: 'A', lineTotal: 10000 },
      { productId: 'b', productName: 'B', lineTotal: 10000 },
      { productId: 'c', productName: 'C', lineTotal: 10000 },
    ],
    orderDiscountAmount: 10000,
    orderShippingFee: 0,
    partnerId: 'p1',
    partnerDefaultRateBps: 3000,
    settings: DEFAULT_AFFILIATE_SETTINGS,
    productRules: [],
  })
  const sumAllocated = oddCoupon.appliedRateSummary.reduce((s, x) => s + x.allocatedDiscount, 0)
  assert.equal(sumAllocated, 10000)
  assert.equal(oddCoupon.eligibleProductAmount, 20000)
})

// 5. 전액 환불 · 부분 환불 · 지급 완료 후 환불(Clawback)
runTest('5. 전액 환불·부분 환불 재계산 및 지급 완료 후 환불 차감액(Clawback)이 정확하다', () => {
  const full = recalculateCommissionAfterRefundPure({
    currentStatus: 'pending_hold',
    eligibleProductAmount: 100000,
    originalCommissionAmount: 30000,
    totalOrderPaidProductAmount: 100000,
    cumulativeRefundedAmount: 100000,
  })
  assert.equal(full.nextStatus, 'cancelled')
  assert.equal(full.nextCommissionAmount, 0)

  const partial = recalculateCommissionAfterRefundPure({
    currentStatus: 'pending_hold',
    eligibleProductAmount: 100000,
    originalCommissionAmount: 30000,
    totalOrderPaidProductAmount: 100000,
    cumulativeRefundedAmount: 40000,
  })
  assert.equal(partial.nextStatus, 'adjusted')
  assert.equal(partial.nextCommissionAmount, 18000)

  const postPaid = recalculateCommissionAfterRefundPure({
    currentStatus: 'paid',
    eligibleProductAmount: 100000,
    originalCommissionAmount: 30000,
    totalOrderPaidProductAmount: 100000,
    cumulativeRefundedAmount: 100000,
  })
  assert.equal(postPaid.nextStatus, 'paid')
  assert.equal(postPaid.clawbackAdjustmentAmount, -30000)
})

// 6. 월별 정산: 세무 유형별(일괄 3.3% 강제 금지) + 부가세 포함/별도 + 최소금액 및 음수 잔액 이월
runTest('6. 월별 정산에서 세무 유형별 원천징수·부가세·최소지급액 이월·음수 잔액 이월이 정확하다', () => {
  // 최소 지급액 미달 이월
  const carry = calculatePartnerMonthlySettlementPure({
    grossCommissionAmount: 8000,
    adjustmentAmount: 0,
    carryoverInAmount: 1000,
    minPayoutAmount: 10000,
    taxType: 'individual_withholding',
    withholdingRateBps: 330,
  })
  assert.equal(carry.status, 'carried_over')
  assert.equal(carry.carryoverOutAmount, 9000)

  // 차감 금액 부족(음수 잔액) -> 음수 그대로 차기 이월
  const negativeCarry = calculatePartnerMonthlySettlementPure({
    grossCommissionAmount: 10000,
    adjustmentAmount: -30000,
    carryoverInAmount: 0,
    minPayoutAmount: 10000,
    taxType: 'individual_withholding',
    withholdingRateBps: 330,
  })
  assert.equal(negativeCarry.status, 'carried_over')
  assert.equal(negativeCarry.carryoverOutAmount, -20000)

  // 관리자 확인 전(pending_review): 3.3% 강제 공제하지 않음 + requiresTaxReview=true
  const pendingTax = calculatePartnerMonthlySettlementPure({
    grossCommissionAmount: 100000,
    adjustmentAmount: 0,
    carryoverInAmount: 0,
    minPayoutAmount: 10000,
    taxType: 'pending_review',
  })
  assert.equal(pendingTax.withholdingTaxAmount, 0)
  assert.equal(pendingTax.requiresTaxReview, true)

  // 개인 원천징수(관리자 지정 3.3% = 330bps)
  const indiv33 = calculatePartnerMonthlySettlementPure({
    grossCommissionAmount: 100000,
    adjustmentAmount: 0,
    carryoverInAmount: 0,
    minPayoutAmount: 10000,
    taxType: 'individual_withholding',
    withholdingRateBps: 330,
  })
  assert.equal(indiv33.withholdingTaxAmount, 3300)
  assert.equal(indiv33.netPayableAmount, 96700)

  // 사업자 부가세 포함 (110,000원 -> 부가세 10,000, 실지급 110,000)
  const bizInc = calculatePartnerMonthlySettlementPure({
    grossCommissionAmount: 110000,
    adjustmentAmount: 0,
    carryoverInAmount: 0,
    minPayoutAmount: 10000,
    taxType: 'business_vat_included',
    businessVatRateBps: 1000,
  })
  assert.equal(bizInc.vatAmount, 10000)
  assert.equal(bizInc.netPayableAmount, 110000)

  // 사업자 부가세 별도 (100,000원 + 부가세 10,000 = 실지급 110,000)
  const bizSep = calculatePartnerMonthlySettlementPure({
    grossCommissionAmount: 100000,
    adjustmentAmount: 0,
    carryoverInAmount: 0,
    minPayoutAmount: 10000,
    taxType: 'business_vat_separate',
    businessVatRateBps: 1000,
  })
  assert.equal(bizSep.vatAmount, 10000)
  assert.equal(bizSep.netPayableAmount, 110000)
})

// 7. 지급 직전 환불·분쟁·보류기간 재검증
runTest('7. 지급 직전 재검증이 환불·분쟁·보류 미경과 주문을 정확히 차단한다', () => {
  const check = verifyOrdersBeforePayoutPure(
    [
      { orderId: 'o1', paymentStatus: '결제완료', refundStatus: 'none', hasOpenClaim: false, holdUntilAtMs: T0 - 1000 },
      { orderId: 'o2', paymentStatus: '결제완료', refundStatus: 'requested', hasOpenClaim: false, holdUntilAtMs: T0 - 1000 },
      { orderId: 'o3', paymentStatus: '결제완료', refundStatus: 'none', hasOpenClaim: true, holdUntilAtMs: T0 - 1000 },
      { orderId: 'o4', paymentStatus: '결제완료', refundStatus: 'none', hasOpenClaim: false, holdUntilAtMs: T0 + 5000 },
    ],
    T0
  )
  assert.equal(check.safeToPay, false)
  assert.deepEqual(
    check.blockedOrders.map((b) => b.orderId),
    ['o2', 'o3', 'o4']
  )
})

// 8. 추천 코드 정규화 및 추천 링크 빌더
runTest('8. 추천 코드 정규화와 메인·상품별 추천 링크 생성이 안전하게 동작한다', () => {
  assert.equal(normalizeReferralCode(' bdh_vip01 '), 'BDH_VIP01')
  assert.equal(normalizeReferralCode('ab'), '')
  const url = buildAffiliateReferralUrl({
    path: '/reports/baekdohwa-report',
    referralCode: 'bdh_vip01',
    utmSource: 'instagram',
  })
  assert.equal(
    url,
    'https://www.baekdohwa.com/reports/baekdohwa-report?ref=BDH_VIP01&utm_source=instagram'
  )
})

console.log('ALL STEP 14-A AFFILIATE TESTS PASSED (8/8)')
