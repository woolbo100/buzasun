import crypto from 'node:crypto'
import { getExternalTrackingConfig } from '../tracking/config'
import { buildPurchaseEventId, buildRefundEventId } from '../tracking/event-id'
import {
  buildGa4AllowlistedPayload,
  buildMetaAllowlistedPayload,
  sanitizeUrlForExternal,
} from '../tracking/privacy'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/external-tracking-service must only be used on the server')
}

// 결제 완료 API ↔ 웹훅 간 동일 프로세스 중복 전송 방지 가드
const serverSentPurchaseIds = new Set<string>()

function sha256Normalized(value: string): string {
  return crypto.createHash('sha256').update(value.trim().toLowerCase()).digest('hex')
}

export interface ServerPurchaseTrackingParams {
  orderId: string
  productId?: string | null
  amount: number
  isTestOrder?: boolean
  hasAdConsent?: boolean | null
  eventSourceUrl?: string | null
  fbc?: string | null
  fbp?: string | null
  clientIpAddress?: string | null
  clientUserAgent?: string | null
  buyerEmail?: string | null
  buyerPhone?: string | null
  fetchImpl?: typeof fetch
  env?: Record<string, string | undefined>
}

export interface ServerTrackingOutcome {
  sent: boolean
  skippedReason?: string
  eventId?: string
  attempts: number
  httpStatus?: number
}

/**
 * Meta Conversions API (CAPI) 서버 측 Purchase 전송.
 * - 환경변수 OFF / 테스트 주문 / 동의 거부 / 중복 주문 시 즉시 차단.
 * - 이메일·전화 해시는 META_CAPI_PII_ENABLED=true 일 때만 포함(기본 비활성화).
 * - 외부 장애 시 최대 1회 재시도 후 예외 없이 종료하여 기존 결제 흐름을 100% 보호한다.
 */
