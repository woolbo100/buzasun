import React from 'react'
import Link from 'next/link'
import {
  isExternalHrefPure,
  sanitizeSafeHrefPure,
  sanitizeSafeImageSrcPure,
} from '../lib/marketing-cta'

interface MarkdownRendererProps {
  content: string
  isLight?: boolean
}

export interface ParsedMarkdownImage {
  alt: string
  src: string
  caption: string | null
}

/**
 * 단독 행 Markdown 이미지 문법 파서.
 * - 지원 형식:
 *   ![대체 텍스트](/image/birok/example-01.webp)
 *   ![대체 텍스트](/image/birok/example-01.webp "선택적 이미지 캡션")
 * - 위험한 URL 스킴(javascript:, data: 등)은 차단한다.
 */
export function parseMarkdownImageLinePure(line: string): ParsedMarkdownImage | null {
  const trimmed = line.trim()
  const match = /^!\[([^\]]*)\]\((\S+?)(?:\s+"([^"]+)")?\)$/.exec(trimmed)
  if (!match) return null

  const alt = match[1].trim()
  const safeSrc = sanitizeSafeImageSrcPure(match[2])
  if (!safeSrc) return null

  const caption = match[3] ? match[3].trim() : null
  return {
    alt,
    src: safeSrc,
    caption: caption || null,
  }
}

