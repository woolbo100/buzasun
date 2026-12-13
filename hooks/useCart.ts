'use client'

import { useState, useEffect, useMemo } from 'react'
import { supabase } from '@/lib/supabase'
import { trackMarketingFunnelEventClient } from '@/lib/client/marketing-funnel-client'

export interface CartItem {
  id: string;
  slug: string;
  name: string;
  price: number;
  quantity: number;
  option?: string;
  optionId?: string;
  optionPriceDelta?: number;
  isAddon?: boolean;
  parentProductId?: string;
  parentCartLineKey?: string;
  addonId?: string;
  originalPrice?: number;
  cartLineKey?: string;
  selected?: boolean;
  image?: string;
  type: string;
  category?: string;
}

export function isCartItemSelected(item: Pick<CartItem, 'selected'>): boolean {
  return item.selected !== false
}

export function getSelectedCartItemsPure(cart: CartItem[]): CartItem[] {
  return cart.filter(isCartItemSelected)
}

export function toggleCartItemSelectionPure(
  cart: CartItem[],
  cartLineKey: string,
  nextSelected: boolean
): {
  nextItems: CartItem[]
  autoDeselectedAddonCount: number
  blockedReason: string | null
} {
  const targetIdx = cart.findIndex((i) => (i.cartLineKey || buildCartLineKey(i)) === cartLineKey)
  if (targetIdx < 0) {
    return { nextItems: cart, autoDeselectedAddonCount: 0, blockedReason: null }
  }

  const targetItem = cart[targetIdx]
  const targetKey = targetItem.cartLineKey || buildCartLineKey(targetItem)

  // 추가 구매 상품 단독 선택 시도 차단: 연결된 기본 상품이 선택된 상태여야만 선택 가능
  if (targetItem.isAddon && nextSelected) {
    const hasSelectedParent = cart.some((other) => {
      if (other.isAddon || !isCartItemSelected(other)) return false
      const otherKey = other.cartLineKey || buildCartLineKey(other)
      if (targetItem.parentCartLineKey) {
        return otherKey === targetItem.parentCartLineKey
      }
      return (
        other.id === targetItem.parentProductId ||
        other.slug === targetItem.parentProductId
      )
    })
    if (!hasSelectedParent) {
      return {
        nextItems: cart,
        autoDeselectedAddonCount: 0,
        blockedReason: '기본 상품을 먼저 선택해야 연결된 추가 구매 상품을 선택할 수 있습니다.',
      }
    }
  }

  // 기본 상품 해제 시 해당 구성에 연결된 추가 구매 상품도 함께 선택 해제
  // (기본 상품 재선택 시에는 고객이 해제한 추가 구매 상품을 임의로 다시 선택하지 않음)
  let autoDeselectedAddonCount = 0
  const hasOtherSelectedSameBase =
    !targetItem.isAddon && !nextSelected
      ? cart.some(
          (other, idx) =>
            idx !== targetIdx &&
            !other.isAddon &&
            isCartItemSelected(other) &&
            (other.id === targetItem.id || other.slug === targetItem.slug)
        )
      : false

  const nextItems = cart.map((item, idx) => {
    if (idx === targetIdx) {
      return { ...item, selected: nextSelected }
    }
    if (!targetItem.isAddon && !nextSelected && item.isAddon && isCartItemSelected(item)) {
      if (item.parentCartLineKey) {
        if (item.parentCartLineKey === targetKey) {
          autoDeselectedAddonCount++
          return { ...item, selected: false }
        }
        return item
      }
      const matchesParent =
        item.parentProductId === targetItem.id || item.parentProductId === targetItem.slug
      if (matchesParent && !hasOtherSelectedSameBase) {
        autoDeselectedAddonCount++
        return { ...item, selected: false }
      }
    }
    return item
  })

  return { nextItems, autoDeselectedAddonCount, blockedReason: null }
}

export function setAllCartSelectionPure(cart: CartItem[], selected: boolean): CartItem[] {
  return cart.map((item) => ({ ...item, selected }))
}