export async function sendMetaCapiPurchaseSafe(
  params: ServerPurchaseTrackingParams
): Promise<ServerTrackingOutcome> {
  const eventId = buildPurchaseEventId(params.orderId)
  try {
    const env = params.env || process.env
    const cfg = getExternalTrackingConfig(env)

    if (!cfg.metaCapiEnabled) {
      return { sent: false, skippedReason: 'capi_disabled', eventId, attempts: 0 }
    }
    if ((params.isTestOrder || cfg.isTestPaymentMode) && !cfg.allowMetaTestEventInTestMode) {
      return { sent: false, skippedReason: 'test_order_blocked', eventId, attempts: 0 }
    }
    if (params.hasAdConsent !== true) {
      return { sent: false, skippedReason: 'consent_denied', eventId, attempts: 0 }
    }
    if (!Number.isFinite(params.amount) || params.amount <= 0) {
      return { sent: false, skippedReason: 'invalid_amount', eventId, attempts: 0 }
    }
    if (serverSentPurchaseIds.has(eventId)) {
      return { sent: false, skippedReason: 'server_duplicate_blocked', eventId, attempts: 0 }
    }

    const userData: Record<string, unknown> = {}
    if (params.fbc) userData.fbc = params.fbc
    if (params.fbp) userData.fbp = params.fbp
    if (params.clientIpAddress) userData.client_ip_address = params.clientIpAddress
    if (params.clientUserAgent) userData.client_user_agent = params.clientUserAgent
    // PII 해시 전송은 명시적 플래그 활성화 + 동의 확보 시에만 허용 (기본 OFF)
    if (cfg.metaCapiPiiEnabled) {
      if (params.buyerEmail) userData.em = [sha256Normalized(params.buyerEmail)]
      if (params.buyerPhone) {
        const digits = params.buyerPhone.replace(/[^0-9]/g, '')
        if (digits) userData.ph = [sha256Normalized(digits)]
      }
    }

    const body: Record<string, unknown> = {
      data: [
        {
          event_name: 'Purchase',
          event_time: Math.floor(Date.now() / 1000),
          event_id: eventId,
          action_source: 'website',
          event_source_url: sanitizeUrlForExternal(params.eventSourceUrl),
          user_data: userData,
          custom_data: buildMetaAllowlistedPayload({
            productId: params.productId,
            amount: params.amount,
          }),
        },
      ],
    }

    const testCode = (env.META_CAPI_TEST_EVENT_CODE || '').trim()
    if (testCode) body.test_event_code = testCode

    const endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(
      cfg.metaPixelId!
    )}/events?access_token=${encodeURIComponent((env.META_CAPI_ACCESS_TOKEN || '').trim())}`
    const doFetch = params.fetchImpl || fetch

    let lastStatus: number | undefined
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await doFetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(3000),
        })
        lastStatus = res.status
        if (res.ok) {
          serverSentPurchaseIds.add(eventId)
          return { sent: true, eventId, attempts: attempt, httpStatus: res.status }
        }
      } catch {
        // 장애 시 1회만 재시도, 결제 로직으로 예외 전파 금지
      }
    }
    return { sent: false, skippedReason: 'upstream_failed', eventId, attempts: 2, httpStatus: lastStatus }
  } catch {
    return { sent: false, skippedReason: 'isolated_error', eventId, attempts: 0 }
  }
}

export interface ServerGa4RefundParams {
  orderId: string
  refundAmount: number
  productId?: string | null
  clientId?: string | null
  sessionId?: string | null
  isTestOrder?: boolean
  hasAdConsent?: boolean
  fetchImpl?: typeof fetch
  env?: Record<string, string | undefined>
}

/**
 * GA4 Measurement Protocol 공식 refund 이벤트 서버 전송.
 * - Meta에는 표준 환불 이벤트가 없으므로 음수 Purchase를 절대 전송하지 않고 GA4만 처리한다.
 */
export async function sendGa4RefundSafe(
  params: ServerGa4RefundParams
): Promise<ServerTrackingOutcome> {
  const eventId = buildRefundEventId(params.orderId)
  try {
    const env = params.env || process.env
    const cfg = getExternalTrackingConfig(env)
    if (!cfg.ga4MpEnabled) {
      return { sent: false, skippedReason: 'ga4_mp_disabled', eventId, attempts: 0 }
    }
    if (params.isTestOrder || cfg.isTestPaymentMode) {
      return { sent: false, skippedReason: 'test_order_blocked', eventId, attempts: 0 }
    }
    if (params.hasAdConsent === false) {
      return { sent: false, skippedReason: 'consent_denied', eventId, attempts: 0 }
    }
    if (!Number.isFinite(params.refundAmount) || params.refundAmount <= 0) {
      return { sent: false, skippedReason: 'invalid_amount', eventId, attempts: 0 }
    }

    const ga4Payload = buildGa4AllowlistedPayload({
      productId: params.productId,
      amount: params.refundAmount,
      orderId: params.orderId,
    })
    const clientId = (params.clientId || '').trim() || `srv.${sha256Normalized(params.orderId).slice(0, 16)}`
    const endpoint = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(
      cfg.ga4MeasurementId!
    )}&api_secret=${encodeURIComponent((env.GA4_MEASUREMENT_PROTOCOL_SECRET || '').trim())}`

    const doFetch = params.fetchImpl || fetch
    let lastStatus: number | undefined
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await doFetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_id: clientId,
            events: [
              {
                name: 'refund',
                params: {
                  ...ga4Payload,
                  ...(params.sessionId ? { session_id: params.sessionId } : {}),
                },
              },
            ],
          }),
          signal: AbortSignal.timeout(2500),
        })
        lastStatus = res.status
        if (res.ok) {
          return { sent: true, eventId, attempts: attempt, httpStatus: res.status }
        }
      } catch {
        // 장애 시 1회만 재시도, 환불 응답으로 예외 전파 금지
      }
    }
    return { sent: false, skippedReason: 'upstream_failed', eventId, attempts: 2, httpStatus: lastStatus }
  } catch {
    return { sent: false, skippedReason: 'isolated_error', eventId, attempts: 0 }
  }
}

export function __resetServerDedupForTests(): void {
  serverSentPurchaseIds.clear()
}
