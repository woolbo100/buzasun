'use client'

import { useEffect, useRef } from 'react'
import Image from 'next/image'
import { motion, useReducedMotion } from 'framer-motion'
import Reveal from './Reveal'
import { baekdohwaPhilosophyBrush } from '@/lib/philosophy-brush-data'
import './philosophy-motion.css'

const ASSET_BASE = '/images/philosophy'
const SEAL_SRC = '/image/baekdohwa-philosophy-seal.png'

const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1]
const BRUSH_LEAD_IN_MS = 470
const WRITING_TIME_SCALE = 1.4

let cachedRevealsAt: Uint8Array | null = null

function getRevealsAt(): Uint8Array {
  if (cachedRevealsAt) return cachedRevealsAt
  const packed = atob(baekdohwaPhilosophyBrush.runs)
  const reveal = new Uint8Array(baekdohwaPhilosophyBrush.width * baekdohwaPhilosophyBrush.height)
  let pixel = 0
  for (let i = 0; i < packed.length; i += 3) {
    const length = packed.charCodeAt(i) + (packed.charCodeAt(i + 1) << 8)
    reveal.fill(packed.charCodeAt(i + 2), pixel, pixel + length)
    pixel += length
  }
  if (pixel !== reveal.length) {
    throw new Error('Invalid Baekdohwa stroke mask.')
  }
  cachedRevealsAt = reveal
  return reveal
}

function waitForImage(img: HTMLImageElement): Promise<void> {
  if (img.complete && img.naturalWidth > 0) {
    return typeof img.decode === 'function' ? img.decode().catch(() => undefined) : Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    const onLoad = () => {
      cleanup()
      if (typeof img.decode === 'function') {
        img.decode().then(resolve, () => resolve())
      } else {
        resolve()
      }
    }
    const onError = () => {
      cleanup()
      reject(new Error(`Failed to load ${img.src}`))
    }
    const cleanup = () => {
      img.removeEventListener('load', onLoad)
      img.removeEventListener('error', onError)
    }
    img.addEventListener('load', onLoad, { once: true })
    img.addEventListener('error', onError, { once: true })
  })
}

