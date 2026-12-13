'use client'

import React, { useEffect, useState } from 'react'
import { Check, Link2, Share2 } from 'lucide-react'
import { copyTextToClipboard } from '@/lib/client/copy-text'
import {
  ensureKakaoSdkInitialized,
  getKakaoJavascriptKey,
  shareViaKakaoFeed,
} from '@/lib/client/kakao-share'
import {
  buildCanonicalShareUrlPure,
  buildKakaoFeedSharePayloadPure,
} from '@/lib/marketing-cta'

interface ContentShareBarProps {
  path: string
  title: string
  excerpt?: string
  imageUrl?: string | null
  contentSlug?: string
  buttonLabel?: string
}

/**
 * 콘텐츠 공식 URL 공유 및 링크 복사 공통 컴포넌트.
 * - 공식 도메인(https://www.baekdohwa.com)과 순수 경로만 공유한다.
 * - 개인정보나 불필요한 추적 파라미터(?ref, ?utm 등)는 포함하지 않는다.
 * - 카카오톡 공유(PC·모바일), 모바일 기본 공유(Web Share API), 공식 링크 복사를 지원한다.
 * - 비록 게시글뿐 아니라 향후 리포트·전자책·번들·실물 상품 상세페이지에서도 재사용할 수 있다.
 */
export default function ContentShareBar({
  path,
  title,
  excerpt,
  imageUrl,
  contentSlug,
  buttonLabel = '콘텐츠 보기',
}: ContentShareBarProps) {
  const [canNativeShare, setCanNativeShare] = useState(false)
  const [copied, setCopied] = useState(false)
  const [kakaoBusy, setKakaoBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const hasKakaoKey = Boolean(getKakaoJavascriptKey())
  const canonicalUrl = buildCanonicalShareUrlPure(path)

  useEffect(() => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      setCanNativeShare(true)
    }
  }, [])

  // 환경변수가 설정된 경우 공유 바가 렌더링된 페이지에서만 카카오 SDK를 지연 로드한다.
  useEffect(() => {
    if (!hasKakaoKey) return
    void ensureKakaoSdkInitialized()
  }, [hasKakaoKey])

  const showTempNotice = (message: string) => {
    setNotice(message)
    window.setTimeout(() => {
      setNotice((prev) => (prev === message ? null : prev))
    }, 3200)
  }

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(canonicalUrl)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    }
    return ok
  }

  const handleKakaoShare = async () => {
    if (kakaoBusy) return
    setKakaoBusy(true)
    try {
      const payload = buildKakaoFeedSharePayloadPure({
        path,
        title,
        description: excerpt || title,
        imageUrl,
        buttonLabel,
      })

      const result = await shareViaKakaoFeed(payload)
      if (!result.ok) {
        const copiedOk = await handleCopy()
        if (copiedOk) {
          showTempNotice('카카오톡 공유를 불러오지 못해 공식 링크를 복사했습니다.')
        }
      }
    } finally {
      setKakaoBusy(false)
    }
  }

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      await handleCopy()
      return
    }
    try {
      await navigator.share({
        title,
        text: excerpt || title,
        url: canonicalUrl,
      })
    } catch {
      // 사용자가 공유 창을 닫은 경우 조용히 무시
    }
  }

  return (
    <div
      className="mb-10 rounded-2xl bg-white/[0.03] border border-white/10 px-5 py-3.5"
      data-funnel-share-slug={contentSlug || undefined}
      data-funnel-share-path={path}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#EDE6DA]/70 break-keep">
          이 기록이 도움이 되셨다면 가까운 분과 공식 링크로 나누어 보세요.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {hasKakaoKey && (
            <button
              type="button"
              onClick={handleKakaoShare}
              disabled={kakaoBusy}
              data-funnel-share-action="kakao"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#FEE500] hover:bg-[#F5DC00] disabled:opacity-60 text-xs font-semibold text-[#191919] transition-colors shadow-sm"
            >
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                className="w-3.5 h-3.5 fill-current shrink-0"
              >
                <path d="M12 3C6.48 3 2 6.58 2 11c0 2.83 1.85 5.31 4.63 6.72-.15.54-.95 3.47-.98 3.69 0 0-.02.16.08.22.1.06.22.02.22.02.29-.04 3.38-2.21 3.91-2.59.69.1 1.4.15 2.14.15 5.52 0 10-3.58 10-8s-4.48-8-10-8Z" />
              </svg>
              <span>{kakaoBusy ? '연결 중...' : '카카오톡 공유'}</span>
            </button>
          )}

          {canNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              data-funnel-share-action="native"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#6E2334]/85 hover:bg-[#842B40] border border-[#C7A97A]/40 text-xs font-semibold text-[#FAF5EC] transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>공유하기</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCopy}
            data-funnel-share-action="copy"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/5 hover:bg-white/15 border border-white/15 text-xs font-semibold text-[#FAF5EC] transition-colors"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-300" />
                <span className="text-emerald-200">공식 링크 복사됨</span>
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5 text-[#DFC295]" />
                <span>링크 복사</span>
              </>
            )}
          </button>
        </div>
      </div>

      {notice && (
        <p className="mt-2.5 text-[11px] text-[#DFC295] break-keep" role="status">
          {notice}
        </p>
      )}
    </div>
  )
}
