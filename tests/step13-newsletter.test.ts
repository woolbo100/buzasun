import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import {
  DEFAULT_NEWSLETTER_PRESETS,
  appendNewsletterUtm,
  ensureAdvertisementSubject,
  renderNewsletterEmail,
  sanitizeSafeUrl,
} from '../lib/newsletter'
import {
  isNewsletterLiveSendingEnabled,
  isNewsletterSchedulerEnabled,
} from '../lib/server/feature-flags'
import {
  createSignedNewsletterToken,
  evaluateNewsletterAudiencePure,
  isApprovedNewsletterTestRecipient,
  verifyResendWebhookSignature,
  verifySignedNewsletterToken,
} from '../lib/server/newsletter-service'
import type { CrmCustomerListItem } from '../lib/crm'

function runTest(name: string, fn: () => void) {
  try {
    fn()
    console.log(`PASS: ${name}`)
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

const NOW_MS = Date.parse('2026-12-13T03:00:00+09:00')

function makeCrmCustomer(overrides: Partial<CrmCustomerListItem>): CrmCustomerListItem {
  return {
    customerKey: 'member:u1',
    userId: 'u1',
    isMember: true,
    accountStatus: 'active',
    displayName: '홍길동',
    email: 'member1@example.com',
    customerTypes: ['member'],
    autoTags: [],
    customTags: [],
    registeredAt: '2026-12-01T00:00:00Z',
    firstPurchaseAt: null,
    lastPurchaseAt: null,
    purchaseCount: 0,
    grossPaidAmount: 0,
    refundedAmount: 0,
    netPaidAmount: 0,
    purchasedCategories: [],
    usedCouponCount: 0,
    marketingConsentStatus: 'no_history',
    marketingConsentUpdatedAt: null,
    marketingEmailEligible: false,
    firstChannel: 'unknown',
    lastChannel: 'unknown',
    utmSource: null,
    utmMedium: null,
    utmCampaign: null,
    referralCode: null,
    ...overrides,
  }
}

// 1. 전역 발송 스위치 및 예약 실행기 기본 OFF 검증
runTest('1. 광고성 뉴스레터 실제 발송 및 예약 실행기 전역 스위치는 기본 OFF 상태이다', () => {
  delete process.env.NEWSLETTER_LIVE_SENDING_ENABLED
  delete process.env.NEWSLETTER_SCHEDULER_ENABLED
  assert.equal(isNewsletterLiveSendingEnabled(), false)
  assert.equal(isNewsletterSchedulerEnabled(), false)
})

// 2. 서명 토큰 발급·조작 차단·만료 차단·목적 분리 검증
runTest('2. 구독 확인 및 수신 거부 서명 토큰이 조작·만료·목적 오용을 정확히 차단한다', () => {
  const token = createSignedNewsletterToken({
    purpose: 'confirm',
    email: 'Guest@Example.com',
    ttlSeconds: 3600,
    nowMs: NOW_MS,
  })
  const ok = verifySignedNewsletterToken(token, 'confirm', NOW_MS + 1000)
  assert.ok(ok)
  assert.equal(ok.email, 'guest@example.com')

  // 목적 불일치(confirm 토큰을 unsubscribe로 사용) 차단
  assert.equal(verifySignedNewsletterToken(token, 'unsubscribe', NOW_MS + 1000), null)
  // 만료 후 차단
  assert.equal(verifySignedNewsletterToken(token, 'confirm', NOW_MS + 3700 * 1000), null)
  // 서명 조작 차단
  assert.equal(verifySignedNewsletterToken(`${token}tampered`, 'confirm', NOW_MS + 1000), null)
})

// 3. 발송 대상 평가: 미동의/미확인/탈퇴/반송/스팸 차단 + 수신 거부 최우선 + 중복 제거 검증
runTest('3. 발송 대상 평가가 미동의·미확인·탈퇴·반송을 차단하고 동일 이메일 수신 거부를 최우선 적용한다', () => {
  const crmCustomers: CrmCustomerListItem[] = [
    // 동의 완료 활성 회원 (발송 가능)
    makeCrmCustomer({
      customerKey: 'member:ok',
      userId: 'ok',
      email: 'ok-member@example.com',
      marketingConsentStatus: 'agreed',
      marketingEmailEligible: true,
      purchaseCount: 2,
    }),
    // 미동의 회원 (차단)
    makeCrmCustomer({
      customerKey: 'member:no',
      userId: 'no',
      email: 'no-consent@example.com',
      marketingConsentStatus: 'no_history',
      marketingEmailEligible: false,
      purchaseCount: 2,
    }),
    // 탈퇴 회원 (차단)
    makeCrmCustomer({
      customerKey: 'member:withdrawn',
      userId: 'wd',
      email: 'withdrawn@example.com',
      accountStatus: 'withdrawn',
      marketingConsentStatus: 'withdrawn',
      marketingEmailEligible: false,
    }),
    // 회원은 동의 상태지만 동일 이메일이 뉴스레터에서 수신 거부된 경우 -> 수신 거부 최우선 차단!
    makeCrmCustomer({
      customerKey: 'member:conflict',
      userId: 'cf',
      email: 'conflict@example.com',
      marketingConsentStatus: 'agreed',
      marketingEmailEligible: true,
    }),
  ]

  const subscribers = [
    // 비회원 확인 완료 (발송 가능)
    { email: 'active-guest@example.com', subscriber_type: 'guest' as const, user_id: null, status: 'active' as const, suppression_reason: null },
    // 비회원 확인 대기 (차단)
    { email: 'pending-guest@example.com', subscriber_type: 'guest' as const, user_id: null, status: 'pending_confirmation' as const, suppression_reason: null },
    // 반송 차단 (차단)
    { email: 'bounced@example.com', subscriber_type: 'guest' as const, user_id: null, status: 'bounced' as const, suppression_reason: '반송' },
    // 동일 이메일 수신 거부 (conflict@example.com 차단 우선!)
    { email: 'conflict@example.com', subscriber_type: 'guest' as const, user_id: null, status: 'unsubscribed' as const, suppression_reason: '고객 직접 수신 거부' },
  ]

  const allEval = evaluateNewsletterAudiencePure({
    crmCustomers,
    subscribers,
    targetConfig: { type: 'all_active' },
    nowMs: NOW_MS,
  })

  const eligibleEmails = allEval.eligibleRecipients.map((r) => r.email).sort()
  assert.deepEqual(eligibleEmails, ['active-guest@example.com', 'ok-member@example.com'])
  assert.equal(allEval.excludedCount >= 5, true)

  // CRM 재구매 세그먼트 선택 시에도 미동의 회원(no-consent@example.com)은 절대 포함되지 않음
  const segEval = evaluateNewsletterAudiencePure({
    crmCustomers,
    subscribers,
    targetConfig: { type: 'crm_segment', segmentId: 'sys_repeat_purchase' },
    nowMs: NOW_MS,
  })
  assert.deepEqual(
    segEval.eligibleRecipients.map((r) => r.email),
    ['ok-member@example.com']
  )
})

// 4. 테스트 발송 승인 주소 제한 검증
runTest('4. 테스트 발송은 승인된 관리자 본인 이메일 또는 허용 목록 주소만 허용한다', () => {
  process.env.NEWSLETTER_TEST_ALLOWLIST = 'qa@baekdohwa.com'
  assert.equal(isApprovedNewsletterTestRecipient('admin@baekdohwa.com', 'admin@baekdohwa.com'), true)
  assert.equal(isApprovedNewsletterTestRecipient('qa@baekdohwa.com', 'admin@baekdohwa.com'), true)
  assert.equal(isApprovedNewsletterTestRecipient('stranger@example.com', 'admin@baekdohwa.com'), false)
  delete process.env.NEWSLETTER_TEST_ALLOWLIST
})

// 5. ROYAL REVERIE HTML 렌더러 보안·광고표기·UTM·필수 수신거부 검증
runTest('5. ROYAL REVERIE 렌더러가 (광고) 표기, XSS 차단, UTM 부착, 수신거부 영역을 보장한다', () => {
  assert.equal(ensureAdvertisementSubject('비밀편지 1호'), '(광고) 비밀편지 1호')
  assert.equal(ensureAdvertisementSubject('(광고) 이미 표기됨'), '(광고) 이미 표기됨')
  assert.equal(sanitizeSafeUrl('javascript:alert(1)'), '')

  const utmUrl = appendNewsletterUtm('https://www.baekdohwa.com/shop', 'winter_01')
  assert.equal(utmUrl.includes('utm_source=newsletter'), true)
  assert.equal(utmUrl.includes('utm_medium=email'), true)
  assert.equal(utmUrl.includes('utm_campaign=winter_01'), true)

  assert.equal(DEFAULT_NEWSLETTER_PRESETS.length, 5)
  const rendered = renderNewsletterEmail({
    subject: '테스트 편지',
    blocks: [
      { id: '1', type: 'paragraph', text: '안녕하세요 <script>alert(1)</script> 백도화입니다.' },
      { id: '2', type: 'cta', ctaLabel: '비밀상점', ctaUrl: 'https://www.baekdohwa.com/shop' },
    ],
    utmCampaign: 'winter_01',
    unsubscribeUrl: 'https://www.baekdohwa.com/newsletter/unsubscribe?token=abc',
  })

  assert.equal(rendered.subject, '(광고) 테스트 편지')
  assert.equal(rendered.html.includes('<script>'), false)
  assert.equal(rendered.html.includes('수신 거부하기'), true)
  assert.equal(rendered.html.includes('utm_campaign=winter_01'), true)
})

// 6. Resend (Svix) 웹훅 서명 검증 및 리플레이 방어
runTest('6. Resend Svix 웹훅 HMAC-SHA256 서명 검증이 정상 요청만 통과시키고 변조·만료 요청을 차단한다', () => {
  const secretBytes = Buffer.from('test-webhook-secret-key-32bytes!')
  const webhookSecret = `whsec_${secretBytes.toString('base64')}`
  const svixId = 'msg_test_12345'
  const svixTimestamp = String(Math.floor(NOW_MS / 1000))
  const rawBody = JSON.stringify({ type: 'email.bounced', data: { email_id: 're_1', to: ['bounce@example.com'] } })

  const validSig = crypto
    .createHmac('sha256', secretBytes)
    .update(`${svixId}.${svixTimestamp}.${rawBody}`)
    .digest('base64')

  assert.equal(
    verifyResendWebhookSignature({
      rawBody,
      svixId,
      svixTimestamp,
      svixSignature: `v1,${validSig}`,
      webhookSecret,
      nowMs: NOW_MS,
    }),
    true
  )

  // 본문 변조 시 차단
  assert.equal(
    verifyResendWebhookSignature({
      rawBody: rawBody + ' ',
      svixId,
      svixTimestamp,
      svixSignature: `v1,${validSig}`,
      webhookSecret,
      nowMs: NOW_MS,
    }),
    false
  )

  // 10분 경과 리플레이 요청 차단
  assert.equal(
    verifyResendWebhookSignature({
      rawBody,
      svixId,
      svixTimestamp,
      svixSignature: `v1,${validSig}`,
      webhookSecret,
      nowMs: NOW_MS + 600 * 1000,
    }),
    false
  )
})

console.log('ALL STEP 13 NEWSLETTER TESTS PASSED (6/6)')
