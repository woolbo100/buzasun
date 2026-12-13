import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  AFFILIATE_COOKIE_NAME,
  DEFAULT_AFFILIATE_SETTINGS,
  chooseEffectiveAttributionPure,
  recalculateCommissionAfterRefundPure,
  resolvePaymentConfirmTransitionPure,
  type AttributionRecord,
} from '../lib/affiliate'
import {
  attachAffiliateToPreparedOrder,
  buildAffiliateCookieOptions,
  confirmAffiliateCommissionOnPaidOrder,
  createSignedAffiliateCookieValue,
  extractCookieValueFromHeader,
  verifySignedAffiliateCookieValue,
} from '../lib/server/affiliate-service'

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn()
    console.log(`PASS: ${name}`)
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

const DAY_MS = 86_400_000
const T0 = Date.parse('2026-12-01T00:00:00Z')

async function main() {
  // 1. 서명 쿠키 바인딩(boundUserId) · 헤더 추출 · HttpOnly/SameSite 옵션 검증
  await runTest('1. 서명 쿠키가 boundUserId를 보존하고 헤더 추출 및 HttpOnly 옵션이 정확하다', () => {
    const rec: AttributionRecord = {
      partnerId: 'partner-1',
      referralCode: 'BDHPARTNER',
      firstClickedAtMs: T0,
      lastClickedAtMs: T0 + DAY_MS,
      expiresAtMs: T0 + 31 * DAY_MS,
      boundUserId: 'user-A',
    }
    const signed = createSignedAffiliateCookieValue(rec)
    const header = `other=123; ${AFFILIATE_COOKIE_NAME}=${encodeURIComponent(signed)}; theme=dark`
    const extracted = extractCookieValueFromHeader(header, AFFILIATE_COOKIE_NAME)
    assert.equal(extracted, signed)

    const verified = verifySignedAffiliateCookieValue(extracted, 'baekdohwa', T0 + 2 * DAY_MS)
    assert.ok(verified)
    assert.equal(verified.partnerId, 'partner-1')
    assert.equal(verified.boundUserId, 'user-A')

    const opts = buildAffiliateCookieOptions(rec.expiresAtMs, T0 + 2 * DAY_MS)
    assert.equal(opts.httpOnly, true)
    assert.equal(opts.sameSite, 'lax')
    assert.equal(opts.path, '/')
    assert.ok(opts.maxAge > 28 * 86400)
  })

  // 2. 타인 계정 로그인 및 비회원 전환 시 타인 귀속 쿠키 혼입 차단
  await runTest('2. 로그아웃/계정 전환 시 타인(user-A)에게 바인딩된 추천 쿠키가 user-B 또는 비회원에 혼입되지 않는다', () => {
    const cookieBoundToA: AttributionRecord = {
      partnerId: 'partner-A',
      referralCode: 'PARTNERA',
      firstClickedAtMs: T0,
      lastClickedAtMs: T0 + 5 * DAY_MS,
      expiresAtMs: T0 + 35 * DAY_MS,
      boundUserId: 'user-A',
    }

    // 다른 계정(user-B)으로 로그인한 경우: 타인 쿠키 거부
    const forUserB = chooseEffectiveAttributionPure({
      cookieAttr: cookieBoundToA,
      userAttr: null,
      currentUserId: 'user-B',
      nowMs: T0 + 6 * DAY_MS,
    })
    assert.equal(forUserB.cookieRejectedForOtherUser, true)
    assert.equal(forUserB.chosen, null)

    // 비회원(null)으로 전환된 경우: 이전 회원 쿠키 거부
    const forGuest = chooseEffectiveAttributionPure({
      cookieAttr: cookieBoundToA,
      userAttr: null,
      currentUserId: null,
      nowMs: T0 + 6 * DAY_MS,
    })
    assert.equal(forGuest.cookieRejectedForOtherUser, true)
    assert.equal(forGuest.chosen, null)

    // 본인(user-A)인 경우 정상 인정
    const forUserA = chooseEffectiveAttributionPure({
      cookieAttr: cookieBoundToA,
      userAttr: null,
      currentUserId: 'user-A',
      nowMs: T0 + 6 * DAY_MS,
    })
    assert.equal(forUserA.cookieRejectedForOtherUser, false)
    assert.equal(forUserA.chosen?.partnerId, 'partner-A')

    // 비회원 클릭 쿠키(boundUserId: null)는 로그인한 user-B에게 정상 연동
    const unboundCookie: AttributionRecord = {
      ...cookieBoundToA,
      boundUserId: null,
    }
    const unboundForUserB = chooseEffectiveAttributionPure({
      cookieAttr: unboundCookie,
      userAttr: null,
      currentUserId: 'user-B',
      nowMs: T0 + 6 * DAY_MS,
    })
    assert.equal(unboundForUserB.cookieRejectedForOtherUser, false)
    assert.equal(unboundForUserB.chosen?.partnerId, 'partner-A')
  })

  // 3. 쿠키와 회원 서버 귀속이 다를 때 마지막 유효 클릭 시각 기준 판별 (만료일 임의 연장 금지)
  await runTest('3. 쿠키와 회원 서버 귀속이 다르면 마지막 유효 클릭 시각(lastClickedAtMs) 기준으로 판별한다', () => {
    const olderCookie: AttributionRecord = {
      partnerId: 'partner-OLD',
      referralCode: 'OLD',
      firstClickedAtMs: T0,
      lastClickedAtMs: T0 + 2 * DAY_MS,
      expiresAtMs: T0 + 32 * DAY_MS,
      boundUserId: null,
    }
    const newerUserAttr: AttributionRecord = {
      partnerId: 'partner-NEW',
      referralCode: 'NEW',
      firstClickedAtMs: T0 + 5 * DAY_MS,
      lastClickedAtMs: T0 + 5 * DAY_MS,
      expiresAtMs: T0 + 35 * DAY_MS,
      boundUserId: 'user-1',
    }

    const res1 = chooseEffectiveAttributionPure({
      cookieAttr: olderCookie,
      userAttr: newerUserAttr,
      currentUserId: 'user-1',
      nowMs: T0 + 10 * DAY_MS,
    })
    assert.equal(res1.chosen?.partnerId, 'partner-NEW')
    assert.equal(res1.chosen?.expiresAtMs, T0 + 35 * DAY_MS) // 만료일 임의 연장 없음

    const newerCookie: AttributionRecord = {
      partnerId: 'partner-LATEST',
      referralCode: 'LATEST',
      firstClickedAtMs: T0 + 8 * DAY_MS,
      lastClickedAtMs: T0 + 8 * DAY_MS,
      expiresAtMs: T0 + 38 * DAY_MS,
      boundUserId: null,
    }
    const res2 = chooseEffectiveAttributionPure({
      cookieAttr: newerCookie,
      userAttr: newerUserAttr,
      currentUserId: 'user-1',
      nowMs: T0 + 10 * DAY_MS,
    })
    assert.equal(res2.chosen?.partnerId, 'partner-LATEST')
  })

  // 4. 반복 부분 환불 시 누적 환불액 및 기존 조정액 검증으로 중복 차감 방지
  await runTest('4. 반복 부분 환불 시 지급 전 재계산 및 지급 후 증분 차감(Clawback)이 중복 차감 없이 정확하다', () => {
    // 100,000원 상품, 원래 수수료 30,000원 (30%)
    // (A) 지급 완료(paid) 상태에서 1차 부분 환불 40,000원 -> 목표 차감 -12,000원
    const firstPaidRefund = recalculateCommissionAfterRefundPure({
      currentStatus: 'paid',
      eligibleProductAmount: 100000,
      originalCommissionAmount: 30000,
      totalOrderPaidProductAmount: 100000,
      cumulativeRefundedAmount: 40000,
      alreadyClawbackedAmount: 0,
    })
    assert.equal(firstPaidRefund.clawbackAdjustmentAmount, -12000)

    // (B) 1차 환불과 동일한 웹훅이 중복 도착(이미 -12,000원 차감됨) -> 추가 차감 0원!
    const dupFirstRefund = recalculateCommissionAfterRefundPure({
      currentStatus: 'paid',
      eligibleProductAmount: 100000,
      originalCommissionAmount: 30000,
      totalOrderPaidProductAmount: 100000,
      cumulativeRefundedAmount: 40000,
      alreadyClawbackedAmount: -12000,
    })
    assert.equal(dupFirstRefund.clawbackAdjustmentAmount, 0)

    // (C) 2차 부분 환불 30,000원 추가(누적 70,000원) -> 목표 총 차감 -21,000원 중 기존 -12,000원 제외, 증분 -9,000원만 차감!
    const secondPaidRefund = recalculateCommissionAfterRefundPure({
      currentStatus: 'paid',
      eligibleProductAmount: 100000,
      originalCommissionAmount: 30000,
      totalOrderPaidProductAmount: 100000,
      cumulativeRefundedAmount: 70000,
      alreadyClawbackedAmount: -12000,
    })
    assert.equal(secondPaidRefund.clawbackAdjustmentAmount, -9000)

    // (D) 지급 전(pending_hold -> adjusted) 반복 부분 환불: 원래 30,000원 기준으로 누적 70% 환불 시 잔여 9,000원
    const prePaidSecond = recalculateCommissionAfterRefundPure({
      currentStatus: 'adjusted',
      eligibleProductAmount: 100000,
      originalCommissionAmount: 30000,
      totalOrderPaidProductAmount: 100000,
      cumulativeRefundedAmount: 70000,
    })
    assert.equal(prePaidSecond.nextStatus, 'adjusted')
    assert.equal(prePaidSecond.nextCommissionAmount, 9000)
  })

  // 5. 결제 완료 및 환불 이벤트 순서 역전(Out-of-order) 및 중복 웹훅 멱등성 검증
  await runTest('5. 환불 이벤트가 결제 완료보다 먼저 도착하거나 결제 완료가 중복 호출되어도 정확한 상태를 유지한다', () => {
    // 정상 전이: tracked_unpaid -> pending_hold
    const normal = resolvePaymentConfirmTransitionPure({
      currentStatus: 'tracked_unpaid',
      isSelfReferralBlocked: false,
      commissionAmount: 30000,
      cumulativeRefundedAmount: 0,
      alreadyHasPaidAt: false,
    })
    assert.equal(normal.shouldUpdate, true)
    assert.equal(normal.nextStatus, 'pending_hold')

    // 순서 역전 1: 전액 환불(cancelled)이 먼저 도착 -> 뒤늦은 결제 완료가 절대 pending_hold로 되돌리지 않음
    const afterFullCancel = resolvePaymentConfirmTransitionPure({
      currentStatus: 'cancelled',
      isSelfReferralBlocked: false,
      commissionAmount: 0,
      cumulativeRefundedAmount: 100000,
      alreadyHasPaidAt: false,
    })
    assert.equal(afterFullCancel.shouldUpdate, false)
    assert.equal(afterFullCancel.nextStatus, 'cancelled')

    // 순서 역전 2: 부분 환불(adjusted)이 먼저 도착 -> paid_at만 기록하며 adjusted 유지
    const afterPartialRefund = resolvePaymentConfirmTransitionPure({
      currentStatus: 'adjusted',
      isSelfReferralBlocked: false,
      commissionAmount: 18000,
      cumulativeRefundedAmount: 40000,
      alreadyHasPaidAt: false,
    })
    assert.equal(afterPartialRefund.shouldUpdate, true)
    assert.equal(afterPartialRefund.nextStatus, 'adjusted')

    // 중복 웹훅: 이미 pending_hold인 경우 변경 없음
    const dupConfirm = resolvePaymentConfirmTransitionPure({
      currentStatus: 'pending_hold',
      isSelfReferralBlocked: false,
      commissionAmount: 30000,
      cumulativeRefundedAmount: 0,
      alreadyHasPaidAt: true,
    })
    assert.equal(dupConfirm.shouldUpdate, false)
  })

  // 6. 전역 안전 스위치 기본 OFF 및 테스트 주문 차단 회귀 검증
  await runTest('6. 전역 안전 스위치 기본값이 OFF이며 테스트 주문은 즉시 제외되어 기존 결제에 영향이 없다', async () => {
    assert.equal(DEFAULT_AFFILIATE_SETTINGS.enabled, false)

    const prepRes = await attachAffiliateToPreparedOrder({
      orderId: '00000000-0000-0000-0000-000000000001',
      isTestOrder: true,
      buyerType: 'guest',
      items: [{ productId: 'p1', productName: '테스트 상품', lineTotal: 50000 }],
      orderDiscountAmount: 0,
      orderShippingFee: 0,
    })
    assert.equal(prepRes.attached, false)

    const confirmRes = await confirmAffiliateCommissionOnPaidOrder({
      orderId: '00000000-0000-0000-0000-000000000001',
      isTestOrder: true,
    })
    assert.equal(confirmRes.confirmed, false)
  })

  // 7. SQL 마이그레이션(033) 사전 정적 검증
  await runTest('7. 033 SQL 마이그레이션이 재실행 가능하며 NULL partner_id 중복 방지·DELETE 트리거·RLS·안전 스위치 OFF를 충족한다', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261213_033_affiliate_partner_system.sql'
    )
    const sql = fs.readFileSync(sqlPath, 'utf8')

    // 9개 독립 테이블 및 재실행 가능(IF NOT EXISTS)
    const tables = [
      'affiliate_settings',
      'affiliate_partners',
      'affiliate_partner_product_rules',
      'affiliate_clicks',
      'affiliate_user_attributions',
      'affiliate_settlements',
      'affiliate_order_commissions',
      'affiliate_commission_adjustments',
      'affiliate_sync_events',
    ]
    for (const tbl of tables) {
      assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS public.${tbl}`), `Missing table ${tbl}`)
      assert.ok(sql.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY;`), `Missing RLS for ${tbl}`)
      assert.ok(sql.includes(`REVOKE ALL ON TABLE public.${tbl} FROM PUBLIC, anon, authenticated;`), `Missing REVOKE for ${tbl}`)
      assert.ok(sql.includes(`GRANT ALL ON TABLE public.${tbl} TO service_role;`), `Missing GRANT for ${tbl}`)
    }

    // 기존 핵심 테이블 변경 금지 확인
    assert.equal(/ALTER TABLE\s+public\.(orders|order_items|payments|products|profiles|crm_|newsletter_)/i.test(sql), false)

    // 전역 안전 스위치 기본값 OFF
    assert.ok(sql.includes("VALUES ('baekdohwa', false, 3000, 'net_paid_product', 30, 30, 10000, 15)"))

    // partner_id IS NULL 부분 유니크 인덱스 존재
    assert.ok(sql.includes('uq_affiliate_product_rules_global'))
    assert.ok(sql.includes('WHERE partner_id IS NULL'))

    // BEFORE DELETE 트리거에서 RETURN OLD 반환 확인
    assert.ok(sql.includes("IF TG_OP = 'DELETE' THEN\n    RETURN OLD;\n  END IF;"))
  })

  console.log('ALL STEP 14-B AFFILIATE INTEGRATION TESTS PASSED (7/7)')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
