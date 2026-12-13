'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { normalizeReferralCode } from '@/lib/affiliate'

const TRACK_COOLDOWN_MS = 5 * 60_000
const UTM_STORAGE_KEY = 'bdh_utm_attribution'

export default function AffiliateTracker() {
  const pathname = usePathname()

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!pathname || pathname.startsWith('/admin')) return

    try {
      const sp = new URLSearchParams(window.location.search)
      const rawRef = sp.get('ref') || sp.get('referral') || ''
      const utmSource = sp.get('utm_source')
      const utmMedium = sp.get('utm_medium')
      const utmCampaign = sp.get('utm_campaign')
      const utmContent = sp.get('utm_content')
      const utmTerm = sp.get('utm_term')

      let referrerHost: string | null = null
      if (document.referrer) {
        try {
          const refUrl = new URL(document.referrer)
          if (refUrl.host && refUrl.host !== window.location.host) {
            referrerHost = refUrl.host.slice(0, 80)
          }
        } catch {
          referrerHost = null
        }
      }

      // 기존 UTM / CRM 유입 정보 보존 (마케팅 수신 동의에는 일절 영향 없음)
      const normalizedRef = normalizeReferralCode(rawRef)
      if (utmSource || utmMedium || utmCampaign || normalizedRef) {
        try {
          const prevRaw = window.sessionStorage.getItem(UTM_STORAGE_KEY)
          const prev = prevRaw ? (JSON.parse(prevRaw) as Record<string, string | null>) : {}
          const next = {
            utmSource: utmSource || prev.utmSource || null,
            utmMedium: utmMedium || prev.utmMedium || null,
            utmCampaign: utmCampaign || prev.utmCampaign || null,
            utmContent: utmContent || prev.utmContent || null,
            utmTerm: utmTerm || prev.utmTerm || null,
            referralCode: normalizedRef || prev.referralCode || null,
            referrerHost: referrerHost || prev.referrerHost || null,
          }
          window.sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(next))
        } catch {
          // sessionStorage 비활성 환경 무시
        }
      }

      if (!normalizedRef) return

      // 같은 세션 내 짧은 시간 반복 요청 방지 (5분 쿨다운)
      const cooldownKey = `bdh_ref_sent:${normalizedRef}`
      try {
        const lastSent = Number(window.sessionStorage.getItem(cooldownKey) || '0')
        if (lastSent > 0 && Date.now() - lastSent < TRACK_COOLDOWN_MS) {
          return
        }
        window.sessionStorage.setItem(cooldownKey, String(Date.now()))
      } catch {
        // sessionStorage 비활성 환경에서도 서버 측 중복 방지가 동작함
      }

      void fetch('/api/affiliate/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        keepalive: true,
        body: JSON.stringify({
          ref: normalizedRef,
          landingPath: pathname.slice(0, 200),
          utmSource,
          utmMedium,
          utmCampaign,
          referrerHost,
        }),
      }).catch(() => null)
    } catch {
      // 추천 추적 오류가 공개 페이지 렌더링을 방해하지 않도록 완전 격리
    }
  }, [pathname])

  return null
}