export interface PurchasedCartLineSnapshot {
  cartLineKey: string
  quantity: number
}

/**
 * 결제 완료 후 실제 구매한 항목/수량만 장바구니에서 정밀 차감·제거한다.
 * - 선택하지 않은 상품 보존
 * - 결제 진행 중 새로 담은 상품 및 추가된 수량 보존
 * - 기본 상품이 완전 제거되어 고아가 된 추가 구매 상품도 안전 정리
 */
export function reconcilePurchasedCartItemsPure(
  cart: CartItem[],
  purchased: PurchasedCartLineSnapshot[]
): CartItem[] {
  if (!purchased.length) return cart
  const purchasedMap = new Map<string, number>()
  for (const p of purchased) {
    if (!p.cartLineKey || p.quantity <= 0) continue
    purchasedMap.set(p.cartLineKey, (purchasedMap.get(p.cartLineKey) || 0) + p.quantity)
  }

  const afterSubtract: CartItem[] = []
  for (const item of cart) {
    const key = item.cartLineKey || buildCartLineKey(item)
    const boughtQty = purchasedMap.get(key) || 0
    if (boughtQty <= 0) {
      afterSubtract.push(item)
      continue
    }
    const remainingQty = item.quantity - boughtQty
    if (remainingQty > 0) {
      afterSubtract.push({ ...item, quantity: remainingQty })
    }
  }

  // 남은 항목 중 부모 기본 상품이 완전히 구매·제거되어 고아가 된 추가 구매 항목 정리
  return afterSubtract.filter((item) => {
    if (!item.isAddon) return true
    return afterSubtract.some((base) => {
      if (base.isAddon) return false
      const baseKey = base.cartLineKey || buildCartLineKey(base)
      if (item.parentCartLineKey) return baseKey === item.parentCartLineKey
      return base.id === item.parentProductId || base.slug === item.parentProductId
    })
  })
}

export function buildCartLineKey(item: Pick<CartItem, 'slug' | 'option' | 'optionId' | 'isAddon' | 'parentProductId' | 'parentCartLineKey'>): string {
  const optPart = item.optionId || item.option || ''
  const addonPart = item.isAddon
    ? `addon:${item.parentCartLineKey || item.parentProductId || ''}`
    : 'base'
  return `${item.slug}::${optPart}::${addonPart}`
}

export function removeCartItemWithLinkedAddons(
  cart: CartItem[],
  target: { slug: string; option?: string; cartLineKey?: string }
): { nextItems: CartItem[]; removedLinkedAddonCount: number } {
  const targetIdx = cart.findIndex((i) =>
    target.cartLineKey
      ? (i.cartLineKey || buildCartLineKey(i)) === target.cartLineKey
      : i.slug === target.slug && i.option === target.option
  )
  if (targetIdx < 0) {
    return { nextItems: cart, removedLinkedAddonCount: 0 }
  }

  const targetItem = cart[targetIdx]
  const targetKey = targetItem.cartLineKey || buildCartLineKey(targetItem)
  const remainingAfterTarget = cart.filter((_, idx) => idx !== targetIdx)

  if (targetItem.isAddon) {
    return { nextItems: remainingAfterTarget, removedLinkedAddonCount: 0 }
  }

  // 다른 장바구니 항목으로 같은 기본 상품이 남아 있는지 확인
  const hasOtherSameBaseProduct = remainingAfterTarget.some(
    (i) => !i.isAddon && (i.id === targetItem.id || i.slug === targetItem.slug)
  )

  let removedLinkedAddonCount = 0
  const nextItems = remainingAfterTarget.filter((i) => {
    if (!i.isAddon) return true
    if (i.parentCartLineKey) {
      if (i.parentCartLineKey === targetKey) {
        removedLinkedAddonCount++
        return false
      }
      return true
    }
    const matchesParent =
      i.parentProductId === targetItem.id || i.parentProductId === targetItem.slug
    if (matchesParent && !hasOtherSameBaseProduct) {
      removedLinkedAddonCount++
      return false
    }
    return true
  })

  return { nextItems, removedLinkedAddonCount }
}

