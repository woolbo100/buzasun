'use client'

import type { ClientAllowedFunnelEventType } from '../marketing-funnel'
import { trackExternalBrowserEvent } from '../tracking/browser-bridge'

const UTM_STORAGE_KEY_V2 = 'bdh_utm_attribution_v2'
const UTM_LEGACY_SESSION_KEY = 'bdh_utm_attribution'

export interface StoredUtmSnapshot {
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
  utmContent: string | null
  utmTerm: string | null
  lumoraTestKey: string | null
  referralCode: string | null
  referrerHost: string | null
  capturedAt?: string
}

export interface StoredAttributionState {
  first: StoredUtmSnapshot | null
  last: StoredUtmSnapshot | null
}

export interface ClientFunnelEventPayload {
  eventType: ClientAllowedFunnelEventType
  path?: string
  contentSlug?: string | null
  productId?: string | null
  ctaId?: string | null
  ctaType?: string | null
  shareMethod?: string | null
  amount?: number | null
}

/**
 * 최초 유입(first) 보존 + 새 캠페인 유입 시 최근 유입(last) 원자적 교체 순수 함수.
 * - 새 URL에 utm_source가 감지되면 이전 캠페인의 utm_medium/campaign/content/lumoraTestKey를
 *   절대 섞지 않고 새 세트로 통째로 교체한다.
 * - UTM이 없는 일반 내부 이동이나 재방문 시 기존 유효한 first/last를 그대로 보존한다.
 */
export function mergeAttributionStatePure(params: {
  existing: StoredAttributionState | null
  urlSearch: string
  referrerHost: string | null
  nowIso?: string
}): StoredAttributionState {
  const existing: StoredAttributionState = {
    first: params.existing?.first || null,
    last: params.existing?.last || null,
  }
  const sp = new URLSearchParams(params.urlSearch || '')
  const urlSource = sp.get('utm_source')?.trim() || null
  const urlMedium = sp.get('utm_medium')?.trim() || null
  const urlCampaign = sp.get('utm_campaign')?.trim() || null
  const urlContent = sp.get('utm_content')?.trim() || null
  const urlTerm = sp.get('utm_term')?.trim() || null
  const urlLumoraKey = sp.get('lumora_test')?.trim() || sp.get('test_key')?.trim() || null
  const urlRef = sp.get('ref')?.trim() || sp.get('referral')?.trim() || null
  const extRefHost = params.referrerHost?.trim().toLowerCase() || null

  const hasNewCampaign = Boolean(
    urlSource ||
      urlCampaign ||
      (extRefHost && extRefHost.includes('lumoracode.kr') && !existing.last?.utmSource)
  )

  if (hasNewCampaign) {
    // 새 캠페인 유입 시 이전 캠페인 필드를 섞지 않고 원자적으로 교체
    const nextSnapshot: StoredUtmSnapshot = {
      utmSource: urlSource,
      utmMedium: urlMedium,
      utmCampaign: urlCampaign,
      utmContent: urlContent,
      utmTerm: urlTerm,
      lumoraTestKey: urlMedium === 'test_result' ? urlLumoraKey || urlContent : null,
      referralCode: urlRef || existing.last?.referralCode || null,
      referrerHost: extRefHost || existing.last?.referrerHost || null,
      capturedAt: params.nowIso || new Date().toISOString(),
    }
    return {
      first: existing.first || nextSnapshot,
      last: nextSnapshot,
    }
  }

  // UTM 없는 일반 내부 이동/방문: 기존 유효 캠페인 유지, referralCode만 신규 발견 시 보강
  if (urlRef && existing.last && !existing.last.referralCode) {
    const updatedLast = { ...existing.last, referralCode: urlRef }
    return {
      first: existing.first || updatedLast,
      last: updatedLast,
    }
  }

  if (!existing.last && (urlRef || extRefHost)) {
    const fallbackSnap: StoredUtmSnapshot = {
      utmSource: null,
      utmMedium: null,
      utmCampaign: null,
      utmContent: null,
      utmTerm: null,
      lumoraTestKey: null,
      referralCode: urlRef,
      referrerHost: extRefHost,
      capturedAt: params.nowIso || new Date().toISOString(),
    }
    return {
      first: existing.first || fallbackSnap,
      last: fallbackSnap,
    }
  }

  return existing
}

