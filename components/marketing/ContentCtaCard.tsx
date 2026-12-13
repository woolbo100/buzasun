import React from 'react'
import Link from 'next/link'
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
 * - 기존 백도화 딥플럼·샴페인골드 디자인 시스템을 유지한다.
 * - data-funnel-* 식별자를 제공하여 STEP 17 이벤트 수집과 즉시 연계할 수 있다.
 * - 클릭만으로 마케팅 수신 동의를 변경하지 않는다.
 */
export default function ContentCtaCard({ cta, contentSlug }: ContentCtaCardProps) {
  const badge = CTA_BADGE_LABELS[cta.type]

  const buttonClass =
    'inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[#6E2334] hover:bg-[#842B40] text-[#FAF5EC] border border-[#C7A97A]/50 text-xs sm:text-sm font-bold tracking-wide transition-all duration-300 shadow-[0_8px_20px_rgba(110,35,52,0.35)] shrink-0'

  return (
    <section
      className="mb-12 rounded-[24px] bg-[linear-gradient(135deg,rgba(43,19,34,0.92),rgba(24,11,26,0.95))] border border-[#C7A97A]/35 p-6 sm:p-8 shadow-[0_18px_40px_rgba(0,0,0,0.35)]"
      data-funnel-cta-id={cta.trackingId}
      data-funnel-cta-type={cta.type}
      data-funnel-cta-source={cta.source}
      data-funnel-content-slug={contentSlug}
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-[0.22em] text-[#DFC295] uppercase">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{badge}</span>
          </div>
          <h3 className="text-lg sm:text-xl font-elegant font-bold text-[#FAF5EC] break-keep leading-snug">
            {cta.title}
          </h3>
          {cta.description && (
            <p className="text-xs sm:text-sm text-[#EDE6DA]/75 leading-relaxed break-keep">
              {cta.description}
            </p>
          )}
        </div>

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
    </section>
  )
}