const LEGACY_CART_KEY = 'bdh_cart'
const GUEST_CART_KEY = 'bdh_cart_guest'
const USER_CART_PREFIX = 'bdh_cart_user_'
const DIRECT_CHECKOUT_KEY = 'bdh_direct_checkout_items'
const PENDING_CART_CHECKOUT_PREFIX = 'bdh_pending_cart_checkout_'
const CLEANED_ORDER_PREFIX = 'bdh_cleaned_cart_order_'

function readInitialSupabaseUserId(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const authKey = Object.keys(localStorage).find(
      (k) => k.startsWith('sb-') && k.endsWith('-auth-token')
    )
    if (!authKey) return null
    const raw = localStorage.getItem(authKey)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return typeof parsed?.user?.id === 'string' ? parsed.user.id : null
  } catch {
    return null
  }
}

let currentCartUserId: string | null = readInitialSupabaseUserId()
let authSyncInitialized = false

function getCartKeyForUser(userId: string | null): string {
  return userId ? `${USER_CART_PREFIX}${userId}` : GUEST_CART_KEY
}

function readCartFromKey(key: string): CartItem[] {
  if (typeof window === 'undefined') return []
  try {
    const data = localStorage.getItem(key)
    const parsed = data ? JSON.parse(data) : []
    return Array.isArray(parsed) ? parsed : []
  } catch (e) {
    console.error('Failed to parse cart data from localStorage', e)
    return []
  }
}

function writeCartToKey(key: string, items: CartItem[]) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(key, JSON.stringify(items))
    window.dispatchEvent(new Event('cart-change'))
  } catch (e) {
    console.error('Failed to save cart data to localStorage', e)
  }
}

function mergeCartItemLists(base: CartItem[], incoming: CartItem[]): CartItem[] {
  const merged = base.map((item) => ({ ...item, cartLineKey: item.cartLineKey || buildCartLineKey(item) }))
  for (const item of incoming) {
    const lineKey = item.cartLineKey || buildCartLineKey(item)
    const existingIndex = merged.findIndex((i) => (i.cartLineKey || buildCartLineKey(i)) === lineKey)
    if (existingIndex > -1) {
      merged[existingIndex].quantity += item.quantity
    } else {
      merged.push({ ...item, cartLineKey: lineKey })
    }
  }
  return merged
}

/**
 * 계정 상태 전환 시 장바구니 소유자를 동기화합니다.
 * - 비회원 -> 회원 로그인: 비회원 장바구니 상품만 해당 회원 장바구니로 병합 후 비회원 장바구니를 비웁니다.
 * - 회원 -> 로그아웃: 이전 회원의 장바구니는 user 키에 보존하고, 활성 키를 빈 비회원 키로 전환합니다.
 * - 레거시 공용 키(bdh_cart)가 남아있으면 혼용 방지를 위해 정리합니다.
 */
function syncCartOwner(nextUserId: string | null) {
  if (typeof window === 'undefined') return
  const prevUserId = currentCartUserId
  currentCartUserId = nextUserId

  // 레거시 공용 장바구니 키는 계정 간 섞임을 막기 위해 비로그인 시에만 비회원 키로 1회 이관 후 삭제
  const legacyItems = readCartFromKey(LEGACY_CART_KEY)
  if (legacyItems.length > 0) {
    if (!nextUserId) {
      const guestItems = readCartFromKey(GUEST_CART_KEY)
      writeCartToKey(GUEST_CART_KEY, mergeCartItemLists(guestItems, legacyItems))
    }
    localStorage.removeItem(LEGACY_CART_KEY)
  } else {
    localStorage.removeItem(LEGACY_CART_KEY)
  }

  // 비회원 상태에서 로그인한 경우에만 비회원 장바구니를 회원 장바구니에 병합
  if (!prevUserId && nextUserId) {
    const guestItems = readCartFromKey(GUEST_CART_KEY)
    if (guestItems.length > 0) {
      const userKey = getCartKeyForUser(nextUserId)
      const userItems = readCartFromKey(userKey)
      writeCartToKey(userKey, mergeCartItemLists(userItems, guestItems))
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify([]))
    }
  }

  window.dispatchEvent(new Event('cart-change'))
}

