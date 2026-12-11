import assert from 'node:assert/strict'
import {
  sanitizeNextRedirectPath,
  validateMemberProfilePatch,
  validateShippingAddressPatch,
  detectAuthProvidersPure,
  evaluateWithdrawalEligibilityPure,
  createSignedRecoveryToken,
  verifySignedRecoveryToken,
} from '@/lib/server/member-profile-service'
import { aggregateAdminMembersPure } from '@/lib/server/admin-members-service'
import { renderMemberSecurityNoticeEmail } from '@/lib/server/email-templates'
import type { AdminOrderRawRow } from '@/lib/server/admin-orders-service'

function runTests() {
  let passed = 0
  const test = (name: string, fn: () => void) => {
    fn()
    passed++
    console.log(`  ✓ ${name}`)
  }

  console.log('=== STEP 08 Member Management, Auth Security & Shipping Unit Tests ===')

  test('1. 오픈 리다이렉트 방어: 외부 URL, 프로토콜 상대경로, 인코딩 우회, 백슬래시 모두 차단', () => {
    assert.equal(sanitizeNextRedirectPath('/mypage'), '/mypage')
    assert.equal(sanitizeNextRedirectPath('/mypage?tab=profile'), '/mypage?tab=profile')
    assert.equal(sanitizeNextRedirectPath('/reset-password'), '/reset-password')
    assert.equal(sanitizeNextRedirectPath('https://evil.com/phish'), '/mypage')
    assert.equal(sanitizeNextRedirectPath('//evil.com'), '/mypage')
    assert.equal(sanitizeNextRedirectPath('/\\evil.com'), '/mypage')
    assert.equal(sanitizeNextRedirectPath('/%2f%2fevil.com'), '/mypage')
    assert.equal(sanitizeNextRedirectPath('javascript:alert(1)'), '/mypage')
    assert.equal(sanitizeNextRedirectPath('/mypage\r\nSet-Cookie:a=b'), '/mypage')
  })

  test('2. 회원 정보 수정 화이트리스트: role·email·account_status 자가 변조 차단, 이름·연락처 허용', () => {
    const okRes = validateMemberProfilePatch({ name: '김백도', phone: '010-1234-5678' })
    assert.equal(okRes.ok, true)

    const roleAttempt = validateMemberProfilePatch({ name: '김백도', role: 'admin' })
    assert.equal(roleAttempt.ok, false)
    if (!roleAttempt.ok) assert.equal(roleAttempt.code, 'FORBIDDEN_FIELD')

    const emailAttempt = validateMemberProfilePatch({ email: 'hacked@example.com' })
    assert.equal(emailAttempt.ok, false)
    if (!emailAttempt.ok) assert.equal(emailAttempt.code, 'FORBIDDEN_FIELD')

    const statusAttempt = validateMemberProfilePatch({ account_status: 'withdrawn' })
    assert.equal(statusAttempt.ok, false)
    if (!statusAttempt.ok) assert.equal(statusAttempt.code, 'FORBIDDEN_FIELD')
  })

  test('3. 기본 배송지 유효성 검증: 정상 주소 허용 및 우편번호·연락처 누락 차단', () => {
    const valid = validateShippingAddressPatch({
      receiverName: '김백도',
      receiverPhone: '010-1234-5678',
      zipcode: '06234',
      address: '서울특별시 강남구 테헤란로 123',
      detailAddress: '101동 202호',
      deliveryNote: '문 앞에 놓아주세요',
    })
    assert.equal(valid.ok, true)

    const badZip = validateShippingAddressPatch({
      receiverName: '김백도',
      receiverPhone: '010-1234-5678',
      zipcode: 'abc',
      address: '서울특별시 강남구',
    })
    assert.equal(badZip.ok, false)
  })

  test('4. 소셜 전용 계정 vs 이메일 비밀번호 계정 정확 구분', () => {
    const kakaoOnly = detectAuthProvidersPure({ app_metadata: { providers: ['kakao'] } })
    assert.equal(kakaoOnly.isSocialOnlyUser, true)
    assert.equal(kakaoOnly.isEmailPasswordUser, false)

    const emailUser = detectAuthProvidersPure({ app_metadata: { providers: ['email'] } })
    assert.equal(emailUser.isSocialOnlyUser, false)
    assert.equal(emailUser.isEmailPasswordUser, true)
  })

  test('5. 회원 탈퇴 가능 여부: 진행 중 거래 4종 중 하나라도 있으면 차단', () => {
    const blocked = evaluateWithdrawalEligibilityPure({
      pendingDepositCount: 1,
      physicalShippingCount: 0,
      reportInProgressCount: 1,
      activeClaimCount: 0,
      hasDigitalPurchases: true,
      withdrawalEnabled: false,
    })
    assert.equal(blocked.canWithdraw, false)
    assert.equal(blocked.blockers.length, 2)
    assert.equal(blocked.withdrawalEnabled, false)

    const clear = evaluateWithdrawalEligibilityPure({
      pendingDepositCount: 0,
      physicalShippingCount: 0,
      reportInProgressCount: 0,
      activeClaimCount: 0,
      hasDigitalPurchases: false,
      withdrawalEnabled: false,
    })
    assert.equal(clear.canWithdraw, true)
    assert.equal(clear.blockers.length, 0)
  })

  test('6. 관리자 회원 집계: STEP 06 유효 구매 기준 재사용(첫 구매/재구매/부분환불 순액/검색)', () => {
    const profiles = [
      { id: 'u1', email: 'vip@example.com', name: '김재구', phone: '010-1111-2222', role: 'user', account_status: 'active', created_at: '2026-12-01T00:00:00Z' },
      { id: 'u2', email: 'first@example.com', name: '이첫구', phone: '010-3333-4444', role: 'user', account_status: 'active', created_at: '2026-12-02T00:00:00Z' },
      { id: 'u3', email: 'left@example.com', name: '탈퇴 회원', phone: null, role: 'user', account_status: 'withdrawn', created_at: '2026-12-03T00:00:00Z' },
    ]
    const orders: AdminOrderRawRow[] = [
      // u1 유효 구매 2건 (1건은 부분환불 6,000원)
      { id: 'o1', user_id: 'u1', created_at: '2026-12-05T00:00:00Z', total_amount: 39000, refund_amount: 0, order_status: 'paid', payment_status: '결제완료', refund_status: 'none', payment_method: 'card', is_test: false, is_legacy: false, payments: [{ status: 'paid', verified_at: '2026-12-05T00:01:00Z' }] },
      { id: 'o2', user_id: 'u1', created_at: '2026-12-06T00:00:00Z', total_amount: 60000, refund_amount: 6000, order_status: 'partial_refunded', payment_status: '부분환불', refund_status: 'partial_refunded', payment_method: 'card', is_test: false, is_legacy: false, payments: [{ status: 'partial_cancelled', verified_at: '2026-12-06T00:01:00Z' }] },
      // u2 유효 구매 1건 + 테스트 주문 1건(제외되어야 함)
      { id: 'o3', user_id: 'u2', created_at: '2026-12-07T00:00:00Z', total_amount: 19000, refund_amount: 0, order_status: 'paid', payment_status: '결제완료', refund_status: 'none', payment_method: 'card', is_test: false, is_legacy: false, payments: [{ status: 'paid', verified_at: '2026-12-07T00:01:00Z' }] },
      { id: 'o4', user_id: 'u2', created_at: '2026-12-08T00:00:00Z', total_amount: 99000, refund_amount: 0, order_status: 'paid', payment_status: '결제완료', refund_status: 'none', payment_method: 'card', is_test: true, is_legacy: false, payments: [{ status: 'paid', verified_at: '2026-12-08T00:01:00Z' }] },
    ]

    const all = aggregateAdminMembersPure({ profiles, orders })
    assert.equal(all.counts.all, 3)
    assert.equal(all.counts.active, 2)
    assert.equal(all.counts.withdrawn, 1)
    assert.equal(all.counts.repeatBuyers, 1)

    const u1 = all.items.find((m) => m.id === 'u1')!
    assert.equal(u1.purchaseSegment, 'repeat')
    assert.equal(u1.validOrderCount, 2)
    assert.equal(u1.totalPaidAmount, 93000) // 39000 + (60000 - 6000)

    const u2 = all.items.find((m) => m.id === 'u2')!
    assert.equal(u2.purchaseSegment, 'first')
    assert.equal(u2.validOrderCount, 1)
    assert.equal(u2.totalPaidAmount, 19000)

    const searchByPhone = aggregateAdminMembersPure({ profiles, orders, search: '3333-4444' })
    assert.equal(searchByPhone.items.length, 1)
    assert.equal(searchByPhone.items[0].id, 'u2')
  })

  test('7. 회원 보안 알림 이메일 템플릿 3종 정상 렌더링', () => {
    const t1 = renderMemberSecurityNoticeEmail({
      kind: 'member_email_changed',
      recipientEmail: 'new@example.com',
      previousEmail: 'old@example.com',
      newEmail: 'new@example.com',
    })
    assert.ok(t1.subject.includes('이메일'))
    assert.ok(t1.html.includes('old@example.com') && t1.html.includes('new@example.com'))

    const t2 = renderMemberSecurityNoticeEmail({
      kind: 'member_password_changed',
      recipientEmail: 'user@example.com',
    })
    assert.ok(t2.subject.includes('비밀번호'))

    const t3 = renderMemberSecurityNoticeEmail({
      kind: 'member_withdrawn',
      recipientEmail: 'user@example.com',
    })
    assert.ok(t3.subject.includes('탈퇴'))
  })

  test('8. 비밀번호 복구 서명 쿠키 검증: 본인·유효기간 일치 시에만 허용, 타인·만료·변조·일반세션(쿠키없음) 차단', () => {
    const now = 1_700_000_000_000
    const token = createSignedRecoveryToken('user-123', now)
    assert.equal(verifySignedRecoveryToken(token, 'user-123', now + 60_000), true)
    assert.equal(verifySignedRecoveryToken(token, 'other-user', now + 60_000), false)
    assert.equal(verifySignedRecoveryToken(token, 'user-123', now + 16 * 60_000), false)
    assert.equal(verifySignedRecoveryToken(token + 'x', 'user-123', now + 60_000), false)
    assert.equal(verifySignedRecoveryToken(null, 'user-123', now + 60_000), false)
  })

  console.log(`\nPASS: ${passed}/${passed} STEP 08 unit tests passed!`)
}

runTests()
