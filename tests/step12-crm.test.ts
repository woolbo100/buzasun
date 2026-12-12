import assert from 'node:assert/strict'
import {
  DEFAULT_CRM_SEGMENTS,
  normalizeAttributionChannel,
  sanitizeCsvCell,
  sanitizeUtmToken,
  type CrmTagRecord,
} from '../lib/crm'
import {
  buildCrmExportCsv,
  buildUnifiedCrmCustomersPure,
  computeCrmDashboardSummary,
  isValidEmailMarketingRecipient,
  matchesCrmSegmentFilters,
  type CrmAttributionRow,
  type CrmConsentLogRow,
  type CrmConsentRow,
  type CrmOrderInput,
  type CrmProfileInput,
} from '../lib/server/crm-service'

function runTest(name: string, fn: () => void) {
  try {
    fn()
    console.log(`PASS: ${name}`)
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

const NOW_MS = Date.parse('2026-12-13T00:00:00+09:00')

const SAMPLE_TAGS: CrmTagRecord[] = [
  {
    id: 'tag-vip',
    name: 'VIP 관심',
    color: 'gold',
    description: '핵심 고객',
    createdAt: '2026-12-01T00:00:00Z',
  },
]

const SAMPLE_PROFILES: CrmProfileInput[] = [
  {
    id: 'user-admin',
    email: 'admin@baekdohwa.com',
    name: '관리자',
    role: 'admin',
    account_status: 'active',
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'user-repeat',
    email: 'alice@example.com',
    name: '김도화',
    role: 'user',
    account_status: 'active',
    created_at: '2026-11-25T02:00:00Z', // 최근 30일 신규 회원
  },
  {
    id: 'user-nopurchase',
    email: 'bob@example.com',
    name: '이매력',
    role: 'user',
    account_status: 'active',
    created_at: '2026-12-10T02:00:00Z', // 최근 30일 신규 + 미구매
  },
  {
    id: 'user-dormant',
    email: 'dormant@example.com',
    name: '박휴면',
    role: 'user',
    account_status: 'active',
    created_at: '2026-05-01T00:00:00Z',
  },
  {
    id: 'user-withdrawn',
    email: 'withdrawn@example.com',
    name: '탈퇴회원',
    role: 'user',
    account_status: 'withdrawn',
    created_at: '2026-06-01T00:00:00Z',
  },
]

const SAMPLE_ORDERS: CrmOrderInput[] = [
  // alice(회원) 1회차: 전자책 + 쿠폰 사용
  {
    id: 'ord-1',
    user_id: 'user-repeat',
    customer_email: 'alice@example.com',
    customer_name: '김도화',
    payment_status: '결제완료',
    total_amount: 39000,
    refund_amount: 0,
    created_at: '2026-11-26T05:00:00Z',
    is_test: false,
    coupon_id: 'cpn-1',
    payments: [{ status: 'paid', amount: 39000, cancelled_amount: 0, is_test: false, verified_at: '2026-11-26T05:00:00Z' }],
    order_items: [{ product_type: 'digital_ebook', product_name: '연애비급', quantity: 1 }],
  },
  // alice(회원) 2회차: 리포트 (부분 환불 10,000원)
  {
    id: 'ord-2',
    user_id: 'user-repeat',
    customer_email: 'alice@example.com',
    customer_name: '김도화',
    payment_status: '결제완료',
    refund_status: 'partial_refunded',
    total_amount: 89000,
    refund_amount: 10000,
    created_at: '2026-12-05T05:00:00Z',
    is_test: false,
    payments: [{ status: 'partial_cancelled', amount: 89000, cancelled_amount: 10000, is_test: false, verified_at: '2026-12-05T05:00:00Z' }],
    order_items: [{ product_type: 'digital_report', product_name: '연애 리포트', quantity: 1 }],
  },
  // alice와 동일한 이메일의 비회원 구매 (절대 자동 병합되면 안 됨!)
  {
    id: 'ord-guest-same-email',
    user_id: null,
    customer_email: 'alice@example.com',
    customer_name: '=CMD|비회원',
    payment_status: '결제완료',
    total_amount: 25000,
    refund_amount: 0,
    created_at: '2026-12-08T05:00:00Z',
    is_test: false,
    payments: [{ status: 'paid', amount: 25000, cancelled_amount: 0, is_test: false, verified_at: '2026-12-08T05:00:00Z' }],
    order_items: [{ product_type: 'physical', product_name: '도화 부적', quantity: 1 }],
  },
  // dormant(회원): 120일 전 첫 구매 후 추가 구매 없음
  {
    id: 'ord-dormant',
    user_id: 'user-dormant',
    customer_email: 'dormant@example.com',
    customer_name: '박휴면',
    payment_status: '결제완료',
    total_amount: 50000,
    refund_amount: 0,
    created_at: '2026-08-01T05:00:00Z',
    is_test: false,
    payments: [{ status: 'paid', amount: 50000, cancelled_amount: 0, is_test: false, verified_at: '2026-08-01T05:00:00Z' }],
    order_items: [{ product_type: 'digital_bundle', product_name: '전체 번들', quantity: 1 }],
  },
  // 테스트 주문 (기본 운영 모드에서 제외되어야 함)
  {
    id: 'ord-test',
    user_id: 'user-nopurchase',
    customer_email: 'bob@example.com',
    customer_name: '이매력',
    payment_status: '결제완료',
    total_amount: 1000,
    refund_amount: 0,
    created_at: '2026-12-11T05:00:00Z',
    is_test: true,
    payments: [{ status: 'paid', amount: 1000, cancelled_amount: 0, is_test: true, verified_at: '2026-12-11T05:00:00Z' }],
    order_items: [{ product_type: 'digital_ebook', product_name: '테스트 상품', quantity: 1 }],
  },
]

const SAMPLE_CONSENTS = new Map<string, CrmConsentRow>([
  [
    'member:user-repeat',
    {
      customer_key: 'member:user-repeat',
      user_id: 'user-repeat',
      email: 'alice@example.com',
      status: 'agreed',
      consent_source: 'mypage',
      agreed_at: '2026-12-01T03:00:00Z',
      updated_at: '2026-12-01T03:00:00Z',
    },
  ],
  [
    'member:user-withdrawn',
    {
      customer_key: 'member:user-withdrawn',
      user_id: 'user-withdrawn',
      email: 'withdrawn@example.com',
      status: 'agreed', // 설령 이전 동의 기록이 남아 있어도 탈퇴 회원은 발송 불가!
      consent_source: 'signup',
      agreed_at: '2026-06-01T03:00:00Z',
      updated_at: '2026-06-01T03:00:00Z',
    },
  ],
])

const SAMPLE_ATTRIBUTIONS = new Map<string, CrmAttributionRow>([
  [
    'member:user-repeat',
    {
      customer_key: 'member:user-repeat',
      first_channel: 'instagram',
      last_channel: 'lumora',
      utm_source: 'instagram',
      utm_medium: 'social',
      utm_campaign: 'winter_launch',
      referral_code: 'REF123',
    },
  ],
])

const SAMPLE_CUSTOMER_TAGS = new Map<string, string[]>([['member:user-repeat', ['tag-vip']]])

const SAMPLE_CONSENT_LOGS: CrmConsentLogRow[] = [
  {
    id: 'log-1',
    customer_key: 'member:user-repeat',
    previous_status: 'no_history',
    new_status: 'agreed',
    consent_source: 'mypage',
    consent_version: 'v1.0-2026-12',
    acted_by: 'customer',
    created_at: '2026-12-01T03:00:00Z',
  },
]

// 1. 회원·비회원 자동 병합 금지 & 관리자 제외 & 순매출/쿠폰/태그 집계 검증
runTest('1. 회원과 동일 이메일 비회원은 절대 자동 병합되지 않으며 순매출·유형이 정확히 집계된다', () => {
  const customers = buildUnifiedCrmCustomersPure(
    {
      profiles: SAMPLE_PROFILES,
      orders: SAMPLE_ORDERS,
      tags: SAMPLE_TAGS,
      customerTagMap: SAMPLE_CUSTOMER_TAGS,
      consentsByKey: SAMPLE_CONSENTS,
      attributionsByKey: SAMPLE_ATTRIBUTIONS,
    },
    { nowMs: NOW_MS, includeTestOrders: false }
  )

  // 관리자 1명 제외 → 회원 4명 + 비회원 1명 = 총 5명
  assert.equal(customers.length, 5)
  assert.equal(customers.some((c) => c.userId === 'user-admin'), false)

  const aliceMember = customers.find((c) => c.customerKey === 'member:user-repeat')!
  const aliceGuest = customers.find((c) => c.customerKey === 'guest:alice@example.com')!

  assert.ok(aliceMember, '회원 레코드 존재')
  assert.ok(aliceGuest, '동일 이메일 비회원 레코드 별도 존재')
  assert.equal(aliceMember.isMember, true)
  assert.equal(aliceGuest.isMember, false)

  // 회원 순매출: (39,000 + 89,000) - 10,000 = 118,000원, 구매 2회
  assert.equal(aliceMember.purchaseCount, 2)
  assert.equal(aliceMember.grossPaidAmount, 128000)
  assert.equal(aliceMember.refundedAmount, 10000)
  assert.equal(aliceMember.netPaidAmount, 118000)
  assert.equal(aliceMember.usedCouponCount, 1)
  assert.deepEqual(aliceMember.customerTypes, ['member', 'repeat_purchase'])
  assert.equal(aliceMember.customTags.length, 1)
  assert.equal(aliceMember.customTags[0].name, 'VIP 관심')

  // 비회원: 1회 구매, 25,000원
  assert.equal(aliceGuest.purchaseCount, 1)
  assert.equal(aliceGuest.netPaidAmount, 25000)
  assert.deepEqual(aliceGuest.customerTypes, ['guest_buyer', 'first_purchase'])

  // 테스트 주문은 운영 집계에서 제외되어 bob은 미구매 회원 유지
  const bob = customers.find((c) => c.customerKey === 'member:user-nopurchase')!
  assert.equal(bob.purchaseCount, 0)
  assert.equal(bob.netPaidAmount, 0)
})

// 2. 마케팅 수신 동의 및 탈퇴 회원 발송 차단 검증
runTest('2. 기존 미기록 회원은 no_history 유지, 탈퇴 회원은 무조건 marketingEmailEligible=false 처리된다', () => {
  const customers = buildUnifiedCrmCustomersPure(
    {
      profiles: SAMPLE_PROFILES,
      orders: SAMPLE_ORDERS,
      tags: SAMPLE_TAGS,
      customerTagMap: SAMPLE_CUSTOMER_TAGS,
      consentsByKey: SAMPLE_CONSENTS,
      attributionsByKey: SAMPLE_ATTRIBUTIONS,
    },
    { nowMs: NOW_MS }
  )

  const alice = customers.find((c) => c.customerKey === 'member:user-repeat')!
  const bob = customers.find((c) => c.customerKey === 'member:user-nopurchase')!
  const withdrawn = customers.find((c) => c.customerKey === 'member:user-withdrawn')!

  assert.equal(alice.marketingConsentStatus, 'agreed')
  assert.equal(alice.marketingEmailEligible, true)
  assert.equal(isValidEmailMarketingRecipient(alice), true)

  assert.equal(bob.marketingConsentStatus, 'no_history')
  assert.equal(bob.marketingEmailEligible, false)
  assert.equal(isValidEmailMarketingRecipient(bob), false)

  assert.equal(withdrawn.marketingConsentStatus, 'withdrawn')
  assert.equal(withdrawn.marketingEmailEligible, false)
  assert.equal(isValidEmailMarketingRecipient(withdrawn), false)
})

// 3. 기본 동적 세그먼트 8종 전체 평가 검증
runTest('3. 기본 제공 8개 동적 세그먼트가 실시간 조건에 따라 정확히 계산된다', () => {
  const customers = buildUnifiedCrmCustomersPure(
    {
      profiles: SAMPLE_PROFILES,
      orders: SAMPLE_ORDERS,
      tags: SAMPLE_TAGS,
      customerTagMap: SAMPLE_CUSTOMER_TAGS,
      consentsByKey: SAMPLE_CONSENTS,
      attributionsByKey: SAMPLE_ATTRIBUTIONS,
    },
    { nowMs: NOW_MS }
  )

  const countBySeg = (segId: string) => {
    const seg = DEFAULT_CRM_SEGMENTS.find((s) => s.id === segId)!
    return customers.filter((c) => matchesCrmSegmentFilters(c, seg.filters, NOW_MS)).length
  }

  assert.equal(DEFAULT_CRM_SEGMENTS.length, 8)
  assert.equal(countBySeg('sys_new_members_30d'), 2) // alice, bob
  assert.equal(countBySeg('sys_members_no_purchase'), 2) // bob, withdrawn
  assert.equal(countBySeg('sys_first_purchase'), 2) // aliceGuest, dormant
  assert.equal(countBySeg('sys_repeat_purchase'), 1) // alice
  assert.equal(countBySeg('sys_ebook_buyers'), 2) // alice(ebook), dormant(bundle)
  assert.equal(countBySeg('sys_report_buyers'), 1) // alice
  assert.equal(countBySeg('sys_dormant_buyers_90d'), 1) // dormant
  assert.equal(countBySeg('sys_marketing_email_agreed'), 1) // alice only (withdrawn 제외)
})

// 4. 유입 경로 정규화 및 UTM 개인정보/토큰 차단 검증
runTest('4. 유입 경로 정규화와 UTM 토큰 개인정보·JWT 차단 필터가 정상 작동한다', () => {
  assert.equal(normalizeAttributionChannel('blog.naver.com'), 'naver')
  assert.equal(normalizeAttributionChannel('IG'), 'instagram')
  assert.equal(normalizeAttributionChannel('lumora_app'), 'lumora')
  assert.equal(normalizeAttributionChannel(''), 'unknown')
  assert.equal(normalizeAttributionChannel(null), 'unknown')

  assert.equal(sanitizeUtmToken('winter_launch_2026'), 'winter_launch_2026')
  // 이메일/전화번호/JWT 토큰은 저장 차단(null)
  assert.equal(sanitizeUtmToken('user@example.com'), null)
  assert.equal(sanitizeUtmToken('010-1234-5678'), null)
  assert.equal(sanitizeUtmToken('eyJhbGciOiJIUzI1NiJ9.payload.sig'), null)
})

// 5. CSV 내보내기 수식 삽입 방어 및 민감정보 컬럼 제외 검증
runTest('5. CSV 내보내기는 수식 삽입(=,+,-,@)을 중화하고 전화번호·주소·생년월일 컬럼을 포함하지 않는다', () => {
  assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`)
  assert.equal(sanitizeCsvCell('+cmd'), `"'+cmd"`)
  assert.equal(sanitizeCsvCell('normal'), `"normal"`)

  const customers = buildUnifiedCrmCustomersPure(
    {
      profiles: SAMPLE_PROFILES,
      orders: SAMPLE_ORDERS,
      tags: SAMPLE_TAGS,
      customerTagMap: SAMPLE_CUSTOMER_TAGS,
      consentsByKey: SAMPLE_CONSENTS,
      attributionsByKey: SAMPLE_ATTRIBUTIONS,
    },
    { nowMs: NOW_MS }
  )

  const csv = buildCrmExportCsv(customers)
  const firstLine = csv.split('\r\n')[0]
  assert.equal(firstLine.includes('전화'), false)
  assert.equal(firstLine.includes('주소'), false)
  assert.equal(firstLine.includes('생년월일'), false)
  assert.equal(firstLine.includes('문의'), false)
  // 악성 이름(=CMD|비회원)이 작은따옴표로 중화되었는지 확인
  assert.equal(csv.includes(`"'=CMD|비회원"`), true)
})

// 6. CRM 대시보드 누적 vs 선택 기간 분리 집계 검증
runTest('6. CRM 대시보드가 누적 지표와 최근 30일 기간 지표를 정확히 분리 집계한다', () => {
  const customers = buildUnifiedCrmCustomersPure(
    {
      profiles: SAMPLE_PROFILES,
      orders: SAMPLE_ORDERS,
      tags: SAMPLE_TAGS,
      customerTagMap: SAMPLE_CUSTOMER_TAGS,
      consentsByKey: SAMPLE_CONSENTS,
      attributionsByKey: SAMPLE_ATTRIBUTIONS,
    },
    { nowMs: NOW_MS }
  )

  const summary = computeCrmDashboardSummary(customers, SAMPLE_CONSENT_LOGS, {
    period: '30d',
    nowMs: NOW_MS,
  })

  assert.equal(summary.cumulative.totalCustomers, 5)
  assert.equal(summary.cumulative.totalMembers, 4)
  assert.equal(summary.cumulative.totalGuestBuyers, 1)
  assert.equal(summary.cumulative.purchasingCustomers, 3) // alice, aliceGuest, dormant
  assert.equal(summary.cumulative.repeatPurchaseCustomers, 1) // alice
  assert.equal(summary.cumulative.marketingAgreedCustomers, 1) // alice

  // 최근 30일 신규 가입: alice(11/25), bob(12/10) = 2명
  assert.equal(summary.inPeriod.newMembers, 2)
  // 최근 30일 신규 첫 구매: alice(11/26), aliceGuest(12/08) = 2명 (dormant는 8월이라 제외)
  assert.equal(summary.inPeriod.newPurchasers, 2)
  // 최근 30일 신규 마케팅 동의: log-1(12/01) = 1건
  assert.equal(summary.inPeriod.newMarketingAgreed, 1)
  assert.equal(summary.signupTrend.length, 30)
})

// 7. 이메일 변경 시 이전 이메일의 마케팅 수신 동의가 새 이메일로 자동 승계되지 않는지 검증
runTest('7. 회원이 이메일을 변경하면 이전 이메일의 마케팅 동의는 새 이메일로 자동 승계되지 않는다', () => {
  const changedProfile: CrmProfileInput[] = [
    {
      id: 'user-changed-email',
      email: 'new-email@example.com',
      name: '이메일변경회원',
      role: 'user',
      account_status: 'active',
      created_at: '2026-11-01T00:00:00Z',
    },
  ]
  const oldConsent = new Map<string, CrmConsentRow>([
    [
      'member:user-changed-email',
      {
        customer_key: 'member:user-changed-email',
        user_id: 'user-changed-email',
        email: 'old-email@example.com',
        status: 'agreed',
        consent_source: 'signup',
        agreed_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      },
    ],
  ])

  const customers = buildUnifiedCrmCustomersPure(
    {
      profiles: changedProfile,
      orders: [],
      tags: [],
      customerTagMap: new Map(),
      consentsByKey: oldConsent,
      attributionsByKey: new Map(),
    },
    { nowMs: NOW_MS }
  )

  assert.equal(customers.length, 1)
  assert.equal(customers[0].marketingConsentStatus, 'no_history')
  assert.equal(customers[0].marketingEmailEligible, false)
  assert.equal(isValidEmailMarketingRecipient(customers[0]), false)
})

console.log('ALL STEP 12 CRM TESTS PASSED (7/7)')
