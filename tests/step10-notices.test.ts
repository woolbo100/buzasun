import assert from 'node:assert/strict'
import {
  isNoticeVisibleNow,
  paginateNotices,
  resolveNoticeDisplayStatus,
  sortNoticesForDisplay,
  validateNoticeInput,
  type NoticeRecord,
} from '../lib/server/notices-service'

const NOW_MS = Date.parse('2026-12-12T03:00:00.000Z') // KST 2026-12-12 12:00

function makeNotice(overrides: Partial<NoticeRecord> & { id: string }): NoticeRecord {
  return {
    title: `공지 ${overrides.id}`,
    content: '본문 내용입니다.',
    image_url: null,
    is_pinned: false,
    is_published: true,
    publish_at: null,
    expire_at: null,
    created_at: '2026-12-12T00:00:00.000Z',
    updated_at: '2026-12-12T00:00:00.000Z',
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

  // 1. 공개·비공개·예약 게시·게시 종료 판별
  test('resolves published, scheduled, expired, and hidden notice states accurately', () => {
    const published = makeNotice({ id: '1' })
    const hidden = makeNotice({ id: '2', is_published: false })
    const scheduled = makeNotice({ id: '3', publish_at: '2026-12-12T05:00:00.000Z' })
    const expired = makeNotice({ id: '4', expire_at: '2026-12-12T02:00:00.000Z' })
    const activeWindow = makeNotice({
      id: '5',
      publish_at: '2026-12-12T01:00:00.000Z',
      expire_at: '2026-12-12T10:00:00.000Z',
    })

    assert.equal(resolveNoticeDisplayStatus(published, NOW_MS), 'published')
    assert.equal(isNoticeVisibleNow(published, NOW_MS), true)

    assert.equal(resolveNoticeDisplayStatus(hidden, NOW_MS), 'hidden')
    assert.equal(isNoticeVisibleNow(hidden, NOW_MS), false)

    assert.equal(resolveNoticeDisplayStatus(scheduled, NOW_MS), 'scheduled')
    assert.equal(isNoticeVisibleNow(scheduled, NOW_MS), false)

    assert.equal(resolveNoticeDisplayStatus(expired, NOW_MS), 'expired')
    assert.equal(isNoticeVisibleNow(expired, NOW_MS), false)

    assert.equal(resolveNoticeDisplayStatus(activeWindow, NOW_MS), 'published')
    assert.equal(isNoticeVisibleNow(activeWindow, NOW_MS), true)
  })

  // 2. 중요 공지 상단 고정 및 최신 작성일 내림차순 정렬
  test('pins important notices on top and sorts by newest created_at', () => {
    const list = [
      makeNotice({ id: 'old-normal', is_pinned: false, created_at: '2026-12-01T00:00:00.000Z' }),
      makeNotice({ id: 'old-pin', is_pinned: true, created_at: '2026-12-02T00:00:00.000Z' }),
      makeNotice({ id: 'new-normal', is_pinned: false, created_at: '2026-12-11T00:00:00.000Z' }),
      makeNotice({ id: 'new-pin', is_pinned: true, created_at: '2026-12-10T00:00:00.000Z' }),
    ]
    const sorted = sortNoticesForDisplay(list)
    assert.deepEqual(
      sorted.map((n) => n.id),
      ['new-pin', 'old-pin', 'new-normal', 'old-normal']
    )
  })

  // 3. 페이지네이션 및 역순 번호 계산
  test('paginates notices cleanly with reverse display numbers', () => {
    const list = Array.from({ length: 12 }, (_, idx) =>
      makeNotice({
        id: `n-${idx + 1}`,
        created_at: new Date(NOW_MS - idx * 60_000).toISOString(),
      })
    )
    const p1 = paginateNotices(list, 1, 10)
    assert.equal(p1.totalCount, 12)
    assert.equal(p1.totalPages, 2)
    assert.equal(p1.items.length, 10)
    assert.equal(p1.items[0].displayNo, 12)
    assert.equal(p1.items[9].displayNo, 3)

    const p2 = paginateNotices(list, 2, 10)
    assert.equal(p2.items.length, 2)
    assert.equal(p2.items[0].displayNo, 2)
    assert.equal(p2.items[1].displayNo, 1)
  })

  // 4. 입력값 검증 및 안전성 확인
  test('validates title, content, safe image URL, and schedule window', () => {
    const ok = validateNoticeInput({
      title: '  설 연휴 고객센터 휴무 안내  ',
      content: '휴무 기간에도 카카오채널 문의는 남겨주실 수 있습니다.',
      image_url: 'https://example.supabase.co/storage/v1/object/public/product-images/notices/a.png',
      is_pinned: true,
      is_published: true,
      publish_at: '2026-12-12T00:00:00.000Z',
      expire_at: '2026-12-20T00:00:00.000Z',
    })
    assert.equal(ok.title, '설 연휴 고객센터 휴무 안내')
    assert.equal(ok.is_pinned, true)

    assert.throws(() => validateNoticeInput({ title: '  ', content: '본문' }))
    assert.throws(() => validateNoticeInput({ title: '제목', content: '   ' }))
    assert.throws(() =>
      validateNoticeInput({ title: '제목', content: '본문', image_url: 'javascript:alert(1)' })
    )
    assert.throws(() =>
      validateNoticeInput({
        title: '제목',
        content: '본문',
        publish_at: '2026-12-20T00:00:00.000Z',
        expire_at: '2026-12-12T00:00:00.000Z',
      })
    )
  })

  console.log(`\nALL ${passed} STEP 10 NOTICE TESTS PASSED`)
}

runTests()
