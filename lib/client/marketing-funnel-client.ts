'use client'

import type { ClientAllowedFunnelEventType } from '@/lib/marketing-funnel'

const UTM_STORAGE_KEY = 'bdh_utm_attribution'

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

function readAttributionContext(): Record<string, string | null> {
  if (typeof window === 'undefined') return {}
  let saved: Record<string, string | null> = {}
  try {
    const raw = window.sessionStorage.getItem(UTM_STORAGE_KEY)
    if (raw) saved = JSON.parse(raw) as Record<string, string | null>
  } catch {
    saved = {}
  }

  const sp = new URLSearchParams(window.location.search)
  let referrerHost: string | null = saved.referrerHost || null
  if (!referrerHost && document.referrer) {
    try {
      const refUrl = new URL(document.referrer)
      if (refUrl.host && refUrl.host !== window.location.host) {
        referrerHost = refUrl.host.slice(0, 80)
      }
    } catch {
      referrerHost = null
    }
  }

  const ctx = {
    utmSource: sp.get('utm_source') || saved.utmSource || null,
    utmMedium: sp.get('utm_medium') || saved.utmMedium || null,
    utmCampaign: sp.get('utm_campaign') || saved.utmCampaign || null,
    utmContent: sp.get('utm_content') || saved.utmContent || null,
    utmTerm: sp.get('utm_term') || saved.utmTerm || null,
    lumoraTestKey: sp.get('lumora_test') || sp.get('test_key') || saved.lumoraTestKey || null,
    referralCode: sp.get('ref') || sp.get('referral') || saved.referralCode || null,
    referrerHost,
  }

  // 루모라 유입 또는 UTM 파라미터가 감지되면 세션 내 보존 (마케팅 수신 동의 무변경)
  if (
    ctx.utmSource ||
    ctx.utmCampaign ||
    ctx.lumoraTestKey ||
    (ctx.referrerHost && ctx.referrerHost.toLowerCase().includes('lumoracode.kr'))
  ) {
    try {
      window.sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(ctx))
    } catch {
      // sessionStorage 비활성 환경 무시
    }
  }

  return ctx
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

    const ctx = readAttributionContext()
    void fetch('/api/marketing/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      keepalive: true,
      body: JSON.stringify({
        ...payload,
        path: currentPath.slice(0, 200),
        ...ctx,
      }),
    }).catch(() => null)
  } catch {
    // 완전 격리
  }
}
