import assert from 'node:assert/strict'
import { DEFAULT_SHIPPING_POLICY } from '../lib/pricing'
import {
  resolveProductDetailHref,
  resolveProductImageUrl,
  translateProductTypeLabel,
} from '../lib/product-catalog'
import {
  buildPublicRecommendedProducts,
  validateAdminRecommendationsInput,
  type ProductRecommendationRow,
  type RecommendationProductSnapshot,
} from '../lib/server/product-recommendations-service'

const SRC_ID = '11111111-1111-4111-8111-111111111111'
const TARGET_A = '22222222-2222-4222-8222-222222222222'
const TARGET_B = '33333333-3333-4333-8333-333333333333'
const TARGET_C = '44444444-4444-4444-8444-444444444444'
const TARGET_D = '55555555-5555-4555-8555-555555555555'
const TARGET_E = '66666666-6666-4666-8666-666666666666'

const NOW_MS = Date.parse('2026-12-12T03:00:00.000Z')

function runTests() {
  let passed = 0
  const test = (name: string, fn: () => void) => {
    fn()
    passed += 1
    console.log(`PASS: ${name}`)
  }

  // 1. 복수 상품 선택, 노출 순서 정렬, 비활성 토글 저장 검증
  test('validates multiple recommended products, normalizes sort_order, and supports enabled toggle', () => {
    const validated = validateAdminRecommendationsInput(SRC_ID, {
      recommendations_enabled: true,
      items: [
        { recommended_product_id: TARGET_B, sort_order: 30 },
        { recommended_product_id: TARGET_A, sort_order: 10 },
      ],
    })
    assert.equal(validated.recommendations_enabled, true)
    assert.deepEqual(validated.items, [
      { recommended_product_id: TARGET_A, sort_order: 10 },
      { recommended_product_id: TARGET_B, sort_order: 20 },
    ])

    const disabledEmpty = validateAdminRecommendationsInput(SRC_ID, {
      recommendations_enabled: false,
      items: [],
    })
    assert.equal(disabledEmpty.recommendations_enabled, false)
    assert.deepEqual(disabledEmpty.items, [])
  })

  // 2. 자기 자신 추천 및 동일 상품 중복 선택 차단
  test('blocks self-recommendation and duplicate recommended products', () => {
    assert.throws(
      () =>
        validateAdminRecommendationsInput(SRC_ID, {
          recommendations_enabled: true,
          items: [{ recommended_product_id: SRC_ID, sort_order: 10 }],
        }),
      /자기 자신/
    )

    assert.throws(
      () =>
        validateAdminRecommendationsInput(SRC_ID, {
          recommendations_enabled: true,
          items: [
            { recommended_product_id: TARGET_A, sort_order: 10 },
            { recommended_product_id: TARGET_A, sort_order: 20 },
          ],
        }),
      /중복/
    )
  })

  // 3. 실시간 가격·할인가·이미지 반영 및 비활성·품절·판매불가 상품 자동 제외
  test('filters out inactive, out-of-stock, and unconfigured products while reflecting live sale pricing', () => {
    const products = new Map<string, RecommendationProductSnapshot>([
      [
        TARGET_A,
        {
          id: TARGET_A,
          slug: 'abundance-report',
          product_id: 'abundance-report',
          name: '선천코드 풍요 리포트',
          short_description: '부의 그릇을 읽는 1:1 리포트',
          type: 'digital_report',
          category: 'PREMIUM REPORT',
          price: 99000,
          sale_price: 79000,
          is_sale_active: true,
          sale_start_at: '2026-12-01T00:00:00.000Z',
          sale_end_at: '2026-12-31T00:00:00.000Z',
          is_active: true,
          in_stock: true,
          main_image: null,
        },
      ],
      [
        TARGET_B,
        {
          id: TARGET_B,
          slug: 'love-secret-ebook',
          product_id: 'love-secret-ebook',
          name: '연애비급',
          type: 'digital_ebook',
          price: 49000,
          is_active: true,
          in_stock: true,
          main_image: 'https://example.supabase.co/storage/v1/object/public/product-images/love.png',
        },
      ],
      [
        TARGET_C,
        {
          id: TARGET_C,
          slug: 'golden-forever-lady',
          product_id: 'golden-forever-lady',
          name: '비활성 상품',
          type: 'physical',
          price: 55000,
          is_active: false,
          in_stock: true,
        },
      ],
      [
        TARGET_D,
        {
          id: TARGET_D,
          slug: 'wangbitna-cream',
          product_id: 'wangbitna-cream',
          name: '품절 실물 상품',
          type: 'physical',
          price: 68000,
          is_active: true,
          in_stock: false,
        },
      ],
      [
        TARGET_E,
        {
          id: TARGET_E,
          slug: 'dubom',
          product_id: 'dubom',
          name: '두봄',
          type: 'physical',
          price: 72000,
          is_active: true,
          in_stock: true,
        },
      ],
    ])

    const rows: ProductRecommendationRow[] = [
      { id: 'r1', source_product_id: SRC_ID, recommended_product_id: TARGET_B, sort_order: 20 },
      { id: 'r2', source_product_id: SRC_ID, recommended_product_id: TARGET_A, sort_order: 10 },
      { id: 'r3', source_product_id: SRC_ID, recommended_product_id: TARGET_C, sort_order: 30 },
      { id: 'r4', source_product_id: SRC_ID, recommended_product_id: TARGET_D, sort_order: 40 },
      { id: 'r5', source_product_id: SRC_ID, recommended_product_id: TARGET_E, sort_order: 50 },
    ]

    // 실물 판매 OFF 상태 -> TARGET_A(리포트), TARGET_B(활성 전자책)만 순서대로 노출
    const listPhysicalOff = buildPublicRecommendedProducts(SRC_ID, true, rows, products, {
      shippingPolicy: { ...DEFAULT_SHIPPING_POLICY, physicalSalesEnabled: false },
      activeEbookProductIds: new Set([TARGET_B]),
      readyBundleProductIds: new Set(),
      nowMs: NOW_MS,
    })

    assert.deepEqual(
      listPhysicalOff.map((i) => i.id),
      [TARGET_A, TARGET_B]
    )
    assert.equal(listPhysicalOff[0].effectivePrice, 79000)
    assert.equal(listPhysicalOff[0].isSaleApplied, true)
    assert.equal(listPhysicalOff[0].href, '/reports/abundance-report')
    assert.equal(listPhysicalOff[1].href, '/reports/love-secret')
    assert.equal(listPhysicalOff[1].image, 'https://example.supabase.co/storage/v1/object/public/product-images/love.png')

    // 실물 판매 ON 상태 -> 재고 있는 두봄(TARGET_E)은 포함되고 품절(TARGET_D)/비활성(TARGET_C)은 계속 제외
    const listPhysicalOn = buildPublicRecommendedProducts(SRC_ID, true, rows, products, {
      shippingPolicy: { ...DEFAULT_SHIPPING_POLICY, physicalSalesEnabled: true },
      activeEbookProductIds: new Set([TARGET_B]),
      readyBundleProductIds: new Set(),
      nowMs: NOW_MS,
    })
    assert.deepEqual(
      listPhysicalOn.map((i) => i.id),
      [TARGET_A, TARGET_B, TARGET_E]
    )
    assert.equal(listPhysicalOn[2].href, '/shop/dubom')

    // recommendations_enabled === false -> 빈 배열
    const disabledList = buildPublicRecommendedProducts(SRC_ID, false, rows, products, {
      shippingPolicy: { ...DEFAULT_SHIPPING_POLICY, physicalSalesEnabled: true },
      activeEbookProductIds: new Set([TARGET_B]),
      readyBundleProductIds: new Set(),
      nowMs: NOW_MS,
    })
    assert.equal(disabledList.length, 0)
  })

  // 4. 상품 경로·유형·기본 이미지 매핑 검증
  test('resolves product detail hrefs, type labels, and fallback images accurately', () => {
    assert.equal(resolveProductDetailHref({ slug: 'baekdohwa-report', type: 'digital_report' }), '/reports/baekdohwa-report')
    assert.equal(resolveProductDetailHref({ slug: 'reunion-secret-method', type: 'digital_ebook' }), '/reports/reunion-secret')
    assert.equal(resolveProductDetailHref({ slug: 'love-reunion-bundle', type: 'digital_bundle' }), '/reports/love-reunion-bundle')
    assert.equal(resolveProductDetailHref({ slug: 'miss-highlander', type: 'physical' }), '/shop/miss-highlander')

    assert.equal(translateProductTypeLabel('digital_report'), '프리미엄 리포트')
    assert.equal(translateProductTypeLabel('digital_ebook'), '전자책')
    assert.equal(translateProductTypeLabel('digital_bundle'), '전자책 묶음')
    assert.equal(translateProductTypeLabel('physical'), '실물 상품')

    assert.equal(resolveProductImageUrl({ slug: 'dubom', main_image: null }), '/image/dubom/m7.webp')
  })

  console.log(`\nALL ${passed} STEP 11 PRODUCT RECOMMENDATION TESTS PASSED`)
}

runTests()
