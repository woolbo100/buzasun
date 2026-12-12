import assert from 'node:assert/strict'
import {
  getKstDateString,
  isoToKstDateTimeInput,
  isPopupExcludedPath,
  kstDateTimeInputToIso,
  markPopupHiddenTodayKst,
  markPopupSeenInSession,
  resolvePopupPageKey,
  shouldShowPopupForVisitor,
  type StorageLike,
} from '../lib/event-promotion'
import {
  doScheduleWindowsOverlap,
  findOverlappingActiveBanner,
  findOverlappingActivePopup,
  isEventVisibleNow,
  resolveEventDisplayStatus,
  selectActiveBannerForDisplay,
  selectActivePopupForPage,
  validateEventBannerInput,
  validateEventPopupInput,
  validateSafeLinkUrl,
  type EventBannerRecord,
  type EventPopupRecord,
} from '../lib/server/event-promotions-service'

// KST 2026-12-12 12:00:00 (UTC 2026-12-12 03:00:00)
const NOW_MS = Date.parse('2026-12-12T03:00:00.000Z')

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>()
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    },
  }
}

function makeBanner(
  overrides: Partial<EventBannerRecord> & { id: string }
): EventBannerRecord {
  return {
    name: `배너 ${overrides.id}`,
    pc_image_url: 'https://example.supabase.co/storage/v1/object/public/product-images/banners/pc.png',
    mobile_image_url: null,
    alt_text: '비밀상점 이벤트 배너',
    link_url: null,
    is_active: true,
    start_at: null,
    end_at: null,
    created_at: '2026-12-12T00:00:00.000Z',
    updated_at: '2026-12-12T00:00:00.000Z',
    ...overrides,
  }
}

