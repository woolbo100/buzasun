'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { X, Check } from 'lucide-react'
import {
  markPopupHiddenTodayKst,
  markPopupSeenInSession,
  resolvePopupPageKey,
  shouldShowPopupForVisitor,
  type PublicEventPopup,
} from '@/lib/event-promotion'

export default function EventPopupModal() {
  const pathname = usePathname()
  const router = useRouter()
  const [popup, setPopup] = useState<PublicEventPopup | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [hideTodayChecked, setHideTodayChecked] = useState(false)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)

  const pageKey = resolvePopupPageKey(pathname)

  // 제외 페이지 또는 비대상 페이지로 이동 시 즉시 닫기
  useEffect(() => {
    if (!pageKey) {
      setIsOpen(false)
      setPopup(null)
      return
    }

    let cancelled = false
    let observer: MutationObserver | null = null

    const showWhenReady = (candidate: PublicEventPopup) => {
      if (cancelled) return
      const canShowNow = () => {
        if (typeof document === 'undefined') return true
        return !document.documentElement.classList.contains('pc-door-pending')
      }

      const openIfEligible = () => {
        if (cancelled) return
        if (
          !shouldShowPopupForVisitor(
            candidate.id,
            window.localStorage,
            window.sessionStorage
          )
        ) {
          return
        }
        setPopup(candidate)
        setHideTodayChecked(false)
        setIsOpen(true)
      }

      if (canShowNow()) {
        openIfEligible()
      } else if (typeof MutationObserver !== 'undefined') {
        observer = new MutationObserver(() => {
          if (canShowNow()) {
            observer?.disconnect()
            observer = null
            openIfEligible()
          }
        })
        observer.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['class'],
        })
      }
    }

    async function loadPopup() {
      try {
        const res = await fetch(`/api/event-popup?page=${pageKey}`, { cache: 'no-store' })
        if (!res.ok) return
        const json = await res.json().catch(() => null)
        if (!cancelled && json?.ok && json.popup) {
          showWhenReady(json.popup as PublicEventPopup)
        }
      } catch {
        // 팝업 조회 실패 시 페이지 이용에 지장 없도록 무시
      }
    }

    loadPopup()

    return () => {
      cancelled = true
      if (observer) {
        observer.disconnect()
        observer = null
      }
    }
  }, [pageKey])

  const handleClose = useCallback(() => {
    if (popup) {
      const localStore = typeof window !== 'undefined' ? window.localStorage : null
      const sessionStore = typeof window !== 'undefined' ? window.sessionStorage : null
      if (popup.hide_today_enabled && hideTodayChecked) {
        markPopupHiddenTodayKst(popup.id, localStore, sessionStore)
      } else {
        markPopupSeenInSession(popup.id, sessionStore)
      }
    }
    setIsOpen(false)
  }, [popup, hideTodayChecked])

  // 열림 시 스크롤 잠금 및 닫힘/언마운트 시 원상 복구 + ESC 키 닫기 지원
  useEffect(() => {
    if (!isOpen) return

    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        handleClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    // 키보드 접근성을 위해 닫기 버튼으로 포커스 이동
    const rafId = requestAnimationFrame(() => {
      closeButtonRef.current?.focus()
    })

    return () => {
      cancelAnimationFrame(rafId)
      window.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = prevOverflow
    }
  }, [isOpen, handleClose])

  if (!isOpen || !popup || !popup.pc_image_url) {
    return null
  }

  const linkUrl = popup.link_url?.trim() || null
  const isInternalLink = Boolean(linkUrl && linkUrl.startsWith('/') && !linkUrl.startsWith('//'))

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (popup.hide_today_enabled && hideTodayChecked) {
      markPopupHiddenTodayKst(popup.id, window.localStorage, window.sessionStorage)
    } else {
      markPopupSeenInSession(popup.id, window.sessionStorage)
    }
    setIsOpen(false)
    if (isInternalLink && linkUrl) {
      e.preventDefault()
      router.push(linkUrl)
    }
  }

  const imageElement = (
    <picture className="block">
      {popup.mobile_image_url && (
        <source media="(max-width: 767px)" srcSet={popup.mobile_image_url} />
      )}
      <img
        src={popup.pc_image_url}
        alt={popup.alt_text || popup.name}
        className="block w-auto h-auto max-w-full max-h-[calc(88vh-60px)] mx-auto object-contain"
        decoding="async"
      />
    </picture>
  )

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={popup.name}
      data-testid="event-popup-modal"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-[3px]"
      onClick={handleClose}
    >
      <div
        className="relative flex flex-col w-auto max-w-[min(92vw,480px)] max-h-[90vh] rounded-2xl overflow-hidden bg-[#1B0D2C] border border-[#D4B2A7]/35 shadow-[0_28px_80px_rgba(0,0,0,0.75),0_0_36px_rgba(110,35,52,0.3)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 우측 상단 닫기(X) 버튼 */}
        <button
          ref={closeButtonRef}
          type="button"
          onClick={handleClose}
          aria-label="팝업 닫기"
          className="absolute top-3 right-3 z-20 w-9 h-9 rounded-full flex items-center justify-center bg-[#2A1038]/85 hover:bg-[#6E2334] text-[#FAF8F3] border border-[#D4B2A7]/40 shadow-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4B2A7]"
        >
          <X className="w-4 h-4" />
        </button>

        {/* 이미지 영역 (원본 비율 유지, 화면 높이 초과 방지) */}
        <div className="bg-[#12081F] flex items-center justify-center overflow-hidden">
          {linkUrl ? (
            <a
              href={linkUrl}
              target={isInternalLink ? undefined : '_blank'}
              rel={isInternalLink ? undefined : 'noopener noreferrer'}
              onClick={handleLinkClick}
              aria-label={popup.alt_text || popup.name}
              className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D4B2A7]"
            >
              {imageElement}
            </a>
          ) : (
            imageElement
          )}
        </div>

        {/* 하단 제어 바 (플럼·버건디·골드 계열) */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 bg-[#221034] border-t border-[#D4B2A7]/20 text-xs sm:text-sm shrink-0">
          {popup.hide_today_enabled ? (
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none py-1 text-[#EDE6DA]/85 hover:text-[#FAF8F3] transition-colors">
              <span className="relative inline-flex items-center justify-center shrink-0">
                <input
                  type="checkbox"
                  checked={hideTodayChecked}
                  onChange={(e) => setHideTodayChecked(e.target.checked)}
                  className="sr-only peer"
                />
                <span
                  aria-hidden="true"
                  className="w-[18px] h-[18px] rounded-[5px] border border-[#D4B2A7]/65 bg-[#140921] flex items-center justify-center transition-all duration-150 peer-checked:bg-[#E5C6B4] peer-checked:border-[#F3DEC9] peer-focus-visible:ring-2 peer-focus-visible:ring-[#E8CBB9] peer-focus-visible:ring-offset-1 peer-focus-visible:ring-offset-[#221034]"
                >
                  {hideTodayChecked && (
                    <Check className="w-3.5 h-3.5 text-[#1B0D2C] stroke-[3]" />
                  )}
                </span>
              </span>
              <span>오늘 하루 보지 않기</span>
            </label>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={handleClose}
            className="px-3.5 py-1.5 rounded-lg bg-[#6E2334] hover:bg-[#842B40] text-[#FAF8F3] border border-[#D4B2A7]/30 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4B2A7]"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  )
}