function readExternalReferrerHost(): string | null {
  if (typeof window === 'undefined' || !document.referrer) return null
  try {
    const refUrl = new URL(document.referrer)
    if (refUrl.host && refUrl.host !== window.location.host) {
      return refUrl.host.toLowerCase().slice(0, 80)
    }
  } catch {
    return null
  }
  return null
}

export function readAndSyncAttributionState(): StoredAttributionState {
  if (typeof window === 'undefined') return { first: null, last: null }

  let existing: StoredAttributionState | null = null
  try {
    const rawV2 = window.localStorage.getItem(UTM_STORAGE_KEY_V2)
    if (rawV2) {
      existing = JSON.parse(rawV2) as StoredAttributionState
    } else {
      const legacyRaw = window.sessionStorage.getItem(UTM_LEGACY_SESSION_KEY)
      if (legacyRaw) {
        const leg = JSON.parse(legacyRaw) as StoredUtmSnapshot
        existing = { first: leg, last: leg }
      }
    }
  } catch {
    existing = null
  }

  const next = mergeAttributionStatePure({
    existing,
    urlSearch: window.location.search,
    referrerHost: readExternalReferrerHost(),
  })

  if (next.last) {
    try {
      window.localStorage.setItem(UTM_STORAGE_KEY_V2, JSON.stringify(next))
      window.sessionStorage.setItem(UTM_LEGACY_SESSION_KEY, JSON.stringify(next.last))
    } catch {
      // 스토리지 비활성 환경 무시
    }
  }

  return next
}

/**
 * 체크아웃 주문 생성 요청 헤더(x-bdh-attribution)에 실을 정제된 최근 유입 JSON 문자열을 반환한다.
 * - 개인정보 없이 허용된 UTM·유입 필드만 직렬화한다.
 */
export function buildAttributionRequestHeaderValue(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const state = readAndSyncAttributionState()
    const snap = state.last
    if (!snap) return null
    const payload = {
      utmSource: snap.utmSource,
      utmMedium: snap.utmMedium,
      utmCampaign: snap.utmCampaign,
      utmContent: snap.utmContent,
      utmTerm: snap.utmTerm,
      lumoraTestKey: snap.lumoraTestKey,
      referralCode: snap.referralCode,
      referrerHost: snap.referrerHost,
    }
    if (
      !payload.utmSource &&
      !payload.utmMedium &&
      !payload.utmCampaign &&
      !payload.utmContent &&
      !payload.referralCode &&
      !payload.referrerHost
    ) {
      return null
    }
    return encodeURIComponent(JSON.stringify(payload))
  } catch {
    return null
  }
}

/**
 * 비차단 퍼널 이벤트 클라이언트 전송 헬퍼.
 * - 오류가 발생해도 페이지 렌더링·장바구니·결제를 절대 방해하지 않는다.
 */
export function trackMarketingFunnelEventClient(payload: ClientFunnelEventPayload): void {
  if (typeof window === 'undefined') return
  try {
    const currentPath = payload.path || window.location.pathname || '/'
    if (currentPath.startsWith('/admin')) return

    const state = readAndSyncAttributionState()
    const ctx = state.last || {
      utmSource: null,
      utmMedium: null,
      utmCampaign: null,
      utmContent: null,
      utmTerm: null,
      lumoraTestKey: null,
      referralCode: null,
      referrerHost: null,
    }

    void fetch('/api/marketing/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      keepalive: true,
      body: JSON.stringify({
        ...payload,
        path: currentPath.slice(0, 200),
        utmSource: ctx.utmSource,
        utmMedium: ctx.utmMedium,
        utmCampaign: ctx.utmCampaign,
        utmContent: ctx.utmContent,
        utmTerm: ctx.utmTerm,
        lumoraTestKey: ctx.lumoraTestKey,
        referralCode: ctx.referralCode,
        referrerHost: ctx.referrerHost,
      }),
    }).catch(() => null)

    if (
      payload.eventType === 'product_view' ||
      payload.eventType === 'add_to_cart' ||
      payload.eventType === 'begin_checkout'
    ) {
      trackExternalBrowserEvent({
        eventType: payload.eventType,
        path: currentPath,
        productId: payload.productId,
        amount: payload.amount,
      })
    }
  } catch {
    // 완전 격리
  }
}
