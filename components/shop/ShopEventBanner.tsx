'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { PublicEventBanner } from '@/lib/event-promotion'

export default function ShopEventBanner() {
  const [banner, setBanner] = useState<PublicEventBanner | null>(null)

  useEffect(() => {
    let cancelled = false
    async function loadBanner() {
      try {
        const res = await fetch('/api/shop/event-banner', { cache: 'no-store' })
        if (!res.ok) return
        const json = await res.json().catch(() => null)
        if (!cancelled && json?.ok && json.banner) {
          setBanner(json.banner as PublicEventBanner)
        }
      } catch {
        // 배너 로드 실패 시 기존 비밀상점 레이아웃 그대로 유지
      }
    }
    loadBanner()
    return () => {
      cancelled = true
    }
  }, [])

  // 배너가 없거나 비활성/기간 종료 시 영역과 여백을 완전히 제거
  if (!banner || !banner.pc_image_url) {
    return null
  }

  const imageElement = (
    <picture className="block w-full">
      {banner.mobile_image_url && (
        <source media="(max-width: 767px)" srcSet={banner.mobile_image_url} />
      )}
      <img
        src={banner.pc_image_url}
        alt={banner.alt_text || banner.name}
        className="block max-w-full w-auto h-auto mx-auto"
        loading="eager"
        decoding="async"
      />
    </picture>
  )

  const linkUrl = banner.link_url?.trim() || null
  const isInternalLink = Boolean(linkUrl && linkUrl.startsWith('/') && !linkUrl.startsWith('//'))

  return (
    <section
      aria-label="비밀상점 이벤트 배너"
      data-testid="shop-event-banner"
      className="relative z-10 py-6 md:py-8"
    >
      <div className="container-premium">
        <div className="w-fit max-w-full mx-auto rounded-xl overflow-hidden border border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.45)]">
          {linkUrl ? (
            isInternalLink ? (
              <Link
                href={linkUrl}
                aria-label={banner.alt_text || banner.name}
                className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-gold)]"
              >
                {imageElement}
              </Link>
            ) : (
              <a
                href={linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={banner.alt_text || banner.name}
                className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-gold)]"
              >
                {imageElement}
              </a>
            )
          ) : (
            <div className="block">{imageElement}</div>
          )}
        </div>
      </div>
    </section>
  )
}
