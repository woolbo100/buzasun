'use client'

import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'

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
  image?: string;
  type: string;
  category?: string;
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

// 장바구니에 새 상품을 추가합니다
export function addToCart(item: Omit<CartItem, 'quantity'>, quantity: number = 1) {
  const cart = getCartItems()
  const lineKey = item.cartLineKey || buildCartLineKey(item)
  const existingIndex = cart.findIndex((i) => (i.cartLineKey || buildCartLineKey(i)) === lineKey)

  if (existingIndex > -1) {
    cart[existingIndex].quantity += quantity
  } else {
    cart.push({ ...item, cartLineKey: lineKey, quantity })
  }
  saveCartItems(cart)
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

  const totalCount = cartItems.reduce((sum, item) => sum + item.quantity, 0)
  const totalPrice = cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0)

  return {
    cartItems,
    totalCount,
    totalPrice,
    addToCart,
    removeFromCart,
    updateCartQuantity,
    clearCart,
  }
}