function ensureCartAuthSync() {
  if (typeof window === 'undefined' || authSyncInitialized) return
  authSyncInitialized = true

  supabase.auth.getSession().then(({ data }) => {
    syncCartOwner(data.session?.user?.id || null)
  })

  supabase.auth.onAuthStateChange((_event, session) => {
    const nextUserId = session?.user?.id || null
    if (nextUserId !== currentCartUserId) {
      syncCartOwner(nextUserId)
    }
  })
}

// 현재 활성 계정의 장바구니 데이터를 읽어옵니다 (SSR/서버 환경 대응)
export function getCartItems(): CartItem[] {
  if (typeof window === 'undefined') return []
  return readCartFromKey(getCartKeyForUser(currentCartUserId))
}

// 현재 활성 계정의 장바구니 데이터를 저장하고 변경 이벤트를 발생시킵니다
export function saveCartItems(items: CartItem[]) {
  if (typeof window === 'undefined') return
  writeCartToKey(getCartKeyForUser(currentCartUserId), items)
}

// 현재 활성 계정의 장바구니에 담긴 선택 상품만 반환합니다
export function getSelectedCartItems(): CartItem[] {
  return getSelectedCartItemsPure(getCartItems())
}

// 개별 상품 선택/해제 (기본 상품 해제 시 연결된 추가 구매 함께 해제, 추가 구매 단독 선택 차단)
export function toggleCartItemSelection(cartLineKey: string, nextSelected: boolean) {
  const cart = getCartItems()
  const result = toggleCartItemSelectionPure(cart, cartLineKey, nextSelected)
  if (!result.blockedReason) {
    saveCartItems(result.nextItems)
  }
  return result
}

// 전체 선택/해제
export function setAllCartSelection(selected: boolean) {
  const cart = getCartItems()
  saveCartItems(setAllCartSelectionPure(cart, selected))
}

// 바로 구매(안 A) 임시 세션 저장소: 기존 장바구니 상품 및 선택 상태를 전혀 건드리지 않음
export function setDirectCheckoutItems(items: CartItem[]) {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.setItem(DIRECT_CHECKOUT_KEY, JSON.stringify(items))
  } catch {
    // ignore storage quota errors
  }
}