export default function MarkdownRenderer({ content, isLight = false }: MarkdownRendererProps) {
  if (!content) return null

  const lines = content.split(/\r?\n/)

  // 인라인 스타일(**굵은 글씨** 및 [링크 텍스트](URL)) 안전 파서 — 임의 HTML 미실행
  const parseInlineStyles = (text: string): React.ReactNode => {
    const tokenPattern = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
    const parts: React.ReactNode[] = []
    let lastIndex = 0
    let match: RegExpExecArray | null

    while ((match = tokenPattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parts.push(text.substring(lastIndex, match.index))
      }

      if (match[1] !== undefined) {
        // **굵은 글씨**
        parts.push(
          <strong
            key={`b-${match.index}`}
            className={
              isLight
                ? 'text-[#800C2C] font-extrabold'
                : 'text-[#E6BE8A] font-bold text-shadow-gold'
            }
          >
            {match[1]}
          </strong>
        )
      } else if (match[2] !== undefined && match[3] !== undefined) {
        // [텍스트](URL)
        const label = match[2]
        const safeHref = sanitizeSafeHrefPure(match[3])
        if (!safeHref) {
          // 위험한 URL(javascript:, data: 등)은 링크로 렌더링하지 않고 일반 텍스트만 출력
          parts.push(label)
        } else if (isExternalHrefPure(safeHref)) {
          parts.push(
            <a
              key={`a-${match.index}`}
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className={
                isLight
                  ? 'text-[#800C2C] underline decoration-[#BA8D7E] underline-offset-4 hover:text-[#5B081F] font-semibold transition-colors break-words'
                  : 'text-[#E6BE8A] underline decoration-[#E6BE8A]/60 underline-offset-4 hover:text-white font-semibold transition-colors break-words'
              }
            >
              {label}
            </a>
          )
        } else {
          parts.push(
            <Link
              key={`l-${match.index}`}
              href={safeHref}
              className={
                isLight
                  ? 'text-[#800C2C] underline decoration-[#BA8D7E] underline-offset-4 hover:text-[#5B081F] font-semibold transition-colors break-words'
                  : 'text-[#E6BE8A] underline decoration-[#E6BE8A]/60 underline-offset-4 hover:text-white font-semibold transition-colors break-words'
              }
            >
              {label}
            </Link>
          )
        }
      }

      lastIndex = tokenPattern.lastIndex
    }

    if (lastIndex < text.length) {
      parts.push(text.substring(lastIndex))
    }

    return parts.length > 0 ? parts : text
  }

  const elements: React.ReactNode[] = []

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx]
    const trimmed = line.trim()

    // 빈 줄 처리 (단락 사이 여백용)
    if (trimmed === '') {
      elements.push(<div key={idx} className="h-4" />)
      continue
    }

    // 구분선 (--- 또는 ***)
    if (trimmed === '---' || trimmed === '***') {
      elements.push(
        <hr
          key={idx}
          className={
            isLight
              ? 'my-8 border-t border-[#BA8D7E]/30'
              : 'my-8 border-t border-white/15'
          }
        />
      )
      continue
    }

    // 본문 이미지 (![alt](url) 또는 ![alt](url "캡션"))
    if (trimmed.startsWith('![')) {
      const parsedImg = parseMarkdownImageLinePure(trimmed)
      if (parsedImg) {
        elements.push(
          <figure key={idx} className="my-8 w-full">
            <div
              className={
                isLight
                  ? 'w-full overflow-hidden rounded-2xl border border-[#BA8D7E]/25 bg-[#F4E3D7]/60 shadow-[0_10px_28px_rgba(45,10,30,0.08)]'
                  : 'w-full overflow-hidden rounded-2xl border border-white/15 bg-white/5 shadow-lg'
              }
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={parsedImg.src}
                alt={parsedImg.alt}
                loading="lazy"
                decoding="async"
                className="block w-full max-w-full h-auto object-contain"
              />
            </div>
            {parsedImg.caption && (
              <figcaption
                className={
                  isLight
                    ? 'mt-2.5 text-center text-xs md:text-sm text-[#7A5B52] break-keep'
                    : 'mt-2.5 text-center text-xs md:text-sm text-white/60 break-keep'
                }
              >
                {parsedImg.caption}
              </figcaption>
            )}
          </figure>
        )
      }
      // 위험한 이미지 URL이면 조용히 무시하고 스크립트/HTML 실행 차단
      continue
    }

    // 인용문 (> 인용 내용)
    if (trimmed.startsWith('> ')) {
      elements.push(
        <blockquote
          key={idx}
          className={
            isLight
              ? 'my-5 border-l-4 border-[#BA8D7E] bg-white/45 rounded-r-xl px-4 py-3 text-sm md:text-base text-[#4A352F] italic leading-relaxed break-keep'
              : 'my-5 border-l-4 border-[#E6BE8A]/60 bg-white/5 rounded-r-xl px-4 py-3 text-sm md:text-base text-[#EDE6DA]/90 italic leading-relaxed break-keep'
          }
        >
          {parseInlineStyles(trimmed.slice(2))}
        </blockquote>
      )
      continue
    }

    // 소제목 H3 (### 소제목)
    if (trimmed.startsWith('### ')) {
      elements.push(
        <h4
          key={idx}
          className={
            isLight
              ? 'text-base md:text-lg font-bold text-[#2D0A1E] mt-6 mb-3 tracking-wider font-elegant border-l-2 border-[#BA8D7E]/50 pl-3'
              : 'text-base md:text-lg font-bold text-white mt-6 mb-3 tracking-wider font-elegant border-l-2 border-[#E6BE8A]/40 pl-3'
          }
        >
          {parseInlineStyles(trimmed.slice(4))}
        </h4>
      )
      continue
    }

    // 중간제목 H2 (## 중간제목)
    if (trimmed.startsWith('## ')) {
      elements.push(
        <h3
          key={idx}
          className={
            isLight
              ? 'text-xl md:text-2xl font-bold text-[#9E6D5B] mt-10 mb-5 tracking-wide font-elegant'
              : 'text-xl md:text-2xl font-bold text-[#E6BE8A] mt-10 mb-5 tracking-wide font-elegant'
          }
        >
          {parseInlineStyles(trimmed.slice(3))}
        </h3>
      )
      continue
    }

    // 큰제목 H1 (# 큰제목)
    if (trimmed.startsWith('# ')) {
      elements.push(
        <h2
          key={idx}
          className={
            isLight
              ? 'text-2xl md:text-3xl font-bold text-[#2D0A1E] mt-12 mb-6 tracking-widest font-elegant'
              : 'text-2xl md:text-3xl font-bold text-white mt-12 mb-6 tracking-widest font-elegant'
          }
        >
          {parseInlineStyles(trimmed.slice(2))}
        </h2>
      )
      continue
    }

    // 리스트 아이템 (- 목록 또는 * 목록)
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      elements.push(
        <ul
          key={idx}
          className={
            isLight
              ? 'list-none pl-4 my-2 text-sm md:text-base text-[#4A352F] leading-relaxed font-normal flex gap-2'
              : 'list-none pl-4 my-2 text-sm md:text-base text-[#EDE6DA]/80 leading-relaxed font-light flex gap-2'
          }
        >
          <span className={isLight ? 'text-[#BA8D7E] select-none' : 'text-[#E6BE8A] select-none'}>✦</span>
          <li className="break-keep">{parseInlineStyles(trimmed.slice(2))}</li>
        </ul>
      )
      continue
    }

    // 일반 문장 단락
    elements.push(
      <p
        key={idx}
        className={
          isLight
            ? 'text-sm md:text-base text-[#4A352F] leading-relaxed mb-4 break-keep font-normal whitespace-pre-wrap'
            : 'text-sm md:text-base text-[#EDE6DA]/85 leading-relaxed mb-4 break-keep font-light whitespace-pre-wrap'
        }
      >
        {parseInlineStyles(line)}
      </p>
    )
  }

  return <div className="bicheop-markdown-viewer font-sans">{elements}</div>
}