export default function PhilosophySection() {
  const prefersReducedMotion = useReducedMotion()
  const motionRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const container = motionRef.current
    if (!container) return

    const canvas = container.querySelector<HTMLCanvasElement>('.pm-ink')
    const ink = container.querySelector<HTMLImageElement>('.pm-ink-final')
    if (!canvas || !ink) return

    const context = canvas.getContext('2d')
    if (!context) return

    let revealsAt: Uint8Array
    try {
      revealsAt = getRevealsAt()
    } catch {
      return
    }

    const mask = document.createElement('canvas')
    mask.width = canvas.width
    mask.height = canvas.height
    const maskContext = mask.getContext('2d')
    if (!maskContext) return

    const maskPixels = maskContext.createImageData(mask.width, mask.height)
    const alpha = maskPixels.data
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sceneImages = Array.from(container.querySelectorAll<HTMLImageElement>('.pm-scene img'))

    let cancelled = false
    let started = false
    let rafId: number | null = null
    let observer: IntersectionObserver | null = null

    const ready = Promise.all(sceneImages.map(waitForImage)).then(
      () => true,
      () => false
    )

    function renderFrame(frame: number) {
      if (!context || !maskContext || !canvas || !ink) return
      for (let i = 0, j = 3; i < revealsAt.length; i++, j += 4) {
        const target = revealsAt[i]
        alpha[j] = target === 255 ? 0 : target < frame ? 255 : target === frame ? 168 : 0
      }
      maskContext.putImageData(maskPixels, 0, 0)

      context.clearRect(0, 0, canvas.width, canvas.height)
      context.drawImage(ink, 0, 0)
      context.globalCompositeOperation = 'destination-in'
      context.drawImage(mask, 0, 0)
      context.globalCompositeOperation = 'source-over'

      const tip = baekdohwaPhilosophyBrush.tips[frame]
      if (!tip || tip.length !== 3) return
      const [x, y, strength] = tip
      if (!strength) return
      const glow = context.createRadialGradient(x, y, 0, x, y, 19)
      glow.addColorStop(0, `rgba(255, 238, 204, ${strength * 0.91})`)
      glow.addColorStop(0.25, `rgba(255, 225, 172, ${strength * 0.48})`)
      glow.addColorStop(0.62, `rgba(249, 208, 143, ${strength * 0.16})`)
      glow.addColorStop(1, 'rgba(249, 208, 143, 0)')
      context.fillStyle = glow
      context.fillRect(x - 19, y - 19, 38, 38)
    }

    function resetMotion() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
      if (observer) {
        observer.disconnect()
        observer = null
      }
      started = false
      delete container!.dataset.state
      container!.classList.remove('pm-has-run')
      ink!.hidden = true
      canvas!.hidden = false
      context!.clearRect(0, 0, canvas!.width, canvas!.height)
    }

    async function start() {
      if (started || cancelled) return
      started = true
      if (motionPreference.matches || !(await ready) || motionPreference.matches || cancelled) {
        return
      }
      container!.dataset.state = 'playing'
      container!.classList.add('pm-has-run')
      const startTime = performance.now()
      let last = -1

      const tick = (now: number) => {
        if (cancelled) return
        const elapsed = now - startTime
        const brushTime =
          elapsed <= BRUSH_LEAD_IN_MS
            ? elapsed
            : BRUSH_LEAD_IN_MS + (elapsed - BRUSH_LEAD_IN_MS) / WRITING_TIME_SCALE
        const frame = Math.floor((brushTime * baekdohwaPhilosophyBrush.fps) / 1000)
        if (frame >= baekdohwaPhilosophyBrush.last || motionPreference.matches) {
          ink!.hidden = false
          canvas!.hidden = true
          container!.dataset.state = 'complete'
          rafId = null
          return
        }
        if (frame !== last) {
          renderFrame(frame)
          last = frame
        }
        rafId = requestAnimationFrame(tick)
      }

      rafId = requestAnimationFrame(tick)
    }

    function observeAndPlay() {
      resetMotion()
      if (motionPreference.matches) return

      if (!('IntersectionObserver' in window)) {
        start()
        return
      }

      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting || entry.intersectionRatio < 0.18) continue
            observer?.disconnect()
            observer = null
            start()
            break
          }
        },
        { threshold: 0.18 }
      )
      observer.observe(container!)
    }

    // 페이지 최초 진입·새로고침·다른 페이지에서 메인 복귀 시 상태 초기화 후 감시 시작
    observeAndPlay()

    // 브라우저 뒤로가기 캐시(bfcache)로 메인 복귀 시에도 재생 상태 초기화
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        observeAndPlay()
      }
    }
    window.addEventListener('pageshow', handlePageShow)

    return () => {
      cancelled = true
      window.removeEventListener('pageshow', handlePageShow)
      resetMotion()
    }
  }, [])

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
      {/* 1. 섹션 도입부 + 백도화 철학 이미지 웹 모션 영역 */}
      <div className="container-premium relative z-10">
        {/* 섹션 헤더 (메인 페이지 공통 배지·제목·설명 규격 통일) */}
        <div className="text-center mb-[var(--main-gap-title-gallery)]">
          <Reveal delayMs={100}>
            <div className="mb-6 inline-block">
              <div
                className="rounded-full p-[1px]"
                style={{
                  background: 'linear-gradient(135deg, var(--accent-gold), #D4B2A7)',
                  boxShadow: '0 2px 8px rgba(212, 178, 167, 0.12)',
                }}
              >
                <p
                  className="px-6 py-2 rounded-full"
                  style={{
                    color: '#f3eefe',
                    letterSpacing: '0.2em',
                    fontSize: '0.8rem',
                    fontWeight: 500,
                    background: 'rgba(59, 15, 27, 0.5)',
                  }}
                >
                  백도화의 철학
                </p>
              </div>
            </div>
          </Reveal>

          <Reveal delayMs={200}>
            <div className="flex flex-col items-center justify-center gap-4 mb-8">
              <h2 className="text-[27px] md:text-[43px] lg:text-[54px] font-elegant font-bold text-[#F5F5F5] leading-[1.3] md:leading-[1.3] lg:leading-[1.3] break-keep">
                타고난 결을 읽는 것은
                <br />
                시작일 뿐입니다.
              </h2>
            </div>
          </Reveal>

          <Reveal delayMs={300}>
            <p className="text-base md:text-lg max-w-3xl mx-auto text-[#EDE6DA] opacity-80 leading-relaxed break-keep">
              나를 이해하는 순간, 삶을 바라보는 시선이 달라집니다.
              <br />
              주어진 숙명 위에서 나만의 이야기를 써 내려갑니다.
            </p>
          </Reveal>
        </div>

        {/* 3:1 비율 웹 모션 배너 (로즈플럼 배경 + 햇살 + 금박 + 꽃가지·꽃잎 + 붓글씨 캘리그라피) */}
        <div
          ref={motionRef}
          className="philosophy-motion rounded-2xl md:rounded-[20px] ring-1 ring-[rgba(212,178,167,0.22)] shadow-[0_24px_70px_rgba(0,0,0,0.6)]"
          data-philosophy-motion
          role="img"
          aria-label="백도화 철학. 다시, 나의 길을 쓰다."
        >
          <img
            className="pm-poster"
            src={`${ASSET_BASE}/baekdohwa-philosophy-poster.webp`}
            width={2172}
            height={724}
            alt="백도화 철학. 다시, 나의 길을 쓰다."
          />
          <div className="pm-scene" aria-hidden="true">
            <img
              className="pm-background"
              src={`${ASSET_BASE}/baekdohwa-philosophy-background.png`}
              alt=""
            />
            <div className="pm-sun" />
            <img
              className="pm-foil"
              src={`${ASSET_BASE}/baekdohwa-philosophy-gold-flow.png`}
              alt=""
            />
            <img
              className="pm-foil pm-foil-shine"
              src={`${ASSET_BASE}/baekdohwa-philosophy-gold-flow.png`}
              alt=""
            />
            <div className="pm-branch">
              <img src={`${ASSET_BASE}/baekdohwa-philosophy-flower.png`} alt="" />
              <img
                className="pm-flower-shine"
                src={`${ASSET_BASE}/baekdohwa-philosophy-flower.png`}
                alt=""
              />
            </div>
            <img
              className="pm-petal pm-petal-one"
              src={`${ASSET_BASE}/baekdohwa-philosophy-petal-1.png`}
              alt=""
            />
            <img
              className="pm-petal pm-petal-two"
              src={`${ASSET_BASE}/baekdohwa-philosophy-petal-2.png`}
              alt=""
            />
            <canvas className="pm-ink" width={900} height={364} />
            <img
              className="pm-ink pm-ink-final"
              src={`${ASSET_BASE}/baekdohwa-philosophy-calligraphy.png`}
              alt=""
              hidden
            />
          </div>
        </div>
      </div>

      {/* 2~5. 철학 텍스트 및 백도화 낙관 영역 */}
      <div className="container-premium relative z-10 mt-14 md:mt-20">
        <div className="max-w-[900px] mx-auto px-2 sm:px-6 text-center flex flex-col items-center">
          {/* 2. 철학 본문 문구 (2개 문단 순차 등장) */}
          <div className="space-y-7 md:space-y-9 text-[16px] sm:text-[18px] md:text-[21px] leading-[1.95] text-[#EDE6DA]/90 font-light break-keep">
            <motion.p {...revealProps(0.15, 14, 0.95)}>
              나를 이해한다는 것은
              <br />
              정해진 운명에 나를 맞추는 것이 아니라,
              <br />
              내 안에 잠들어 있던 가능성을 발견하는 일입니다.
            </motion.p>

            <motion.p {...revealProps(0.4, 14, 0.95)}>
              누구나 저마다의 결을 지니고 태어나지만,
              <br />
              어떤 모습으로 피어날지는 스스로 선택할 수 있습니다.
            </motion.p>
          </div>

          {/* 3. 섬세한 금빛 장식선 */}
          <motion.div
            {...revealProps(0.65, 12, 0.9)}
            className="my-10 md:my-14 flex justify-center pointer-events-none select-none"
          >
            <img
              src="/image/baekdohwa-rose-gold-divider.png"
              alt=""
              aria-hidden="true"
              className="w-[170px] sm:w-[210px] md:w-[250px] max-w-full h-auto object-contain opacity-85"
            />
          </motion.div>

          {/* 4. 백도화 시그니처 선언 문구 */}
          <motion.p
            {...revealProps(0.9, 14, 1.05)}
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

          {/* 5. 붉은 백도화 낙관 */}
          <motion.div
            {...(prefersReducedMotion
              ? {}
              : {
                  initial: { opacity: 0, scale: 1.06 },
                  whileInView: { opacity: 1, scale: 1 },
                  viewport: { once: true, amount: 0.2 as const },
                  transition: { duration: 0.85, delay: 1.2, ease: EASE_OUT_EXPO },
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