function makePopup(
  overrides: Partial<EventPopupRecord> & { id: string }
): EventPopupRecord {
  return {
    name: `팝업 ${overrides.id}`,
    pc_image_url: 'https://example.supabase.co/storage/v1/object/public/product-images/popups/pc.png',
    mobile_image_url: null,
    alt_text: '이벤트 팝업',
    link_url: null,
    target_pages: 'both',
    hide_today_enabled: true,
    is_active: true,
    start_at: null,
    end_at: null,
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

  // 1. 게시 상태 판별 (게시 중 / 예약 게시 / 게시 종료 / 비활성화)
  test('resolves active, scheduled, expired, and inactive display statuses accurately', () => {
    assert.equal(
      resolveEventDisplayStatus(makeBanner({ id: '1' }), NOW_MS),
      'active'
    )
    assert.equal(
      resolveEventDisplayStatus(makeBanner({ id: '2', is_active: false }), NOW_MS),
      'inactive'
    )
    assert.equal(
      resolveEventDisplayStatus(
        makeBanner({ id: '3', start_at: '2026-12-12T05:00:00.000Z' }),
        NOW_MS
      ),
      'scheduled'
    )
    assert.equal(
      resolveEventDisplayStatus(
        makeBanner({ id: '4', end_at: '2026-12-12T02:59:59.000Z' }),
        NOW_MS
      ),
      'expired'
    )
    assert.equal(
      isEventVisibleNow(
        makeBanner({
          id: '5',
          start_at: '2026-12-12T00:00:00.000Z',
          end_at: '2026-12-12T06:00:00.000Z',
        }),
        NOW_MS
      ),
      true
    )
  })

  // 2. 한국 시간(Asia/Seoul) 변환 정확성
  test('converts KST datetime-local strings to UTC ISO and back accurately', () => {
    const iso = kstDateTimeInputToIso('2026-12-12T00:00')
    assert.equal(iso, '2026-12-11T15:00:00.000Z')
    assert.equal(isoToKstDateTimeInput(iso), '2026-12-12T00:00')
    assert.equal(getKstDateString(Date.parse('2026-12-12T14:59:59.000Z')), '2026-12-12')
    assert.equal(getKstDateString(Date.parse('2026-12-12T15:00:00.000Z')), '2026-12-13')
  })

  // 3. 배너 활성 게시 기간 중복 방지
  test('prevents overlapping active event banner windows while allowing contiguous or inactive banners', () => {
    const existing = [
      makeBanner({
        id: 'b-active',
        name: '연말 배너',
        is_active: true,
        start_at: '2026-12-10T00:00:00.000Z',
        end_at: '2026-12-20T00:00:00.000Z',
      }),
      makeBanner({
        id: 'b-inactive',
        name: '비활성 배너',
        is_active: false,
        start_at: null,
        end_at: null,
      }),
    ]

    // 겹치는 활성 배너 -> 차단
    const overlap = findOverlappingActiveBanner(
      {
        is_active: true,
        start_at: '2026-12-15T00:00:00.000Z',
        end_at: '2026-12-25T00:00:00.000Z',
      },
      existing
    )
    assert.equal(overlap?.id, 'b-active')

    // 경계가 맞물리는 연속 게시(20일 종료 -> 20일 시작) -> 허용
    const contiguous = findOverlappingActiveBanner(
      {
        is_active: true,
        start_at: '2026-12-20T00:00:00.000Z',
        end_at: '2026-12-30T00:00:00.000Z',
      },
      existing
    )
    assert.equal(contiguous, null)

    // 비활성 배너로 저장 -> 중복 검사 통과
    const draft = findOverlappingActiveBanner(
      {
        is_active: false,
        start_at: '2026-12-12T00:00:00.000Z',
        end_at: '2026-12-18T00:00:00.000Z',
      },
      existing
    )
    assert.equal(draft, null)

    // 자기 자신 수정 시 제외
    const selfEdit = findOverlappingActiveBanner(
      {
        is_active: true,
        start_at: '2026-12-10T00:00:00.000Z',
        end_at: '2026-12-22T00:00:00.000Z',
      },
      existing,
      'b-active'
    )
    assert.equal(selfEdit, null)

    assert.equal(
      doScheduleWindowsOverlap(
        { start_at: null, end_at: null },
        { start_at: '2026-12-10T00:00:00.000Z', end_at: '2026-12-11T00:00:00.000Z' }
      ),
      true
    )
  })

  // 4. 팝업 노출 대상별 활성 기간 중복 방지
  test('prevents overlapping active popups on the same target page while allowing disjoint targets', () => {
    const existing = [
      makePopup({
        id: 'p-main',
        name: '메인 전용 팝업',
        target_pages: 'main',
        is_active: true,
        start_at: '2026-12-10T00:00:00.000Z',
        end_at: '2026-12-20T00:00:00.000Z',
      }),
    ]

    // 같은 기간이라도 비밀상점 전용이면 허용
    assert.equal(
      findOverlappingActivePopup(
        {
          is_active: true,
          target_pages: 'shop',
          start_at: '2026-12-12T00:00:00.000Z',
          end_at: '2026-12-15T00:00:00.000Z',
        },
        existing
      ),
      null
    )

    // both는 main과 겹치므로 차단
    assert.equal(
      findOverlappingActivePopup(
        {
          is_active: true,
          target_pages: 'both',
          start_at: '2026-12-12T00:00:00.000Z',
          end_at: '2026-12-15T00:00:00.000Z',
        },
        existing
      )?.id,
      'p-main'
    )
  })

  // 5. URL 보안 검증 및 입력값 검증
  test('validates banner and popup inputs and blocks unsafe URLs/scripts', () => {
    assert.equal(validateSafeLinkUrl('/shop'), '/shop')
    assert.equal(validateSafeLinkUrl('https://www.baekdohwa.com/shop'), 'https://www.baekdohwa.com/shop')
    assert.equal(validateSafeLinkUrl(''), null)

    assert.throws(() => validateSafeLinkUrl('javascript:alert(1)'))
    assert.throws(() => validateSafeLinkUrl('data:text/html,<script>alert(1)</script>'))
    assert.throws(() => validateSafeLinkUrl('vbscript:msgbox(1)'))
    assert.throws(() => validateSafeLinkUrl('//evil.example.com/phish'))

    const okBanner = validateEventBannerInput({
      name: '  비밀상점 겨울 이벤트  ',
      pc_image_url: 'https://example.supabase.co/storage/v1/object/public/product-images/banners/pc.webp',
      mobile_image_url: '',
      alt_text: '겨울 이벤트 안내',
      link_url: '/reports/baekdohwa-report',
      is_active: true,
      start_at: '2026-12-12T00:00:00.000Z',
      end_at: '2026-12-20T00:00:00.000Z',
    })
    assert.equal(okBanner.name, '비밀상점 겨울 이벤트')
    assert.equal(okBanner.alt_text, '겨울 이벤트 안내')
    assert.equal(okBanner.mobile_image_url, null)

    // 대체 텍스트 미입력 시 배너 이름이 기본값으로 자동 적용됨
    const fallbackAltBanner = validateEventBannerInput({
      name: '  봄맞이 특별전  ',
      pc_image_url: '/image/sample.webp',
      alt_text: '   ',
    })
    assert.equal(fallbackAltBanner.alt_text, '봄맞이 특별전')

    // 대체 텍스트 미입력 시 팝업 이름이 기본값으로 자동 적용됨
    const fallbackAltPopup = validateEventPopupInput({
      name: '  오픈 기념 팝업  ',
      pc_image_url: '/image/sample.webp',
      target_pages: 'main',
    })
    assert.equal(fallbackAltPopup.alt_text, '오픈 기념 팝업')

    assert.throws(() =>
      validateEventBannerInput({
        name: '기간 역전',
        pc_image_url: 'https://example.com/a.png',
        alt_text: '설명',
        start_at: '2026-12-20T00:00:00.000Z',
        end_at: '2026-12-12T00:00:00.000Z',
      })
    )

    const okPopup = validateEventPopupInput({
      name: '신년 팝업',
      pc_image_url: '/image/sample.webp',
      alt_text: '신년 이벤트',
      target_pages: 'shop',
      hide_today_enabled: false,
      is_active: true,
    })
    assert.equal(okPopup.target_pages, 'shop')
    assert.equal(okPopup.hide_today_enabled, false)

    assert.throws(() =>
      validateEventPopupInput({
        name: '잘못된 대상',
        pc_image_url: '/image/sample.webp',
        alt_text: '설명',
        target_pages: 'checkout',
      })
    )
  })

  // 6. 고객 화면 1건 선택 (비활성/예약/종료 제외)
  test('selects only a single currently visible banner or popup for the target page', () => {
    const banners = [
      makeBanner({ id: 'inactive', is_active: false }),
      makeBanner({ id: 'scheduled', start_at: '2026-12-13T00:00:00.000Z' }),
      makeBanner({ id: 'expired', end_at: '2026-12-11T00:00:00.000Z' }),
      makeBanner({ id: 'live', start_at: '2026-12-12T00:00:00.000Z', end_at: '2026-12-15T00:00:00.000Z' }),
    ]
    assert.equal(selectActiveBannerForDisplay(banners, NOW_MS)?.id, 'live')

    const popups = [
      makePopup({ id: 'main-only', target_pages: 'main' }),
      makePopup({ id: 'shop-only', target_pages: 'shop' }),
    ]
    assert.equal(selectActivePopupForPage(popups, 'main', NOW_MS)?.id, 'main-only')
    assert.equal(selectActivePopupForPage(popups, 'shop', NOW_MS)?.id, 'shop-only')
  })

  // 7. 팝업 노출 제외 페이지 차단
  test('blocks popup display on login, checkout, cart, mypage, orders, auth, and admin paths', () => {
    const excludedPaths = [
      '/login',
      '/signup',
      '/auth/callback',
      '/forgot-password',
      '/reset-password',
      '/cart',
      '/checkout',
      '/order-success',
      '/mypage',
      '/mypage/library',
      '/orders',
      '/orders/1234',
      '/admin',
      '/admin/banners',
      '/admin/popups',
    ]
    for (const path of excludedPaths) {
      assert.equal(isPopupExcludedPath(path), true, `Expected excluded: ${path}`)
      assert.equal(resolvePopupPageKey(path), null, `Expected null pageKey: ${path}`)
    }

    assert.equal(resolvePopupPageKey('/'), 'main')
    assert.equal(resolvePopupPageKey('/shop'), 'shop')
    assert.equal(resolvePopupPageKey('/support'), null)
    assert.equal(resolvePopupPageKey('/about'), null)
  })

  // 8. 오늘 하루 보지 않기 (KST 자정 만료 + 팝업 고유 ID 분리) 및 동일 세션 반복 노출 방지
  test('enforces KST midnight hide-today per popup ID and prevents same-session repeat display', () => {
    const localStore = createMemoryStorage()
    const sessionStore = createMemoryStorage()

    // KST 2026-12-12 23:50:00
    const beforeMidnightUtc = Date.parse('2026-12-12T14:50:00.000Z')
    // KST 2026-12-13 00:01:00
    const afterMidnightUtc = Date.parse('2026-12-12T15:01:00.000Z')

    assert.equal(shouldShowPopupForVisitor('popup-A', localStore, sessionStore, beforeMidnightUtc), true)

    // 닫기만 눌렀을 때: 같은 세션에서는 재노출 안 됨, 새 세션에서는 다시 노출
    markPopupSeenInSession('popup-A', sessionStore)
    assert.equal(shouldShowPopupForVisitor('popup-A', localStore, sessionStore, beforeMidnightUtc), false)

    const freshSession = createMemoryStorage()
    assert.equal(shouldShowPopupForVisitor('popup-A', localStore, freshSession, beforeMidnightUtc), true)

    // 오늘 하루 보지 않기 클릭: 같은 날 KST에는 새 세션이어도 숨김
    markPopupHiddenTodayKst('popup-A', localStore, freshSession, beforeMidnightUtc)
    const anotherSessionSameDay = createMemoryStorage()
    assert.equal(
      shouldShowPopupForVisitor('popup-A', localStore, anotherSessionSameDay, beforeMidnightUtc),
      false
    )

    // 새로운 팝업 ID('popup-B')는 차단되지 않음!
    assert.equal(
      shouldShowPopupForVisitor('popup-B', localStore, anotherSessionSameDay, beforeMidnightUtc),
      true
    )

    // KST 자정(00:00) 경과 후 새 세션에서는 popup-A 다시 노출됨
    const nextDaySession = createMemoryStorage()
    assert.equal(
      shouldShowPopupForVisitor('popup-A', localStore, nextDaySession, afterMidnightUtc),
      true
    )
  })

  console.log(`\nALL ${passed} STEP 10-B EVENT BANNER & POPUP TESTS PASSED`)
}

runTests()
