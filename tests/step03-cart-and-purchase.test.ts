import assert from 'node:assert/strict'
import {
  buildCartLineKey,
  isCartItemSelected,
  getSelectedCartItemsPure,
  toggleCartItemSelectionPure,
  setAllCartSelectionPure,
  reconcilePurchasedCartItemsPure,
  type CartItem,
} from '@/hooks/useCart'
import {
  filterVisibleAddonsPure,
  calculatePurchaseSelectionTotalPure,
  type PurchaseConfigAddon,
} from '@/hooks/useProductPurchaseConfig'

function makeItem(overrides: Partial<CartItem> & { slug: string; name: string; price: number }): CartItem {
  const base: CartItem = {
    id: overrides.id || overrides.slug,
    slug: overrides.slug,
    name: overrides.name,
    price: overrides.price,
    quantity: overrides.quantity ?? 1,
    image: '/image/main.png',
    type: overrides.type || 'physical',
    option: overrides.option,
    optionId: overrides.optionId,
    optionPriceDelta: overrides.optionPriceDelta,
    isAddon: overrides.isAddon ?? false,
    parentProductId: overrides.parentProductId,
    parentCartLineKey: overrides.parentCartLineKey,
    addonId: overrides.addonId,
    originalPrice: overrides.originalPrice,
    selected: overrides.selected,
  }
  return {
    ...base,
    cartLineKey: overrides.cartLineKey || buildCartLineKey(base),
  }
}

function makeAddonConfig(overrides: Partial<PurchaseConfigAddon> & { addonId: string; slug: string; type: string; addonPrice: number }): PurchaseConfigAddon {
  return {
    addonId: overrides.addonId,
    productId: overrides.productId || overrides.slug,
    slug: overrides.slug,
    name: overrides.name || overrides.slug,
    type: overrides.type,
    mainImage: null,
    normalPrice: overrides.normalPrice ?? overrides.addonPrice + 5000,
    basePrice: overrides.basePrice ?? overrides.addonPrice + 5000,
    addonPrice: overrides.addonPrice,
    savingsAmount: 5000,
    savingsPercent: 20,
    maxQuantity: overrides.maxQuantity ?? 3,
    notice: null,
    sortOrder: overrides.sortOrder ?? 0,
    hasRequiredOption: overrides.hasRequiredOption ?? false,
    options: overrides.options ?? [],
  }
}

