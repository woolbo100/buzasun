import React from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { ArrowRight, ExternalLink, Sparkles } from 'lucide-react'
import type { ResolvedContentCta } from '@/lib/marketing-cta'

interface ContentCtaCardProps {
  cta: ResolvedContentCta
  contentSlug: string
}

const CTA_BADGE_LABELS: Record<ResolvedContentCta['type'], string> = {
  product: 'BAEKDOHWA SOLUTION',
  lumora_test: 'FREE TEST · LUMORA',
  internal_page: 'RECOMMENDED GUIDE',
  external_url: 'EXTERNAL LINK',
}

/**
 * 백도화 콘텐츠 공통 CTA 카드 컴포넌트.
 * - 기존 백도화 딥플럼·버건디·샴페인골드 글라스 디자인 시스템을 유지한다.
 * - 실제 상품 썸네일, 짧은 후킹 문구, 1~2문장 소개, 상품 보기 버튼의 가로형 구조로 전환율을 높인다.
 * - data-funnel-* 식별자를 제공하여 이벤트 수집과 즉시 연계한다.
 */
export default function ContentCtaCard({ cta, contentSlug }: ContentCtaCardProps) {
  const badge = cta.productLabel || CTA_BADGE_LABELS[cta.type]
  const hasThumbnail = Boolean(cta.imageUrl)

  const buttonClass =
    'inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-[#6E2334] hover:bg-[#842B40] text-[#FAF5EC] border border-[#C7A97A]/45 hover:border-[#C7A97A]/70 text-xs sm:text-sm font-bold tracking-wide transition-all duration-300 shadow-[0_8px_22px_rgba(110,35,52,0.38)] shrink-0 w-full md:w-auto'

  return (
    <section
      className="mb-8 md:mb-10 w-full rounded-[24px] bg-[linear-gradient(135deg,rgba(43,19,34,0.88)_0%,rgba(22,11,26,0.92)_100%)] backdrop-blur-md border border-[#C7A97A]/32 hover:border-[#C7A97A]/50 p-5 sm:p-6 md:p-7 shadow-[0_18px_42px_rgba(0,0,0,0.38)] transition-colors duration-300 group"
      data-funnel-cta-id={cta.trackingId}
      data-funnel-cta-type={cta.type}
      data-funnel-cta-source={cta.source}
      data-funnel-content-slug={contentSlug}
    >
      <div className="flex flex-col md:flex-row md:items-center gap-5 md:gap-7">
        {/* 좌측: 실제 상품 썸네일 */}
        {hasThumbnail && cta.imageUrl && (
          <Link
            href={cta.href}
            target={cta.isExternal ? '_blank' : undefined}
            rel={cta.isExternal ? 'noopener noreferrer' : undefined}
            className="relative w-full md:w-[220px] lg:w-[250px] aspect-[16/10] rounded-2xl overflow-hidden shrink-0 border border-[#C7A97A]/25 bg-[#120819] block"
            data-funnel-cta-click={cta.trackingId}
          >
            <Image
              src={cta.imageUrl}
              alt={cta.productLabel || cta.title}
              fill
              sizes="(max-width: 768px) 100vw, 250px"
              className="object-cover transition-transform duration-700 group-hover:scale-105"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#120819]/35 via-transparent to-transparent" />
          </Link>
        )}

        {/* 중앙: 상품 배지 + 후킹 문구 + 1~2문장 소개 */}
        <div className="flex-1 min-w-0 space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#3B0F1B]/80 border border-[#C7A97A]/30 text-[10px] sm:text-[11px] font-bold tracking-[0.14em] text-[#EBD5CD]">
            <Sparkles className="w-3 h-3 text-[#C7A97A]" />
            <span>{badge}</span>
          </div>
          <h3 className="text-lg sm:text-xl md:text-[22px] font-elegant font-bold text-[#FAF7F2] break-keep leading-snug pt-0.5">
            {cta.title}
          </h3>
          {cta.description && (
            <p className="text-[13.5px] sm:text-sm md:text-[15px] text-[#EDE6DA]/78 leading-relaxed break-keep max-w-2xl">
              {cta.description}
            </p>
          )}
        </div>

        {/* 우측: 상품 보기 버튼 */}
        <div className="shrink-0 md:pl-2">
          {cta.isExternal ? (
            <a
              href={cta.href}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass}
              data-funnel-cta-click={cta.trackingId}
            >
              <span>{cta.buttonLabel}</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          ) : (
            <Link
              href={cta.href}
              className={buttonClass}
              data-funnel-cta-click={cta.trackingId}
            >
              <span>{cta.buttonLabel}</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          )}
        </div>
      </div>
    </section>
  )
}
