'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import type { PublicRecommendedProductItem } from '@/lib/product-catalog'

export default function RecommendedProductsSection({
  productSlug,
}: {
  productSlug: string
}) {
  const [items, setItems] = useState<PublicRecommendedProductItem[]>([])

  useEffect(() => {
    const cleanSlug = (productSlug || '').trim()
    if (!cleanSlug) return

    let cancelled = false
    async function loadRecommendations() {
      try {
        const res = await fetch(
          `/api/products/${encodeURIComponent(cleanSlug)}/recommendations`,
          { cache: 'no-store' }
        )
        if (!res.ok) return
        const json = await res.json().catch(() => null)
        if (!cancelled && json?.ok && Array.isArray(json.items)) {
          setItems(json.items as PublicRecommendedProductItem[])
        }
      } catch {
        // 추천 상품 로드 실패 시 기존 상세페이지 레이아웃 그대로 유지
      }
    }
    loadRecommendations()
    return () => {
      cancelled = true
    }
  }, [productSlug])

  // 추천 상품이 없거나 비활성화 시 영역과 여백을 완전히 제거
  if (items.length === 0) {
    return null
  }

  const gridClass =
    items.length === 1
      ? 'grid grid-cols-1 max-w-sm mx-auto gap-6'
      : items.length === 2
      ? 'grid grid-cols-1 sm:grid-cols-2 max-w-3xl mx-auto gap-6 md:gap-8'
      : items.length === 3
      ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 md:gap-8'
      : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 md:gap-7'

  return (
    <section
      aria-label="추천 상품"
      data-testid="recommended-products-section"
      className="w-full max-w-[1280px] mx-auto pt-14 pb-16 md:pt-20 md:pb-20 border-t border-white/10"
    >
      <div className="text-center mb-10 md:mb-12 space-y-2.5">
        <span className="inline-block text-[11px] md:text-xs tracking-[0.35em] text-[var(--accent-gold)] uppercase font-semibold">
          CURATED FOR YOU
        </span>
        <h2 className="text-2xl md:text-4xl font-elegant font-bold text-[#FAF8F3] break-keep">
          당신의 이야기를 이어갈 특별한 제안
        </h2>
        <p className="text-sm md:text-base text-[#EDE6DA]/70 font-light break-keep">
          함께 만나보면 좋은 백도화의 콘텐츠
        </p>
      </div>

      <div className={gridClass}>
        {items.map((item) => (
          <Link
            key={item.id}
            href={item.href}
            className="group block h-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-gold)] rounded-[10px]"
          >
            <div className="gungjung-glass h-full flex flex-col overflow-hidden !rounded-[10px] border border-white/10 group-hover:border-[var(--accent-gold)]/45 transition-all duration-300 bg-gradient-to-b from-white/[0.04] to-transparent">
              <div className="relative aspect-[3/4] overflow-hidden shrink-0 bg-[#12081F]">
                <img
                  src={item.image}
                  alt={item.name}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                />
                {item.type !== 'physical' && (
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0c0816]/85 via-transparent to-transparent opacity-75 group-hover:opacity-45 transition-opacity duration-300 pointer-events-none" />
                )}
              </div>

              <div className="p-5 flex-1 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[10px] tracking-[0.22em] text-[var(--accent-gold)]/85 uppercase font-semibold">
                    {item.typeLabel}
                  </span>
                  <span className="w-1 h-1 rounded-full bg-[var(--accent-gold)]/80" />
                </div>

                <h3 className="text-lg md:text-xl font-bold text-[#FAF8F3] group-hover:text-[var(--accent-gold)] transition-colors duration-300 mb-1.5 break-keep">
                  {item.name}
                </h3>

                {item.shortDescription && (
                  <p className="text-xs md:text-sm text-[#EDE6DA]/70 leading-relaxed font-light line-clamp-2 mb-3 break-keep">
                    {item.shortDescription}
                  </p>
                )}

                <div className="mt-auto pt-3 border-t border-[var(--accent-gold)]/20 flex items-center justify-between gap-2">
                  {item.isSaleApplied ? (
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      <span className="text-xs text-[#EDE6DA]/40 line-through">
                        ₩{item.basePrice.toLocaleString()}
                      </span>
                      <span className="text-lg font-elegant text-[var(--accent-gold)] font-bold tracking-wide">
                        ₩{item.effectivePrice.toLocaleString()}
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#6E2334] text-[#FAF8F3]">
                        {item.discountPercent}% OFF
                      </span>
                    </div>
                  ) : (
                    <span className="text-lg font-elegant text-[var(--accent-gold)] font-bold tracking-wide">
                      ₩{item.basePrice.toLocaleString()}
                    </span>
                  )}

                  <ArrowRight className="w-4 h-4 text-[var(--accent-gold)]/60 group-hover:text-[var(--accent-gold)] group-hover:translate-x-1 transition-all duration-300 shrink-0" />
                </div>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  )
}