function runTests() {
  let passed = 0
  const test = (name: string, fn: () => void) => {
    fn()
    passed++
    console.log(`  ✓ ${name}`)
  }

  console.log('=== STEP 03 Cart Selective Checkout & Purchase Config Unit Tests ===')

  test('1. 기존 장바구니 항목(selected 미정의)은 기본 true로 하위 호환된다', () => {
    const legacy = makeItem({ slug: 'dubom', name: '두봄', price: 89000, selected: undefined })
    assert.equal(isCartItemSelected(legacy), true)
    assert.equal(getSelectedCartItemsPure([legacy]).length, 1)
  })

  test('2. 전체 선택 / 전체 선택 해제 동작', () => {
    const a = makeItem({ slug: 'dubom', name: '두봄', price: 89000 })
    const b = makeItem({ slug: 'love-secret-ebook', name: '연애비급', price: 19000, type: 'digital_ebook' })
    const none = setAllCartSelectionPure([a, b], false)
    assert.equal(getSelectedCartItemsPure(none).length, 0)
    const all = setAllCartSelectionPure(none, true)
    assert.equal(getSelectedCartItemsPure(all).length, 2)
  })

  test('3. 기본 상품 선택 해제 시 연결된 추가 구매 상품도 자동 해제되고, 재선택 시 임의 재선택되지 않는다', () => {
    const base = makeItem({ slug: 'baekdohwa-report', name: '연애 리포트', price: 39000, type: 'digital_report' })
    const addon = makeItem({
      slug: 'love-secret-ebook',
      name: '연애비급',
      price: 12000,
      type: 'digital_ebook',
      isAddon: true,
      parentProductId: base.id,
      parentCartLineKey: base.cartLineKey,
      addonId: 'addon-1',
    })
    const res1 = toggleCartItemSelectionPure([base, addon], base.cartLineKey!, false)
    assert.equal(res1.blockedReason, null)
    assert.equal(res1.autoDeselectedAddonCount, 1)
    assert.equal(isCartItemSelected(res1.nextItems[0]), false)
    assert.equal(isCartItemSelected(res1.nextItems[1]), false)

    // 기본 상품 재선택 시 추가 구매 상품은 자동으로 다시 선택되지 않음
    const res2 = toggleCartItemSelectionPure(res1.nextItems, base.cartLineKey!, true)
    assert.equal(isCartItemSelected(res2.nextItems[0]), true)
    assert.equal(isCartItemSelected(res2.nextItems[1]), false)
  })

  test('4. 기본 상품 없이 할인된 추가 구매 상품만 단독 선택하면 차단된다', () => {
    const base = makeItem({ slug: 'baekdohwa-report', name: '연애 리포트', price: 39000, type: 'digital_report', selected: false })
    const addon = makeItem({
      slug: 'love-secret-ebook',
      name: '연애비급',
      price: 12000,
      type: 'digital_ebook',
      isAddon: true,
      parentProductId: base.id,
      parentCartLineKey: base.cartLineKey,
      addonId: 'addon-1',
      selected: false,
    })
    const res = toggleCartItemSelectionPure([base, addon], addon.cartLineKey!, true)
    assert.ok(res.blockedReason && res.blockedReason.includes('기본 상품'))
    assert.equal(isCartItemSelected(res.nextItems[1]), false)
  })

  test('5. 동일 기본 상품이 서로 다른 옵션 구성으로 존재할 때 parentCartLineKey 기준으로 정확히 분리 해제된다', () => {
    const baseA = makeItem({ slug: 'dubom', name: '두봄', price: 89000, option: '1박스', optionId: 'opt-1' })
    const addonA = makeItem({
      slug: 'premium-bookmark',
      name: '책갈피',
      price: 9000,
      isAddon: true,
      parentProductId: baseA.id,
      parentCartLineKey: baseA.cartLineKey,
      addonId: 'addon-bm',
    })
    const baseB = makeItem({ slug: 'dubom', name: '두봄', price: 169000, option: '2박스', optionId: 'opt-2' })
    const addonB = makeItem({
      slug: 'premium-bookmark',
      name: '책갈피',
      price: 9000,
      isAddon: true,
      parentProductId: baseB.id,
      parentCartLineKey: baseB.cartLineKey,
      addonId: 'addon-bm',
    })

    const res = toggleCartItemSelectionPure([baseA, addonA, baseB, addonB], baseA.cartLineKey!, false)
    assert.equal(res.autoDeselectedAddonCount, 1)
    assert.equal(isCartItemSelected(res.nextItems[0]), false)
    assert.equal(isCartItemSelected(res.nextItems[1]), false)
    // baseB와 addonB는 영향 없음
    assert.equal(isCartItemSelected(res.nextItems[2]), true)
    assert.equal(isCartItemSelected(res.nextItems[3]), true)
  })

  test('6. 결제 완료 후 정밀 장바구니 정리: 구매 수량만 차감, 미선택·신규 추가 항목 보존, 고아 추가상품 정리', () => {
    const boughtBase = makeItem({ slug: 'dubom', name: '두봄', price: 89000, quantity: 3 }) // 결제 당시 2개 구매, 진행 중 1개 추가됨
    const boughtFull = makeItem({ slug: 'baekdohwa-report', name: '연애 리포트', price: 39000, type: 'digital_report', quantity: 1 })
    const orphanAddon = makeItem({
      slug: 'love-secret-ebook',
      name: '연애비급',
      price: 12000,
      type: 'digital_ebook',
      isAddon: true,
      parentProductId: boughtFull.id,
      parentCartLineKey: boughtFull.cartLineKey,
      selected: false, // 기본 상품이 결제되어 제거되면 고아가 되므로 정리 대상
    })
    const unselectedKeep = makeItem({ slug: 'pink-lady', name: '핑크레이디', price: 89000, quantity: 1, selected: false })

    const remaining = reconcilePurchasedCartItemsPure(
      [boughtBase, boughtFull, orphanAddon, unselectedKeep],
      [
        { cartLineKey: boughtBase.cartLineKey!, quantity: 2 },
        { cartLineKey: boughtFull.cartLineKey!, quantity: 1 },
      ]
    )

    assert.equal(remaining.length, 2)
    assert.equal(remaining[0].slug, 'dubom')
    assert.equal(remaining[0].quantity, 1) // 3 - 2 = 1 보존
    assert.equal(remaining[1].slug, 'pink-lady')
    assert.equal(remaining[1].selected, false)
  })

  test('7. 복수 리포트 판매 OFF 시 리포트 상세페이지에서는 리포트 추가구매가 숨겨지고 전자책·실물은 노출된다', () => {
    const addons: PurchaseConfigAddon[] = [
      makeAddonConfig({ addonId: 'a1', slug: 'abundance-report', type: 'digital_report', addonPrice: 29000 }),
      makeAddonConfig({ addonId: 'a2', slug: 'love-secret-ebook', type: 'digital_ebook', addonPrice: 12000 }),
      makeAddonConfig({ addonId: 'a3', slug: 'premium-bookmark', type: 'physical', addonPrice: 9000 }),
    ]

    const whenOff = filterVisibleAddonsPure('digital_report', addons, false)
    assert.deepEqual(whenOff.map((a) => a.slug), ['love-secret-ebook', 'premium-bookmark'])

    const whenOn = filterVisibleAddonsPure('digital_report', addons, true)
    assert.deepEqual(whenOn.map((a) => a.slug), ['abundance-report', 'love-secret-ebook', 'premium-bookmark'])
  })

  test('8. 선택 총액 계산: 기본가 + 기본 옵션 추가금 + 복수 추가 구매 상품(전용가 + 추가상품 옵션금)', () => {
    const addons: PurchaseConfigAddon[] = [
      makeAddonConfig({
        addonId: 'a1',
        slug: 'love-secret-ebook',
        type: 'digital_ebook',
        addonPrice: 12000,
      }),
      makeAddonConfig({
        addonId: 'a2',
        slug: 'bracelet',
        type: 'physical',
        addonPrice: 25000,
        options: [
          { id: 'ao1', groupName: '사이즈', optionName: 'L', additionalPrice: 3000, isRequired: true, inStock: true, sortOrder: 0 },
        ],
      }),
    ]

    const total = calculatePurchaseSelectionTotalPure({
      baseEffectivePrice: 89000,
      baseOptionDelta: 10000,
      baseQuantity: 2,
      visibleAddons: addons,
      selectedAddons: {
        a1: { addonId: 'a1', quantity: 1, optionId: null },
        a2: { addonId: 'a2', quantity: 2, optionId: 'ao1' },
      },
    })
    // (89000 + 10000) * 2 + 12000 * 1 + (25000 + 3000) * 2 = 198000 + 12000 + 56000 = 266000
    assert.equal(total, 266000)
  })

  console.log(`\nPASS: ${passed}/${passed} STEP 03 unit tests passed!`)
}

runTests()
