import assert from 'node:assert/strict'
import { maskReviewerName } from '../lib/review-privacy'
import {
  isReviewVisibleOnMain,
  sortReviewsForDisplay,
  toPublicMainReview,
  validateAdminReviewInput,
  type ReviewRecord,
} from '../lib/server/reviews-service'

function makeReview(overrides: Partial<ReviewRecord> & { id: string }): ReviewRecord {
  return {
    customer_name: '김민정',
    product_id: null,
    product_name: '선천코드 연애 리포트',
    rating: 5,
    content: '관계 패턴이 한눈에 정리되어 도움이 많이 되었습니다.',
    is_public: true,
    show_on_main: true,
    is_anonymous: false,
    consent_confirmed: true,
    review_type: 'verified_purchase',
    sort_order: 100,
    created_at: '2026-12-12T00:00:00.000Z',
    ...overrides,
  }
}

function runTests() {
  let passed = 0
  const test = (name: string, fn: () => void) => {
    fn()
    passed += 1
    console.log(`PASS: ${name}`)
  }

  // 1. 한국어 고객명 마스킹 및 예외(1글자/외국인/익명) 처리
  test('masks Korean names to first char + ** and anonymizes single-char, foreign, and anonymous names', () => {
    assert.equal(maskReviewerName('김민정'), '김**')
    assert.equal(maskReviewerName('이수진'), '이**')
    assert.equal(maskReviewerName('박지현'), '박**')
    assert.equal(maskReviewerName('김철'), '김**')
    assert.equal(maskReviewerName('  최 유 진  '), '최**')

    // 1글자, 외국인, 이메일, 빈 값, 완전 익명 -> 익명 고객
    assert.equal(maskReviewerName('김'), '익명 고객')
    assert.equal(maskReviewerName('Alice'), '익명 고객')
    assert.equal(maskReviewerName('John Doe'), '익명 고객')
    assert.equal(maskReviewerName('user@example.com'), '익명 고객')
    assert.equal(maskReviewerName(''), '익명 고객')
    assert.equal(maskReviewerName('김민정', true), '익명 고객')
  })

  // 2. 공개 동의 미확인 시 신규 공개 차단 및 전체 비공개 시 메인 노출 자동 OFF
  test('blocks publishing without consent and forces show_on_main off when is_public is false', () => {
    assert.throws(
      () =>
        validateAdminReviewInput({
          customer_name: '이수진',
          content: '좋았습니다.',
          rating: 5,
          is_public: true,
          show_on_main: true,
          consent_confirmed: false,
        }),
      /공개 동의/
    )

    const privateSaved = validateAdminReviewInput({
      customer_name: '이수진',
      content: '비공개 보관 후기',
      rating: 5,
      is_public: false,
      show_on_main: true,
      consent_confirmed: false,
    })
    assert.equal(privateSaved.is_public, false)
    assert.equal(privateSaved.show_on_main, false)

    const publicSaved = validateAdminReviewInput({
      customer_name: '박지현',
      content: '매우 유익했습니다.',
      rating: 5,
      is_public: true,
      show_on_main: true,
      consent_confirmed: true,
      review_type: 'experience_group',
      sort_order: 10,
    })
    assert.equal(publicSaved.is_public, true)
    assert.equal(publicSaved.show_on_main, true)
    assert.equal(publicSaved.review_type, 'experience_group')
    assert.equal(publicSaved.sort_order, 10)
  })

  // 3. 공개 API 응답에서 실제 고객명 완전 제거 및 동의 미확인 기존 후기 노출 차단
  test('excludes unconsented or private reviews and strips raw customer_name from public API output', () => {
    const consentedMain = makeReview({ id: 'r1', customer_name: '김민정', consent_confirmed: true })
    const legacyUnconsented = makeReview({ id: 'r2', customer_name: '홍길동', consent_confirmed: false })
    const privateReview = makeReview({ id: 'r3', is_public: false, show_on_main: true })
    const notOnMain = makeReview({ id: 'r4', is_public: true, show_on_main: false })

    assert.equal(isReviewVisibleOnMain(consentedMain), true)
    assert.equal(isReviewVisibleOnMain(legacyUnconsented), false)
    assert.equal(isReviewVisibleOnMain(privateReview), false)
    assert.equal(isReviewVisibleOnMain(notOnMain), false)

    const pub = toPublicMainReview(consentedMain)
    assert.equal(pub.display_name, '김**')
    assert.equal('customer_name' in (pub as unknown as Record<string, unknown>), false)
    assert.equal(JSON.stringify(pub).includes('김민정'), false)
  })

  // 4. 노출 순서 오름차순 -> 최신 작성일 내림차순 정렬
  test('sorts reviews by sort_order ascending then newest created_at descending', () => {
    const list = [
      makeReview({ id: 'b', sort_order: 20, created_at: '2026-12-12T05:00:00.000Z' }),
      makeReview({ id: 'a', sort_order: 10, created_at: '2026-12-10T05:00:00.000Z' }),
      makeReview({ id: 'c', sort_order: 10, created_at: '2026-12-12T05:00:00.000Z' }),
    ]
    assert.deepEqual(
      sortReviewsForDisplay(list).map((r) => r.id),
      ['c', 'a', 'b']
    )
  })

  console.log(`\nALL ${passed} STEP 11-B REVIEW PRIVACY TESTS PASSED`)
}

runTests()
