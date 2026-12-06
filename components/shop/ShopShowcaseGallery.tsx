'use client'

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { ChevronLeft, ChevronRight } from 'lucide-react'

export interface ShopGalleryItem {
  id: string
  slug: string
  name: string
  image: string
  href: string
}

interface ShopShowcaseGalleryProps {
  items: ShopGalleryItem[]
  loading?: boolean
  autoPlayIntervalMs?: number
}

/**
 * 백도화 비밀상점 상단 프리미엄 순환형 전시 갤러리.
 * - 모든 상품이 동일한 크기(aspect-[3/4])를 유지하며 5초 간격으로 부드럽게 수평 순환한다.
 * - 별도의 외곽 상자/불투명 배경 없이 기존 배경과 자연스럽게 어우러진다.
 */
export default function ShopShowcaseGallery({
  items,
  loading = false,
  autoPlayIntervalMs = 5000,
}: ShopShowcaseGalleryProps) {
  const [visibleCount, setVisibleCount] = useState<number>(4)
  const [trackIndex, setTrackIndex] = useState<number>(4)
  const [isTransitioning, setIsTransitioning] = useState<boolean>(true)
  const [isHovered, setIsHovered] = useState<boolean>(false)
  const [isTouching, setIsTouching] = useState<boolean>(false)
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(false)

  const touchStartXRef = useRef<number | null>(null)
  const touchEndXRef = useRef<number | null>(null)
  const isAnimatingRef = useRef<boolean>(false)

  // 반응형 노출 개수 조정 (PC 4개 / 태블릿 3개 / 모바일 2개)
  useEffect(() => {
    const updateLayout = () => {
      const w = window.innerWidth
      if (w >= 1024) setVisibleCount(4)
      else if (w >= 640) setVisibleCount(3)
      else setVisibleCount(2)
    }

    updateLayout()
    window.addEventListener('resize', updateLayout)
    return () => window.removeEventListener('resize', updateLayout)
  }, [])

  // 모션 감소 설정 감지
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    setPrefersReducedMotion(mq.matches)
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])

  const canLoop = items.length > visibleCount
  const cloneCount = canLoop ? visibleCount : 0

  // 아이템 개수나 visibleCount 변경 시 안전한 시작 위치로 리셋
  useEffect(() => {
    setIsTransitioning(false)
    setTrackIndex(cloneCount)
    isAnimatingRef.current = false
  }, [cloneCount, items.length])

  const extendedItems = useMemo(() => {
    if (!canLoop) return items
    return [
      ...items.slice(-cloneCount),
      ...items,
      ...items.slice(0, cloneCount),
    ]
  }, [items, canLoop, cloneCount])

  const moveStep = useCallback(
    (delta: number) => {
      if (!canLoop || isAnimatingRef.current) return
      isAnimatingRef.current = true
      setIsTransitioning(true)
      setTrackIndex((prev) => prev + delta)
    },
    [canLoop]
  )

  const handleTransitionEnd = () => {
    isAnimatingRef.current = false
    if (!canLoop) return

    if (trackIndex >= cloneCount + items.length) {
      setIsTransitioning(false)
      setTrackIndex((prev) => prev - items.length)
    } else if (trackIndex < cloneCount) {
      setIsTransitioning(false)
      setTrackIndex((prev) => prev + items.length)
    }
  }

  // 자동 순환 (5초 간격, 호버/터치/모션감소 시 일시 정지)
  useEffect(() => {
    if (!canLoop || isHovered || isTouching || prefersReducedMotion) return

    const timer = window.setInterval(() => {
      moveStep(1)
    }, autoPlayIntervalMs)

    return () => window.clearInterval(timer)
  }, [canLoop, isHovered, isTouching, prefersReducedMotion, autoPlayIntervalMs, moveStep])

  // 모바일 좌우 스와이프 핸들러
  const handleTouchStart = (e: React.TouchEvent) => {
    setIsTouching(true)
    touchStartXRef.current = e.touches[0]?.clientX ?? null
    touchEndXRef.current = null
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndXRef.current = e.touches[0]?.clientX ?? null
  }

  const handleTouchEnd = () => {
    if (touchStartXRef.current !== null && touchEndXRef.current !== null) {
      const diff = touchStartXRef.current - touchEndXRef.current
      if (Math.abs(diff) > 36) {
        moveStep(diff > 0 ? 1 : -1)
      }
    }
    touchStartXRef.current = null
    touchEndXRef.current = null
    window.setTimeout(() => setIsTouching(false), 300)
  }

  if (loading) {
    return (
      <div className="container-premium py-8">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5 md:gap-7">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-3">
              <div className="aspect-[3/4] rounded-2xl bg-white/[0.03] border border-white/5 animate-pulse" />
              <div className="h-4 w-2/3 mx-auto rounded bg-white/[0.04] animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (items.length === 0) {
    return null
  }

  const translatePercent = extendedItems.length > 0 ? (trackIndex * 100) / visibleCount : 0

  return (
    <div
      className="relative w-full py-6 md:py-10 overflow-x-clip"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsHovered(true)}
      onBlur={() => setIsHovered(false)}
    >
      <div className="container-premium relative">
        {/* 좌우 절제된 화살표 버튼 */}
        {canLoop && (
          <>
            <button
              type="button"
              onClick={() => moveStep(-1)}
              aria-label="이전 전시 상품 보기"
              className="hidden sm:flex items-center justify-center absolute left-1 md:left-3 top-[42%] -translate-y-1/2 z-20 w-9 h-9 rounded-full border border-[#D8BFA3]/30 bg-[#120816]/55 backdrop-blur-sm text-[#D8BFA3]/80 hover:border-[#D8BFA3]/80 hover:text-[#FAF5EC] hover:bg-[#3B0F1B]/60 transition-all duration-300"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => moveStep(1)}
              aria-label="다음 전시 상품 보기"
              className="hidden sm:flex items-center justify-center absolute right-1 md:right-3 top-[42%] -translate-y-1/2 z-20 w-9 h-9 rounded-full border border-[#D8BFA3]/30 bg-[#120816]/55 backdrop-blur-sm text-[#D8BFA3]/80 hover:border-[#D8BFA3]/80 hover:text-[#FAF5EC] hover:bg-[#3B0F1B]/60 transition-all duration-300"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}

        {/* 수평 슬라이딩 뷰포트 (가장자리 은은한 페더링 적용) */}
        <div
          className="overflow-hidden px-1 sm:px-6 md:px-8"
          style={{
            WebkitMaskImage: canLoop
              ? 'linear-gradient(to right, transparent 0%, black 3%, black 97%, transparent 100%)'
              : undefined,
            maskImage: canLoop
              ? 'linear-gradient(to right, transparent 0%, black 3%, black 97%, transparent 100%)'
              : undefined,
          }}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div
            className="flex"
            onTransitionEnd={handleTransitionEnd}
            style={{
              transform: `translate3d(-${translatePercent}%, 0, 0)`,
              transition: isTransitioning
                ? 'transform 750ms cubic-bezier(0.22, 1, 0.36, 1)'
                : 'none',
              willChange: 'transform',
            }}
          >
            {extendedItems.map((item, idx) => (
              <div
                key={`${item.id}-${idx}`}
                className="shrink-0 px-2 sm:px-2.5 md:px-3.5"
                style={{ width: `${100 / visibleCount}%` }}
              >
                <Link href={item.href} className="group block text-center">
                  <div className="relative aspect-[3/4] rounded-2xl overflow-hidden border border-white/10 group-hover:border-[#D8BFA3]/70 transition-all duration-500 shadow-[0_10px_28px_rgba(0,0,0,0.35)] group-hover:shadow-[0_18px_42px_rgba(0,0,0,0.6)]">
                    <Image
                      src={item.image}
                      alt={item.name}
                      fill
                      sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
                      className="object-cover transition-all duration-700 ease-out group-hover:scale-[1.03] group-hover:brightness-110"
                    />
                    <div
                      className="absolute inset-0 pointer-events-none opacity-45 group-hover:opacity-25 transition-opacity duration-500"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(12,8,22,0) 55%, rgba(12,8,22,0.65) 100%)',
                      }}
                    />
                  </div>
                  <p className="mt-3.5 text-sm md:text-base font-elegant font-medium tracking-wide text-[#EDE6DA]/90 group-hover:text-[var(--accent-gold-light)] transition-colors duration-500 truncate px-1">
                    {item.name}
                  </p>
                </Link>
              </div>
            ))}
          </div>
        </div>

        {/* 모바일 전용 스와이프 안내 겸 최소 버튼 */}
        {canLoop && (
          <div className="flex sm:hidden items-center justify-center gap-4 mt-4">
            <button
              type="button"
              onClick={() => moveStep(-1)}
              aria-label="이전 전시 상품 보기"
              className="w-8 h-8 rounded-full border border-[#D8BFA3]/30 bg-[#120816]/45 flex items-center justify-center text-[#D8BFA3]/80"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-[10px] tracking-[0.25em] text-[#D8BFA3]/55 uppercase">
              SWIPE GALLERY
            </span>
            <button
              type="button"
              onClick={() => moveStep(1)}
              aria-label="다음 전시 상품 보기"
              className="w-8 h-8 rounded-full border border-[#D8BFA3]/30 bg-[#120816]/45 flex items-center justify-center text-[#D8BFA3]/80"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
