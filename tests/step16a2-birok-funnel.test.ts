import assert from 'node:assert/strict'
import { getBicheopPosts } from '../lib/bicheop'
import {
  buildCanonicalShareUrlPure,
  isExternalHrefPure,
  resolveEffectiveContentCtaPure,
  sanitizeSafeHrefPure,
  sanitizeSafeImageSrcPure,
  type ActiveProductCtaRecord,
} from '../lib/marketing-cta'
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

console.log('ALL STEP 16-A-2 BIROK FUNNEL TESTS PASSED (8/8)')
