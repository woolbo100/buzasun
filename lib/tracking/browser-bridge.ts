'use client'

import { getExternalTrackingConfig, shouldLoadDirectGa4Script } from './config'
import {
  buildGenericEventId,
  buildPurchaseEventId,
  markBrowserPurchaseSentOnce,
} from './event-id'
import {
  buildGa4AllowlistedPayload,
  buildMetaAllowlistedPayload,
  hasAdTrackingConsent,
  isSensitivePixelBlockedPath,
} from './privacy'

export type ExternalTrackableEvent =
  | 'product_view'
  | 'add_to_cart'
  | 'begin_checkout'
  | 'purchase_complete'

export interface BrowserBridgeInput {
  eventType: ExternalTrackableEvent
  path?: string
  productId?: string | null
  orderId?: string | null
  amount?: number | null
  quantity?: number
  consentOverride?: boolean | null
}

export interface BrowserBridgeResult {
  dispatched: boolean
  reason?: string
  eventId?: string
  ga4Sent: boolean
  metaSent: boolean
}

const GA4_EVENT_MAP: Record<ExternalTrackableEvent, string> = {
  product_view: 'view_item',
  add_to_cart: 'add_to_cart',
  begin_checkout: 'begin_checkout',
  purchase_complete: 'purchase',
}

const META_EVENT_MAP: Record<ExternalTrackableEvent, string> = {
  product_view: 'ViewContent',
  add_to_cart: 'AddToCart',
  begin_checkout: 'InitiateCheckout',
  purchase_complete: 'Purchase',
}

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown>>
    gtag?: (...args: unknown[]) => void
    fbq?: (...args: unknown[]) => void
  }
}

/**
 * 비차단 브라우저 통합 추적 브리지.
 * - 환경변수 OFF / 테스트 결제 모드 / 동의 거부 / 민감 페이지 시 자동 차단한다.
 * - 외부 전송 중 예외가 발생해도 기존 페이지·결제 동작에 절대 영향을 주지 않는다.
 */
export function trackExternalBrowserEvent(input: BrowserBridgeInput): BrowserBridgeResult {
  try {
    const cfg = getExternalTrackingConfig()
    if (!cfg.enabled) {
      return { dispatched: false, reason: 'tracking_disabled', ga4Sent: false, metaSent: false }
    }
    if (cfg.isTestPaymentMode) {
      return { dispatched: false, reason: 'test_payment_mode', ga4Sent: false, metaSent: false }
    }
    const pathname =
      input.path || (typeof window !== 'undefined' ? window.location.pathname : '/')
    if (isSensitivePixelBlockedPath(pathname)) {
      return { dispatched: false, reason: 'sensitive_path_blocked', ga4Sent: false, metaSent: false }
    }
    if (!hasAdTrackingConsent(input.consentOverride)) {
      return { dispatched: false, reason: 'consent_denied', ga4Sent: false, metaSent: false }
    }

    let eventId: string
    if (input.eventType === 'purchase_complete') {
      if (!input.orderId) {
        return { dispatched: false, reason: 'missing_order_id', ga4Sent: false, metaSent: false }
      }
      if (!markBrowserPurchaseSentOnce(input.orderId)) {
        return { dispatched: false, reason: 'duplicate_refresh_blocked', ga4Sent: false, metaSent: false }
      }
      eventId = buildPurchaseEventId(input.orderId)
    } else {
      eventId = buildGenericEventId(input.eventType, input.productId || 'item')
    }

    const ga4Event = GA4_EVENT_MAP[input.eventType]
    const metaEvent = META_EVENT_MAP[input.eventType]
    const ga4Payload = buildGa4AllowlistedPayload({
      productId: input.productId,
      amount: input.amount,
      orderId: input.orderId,
      quantity: input.quantity,
    })
    const metaPayload = buildMetaAllowlistedPayload({
      productId: input.productId,
      amount: input.amount,
      quantity: input.quantity,
    })

    let ga4Sent = false
    let metaSent = false

    if (typeof window !== 'undefined') {
      // 1) GTM dataLayer push (GTM 활성화 시)
      if (cfg.gtmId) {
        window.dataLayer = window.dataLayer || []
        window.dataLayer.push({
          event: ga4Event,
          event_id: eventId,
          ecommerce: ga4Payload,
        })
        ga4Sent = true
      } else if (shouldLoadDirectGa4Script(cfg) && typeof window.gtag === 'function') {
        // 2) 직접 gtag (GTM이 GA4를 관리하지 않을 때만 실행 -> 중복 수집 방지)
        window.gtag('event', ga4Event, ga4Payload)
        ga4Sent = true
      }

      // 3) Meta Pixel (허용 목록 파라미터 + eventID 중복 제거)
      if (cfg.metaPixelEnabled && typeof window.fbq === 'function') {
        window.fbq('track', metaEvent, metaPayload, { eventID: eventId })
        metaSent = true
      }
    }

    return { dispatched: ga4Sent || metaSent, eventId, ga4Sent, metaSent }
  } catch {
    return { dispatched: false, reason: 'isolated_error', ga4Sent: false, metaSent: false }
  }
}
