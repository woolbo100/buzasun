'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { motion, useReducedMotion } from 'framer-motion'
import { Pause, Play } from 'lucide-react'

const VIDEO_SRC = '/video/baekdohwa-philosophy-web.mp4'
const POSTER_SRC = '/image/baekdohwa-philosophy-poster.webp'
const SEAL_SRC = '/image/baekdohwa-philosophy-seal.png'

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1]

export default function PhilosophySection() {
  const prefersReducedMotion = useReducedMotion()
  const videoContainerRef = useRef<HTMLDivElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)

  const [shouldLoadVideo, setShouldLoadVideo] = useState(false)
  const [isVideoReady, setIsVideoReady] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)
  const [hasEnded, setHasEnded] = useState(false)
  const [usePosterFallback, setUsePosterFallback] = useState(false)
  const [userPaused, setUserPaused] = useState(false)

  // prefers-reduced-motion 환경에서는 자동재생을 생략하고 완성된 정지 이미지를 즉시 표시
  useEffect(() => {
    if (prefersReducedMotion) {
      setUsePosterFallback(true)
    }
  }, [prefersReducedMotion])

  // IntersectionObserver 기반 지연 로딩 및 1회 자동재생 제어
  useEffect(() => {
    if (prefersReducedMotion || usePosterFallback) return
    const target = videoContainerRef.current
    if (!target) return

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (!entry) return

        if (entry.isIntersecting) {
          if (!shouldLoadVideo) {
            setShouldLoadVideo(true)
          }
          const video = videoRef.current
          if (video && !hasEnded && !userPaused) {
            const playPromise = video.play()
            if (playPromise && typeof playPromise.catch === 'function') {
              playPromise.catch(() => {
                // 모바일 자동재생 제한 또는 저전력 모드 시 대표 WebP 이미지로 자연스럽게 대체
                setUsePosterFallback(true)
              })
            }
          }
        } else {
          const video = videoRef.current
          if (video && !video.paused && !hasEnded) {
            video.pause()
          }
        }
      },
      { threshold: 0.25 }
    )

    observer.observe(target)
    return () => observer.disconnect()
  }, [prefersReducedMotion, usePosterFallback, shouldLoadVideo, hasEnded, userPaused])

  // 비디오 소스가 마운트된 직후 화면 안에 있으면 즉시 재생 시도
  useEffect(() => {
    if (!shouldLoadVideo || prefersReducedMotion || usePosterFallback || hasEnded || userPaused) return
    const video = videoRef.current
    if (!video) return

    const playPromise = video.play()
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setUsePosterFallback(true)
      })
    }
  }, [shouldLoadVideo, prefersReducedMotion, usePosterFallback, hasEnded, userPaused])

  const handleTogglePlay = () => {
    const video = videoRef.current
    if (!video || hasEnded || usePosterFallback) return

    if (video.paused) {
      setUserPaused(false)
      video.play().catch(() => setUsePosterFallback(true))
    } else {
      setUserPaused(true)
      video.pause()
    }
  }

  const revealProps = (delay: number, yOffset = 15, duration = 0.95) =>
    prefersReducedMotion
      ? {}
      : {
          initial: { opacity: 0, y: yOffset },
          whileInView: { opacity: 1, y: 0 },
          viewport: { once: true, amount: 0.2 as const },
          transition: { duration, delay, ease: EASE_OUT_EXPO },
        }

  return (
    <section
      id="philosophy"
      aria-label="백도화 철학"
      className="relative w-full overflow-hidden pt-[var(--main-gap-section-half)] pb-20 md:pb-32"
      style={{ background: 'transparent' }}
    >
      {/* 1. 백도화 철학 모션그래픽 작품형 컨테이너 영상 영역 (본문 폭 정렬, 16:9 비율 유지) */}
      <div className="container-premium relative z-10">
        <div
          ref={videoContainerRef}
          className="relative w-full max-w-[1360px] mx-auto aspect-video rounded-2xl md:rounded-[20px] bg-[#0d0814] border border-[rgba(212,178,167,0.22)] shadow-[0_24px_70px_rgba(0,0,0,0.6)] overflow-hidden"
        >
          {/* 재생 실패·모바일 자동재생 제한·prefers-reduced-motion 시 대표 WebP 이미지 표시 */}
          {usePosterFallback ? (
            <Image
              src={POSTER_SRC}
              alt="백도화 철학 금박 회화"
              fill
              priority={false}
              sizes="(max-width: 1440px) 100vw, 1360px"
              className="object-cover"
            />
          ) : (
            <video
              ref={videoRef}
              src={shouldLoadVideo ? VIDEO_SRC : undefined}
              muted
              playsInline
              preload="none"
              onLoadedData={() => setIsVideoReady(true)}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => {
                setHasEnded(true)
                setIsPlaying(false)
              }}
              onError={() => setUsePosterFallback(true)}
              className={`w-full h-full object-cover transition-opacity duration-700 ${
                isVideoReady ? 'opacity-100' : 'opacity-0'
              }`}
            />
          )}

          {/* 상·하단 가장자리만 은은하게 정돈하는 미세 그라데이션 */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-10 md:h-14"
            style={{
              background: 'linear-gradient(to bottom, rgba(10, 5, 20, 0.45) 0%, rgba(10, 5, 20, 0) 100%)',
            }}
          />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-12 md:h-16"
            style={{
              background: 'linear-gradient(to top, rgba(10, 5, 20, 0.55) 0%, rgba(10, 5, 20, 0) 100%)',
            }}
          />

          {/* 접근성을 위한 절제된 재생·정지 제어 (재생 중 또는 일시정지 상태에서만 표시) */}
          {!usePosterFallback && !hasEnded && shouldLoadVideo && (
            <button
              type="button"
              onClick={handleTogglePlay}
              aria-label={isPlaying ? '철학 영상 일시정지' : '철학 영상 재생'}
              className="absolute bottom-3 right-3 md:bottom-5 md:right-6 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#D4B2A7]/30 bg-[#0d0814]/60 backdrop-blur-sm text-[11px] tracking-[0.12em] text-[#D4B2A7]/85 hover:border-[#D4B2A7]/70 hover:text-[#F5E6D3] transition-colors duration-300"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-3 h-3" />
                  <span>정지</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3" />
                  <span>재생</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* 2~6. 철학 텍스트 및 백도화 낙관 영역 */}
      <div className="container-premium relative z-10 mt-14 md:mt-24">
        <div className="max-w-[900px] mx-auto px-2 sm:px-6 text-center flex flex-col items-center">
          {/* 2. 영문 철학 라벨 */}
          <motion.span
            {...revealProps(0, 12, 0.9)}
            className="block text-xs md:text-[13px] tracking-[0.38em] uppercase text-[var(--accent-gold)] opacity-85 font-medium mb-8 md:mb-10"
          >
            BAEKDOHWA PHILOSOPHY
          </motion.span>

          {/* 3. 철학 본문 문구 (3개 문단 순차 등장) */}
          <div className="space-y-7 md:space-y-9 text-[16px] sm:text-[18px] md:text-[21px] leading-[1.95] text-[#EDE6DA]/90 font-light break-keep">
            <motion.p {...revealProps(0.25, 14, 0.95)}>
              타고난 결을 읽는 것은 시작일 뿐입니다.
            </motion.p>

            <motion.p {...revealProps(0.5, 14, 0.95)}>
              나를 이해한다는 것은
              <br />
              정해진 운명에 나를 맞추는 것이 아니라,
              <br />
              내 안에 잠들어 있던 가능성을 발견하는 일입니다.
            </motion.p>

            <motion.p {...revealProps(0.75, 14, 0.95)}>
              누구나 저마다의 결을 지니고 태어나지만,
              <br />
              어떤 모습으로 피어날지는 스스로 선택할 수 있습니다.
            </motion.p>
          </div>

          {/* 4. 섬세한 금빛 장식선 */}
          <motion.div
            {...revealProps(1.0, 12, 0.9)}
            className="my-10 md:my-14 flex justify-center pointer-events-none select-none"
          >
            <img
              src="/image/baekdohwa-rose-gold-divider.png"
              alt=""
              aria-hidden="true"
              className="w-[170px] sm:w-[210px] md:w-[250px] max-w-full h-auto object-contain opacity-85"
            />
          </motion.div>

          {/* 5. 백도화 시그니처 선언 문구 */}
          <motion.p
            {...revealProps(1.25, 14, 1.05)}
            className="font-elegant font-semibold text-[26px] sm:text-[31px] md:text-[40px] leading-[1.6] tracking-[0.02em] break-keep"
            style={{
              color: 'var(--accent-gold)',
              textShadow: '0 0 30px rgba(212, 178, 167, 0.4), 0 0 10px rgba(0,0,0,0.3)',
            }}
          >
            숙명은 주어지지만,
            <br />
            운명은 선택하는 것이다.
          </motion.p>

          {/* 6. 붉은 백도화 낙관 */}
          <motion.div
            {...(prefersReducedMotion
              ? {}
              : {
                  initial: { opacity: 0, scale: 1.06 },
                  whileInView: { opacity: 1, scale: 1 },
                  viewport: { once: true, amount: 0.2 as const },
                  transition: { duration: 0.85, delay: 1.55, ease: EASE_OUT_EXPO },
                })}
            className="mt-10 md:mt-14 flex justify-center select-none pointer-events-none"
          >
            <Image
              src={SEAL_SRC}
              alt="백도화 낙관"
              width={120}
              height={120}
              className="w-[84px] h-[84px] sm:w-[96px] sm:h-[96px] md:w-[116px] md:h-[116px] object-contain"
            />
          </motion.div>
        </div>
      </div>
    </section>
  )
}
