'use client'

import { useEffect, useState } from 'react'
import Script from 'next/script'
import { usePathname } from 'next/navigation'
import { getExternalTrackingConfig } from '@/lib/tracking/config'
import {
  AD_CONSENT_CHANGE_EVENT,
  AD_CONSENT_STORAGE_KEY,
  hasAdTrackingConsent,
  isSensitivePixelBlockedPath,
} from '@/lib/tracking/privacy'

/**
 * GTM 및 Meta Pixel 조건부 로더.
 * - 민감 페이지(/admin, /mypage, /counseling 등)에서는 Meta Pixel 로딩 자체를 차단한다.
 * - Next.js 클라이언트 라우팅(SPA 이동)으로 민감 페이지 진입 또는 동의 철회 시
 *   이미 메모리에 로드된 fbq에도 즉시 fbq('consent', 'revoke')를 호출해 추가 전송을 중단한다.
 * - autoConfig=false로 자동 이벤트/폼 수집을 차단한다(자동 고급 매칭은 Meta 이벤트 관리자 설정도 OFF 필요).
 */
export default function ExternalTrackingScripts() {
  const pathname = usePathname() || '/'
  const cfg = getExternalTrackingConfig()
  const [consentGranted, setConsentGranted] = useState(false)

  useEffect(() => {
    const syncConsent = () => setConsentGranted(hasAdTrackingConsent())
    syncConsent()

    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === AD_CONSENT_STORAGE_KEY) syncConsent()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener(AD_CONSENT_CHANGE_EVENT, syncConsent)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(AD_CONSENT_CHANGE_EVENT, syncConsent)
    }
  }, [])

  const blocked = isSensitivePixelBlockedPath(pathname)

  // SPA 라우팅으로 민감 페이지 이동 또는 동의 철회 시 이미 로드된 Meta Pixel 즉시 차단
  useEffect(() => {
    if (typeof window === 'undefined') return
    const fbq = window.fbq
    if (typeof fbq !== 'function') return
    if (blocked || !consentGranted || !cfg.enabled || cfg.isTestPaymentMode || !cfg.metaPixelEnabled) {
      fbq('consent', 'revoke')
    } else {
      fbq('consent', 'grant')
    }
  }, [blocked, consentGranted, cfg.enabled, cfg.isTestPaymentMode, cfg.metaPixelEnabled])

  if (!cfg.enabled || cfg.isTestPaymentMode) return null

  const allowMeta = Boolean(cfg.metaPixelEnabled && cfg.metaPixelId && !blocked && consentGranted)

  return (
    <>
      {cfg.gtmId && !blocked ? (
        <Script id="google-tag-manager" strategy="afterInteractive">
          {`
            (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
            new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
            j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
            'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
            })(window,document,'script','dataLayer','${cfg.gtmId}');
          `}
        </Script>
      ) : null}

      {allowMeta ? (
        <Script id="meta-pixel-base" strategy="afterInteractive">
          {`
            !function(f,b,e,v,n,t,s)
            {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};
            if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
            n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t,s)}(window, document,'script',
            'https://connect.facebook.net/en_US/fbevents.js');
            fbq('consent', 'grant');
            fbq('set', 'autoConfig', false, '${cfg.metaPixelId}');
            fbq('init', '${cfg.metaPixelId}');
            fbq('track', 'PageView');
          `}
        </Script>
      ) : null}
    </>
  )
}
