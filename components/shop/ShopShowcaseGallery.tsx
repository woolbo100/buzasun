'use client'

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'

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
}

/**
 * 백도화 비밀상점 상단 프리미엄 순환형 전시 갤러리 (2차 개선).
 * - PC 3개 / 태블릿 2개 / 모바일 1.5개 노출로 작품 존재감 극대화
 * - 얇은 앤티크·샴페인 골드 전시 프레임(작은 곡률 rounded-[6px])
 * - 오른쪽에서 왼쪽으로 끊김 없이 천천히 연속 순환 (Hover·터치·모션감소 시 정지)
 * - 좌우 화살표 클릭 및 모바일 스와이프 수동 이동 지원
 */
export default function ShopShowcaseGallery({
  items,
  loading = false,
}: ShopShowcaseGalleryProps) {
  const [visibleCount, setVisibleCount] = useState<number>(3)
  const [isHoverPaused, setIsHoverPaused] = useState<boolean>(false)
  const [isUserPaused, setIsUserPaused] = useState<boolean>(false)
  const [isTouching, setIsTouching] = useState<boolean>(false)
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(false)

  const trackRef = useRef<HTMLDivElement>(null)
  const offsetPercentRef = useRef<number>(0)
  const manualTargetRef = useRef<number | null>(null)
  const lastTimeRef = useRef<number | null>(null)
  const touchStartXRef = useRef<number | null>(null)
  const touchEndXRef = useRef<number | null>(null)

  // 반응형 노출 개수 조정 (PC 3개 / 태블릿 2개 / 모바일 1.5개)
  useEffect(() => {
    const updateLayout = () => {
      const w = window.innerWidth
      if (w >= 1024) setVisibleCount(3)
      else if (w >= 640) setVisibleCount(2)
      else setVisibleCount(1.5)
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

  const canLoop = items.length > Math.floor(visibleCount)
  const itemWidthPercent = 100 / visibleCount
  const setWidthPercent = items.length * itemWidthPercent

  // 끊김 없는 무한 연속 순환을 위해 3세트 복제
  const repeatedItems = useMemo(() => {
    if (!canLoop) return items
    return [...items, ...items, ...items]
  }, [items, canLoop])

  const applyTransform = useCallback(
    (pct: number) => {
      if (!trackRef.current) return
      trackRef.current.style.transform = `translate3d(-${pct}%, 0, 0)`
    },
    []
  )

  const normalizeOffset = useCallback(
    (val: number) => {
      if (!canLoop || setWidthPercent <= 0) return 0
      // 항상 [setWidthPercent, 2 * setWidthPercent) 구간(가운데 세트)에 유지해 양방향 이동 시에도 빈 화면 없음
      let next = val
      while (next >= setWidthPercent * 2) next -= setWidthPercent
      while (next < setWidthPercent) next += setWidthPercent
      return next
    },
    [canLoop, setWidthPercent]
  )

  // 초기 시작 위치를 가운데 세트 시작으로 맞춤
  useEffect(() => {
    if (!canLoop) {
      offsetPercentRef.current = 0
      applyTransform(0)
      return
    }
    offsetPercentRef.current = setWidthPercent
    manualTargetRef.current = null
    applyTransform(offsetPercentRef.current)
  }, [canLoop, setWidthPercent, applyTransform])

  // 연속 흐름 애니메이션 루프 (requestAnimationFrame)
  useEffect(() => {
    if (!canLoop) return

    let rafId = 0
    // 약 6초마다 1개 작품 폭만큼 흐르는 여유로운 전시 속도
    const speedPerSecond = itemWidthPercent / 6.0

    const tick = (now: number) => {
      if (lastTimeRef.current === null) {
        lastTimeRef.current = now
      }
      const dt = Math.min((now - lastTimeRef.current) / 1000, 0.1)
      lastTimeRef.current = now

      if (manualTargetRef.current !== null) {
        // 수동 화살표/스와이프 이동 시 부드러운 감속 보간
        const diff = manualTargetRef.current - offsetPercentRef.current
        if (Math.abs(diff) < 0.08) {
          offsetPercentRef.current = normalizeOffset(manualTargetRef.current)
          manualTargetRef.current = null
        } else {
          offsetPercentRef.current += diff * Math.min(dt * 9, 0.35)
        }
        applyTransform(offsetPercentRef.current)
      } else if (!isHoverPaused && !isUserPaused && !isTouching && !prefersReducedMotion) {
        offsetPercentRef.current = normalizeOffset(
          offsetPercentRef.current + speedPerSecond * dt
        )
        applyTransform(offsetPercentRef.current)
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => {
      window.cancelAnimationFrame(rafId)
      lastTimeRef.current = null
    }
  }, [
    canLoop,
    isHoverPaused,
    isUserPaused,
    isTouching,
    prefersReducedMotion,
    itemWidthPercent,
    normalizeOffset,
    applyTransform,
  ])

  const moveManual = useCallback(
    (direction: 1 | -1) => {
      if (!canLoop) return
      const base = manualTargetRef.current ?? offsetPercentRef.current
      manualTargetRef.current = base + direction * itemWidthPercent
    },
    [canLoop, itemWidthPercent]
  )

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
        moveManual(diff > 0 ? 1 : -1)
      }
    }
    touchStartXRef.current = null
    touchEndXRef.current = null
    window.setTimeout(() => setIsTouching(false), 350)
  }

  if (loading) {
    return (
      <div className="container-premium py-6 md:py-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 md:gap-10">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="space-y-4">
              <div className="aspect-[3/4] rounded-[6px] bg-white/[0.03] border border-[#D8BFA3]/20 animate-pulse" />
              <div className="h-4 w-1/2 mx-auto rounded bg-white/[0.04] animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (items.length === 0) {
    return null
  }

  return (
    <div
      className="relative w-full py-4 md:py-6 overflow-x-clip"
      onMouseEnter={() => setIsHoverPaused(true)}
      onMouseLeave={() => setIsHoverPaused(false)}
    >
      <div className="container-premium relative">
        {/* 좌우 절제된 화살표 버튼 */}
        {canLoop && (
          <>
            <button
              type="button"
              onClick={() => moveManual(-1)}
              aria-label="이전 전시 작품 보기"
              className="hidden sm:flex items-center justify-center absolute left-1 md:left-2 top-[43%] -translate-y-1/2 z-20 w-10 h-10 rounded-full border border-[#D8BFA3]/35 bg-[#120816]/55 backdrop-blur-sm text-[#D8BFA3]/85 hover:border-[#E5C9A8]/85 hover:text-[#FAF5EC] hover:bg-[#3B0F1B]/65 transition-all duration-300"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => moveManual(1)}
              aria-label="다음 전시 작품 보기"
              className="hidden sm:flex items-center justify-center absolute right-1 md:right-2 top-[43%] -translate-y-1/2 z-20 w-10 h-10 rounded-full border border-[#D8BFA3]/35 bg-[#120816]/55 backdrop-blur-sm text-[#D8BFA3]/85 hover:border-[#E5C9A8]/85 hover:text-[#FAF5EC] hover:bg-[#3B0F1B]/65 transition-all duration-300"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </>
        )}

        {/* 수평 연속 전시 뷰포트 (양쪽 끝 은은한 페더링) */}
        <div
          className="overflow-hidden px-1 sm:px-7 md:px-10"
          style={{
            WebkitMaskImage: canLoop
              ? 'linear-gradient(to right, transparent 0%, black 3.5%, black 96.5%, transparent 100%)'
              : undefined,
            maskImage: canLoop
              ? 'linear-gradient(to right, transparent 0%, black 3.5%, black 96.5%, transparent 100%)'
              : undefined,
          }}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div
            ref={trackRef}
            className="flex will-change-transform"
          >
            {repeatedItems.map((item, idx) => (
              <div
                key={`${item.id}-${idx}`}
                className="shrink-0 px-2.5 sm:px-3.5 md:px-5"
                style={{ width: `${itemWidthPercent}%` }}
              >
                <Link href={item.href} className="group block text-center">
                  {/* 얇은 앤티크/샴페인 골드 전시 프레임 (모서리 곡률 최소화 rounded-[6px]) */}
                  <div className="relative aspect-[3/4] rounded-[6px] overflow-hidden border border-[#D8BFA3]/35 group-hover:border-[#E5C9A8]/85 transition-all duration-500 shadow-[0_12px_32px_rgba(0,0,0,0.4)] group-hover:shadow-[0_20px_48px_rgba(0,0,0,0.65)]">
                    <Image
                      src={item.image}
                      alt={item.name}
                      fill
                      sizes="(max-width: 640px) 66vw, (max-width: 1024px) 50vw, 33vw"
                      className="object-cover transition-all duration-700 ease-out group-hover:scale-[1.03] group-hover:brightness-110"
                    />
                    <div
                      className="absolute inset-0 pointer-events-none opacity-35 group-hover:opacity-15 transition-opacity duration-500"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(12,8,22,0) 60%, rgba(12,8,22,0.55) 100%)',
                      }}
                    />
                  </div>
                  <p className="mt-4 text-sm md:text-lg font-elegant font-medium tracking-[0.04em] text-[#EDE6DA]/90 group-hover:text-[var(--accent-gold-light)] transition-colors duration-500 truncate px-1">
                    {item.name}
                  </p>
                </Link>
              </div>
            ))}
          </div>
        </div>

        {/* 모바일 전용 화살표 */}
        {canLoop && (
          <div className="flex sm:hidden items-center justify-center gap-4 mt-5">
            <button
              type="button"
              onClick={() => moveManual(-1)}
              aria-label="이전 전시 작품 보기"
              className="w-8 h-8 rounded-full border border-[#D8BFA3]/35 bg-[#120816]/45 flex items-center justify-center text-[#D8BFA3]/85"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-[10px] tracking-[0.25em] text-[#D8BFA3]/55 uppercase">
              SWIPE GALLERY
            </span>
            <button
              type="button"
              onClick={() => moveManual(1)}
              aria-label="다음 전시 작품 보기"
              className="w-8 h-8 rounded-full border border-[#D8BFA3]/35 bg-[#120816]/45 flex items-center justify-center text-[#D8BFA3]/85"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 접근성용 자동 순환 정지/재생 토글 */}
        {canLoop && !prefersReducedMotion && (
          <div className="flex justify-center mt-5 md:mt-6">
            <button
              type="button"
              onClick={() => setIsUserPaused((prev) => !prev)}
              aria-pressed={isUserPaused}
              aria-label={isUserPaused ? '갤러리 자동 순환 재생' : '갤러리 자동 순환 정지'}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#D8BFA3]/25 bg-[#120816]/40 hover:border-[#D8BFA3]/55 text-[11px] tracking-[0.14em] text-[#D8BFA3]/75 hover:text-[#FAF5EC] transition-colors duration-300"
            >
              {isUserPaused ? (
                <>
                  <Play className="w-3 h-3" />
                  <span>자동 순환 재생</span>
                </>
              ) : (
                <>
                  <Pause className="w-3 h-3" />
                  <span>자동 순환 정지</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
