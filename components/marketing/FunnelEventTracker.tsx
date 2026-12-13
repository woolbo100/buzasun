'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { trackMarketingFunnelEventClient } from '@/lib/client/marketing-funnel-client'

const BIROK_CATEGORIES = new Set(['love', 'reunion', 'abundance', 'charm', 'mind'])

/**
 * 공개 페이지 마케팅 퍼널 이벤트 경량 트래커.
 * - /birok/<slug>: content_view
 * - /reports/<slug>, /shop/<slug>: product_view
 * - /checkout: begin_checkout
 * - [data-funnel-cta-click]: cta_click
 * - [data-funnel-share-action]: content_share
 * - 마케팅 수신 동의를 변경하지 않으며, 오류가 나도 페이지를 방해하지 않는다.
 */
export default function FunnelEventTracker() {
  const pathname = usePathname()

  // 페이지 진입 기반 조회 이벤트
  useEffect(() => {
    if (!pathname || pathname.startsWith('/admin')) return

    const parts = pathname.split('/').filter(Boolean)
    if (parts[0] === 'birok' && parts.length === 2 && !BIROK_CATEGORIES.has(parts[1])) {
      trackMarketingFunnelEventClient({
        eventType: 'content_view',
        path: pathname,
        contentSlug: parts[1],
      })
      return
    }

    if ((parts[0] === 'reports' || parts[0] === 'shop') && parts.length === 2) {
      trackMarketingFunnelEventClient({
        eventType: 'product_view',
        path: pathname,
        productId: parts[1],
      })
      return
    }

    if (pathname === '/checkout') {
      trackMarketingFunnelEventClient({
        eventType: 'begin_checkout',
        path: pathname,
      })
    }
  }, [pathname])

  // CTA 클릭 및 공유 버튼 클릭 이벤트 위임
  useEffect(() => {
    if (typeof document === 'undefined') return

    const handleClick = (e: MouseEvent) => {
      try {
        const target = e.target as HTMLElement | null
        if (!target) return

        const ctaBtn = target.closest('[data-funnel-cta-click]') as HTMLElement | null
        if (ctaBtn) {
          const ctaSection = ctaBtn.closest('[data-funnel-cta-id]') as HTMLElement | null
          trackMarketingFunnelEventClient({
            eventType: 'cta_click',
            path: window.location.pathname,
            ctaId: ctaBtn.getAttribute('data-funnel-cta-click'),
            ctaType: ctaSection?.getAttribute('data-funnel-cta-type') || null,
            contentSlug: ctaSection?.getAttribute('data-funnel-content-slug') || null,
          })
          return
        }

        const shareBtn = target.closest('[data-funnel-share-action]') as HTMLElement | null
        if (shareBtn) {
          const shareBox = shareBtn.closest('[data-funnel-share-slug]') as HTMLElement | null
          trackMarketingFunnelEventClient({
            eventType: 'content_share',
            path: window.location.pathname,
            contentSlug: shareBox?.getAttribute('data-funnel-share-slug') || null,
            shareMethod: shareBtn.getAttribute('data-funnel-share-action') || 'copy',
          })
        }
      } catch {
        // 클릭 동작을 절대 방해하지 않음
      }
    }

    document.addEventListener('click', handleClick)
    return () => document.removeEventListener('click', handleClick)
  }, [])

  return null
}
