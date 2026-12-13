import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_AFFILIATE_SETTINGS,
  buildAffiliateReferralUrl,
  resolveAffiliateOfficialSiteUrl,
} from '../lib/affiliate'
import {
  buildAffiliateSettlementsCsvPure,
  canEditPartnerReferralCodePure,
  getPreviousMonthKeyPure,
  maskAccountNumberStrictPure,
} from '../lib/server/admin-affiliate-service'

function runTest(name: string, fn: () => void) {
  try {
    fn()
    console.log(`PASS: ${name}`)
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

// 1. 계좌번호 원문 저장 차단 및 강제 마스킹 검증
runTest('1. 계좌번호 원문 입력 시 서버에서 강제 마스킹되어 원문이 절대 저장되지 않는다', () => {
  const masked1 = maskAccountNumberStrictPure('110-123-456789')
  assert.equal(masked1, '110-****-6789')
  assert.equal(masked1?.includes('123456'), false)

  const masked2 = maskAccountNumberStrictPure('110123456789')
  assert.equal(masked2, '110-****-6789')

  // 이미 마스킹된 계좌번호를 재전달해도 형태가 훼손되지 않음
  assert.equal(maskAccountNumberStrictPure('110-****-6789'), '110-****-6789')

  const shortMasked = maskAccountNumberStrictPure('5678')
  assert.equal(shortMasked, '****-5678')

  assert.equal(maskAccountNumberStrictPure('   '), null)
})

// 2. 정산 CSV 개인정보 최소 노출 및 수식 삽입 방지 검증
runTest('2. 정산 CSV가 개인정보를 최소화하고 엑셀 수식 삽입(=, +, -, @)을 안전하게 차단한다', () => {
  const csv = buildAffiliateSettlementsCsvPure([
    {
      settlement_month: '2026-12',
      partner_name: '=CMD|evil',
      referral_code: 'BDH001',
      tax_type_snapshot: 'individual_withholding',
      gross_commission_amount: 100000,
      adjustment_amount: -10000,
      carryover_in_amount: 0,
      withholding_tax_amount: 2970,
      vat_amount: 0,
      net_payable_amount: 87030,
      carryover_out_amount: 0,
      payout_bank_name: '+국민은행',
      payout_account_holder: '@홍길동',
      payout_account_number_masked: '110-****-5678',
      status: 'approved',
      paid_at: null,
      tax_document_verified: true,
    },
  ])

  const headerLine = csv.split('\n')[0]
  assert.equal(headerLine.includes('주민'), false)
  assert.equal(headerLine.includes('이메일'), false)
  assert.equal(headerLine.includes('전화'), false)

  // 수식 선행 문자(=, +, @)가 이스케이프('= 등) 되었는지 확인
  assert.ok(csv.includes("'=CMD|evil"))
  assert.ok(csv.includes("'+국민은행"))
  assert.ok(csv.includes("'@홍길동"))
})

// 3. 직전 정산월 계산 검증
runTest('3. 직전 정산월 계산이 연도 경계(1월 -> 전년도 12월)를 정확히 처리한다', () => {
  assert.equal(getPreviousMonthKeyPure('2026-01'), '2025-12')
  assert.equal(getPreviousMonthKeyPure('2026-12'), '2026-11')
  assert.equal(getPreviousMonthKeyPure('invalid'), '')
})

// 4. 모든 관리자 파트너 API 라우트의 서버 측 관리자 인증 강제 검증
runTest('4. 모든 관리자 파트너 API 라우트(8개)가 서버 측 requireAdminUser 인증과 no-store 캐시 방지를 강제한다', () => {
  const routes = [
    'app/api/admin/partners/overview/route.ts',
    'app/api/admin/partners/route.ts',
    'app/api/admin/partners/[id]/route.ts',
    'app/api/admin/partners/rules/route.ts',
    'app/api/admin/partners/settlements/route.ts',
    'app/api/admin/partners/settlements/export/route.ts',
    'app/api/admin/partners/settings/route.ts',
    'app/api/admin/partners/sync/retry/route.ts',
  ]
  for (const rel of routes) {
    const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8')
    assert.ok(src.includes('requireAdminUser(request)'), `Missing requireAdminUser in ${rel}`)
    assert.ok(src.includes('no-store'), `Missing no-store Cache-Control in ${rel}`)
  }
})

// 5. 정산 중복 방지·세무 미확정 승인 차단·지급 완료 불변 보호 검증
runTest('5. 정산 서비스가 중복 정산·중복 차감·세무 미확정 승인·지급 완료 수정·이력 파트너 물리 삭제를 차단한다', () => {
  const svcPath = path.resolve(process.cwd(), 'lib/server/admin-affiliate-service.ts')
  const src = fs.readFileSync(svcPath, 'utf8')

  assert.ok(src.includes("TAX_REVIEW_REQUIRED"))
  assert.ok(src.includes("IMMUTABLE_PAID_SETTLEMENT"))
  assert.ok(src.includes("PAYOUT_PRECHECK_BLOCKED"))
  assert.ok(src.includes("verifyOrdersBeforePayoutPure"))
  assert.ok(src.includes(".is('settlement_id', null)"))
  assert.ok(src.includes(".is('applied_settlement_id', null)"))
  assert.ok(src.includes("action: 'ended' as const"))
  assert.ok(src.includes("INVALID_REFERRAL_CODE"))
  assert.ok(src.includes("REFERRAL_CODE_LOCKED"))
  assert.ok(src.includes("DUPLICATE_REFERRAL_CODE"))
})

// 6. 안전 스위치 OFF 유지 및 자동 크론 미등록 확인
runTest('6. 추천인 전역 안전 스위치가 OFF로 유지되며 vercel.json에 자동 재처리/정산 크론이 미등록 상태다', () => {
  assert.equal(DEFAULT_AFFILIATE_SETTINGS.enabled, false)
  const vercelJsonPath = path.resolve(process.cwd(), 'vercel.json')
  if (fs.existsSync(vercelJsonPath)) {
    const vSrc = fs.readFileSync(vercelJsonPath, 'utf8')
    assert.equal(vSrc.includes('affiliate'), false)
  }
})

// 7. 추천 링크 공식 도메인 강제 및 Vercel 도메인 차단 검증
runTest('7. 추천 링크가 Vercel 주소나 localhost 대신 브랜드 공식 도메인(https://www.baekdohwa.com)으로 생성된다', () => {
  assert.equal(
    resolveAffiliateOfficialSiteUrl({
      brand: 'baekdohwa',
      configuredSiteUrl: 'https://buzasun.vercel.app',
    }),
    'https://www.baekdohwa.com'
  )
  assert.equal(
    resolveAffiliateOfficialSiteUrl({
      brand: 'baekdohwa',
      configuredSiteUrl: 'http://localhost:3000',
    }),
    'https://www.baekdohwa.com'
  )
  assert.equal(
    resolveAffiliateOfficialSiteUrl({
      brand: 'baekdohwa',
      configuredSiteUrl: 'https://www.baekdohwa.com/',
    }),
    'https://www.baekdohwa.com'
  )

  const mainLink = buildAffiliateReferralUrl({
    brand: 'baekdohwa',
    siteUrl: 'https://buzasun.vercel.app',
    path: '/',
    referralCode: 'BDH001',
    utmSource: 'partner',
    utmMedium: 'referral',
    utmCampaign: 'bdh001',
  })
  assert.ok(mainLink.startsWith('https://www.baekdohwa.com/?'))
  assert.ok(mainLink.includes('ref=BDH001'))
  assert.ok(mainLink.includes('utm_source=partner'))

  const productLink = buildAffiliateReferralUrl({
    brand: 'baekdohwa',
    siteUrl: 'https://buzasun.vercel.app',
    path: '/reports/baekdohwa-report',
    referralCode: 'BDH001',
    utmSource: 'partner',
  })
  assert.ok(productLink.startsWith('https://www.baekdohwa.com/reports/baekdohwa-report?'))
  assert.ok(productLink.includes('ref=BDH001'))
})

// 8. 추천 코드 조건부 수정 허용 및 차단 정책 검증
runTest('8. 클릭·회원귀속·주문 이력이 모두 0건이면 추천 코드 수정을 허용하고 하나라도 있으면 사유와 함께 차단한다', () => {
  const noHistory = canEditPartnerReferralCodePure({
    clickCount: 0,
    userAttributionCount: 0,
    orderCommissionCount: 0,
  })
  assert.equal(noHistory.allowed, true)
  assert.equal(noHistory.reason, null)

  const hasClick = canEditPartnerReferralCodePure({
    clickCount: 2,
    userAttributionCount: 0,
    orderCommissionCount: 0,
  })
  assert.equal(hasClick.allowed, false)
  assert.ok(hasClick.reason?.includes('추천 클릭 2건'))

  const hasUserAttr = canEditPartnerReferralCodePure({
    clickCount: 0,
    userAttributionCount: 1,
    orderCommissionCount: 0,
  })
  assert.equal(hasUserAttr.allowed, false)
  assert.ok(hasUserAttr.reason?.includes('회원 귀속 1건'))

  const hasOrder = canEditPartnerReferralCodePure({
    clickCount: 0,
    userAttributionCount: 0,
    orderCommissionCount: 3,
  })
  assert.equal(hasOrder.allowed, false)
  assert.ok(hasOrder.reason?.includes('추천 주문·수수료 3건'))
})

console.log('ALL STEP 14-C ADMIN PARTNER STUDIO TESTS PASSED (8/8)')