export function getDirectCheckoutItems(): CartItem[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = sessionStorage.getItem(DIRECT_CHECKOUT_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function clearDirectCheckoutItems() {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.removeItem(DIRECT_CHECKOUT_KEY)
  } catch {
    // ignore
  }
}

// 결제 시작 시 구매 예정 장바구니 항목 스냅샷 기록 (결제 완료 후 해당 수량만 정밀 제거용)
export function recordPendingCartCheckout(merchantUid: string, items: CartItem[]) {
  if (typeof window === 'undefined' || !merchantUid) return
  try {
    const snap: PurchasedCartLineSnapshot[] = items.map((i) => ({
      cartLineKey: i.cartLineKey || buildCartLineKey(i),
      quantity: Math.max(1, Number(i.quantity || 1)),
    }))
    sessionStorage.setItem(`${PENDING_CART_CHECKOUT_PREFIX}${merchantUid}`, JSON.stringify(snap))
  } catch {
    // ignore
  }
}

// 서버에서 검증된 주문 완료 후 1회만 장바구니에서 실제 구매 항목을 정밀 제거 (새로고침 중복 제거 방지)
export function finalizeCartAfterVerifiedOrder(merchantUid: string, options: { mode: 'cart' | 'direct' }): boolean {
  if (typeof window === 'undefined' || !merchantUid) return false
  const cleanedKey = `${CLEANED_ORDER_PREFIX}${merchantUid}`
  try {
    if (sessionStorage.getItem(cleanedKey) === '1') {
      return false
    }
    if (options.mode === 'direct') {
      clearDirectCheckoutItems()
      sessionStorage.setItem(cleanedKey, '1')
      return true
    }

    const pendingKey = `${PENDING_CART_CHECKOUT_PREFIX}${merchantUid}`
    const raw = sessionStorage.getItem(pendingKey)
    if (!raw) {
      sessionStorage.setItem(cleanedKey, '1')
      return false
    }
    const snap = JSON.parse(raw) as PurchasedCartLineSnapshot[]
    if (Array.isArray(snap) && snap.length > 0) {
      const nextCart = reconcilePurchasedCartItemsPure(getCartItems(), snap)
      saveCartItems(nextCart)
    }
    sessionStorage.removeItem(pendingKey)
    sessionStorage.setItem(cleanedKey, '1')
    return true
  } catch {
    return false
  }
}

// 장바구니에 새 상품을 추가합니다
export function addToCart(item: Omit<CartItem, 'quantity'>, quantity: number = 1) {
  const cart = getCartItems()
  const lineKey = item.cartLineKey || buildCartLineKey(item)
  const existingIndex = cart.findIndex((i) => (i.cartLineKey || buildCartLineKey(i)) === lineKey)

  if (existingIndex > -1) {
    cart[existingIndex].quantity += quantity
    cart[existingIndex].selected = true
  } else {
    cart.push({ ...item, cartLineKey: lineKey, selected: item.selected !== false, quantity })
  }
  saveCartItems(cart)
  trackMarketingFunnelEventClient({
    eventType: 'add_to_cart',
    productId: item.slug || item.id,
    amount: Math.max(0, Math.round(Number(item.price || 0) * quantity)),
  })
}

// 장바구니에서 특정 상품(옵션·추가구매 연결 포함)을 제외시킵니다. 기본 상품 삭제 시 연결된 추가 구매 상품도 함께 제거합니다.
export function removeFromCart(slug: string, option?: string, cartLineKey?: string): number {
  const cart = getCartItems()
  const { nextItems, removedLinkedAddonCount } = removeCartItemWithLinkedAddons(cart, {
    slug,
    option,
    cartLineKey,
  })
  saveCartItems(nextItems)
  return removedLinkedAddonCount
}

// 장바구니에 담긴 상품의 수량을 변경합니다
export function updateCartQuantity(slug: string, option: string | undefined, quantity: number, cartLineKey?: string) {
  if (quantity <= 0) return
  const cart = getCartItems()
  const idx = cart.findIndex((i) =>
    cartLineKey
      ? (i.cartLineKey || buildCartLineKey(i)) === cartLineKey
      : i.slug === slug && i.option === option
  )
  if (idx > -1) {
    cart[idx].quantity = quantity
    saveCartItems(cart)
  }
}

// 현재 활성 계정의 장바구니를 깨끗이 비웁니다
export function clearCart() {
  saveCartItems([])
}

// 컴포넌트들에서 실시간으로 장바구니 상태를 지켜볼 수 있게 해주는 Hook입니다
export function useCart() {
  const [cartItems, setCartItems] = useState<CartItem[]>([])

  useEffect(() => {
    ensureCartAuthSync()
    setCartItems(getCartItems())

    const handleCartChange = () => {
      setCartItems(getCartItems())
    }

    window.addEventListener('cart-change', handleCartChange)
    return () => {
      window.removeEventListener('cart-change', handleCartChange)
    }
  }, [])

  const selectedItems = useMemo(() => getSelectedCartItemsPure(cartItems), [cartItems])
  const totalCount = cartItems.reduce((sum, item) => sum + item.quantity, 0)
  const selectedCount = selectedItems.reduce((sum, item) => sum + item.quantity, 0)
  const totalPrice = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0)
  const selectedTotalPrice = selectedItems.reduce((sum, item) => sum + item.price * item.quantity, 0)
  const allSelected = cartItems.length > 0 && selectedItems.length === cartItems.length

  return {
    cartItems,
    selectedItems,
    totalCount,
    selectedCount,
    totalPrice,
    selectedTotalPrice,
    allSelected,
    addToCart,
    removeFromCart,
    updateCartQuantity,
    toggleCartItemSelection,
    setAllCartSelection,
    clearCart,
  }
}
