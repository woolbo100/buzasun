import assert from 'node:assert/strict'
import { getBicheopPosts } from '../lib/bicheop'
import {
  buildCanonicalAssetUrlPure,
  buildCanonicalShareUrlPure,
  buildKakaoFeedSharePayloadPure,
  isExternalHrefPure,
  resolveEffectiveContentCtaPure,
  sanitizeSafeHrefPure,
  sanitizeSafeImageSrcPure,
  type ActiveProductCtaRecord,
} from '../lib/marketing-cta'
import { shareViaKakaoFeed } from '../lib/client/kakao-share'
import { buildFunnelDedupKeyPure } from '../lib/marketing-funnel'
import { parseMarkdownImageLinePure } from '../components/MarkdownRenderer'

function runTest(name: string, fn: () => void) {
  try {
    fn()
    console.log(`PASS: ${name}`)
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

const SAMPLE_PRODUCTS: ActiveProductCtaRecord[] = [
  {
    id: 'uuid-1',
    product_id: 'abundance-report',
    slug: 'abundance-report',
    name: '선천코드 풍요 리포트',
    type: 'digital_report',
    is_active: true,
  },
  {
    id: 'uuid-2',
    product_id: 'love-secret-ebook',
    slug: 'love-secret-ebook',
    name: '연애비급',
    type: 'digital_ebook',
    is_active: true,
  },
  {
    id: 'uuid-3',
    product_id: 'golden-forever-lady',
    slug: 'golden-forever-lady',
    name: '골든 포에버 레이디',
    type: 'physical',
    is_active: false,
  },
]

// 1. 기존 게시글 5편 정상 로드 및 CTA 미지정 유지 확인
runTest('1. 기존 공개 비록 게시글 5편이 정상 로드되며 미지정 CTA는 임의로 생성되지 않는다', () => {
  const posts = getBicheopPosts()
  assert.ok(posts.length >= 5, `Expected at least 5 posts, got ${posts.length}`)
  for (const post of posts) {
    assert.ok(post.slug)
    assert.ok(post.title)
    assert.equal(post.cta ?? null, null)
    const resolved = resolveEffectiveContentCtaPure({
      contentSlug: post.slug,
      category: post.category,
      postCta: post.cta,
      categoryDefaultCta: null,
      activeProducts: SAMPLE_PRODUCTS,
    })
    assert.equal(resolved, null)
  }
})

// 2. 본문 이미지 및 선택적 캡션 파싱
runTest('2. Markdown 본문 이미지와 선택적 캡션이 정상 파싱되고 악성 이미지 URL은 차단된다', () => {
  const imgOnly = parseMarkdownImageLinePure('![달빛 정물](/image/birok/sample-01.webp)')
  assert.ok(imgOnly)
  assert.equal(imgOnly.alt, '달빛 정물')
  assert.equal(imgOnly.src, '/image/birok/sample-01.webp')
  assert.equal(imgOnly.caption, null)

  const imgWithCaption = parseMarkdownImageLinePure(
    '![달빛 정물](/image/birok/sample-02.webp "잠시 멈춰 호흡을 가다듬는 시간")'
  )
  assert.ok(imgWithCaption)
  assert.equal(imgWithCaption.caption, '잠시 멈춰 호흡을 가다듬는 시간')

  assert.equal(parseMarkdownImageLinePure('![악성](javascript:alert(1))'), null)
  assert.equal(parseMarkdownImageLinePure('![악성](data:text/html,<script>alert(1)</script>)'), null)
  assert.equal(parseMarkdownImageLinePure('![악성](//evil.com/a.png)'), null)
})

// 3. 내부·외부 링크 및 악성 URL 차단
runTest('3. 안전한 내부·외부 링크만 허용되고 javascript/data/vbscript 등 악성 URL은 차단된다', () => {
  assert.equal(sanitizeSafeHrefPure('/birok/why-love-keeps-missing'), '/birok/why-love-keeps-missing')
  assert.equal(isExternalHrefPure('/birok/why-love-keeps-missing'), false)
  assert.equal(isExternalHrefPure('https://www.baekdohwa.com/reports/abundance-report'), false)
  assert.equal(isExternalHrefPure('https://www.lumoracode.kr/test'), true)

  assert.equal(sanitizeSafeHrefPure('javascript:alert(1)'), null)
  assert.equal(sanitizeSafeHrefPure('java\tscript:alert(1)'), null)
  assert.equal(sanitizeSafeHrefPure('data:text/html;base64,PHNjcmlwdD4='), null)
  assert.equal(sanitizeSafeHrefPure('vbscript:msgbox(1)'), null)
  assert.equal(sanitizeSafeHrefPure('//evil.com/phish'), null)

  assert.equal(sanitizeSafeImageSrcPure('/image/birok/a.webp'), '/image/birok/a.webp')
  assert.equal(sanitizeSafeImageSrcPure('https://cdn.example.com/a.webp'), 'https://cdn.example.com/a.webp')
  assert.equal(sanitizeSafeImageSrcPure('http://insecure.example.com/a.webp'), null)
})

// 4. CTA 우선순위: 게시글 개별 > 카테고리 기본값 상속 > 미지정
runTest('4. 게시글 개별 CTA가 카테고리 기본값보다 우선하며 미지정 시 카테고리 기본값을 상속한다', () => {
  const categoryDefault = {
    enabled: true,
    type: 'product' as const,
    target: 'abundance-report',
    title: '카테고리 기본 CTA',
    buttonLabel: '리포트 보기',
  }
  const postOverride = {
    enabled: true,
    type: 'product' as const,
    target: 'love-secret-ebook',
    title: '게시글 개별 CTA',
    buttonLabel: '전자책 보기',
  }

  // 게시글 개별 지정 우선 + 공식 상세페이지 경로(/reports/love-secret) 확인
  const fromPost = resolveEffectiveContentCtaPure({
    contentSlug: 'test-post',
    category: 'love',
    postCta: postOverride,
    categoryDefaultCta: categoryDefault,
    activeProducts: SAMPLE_PRODUCTS,
  })
  assert.ok(fromPost)
  assert.equal(fromPost.source, 'post')
  assert.equal(fromPost.href, '/reports/love-secret')

  // 게시글 미지정 시 카테고리 기본값 상속 + 공식 상세페이지 경로(/reports/abundance-report) 확인
  const fromCategory = resolveEffectiveContentCtaPure({
    contentSlug: 'test-post',
    category: 'abundance',
    postCta: null,
    categoryDefaultCta: categoryDefault,
    activeProducts: SAMPLE_PRODUCTS,
  })
  assert.ok(fromCategory)
  assert.equal(fromCategory.source, 'category_default')
  assert.equal(fromCategory.href, '/reports/abundance-report')
})

// 5. 게시글 명시적 CTA 비활성화 시 카테고리 기본값도 차단
runTest('5. 게시글에서 CTA를 명시적으로 비활성화(false/none)하면 카테고리 기본값도 표시하지 않는다', () => {
  const categoryDefault = {
    enabled: true,
    type: 'product' as const,
    target: 'abundance-report',
    title: '카테고리 기본 CTA',
    buttonLabel: '리포트 보기',
  }

  const disabledByFlag = resolveEffectiveContentCtaPure({
    contentSlug: 'test-post',
    category: 'abundance',
    postCta: { enabled: false },
    categoryDefaultCta: categoryDefault,
    activeProducts: SAMPLE_PRODUCTS,
  })
  assert.equal(disabledByFlag, null)

  const disabledByNone = resolveEffectiveContentCtaPure({
    contentSlug: 'test-post',
    category: 'abundance',
    postCta: { type: 'none' },
    categoryDefaultCta: categoryDefault,
    activeProducts: SAMPLE_PRODUCTS,
  })
  assert.equal(disabledByNone, null)
})

// 6. 비활성 상품 및 미존재 상품 CTA 자동 제외
runTest('6. 비활성 상품 또는 존재하지 않는 상품은 CTA에 표시하지 않는다', () => {
  const inactiveProductCta = resolveEffectiveContentCtaPure({
    contentSlug: 'test-post',
    category: 'charm',
    postCta: {
      enabled: true,
      type: 'product',
      target: 'golden-forever-lady',
      title: '비활성 상품',
      buttonLabel: '보기',
    },
    activeProducts: SAMPLE_PRODUCTS,
  })
  assert.equal(inactiveProductCta, null)

  const missingProductCta = resolveEffectiveContentCtaPure({
    contentSlug: 'test-post',
    category: 'charm',
    postCta: {
      enabled: true,
      type: 'product',
      target: 'not-existing-slug',
      title: '없는 상품',
      buttonLabel: '보기',
    },
    activeProducts: SAMPLE_PRODUCTS,
  })
  assert.equal(missingProductCta, null)
})

// 7. 루모라 테스트 및 내부/외부 CTA 검증
runTest('7. 루모라 무료 테스트 CTA는 공식 루모라 호스트만 허용하고 악성 외부 URL은 차단한다', () => {
  const validLumora = resolveEffectiveContentCtaPure({
    contentSlug: 'test-post',
    category: 'love',
    postCta: {
      enabled: true,
      type: 'lumora_test',
      target: 'https://www.lumoracode.kr/test/love',
      title: '무료 테스트',
      buttonLabel: '테스트 시작',
    },
  })
  assert.ok(validLumora)
  assert.equal(validLumora.isExternal, true)
  assert.equal(validLumora.href, 'https://www.lumoracode.kr/test/love')

  const fakeLumora = resolveEffectiveContentCtaPure({
    contentSlug: 'test-post',
    category: 'love',
    postCta: {
      enabled: true,
      type: 'lumora_test',
      target: 'https://evil-lumoracode.example.com/test',
      title: '위조 테스트',
      buttonLabel: '시작',
    },
  })
  assert.equal(fakeLumora, null)
})

// 8. 공유용 공식 도메인 URL 생성 (추적/개인정보 파라미터 제거)
runTest('8. 콘텐츠 공유 URL이 공식 도메인(https://www.baekdohwa.com)을 사용하고 불필요한 쿼리 파라미터를 제거한다', () => {
  const cleanUrl = buildCanonicalShareUrlPure('/birok/why-love-keeps-missing?ref=SECRET&utm_source=test&email=a@b.com#top')
  assert.equal(cleanUrl, 'https://www.baekdohwa.com/birok/why-love-keeps-missing')
})

// 9. 카카오톡 공유용 공식 이미지 절대 URL 변환 및 위험 프로토콜·임시 도메인 정규화
runTest('9. 카카오톡 공유 이미지 URL이 공식 도메인 절대 HTTPS 주소로 정규화되고 위험 경로는 기본 OG 이미지로 폴백된다', () => {
  assert.equal(
    buildCanonicalAssetUrlPure('/image/product-love-report.png'),
    'https://www.baekdohwa.com/image/product-love-report.png'
  )
  assert.equal(
    buildCanonicalAssetUrlPure('/image/birok/샘플 이미지.webp?v=1'),
    'https://www.baekdohwa.com/image/birok/%EC%83%98%ED%94%8C%20%EC%9D%B4%EB%AF%B8%EC%A7%80.webp'
  )
  assert.equal(
    buildCanonicalAssetUrlPure('https://buzasun.vercel.app/image/product-love-report.png?ref=BDH001'),
    'https://www.baekdohwa.com/image/product-love-report.png'
  )
  assert.equal(
    buildCanonicalAssetUrlPure('javascript:alert(1)'),
    'https://www.baekdohwa.com/image/baekdohwa-hero-garden-pc.webp'
  )
  assert.equal(
    buildCanonicalAssetUrlPure('http://insecure.example.com/a.png'),
    'https://www.baekdohwa.com/image/baekdohwa-hero-garden-pc.webp'
  )
  assert.equal(
    buildCanonicalAssetUrlPure(''),
    'https://www.baekdohwa.com/image/baekdohwa-hero-garden-pc.webp'
  )
})

// 10. 카카오톡 피드형 공유 페이로드 생성 (비록 + 향후 상품 상세페이지 재사용)
runTest('10. 카카오톡 공유 카드 데이터가 제목·설명·절대 이미지·공식 URL·콘텐츠 보기 버튼을 정확히 구성한다', () => {
  const birokPayload = buildKakaoFeedSharePayloadPure({
    path: '/birok/why-love-keeps-missing?ref=BDH001&utm_source=lumora&email=user@test.com',
    title: '왜 늘 비슷한 연애가 반복될까요?',
    description: '반복되는 관계 패턴의 원인을 선천코드로 짚어봅니다.',
    imageUrl: '/image/compatibility/compatibility-conflict-pattern-banner.webp',
  })

  assert.equal(birokPayload.objectType, 'feed')
  assert.equal(birokPayload.content.title, '왜 늘 비슷한 연애가 반복될까요?')
  assert.equal(birokPayload.content.description, '반복되는 관계 패턴의 원인을 선천코드로 짚어봅니다.')
  assert.equal(
    birokPayload.content.imageUrl,
    'https://www.baekdohwa.com/image/compatibility/compatibility-conflict-pattern-banner.webp'
  )
  assert.equal(birokPayload.content.link.mobileWebUrl, 'https://www.baekdohwa.com/birok/why-love-keeps-missing')
  assert.equal(birokPayload.content.link.webUrl, 'https://www.baekdohwa.com/birok/why-love-keeps-missing')
  assert.equal(birokPayload.buttons.length, 1)
  assert.equal(birokPayload.buttons[0].title, '콘텐츠 보기')
  assert.equal(birokPayload.buttons[0].link.webUrl, 'https://www.baekdohwa.com/birok/why-love-keeps-missing')

  // 향후 상품 상세페이지 재사용 검증
  const productPayload = buildKakaoFeedSharePayloadPure({
    path: '/reports/abundance-report?ref=BDH001',
    title: '선천코드 풍요 리포트',
    description: '나의 재물 성향과 반복되는 선택 패턴 분석',
    imageUrl: '/image/baekdohwa-wealth-destiny.webp',
    buttonLabel: '상품 보기',
  })
  assert.equal(productPayload.content.link.webUrl, 'https://www.baekdohwa.com/reports/abundance-report')
  assert.equal(productPayload.buttons[0].title, '상품 보기')
})

// 11. 퍼널 공유 이벤트 방식(kakao / copy / native) 구분 및 중복 방지 키 확인
runTest('11. 콘텐츠 공유 퍼널 이벤트에서 카카오톡·링크 복사·기본 공유가 구분되고 동일 방식 반복 클릭은 중복 방지된다', () => {
  const kakaoKey1 = buildFunnelDedupKeyPure({
    eventType: 'content_share',
    visitorHash: 'hash_visitor_test_1',
    contentSlug: 'why-love-keeps-missing',
    shareMethod: 'kakao',
    nowMs: 1_700_000_000_000,
  })
  const kakaoKey2 = buildFunnelDedupKeyPure({
    eventType: 'content_share',
    visitorHash: 'hash_visitor_test_1',
    contentSlug: 'why-love-keeps-missing',
    shareMethod: 'kakao',
    nowMs: 1_700_000_010_000,
  })
  const copyKey = buildFunnelDedupKeyPure({
    eventType: 'content_share',
    visitorHash: 'hash_visitor_test_1',
    contentSlug: 'why-love-keeps-missing',
    shareMethod: 'copy',
    nowMs: 1_700_000_000_000,
  })
  const nativeKey = buildFunnelDedupKeyPure({
    eventType: 'content_share',
    visitorHash: 'hash_visitor_test_1',
    contentSlug: 'why-love-keeps-missing',
    shareMethod: 'native',
    nowMs: 1_700_000_000_000,
  })

  assert.equal(kakaoKey1, kakaoKey2) // 1분 내 동일 방식 반복 클릭 중복 방지
  assert.notEqual(kakaoKey1, copyKey)
  assert.notEqual(kakaoKey1, nativeKey)
  assert.notEqual(copyKey, nativeKey)
})

// 12. 카카오 SDK 초기화 중복 방지 및 키 미설정·오류 폴백 동작 검증
async function runAsyncKakaoTests() {
  const samplePayload = buildKakaoFeedSharePayloadPure({
    path: '/birok/aura-and-attraction',
    title: '매력의 결',
    description: '분위기를 결정짓는 선천코드',
    imageUrl: '/image/product-love-report.png',
  })

  // 12-a: 앱 키 미설정 시 안전 폴백
  const missingKeyRes = await shareViaKakaoFeed(samplePayload, '')
  assert.equal(missingKeyRes.ok, false)
  if (!missingKeyRes.ok) {
    assert.equal(missingKeyRes.reason, 'missing_key')
  }

  // 12-b: window.Kakao 중복 초기화 방지 및 정상 sendDefault 호출
  let initCalls = 0
  let initialized = false
  let sentPayload: unknown = null
  const mockWindow = {
    Kakao: {
      init: () => {
        initCalls += 1
        initialized = true
      },
      isInitialized: () => initialized,
      Share: {
        sendDefault: (p: unknown) => {
          sentPayload = p
        },
      },
    },
  }
  const prevWindow = (globalThis as Record<string, unknown>).window
  ;(globalThis as Record<string, unknown>).window = mockWindow
  try {
    const first = await shareViaKakaoFeed(samplePayload, 'mock-js-key')
    const second = await shareViaKakaoFeed(samplePayload, 'mock-js-key')
    assert.equal(first.ok, true)
    assert.equal(second.ok, true)
    assert.equal(initCalls, 1) // 2회 호출해도 init은 1회만 실행
    assert.deepEqual(sentPayload, samplePayload)

    // 12-c: sendDefault 내부 예외 발생 시 안전 폴백
    mockWindow.Kakao.Share.sendDefault = () => {
      throw new Error('popup blocked')
    }
    const errRes = await shareViaKakaoFeed(samplePayload, 'mock-js-key')
    assert.equal(errRes.ok, false)
    if (!errRes.ok) {
      assert.equal(errRes.reason, 'share_error')
    }
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window
    } else {
      ;(globalThis as Record<string, unknown>).window = prevWindow
    }
  }

  console.log('PASS: 12. 카카오 SDK 중복 초기화 방지·정상 공유 호출·미설정/오류 폴백 동작을 검증했다')
  console.log('ALL STEP 16-A-2 BIROK FUNNEL + KAKAO SHARE TESTS PASSED (12/12)')
}

runAsyncKakaoTests().catch((err) => {
  console.error('FAIL: 12. 카카오 SDK 비동기 테스트 실패')
  console.error(err)
  process.exit(1)
})
