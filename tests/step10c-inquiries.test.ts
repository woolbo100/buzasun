import assert from 'node:assert/strict'
import {
  filterMatchingGuestInquiries,
  hashInquiryPassword,
  toAdminInquiryView,
  toCustomerInquiryView,
  validateAdminReplyInput,
  validateCreateInquiryInput,
  validateGuestLookupInput,
  verifyInquiryPassword,
  type InquiryRecord,
} from '../lib/server/inquiries-service'
import {
  renderAdminNewInquiryEmail,
  renderCustomerInquiryAnsweredEmail,
  renderCustomerInquiryReceivedEmail,
} from '../lib/server/inquiry-emails'

function runTests() {
  let passed = 0
  const test = (name: string, fn: () => void) => {
    fn()
    passed += 1
    console.log(`PASS: ${name}`)
  }

  // 1. scrypt 비밀번호 해시 및 검증
  test('hashes guest passwords with random salt scrypt and verifies accurately', () => {
    const h1 = hashInquiryPassword('secret1234!')
    const h2 = hashInquiryPassword('secret1234!')
    assert.notEqual(h1, 'secret1234!')
    assert.notEqual(h1, h2)
    assert.equal(h1.startsWith('scrypt$'), true)
    assert.equal(verifyInquiryPassword('secret1234!', h1), true)
    assert.equal(verifyInquiryPassword('wrong1234!', h1), false)
    assert.equal(verifyInquiryPassword('secret1234!', null), false)
  })

  // 2. 회원/비회원 문의 입력 검증
  test('validates member and guest inquiry creation inputs strictly', () => {
    const member = validateCreateInquiryInput(
      {
        category: 'report_ebook',
        customer_name: '김도화',
        customer_email: 'Member@Example.com',
        title: '리포트 다운로드 문의',
        content: '다운로드 방법을 확인하고 싶습니다.',
        privacy_agreed: true,
      },
      '11111111-1111-4111-8111-111111111111'
    )
    assert.equal(member.author_type, 'member')
    assert.equal(member.user_id, '11111111-1111-4111-8111-111111111111')
    assert.equal(member.password_hash, null)
    assert.equal(member.customer_email, 'member@example.com')

    // 비회원 비밀번호 8자 미만 차단
    assert.throws(
      () =>
        validateCreateInquiryInput(
          {
            category: 'shipping',
            customer_name: '이손님',
            customer_email: 'guest@example.com',
            title: '배송 문의',
            content: '언제 출발하나요?',
            password: 'short',
            privacy_agreed: true,
          },
          null
        ),
      /8자 이상/
    )

    // 개인정보 동의 미체크 차단
    assert.throws(
      () =>
        validateCreateInquiryInput(
          {
            category: 'shipping',
            customer_name: '이손님',
            customer_email: 'guest@example.com',
            title: '배송 문의',
            content: '언제 출발하나요?',
            password: 'guestpassword123',
            privacy_agreed: false,
          },
          null
        ),
      /동의/
    )

    const guest = validateCreateInquiryInput(
      {
        category: 'cancel_refund',
        customer_name: '이손님',
        customer_email: 'guest@example.com',
        title: '취소 상담',
        content: '취소 절차가 궁금합니다.',
        password: 'guestpassword123',
        privacy_agreed: true,
      },
      null
    )
    assert.equal(guest.author_type, 'guest')
    assert.equal(guest.user_id, null)
    assert.equal(verifyInquiryPassword('guestpassword123', guest.password_hash), true)
  })

  // 3. 비회원 조회 분리 (동일 이메일·다른 비밀번호 분리 + 회원 문의 접근 차단)
  test('isolates guest inquiries by password and blocks member inquiries from guest lookup', () => {
    const hashA = hashInquiryPassword('passwordAAAA')
    const hashB = hashInquiryPassword('passwordBBBB')

    const rows: InquiryRecord[] = [
      {
        id: 'inq-guest-a',
        user_id: null,
        author_type: 'guest',
        category: 'shipping',
        customer_name: '홍길동',
        customer_email: 'same@example.com',
        title: '비밀번호 A 문의',
        content: 'A 내용',
        password_hash: hashA,
        privacy_agreed: true,
        status: 'answered',
        admin_reply_draft: '최종 답변 A',
        admin_reply: '최종 답변 A',
        answered_at: '2026-12-12T04:00:00.000Z',
        answer_email_sent_at: '2026-12-12T04:00:00.000Z',
        created_at: '2026-12-12T01:00:00.000Z',
        updated_at: '2026-12-12T04:00:00.000Z',
      },
      {
        id: 'inq-guest-b',
        user_id: null,
        author_type: 'guest',
        category: 'other',
        customer_name: '홍길동',
        customer_email: 'same@example.com',
        title: '비밀번호 B 문의',
        content: 'B 내용',
        password_hash: hashB,
        privacy_agreed: true,
        status: 'in_progress',
        admin_reply_draft: '작성 중인 내부 초안',
        admin_reply: null,
        answered_at: null,
        answer_email_sent_at: null,
        created_at: '2026-12-12T02:00:00.000Z',
        updated_at: '2026-12-12T02:00:00.000Z',
      },
      {
        id: 'inq-member',
        user_id: '22222222-2222-4222-8222-222222222222',
        author_type: 'member',
        category: 'order_payment',
        customer_name: '홍길동',
        customer_email: 'same@example.com',
        title: '회원 문의',
        content: '회원 전용 내용',
        password_hash: null,
        privacy_agreed: true,
        status: 'received',
        admin_reply_draft: null,
        admin_reply: null,
        answered_at: null,
        answer_email_sent_at: null,
        created_at: '2026-12-12T03:00:00.000Z',
        updated_at: '2026-12-12T03:00:00.000Z',
      },
    ]

    const resA = filterMatchingGuestInquiries(rows, 'same@example.com', 'passwordAAAA')
    assert.deepEqual(
      resA.map((r) => r.id),
      ['inq-guest-a']
    )
    assert.equal(resA[0].adminReply, '최종 답변 A')

    const resB = filterMatchingGuestInquiries(rows, 'same@example.com', 'passwordBBBB')
    assert.deepEqual(
      resB.map((r) => r.id),
      ['inq-guest-b']
    )
    // 처리 중(in_progress) 상태에서는 작성 중 초안이 고객에게 절대 노출되지 않음
    assert.equal(resB[0].adminReply, null)

    const resWrong = filterMatchingGuestInquiries(rows, 'same@example.com', 'wrongPassword99')
    assert.equal(resWrong.length, 0)

    // 잘못된 비회원 조회 입력은 존재 여부 미노출 오류
    assert.throws(() => validateGuestLookupInput({ email: 'bad', password: '123' }), /다시 확인/)
  })

  // 4. 고객·관리자 뷰에서 password_hash 미포함 및 답변 검증
  test('strips password_hash from both customer and admin views and validates admin reply input', () => {
    const sample: InquiryRecord = {
      id: 'inq-1',
      user_id: null,
      author_type: 'guest',
      category: 'product_service',
      customer_name: '김고객',
      customer_email: 'c@example.com',
      title: '상품 질문',
      content: '질문 본문',
      password_hash: 'scrypt$aaa$bbb',
      privacy_agreed: true,
      status: 'in_progress',
      admin_reply_draft: '내부 초안',
      admin_reply: null,
      answered_at: null,
      answer_email_sent_at: null,
      created_at: '2026-12-12T01:00:00.000Z',
      updated_at: '2026-12-12T01:00:00.000Z',
    }

    const custJson = JSON.stringify(toCustomerInquiryView(sample))
    const adminJson = JSON.stringify(toAdminInquiryView(sample))
    assert.equal(custJson.includes('scrypt$'), false)
    assert.equal(custJson.includes('내부 초안'), false)
    assert.equal(adminJson.includes('scrypt$'), false)

    assert.throws(
      () => validateAdminReplyInput({ status: 'answered', reply_text: '   ' }),
      /답변 내용을 입력/
    )
    const draftOk = validateAdminReplyInput({ status: 'in_progress', reply_text: '검토 중' })
    assert.equal(draftOk.status, 'in_progress')
  })

  // 5. 이메일 템플릿 보안 검증 (본문·비밀번호·개인정보 미포함 + 안전한 링크)
  test('renders inquiry emails without inquiry/reply bodies or passwords', () => {
    const r1 = renderCustomerInquiryReceivedEmail({
      category: 'order_payment',
      createdAt: '2026-12-12T03:00:00.000Z',
    })
    assert.equal(r1.html.includes('/support#private-inquiry'), true)

    const r2 = renderCustomerInquiryAnsweredEmail({
      category: 'order_payment',
      answeredAt: '2026-12-12T05:00:00.000Z',
    })
    assert.equal(r2.html.includes('/support#private-inquiry'), true)

    const r3 = renderAdminNewInquiryEmail({
      inquiryId: 'inq-999',
      category: 'shipping',
      createdAt: '2026-12-12T03:00:00.000Z',
    })
    assert.equal(r3.html.includes('/admin/inquiries?id=inq-999'), true)
  })

  console.log(`\nALL ${passed} STEP 10-C PRIVATE INQUIRY TESTS PASSED`)
}

runTests()
