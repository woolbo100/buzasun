'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

interface PcHeroDoorProps {
  onDoorsStartOpening?: () => void
  onComplete?: () => void
}

/**
 * PC 최초 방문자 전용 3D 경첩 창호문 열림 인터랙티브 (전체 화면 fixed 오버레이).
 * - 모바일(<=768px)에서는 렌더링하지 않으며 기존 MobileIntroDoor를 그대로 유지한다.
 * - 재방문(localStorage) 또는 prefers-reduced-motion / 저사양 환경에서는 즉시 생략한다.
 * - 뷰포트 전체를 빈틈없이 채워 헤더·상담 버튼·하단 배경이 노출되지 않도록 가린다.
 * - 약 1.5초 동안 빠르고 부드럽게 열린 뒤 페이드아웃되며, 스크롤/클릭 시 즉시 종료 및 제거된다.
 */
export default function PcHeroDoor({ onDoorsStartOpening, onComplete }: PcHeroDoorProps) {
  const [mounted, setMounted] = useState(false)
  const [stage, setStage] = useState<'closed' | 'opening' | 'fading' | 'done'>('closed')
  const timersRef = useRef<number[]>([])
  const dismissedRef = useRef(false)

  const clearAllTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id))
    timersRef.current = []
  }, [])

  const dismissIntro = useCallback(() => {
    if (dismissedRef.current) return
    dismissedRef.current = true
    clearAllTimers()
    if (typeof document !== 'undefined') {
      document.documentElement.classList.remove('pc-door-pending')
    }
    setStage('done')
    setMounted(false)
    onComplete?.()
  }, [clearAllTimers, onComplete])

  useEffect(() => {
    if (typeof window === 'undefined') return

    const isPc = window.innerWidth > 768
    if (!isPc) {
      document.documentElement.classList.remove('pc-door-pending')
      setStage('done')
      onComplete?.()
      return
    }

    let forceDoor = false
    try {
      const params = new URLSearchParams(window.location.search)
      forceDoor =
        params.get('door') === '1' ||
        params.get('pcdoor') === '1' ||
        params.get('intro') === '1'
    } catch {
      forceDoor = false
    }

    if (!forceDoor) {
      const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const hwConcurrency = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4
      const isLowSpec = hwConcurrency <= 2

      if (prefersReduced || isLowSpec) {
        document.documentElement.classList.remove('pc-door-pending')
        setStage('done')
        onComplete?.()
        return
      }
    }

    let hasSeen = false
    try {
      hasSeen = Boolean(window.localStorage.getItem('baekdohwa_pc_door_seen'))
    } catch {
      hasSeen = false
    }

    if (hasSeen && !forceDoor) {
      document.documentElement.classList.remove('pc-door-pending')
      setStage('done')
      onComplete?.()
      return
    }

    // 최초 방문 또는 테스트 파라미터 시 창호문 연출 시작
    dismissedRef.current = false
    const preload = new window.Image()
    preload.src = '/image/baekdohwa-hero-door-pc.webp'

    setStage('closed')
    setMounted(true)

    let raf1 = 0
    let raf2 = 0

    // 닫힌 창호문을 먼저 보여준 뒤 옆으로 여닫이처럼 부드럽게 개방 (~1.5초)
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const tOpen = window.setTimeout(() => {
          if (dismissedRef.current) return
          try {
            window.localStorage.setItem('baekdohwa_pc_door_seen', 'true')
          } catch {
            // ignore storage failure
          }
          setStage('opening')
          onDoorsStartOpening?.()
        }, 160)

        const tFade = window.setTimeout(() => {
          if (dismissedRef.current) return
          setStage('fading')
        }, 1050)

        const tDone = window.setTimeout(() => {
          dismissIntro()
        }, 1500)

        timersRef.current = [tOpen, tFade, tDone]
      })
    })

    return () => {
      window.cancelAnimationFrame(raf1)
      window.cancelAnimationFrame(raf2)
      clearAllTimers()
    }
  }, [clearAllTimers, dismissIntro, onComplete, onDoorsStartOpening])

  // 사용자 스크롤(휠/터치) 또는 클릭 시 즉시 인트로 종료
  useEffect(() => {
    if (!mounted || stage === 'done') return

    const handleImmediateDismiss = () => {
      try {
        window.localStorage.setItem('baekdohwa_pc_door_seen', 'true')
      } catch {
        // ignore storage failure
      }
      dismissIntro()
    }

    window.addEventListener('wheel', handleImmediateDismiss, { passive: true })
    window.addEventListener('touchmove', handleImmediateDismiss, { passive: true })

    return () => {
      window.removeEventListener('wheel', handleImmediateDismiss)
      window.removeEventListener('touchmove', handleImmediateDismiss)
    }
  }, [mounted, stage, dismissIntro])

  if (stage === 'done') {
    return null
  }

  const isOpen = stage === 'opening' || stage === 'fading'
  const isFading = stage === 'fading'

  return (
    <div
      aria-hidden="true"
      onClick={dismissIntro}
      className={`pc-door-overlay fixed inset-0 z-[100] select-none overflow-hidden ${
        mounted ? 'hidden md:block' : 'hidden'
      } ${isFading ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer'}`}
      style={{
        opacity: isFading ? 0 : 1,
        transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      {/* 왼쪽 창호문 패널 (좌측으로 스르르 미닫이 개방) */}
      <div
        className="absolute top-0 bottom-0 left-0 w-1/2 overflow-hidden bg-[#120816]"
        style={{
          transform: isOpen ? 'translateX(-102%)' : 'translateX(0)',
          transition: 'transform 1150ms cubic-bezier(0.65, 0, 0.2, 1)',
          boxShadow: isOpen
            ? '12px 0 36px rgba(10, 5, 20, 0.55)'
            : 'inset -6px 0 18px rgba(10, 5, 20, 0.55)',
          willChange: 'transform',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/image/baekdohwa-hero-door-pc.webp"
          alt=""
          className="absolute top-0 left-0 h-full object-cover"
          style={{
            width: '200%',
            maxWidth: 'none',
            objectPosition: 'center center',
          }}
        />
        {/* 중앙 맞물림 깊이감 */}
        <div
          className="absolute top-0 bottom-0 right-0 w-3"
          style={{
            background: 'linear-gradient(to left, rgba(12, 6, 18, 0.6), transparent)',
          }}
        />
      </div>

      {/* 오른쪽 창호문 패널 (우측으로 스르르 미닫이 개방) */}
      <div
        className="absolute top-0 bottom-0 right-0 w-1/2 overflow-hidden bg-[#120816]"
        style={{
          transform: isOpen ? 'translateX(102%)' : 'translateX(0)',
          transition: 'transform 1150ms cubic-bezier(0.65, 0, 0.2, 1)',
          boxShadow: isOpen
            ? '-12px 0 36px rgba(10, 5, 20, 0.55)'
            : 'inset 6px 0 18px rgba(10, 5, 20, 0.55)',
          willChange: 'transform',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/image/baekdohwa-hero-door-pc.webp"
          alt=""
          className="absolute top-0 right-0 h-full object-cover"
          style={{
            width: '200%',
            maxWidth: 'none',
            objectPosition: 'center center',
          }}
        />
        {/* 중앙 맞물림 깊이감 */}
        <div
          className="absolute top-0 bottom-0 left-0 w-3"
          style={{
            background: 'linear-gradient(to right, rgba(12, 6, 18, 0.6), transparent)',
          }}
        />
      </div>
    </div>
  )
}
