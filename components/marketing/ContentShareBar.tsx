'use client'

import React, { useEffect, useState } from 'react'
import { Check, Link2, Share2 } from 'lucide-react'
import { copyTextToClipboard } from '@/lib/client/copy-text'
import { buildCanonicalShareUrlPure } from '@/lib/marketing-cta'

interface ContentShareBarProps {
  path: string
  title: string
  excerpt?: string
  contentSlug: string
}

/**
 * 비록 콘텐츠 공식 URL 공유 및 링크 복사 컴포넌트.
 * - 공식 도메인(https://www.baekdohwa.com)과 순수 게시글 경로만 공유한다.
 * - 개인정보나 불필요한 추적 파라미터(?ref, ?utm 등)는 포함하지 않는다.
 * - 모바일 Web Share API 지원 시 기본 공유와 링크 복사를 함께 제공한다.
 */
export default function ContentShareBar({
  path,
  title,
  excerpt,
  contentSlug,
}: ContentShareBarProps) {
  const [canNativeShare, setCanNativeShare] = useState(false)
  const [copied, setCopied] = useState(false)

  const canonicalUrl = buildCanonicalShareUrlPure(path)

  useEffect(() => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      setCanNativeShare(true)
    }
  }, [])

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(canonicalUrl)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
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
      className="mb-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/[0.03] border border-white/10 px-5 py-3.5"
      data-funnel-share-slug={contentSlug}
      data-funnel-share-path={path}
    >
      <p className="text-xs text-[#EDE6DA]/70 break-keep">
        이 기록이 도움이 되셨다면 가까운 분과 공식 링크로 나누어 보세요.
      </p>

      <div className="flex items-center gap-2">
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
  )
}
