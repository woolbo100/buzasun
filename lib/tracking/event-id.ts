/**
 * STEP 01-B 이벤트 ID 생성 및 브라우저 새로고침 중복 방지
 * - 결제 완료(Purchase)는 브라우저와 서버가 동일한 order_${orderId}를 사용해 Meta 48시간 중복 제거를 보장한다.
 */

const SENT_PURCHASE_KEY_PREFIX = 'bdh_ext_purchase_sent:'

export function buildPurchaseEventId(orderId: string): string {
  return `order_${String(orderId).trim()}`
}

export function buildRefundEventId(orderId: string): string {
  return `refund_${String(orderId).trim()}`
}

export function buildGenericEventId(prefix: string, seed: string): string {
  const cleanSeed = String(seed || 'evt').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)
  return `${prefix}_${cleanSeed}_${Date.now().toString(36)}`
}

export function markBrowserPurchaseSentOnce(orderId: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    const key = `${SENT_PURCHASE_KEY_PREFIX}${orderId}`
    if (window.sessionStorage.getItem(key) === '1') {
      return false // 이미 전송됨 (새로고침 중복 차단)
    }
    window.sessionStorage.setItem(key, '1')
    return true
  } catch {
    return true
  }
}
