'use client'

import { useEffect, useState } from 'react'
import Reveal from './Reveal'
import {
  translateReviewTypeLabel,
  type PublicMainReviewItem,
} from '@/lib/review-privacy'

export default function Testimonials() {
  const [reviews, setReviews] = useState<PublicMainReviewItem[]>([])

  useEffect(() => {
    let cancelled = false
    async function loadMainReviews() {
      try {
        const res = await fetch('/api/reviews/main', { cache: 'no-store' })
        if (!res.ok) return
        const json = await res.json().catch(() => null)
        if (!cancelled && json?.ok && Array.isArray(json.reviews)) {
          setReviews(json.reviews as PublicMainReviewItem[])
        }
      } catch {
        // 후기 로드 실패 시 영역을 안전하게 숨김
      }
    }
    loadMainReviews()
    return () => {
      cancelled = true
    }
  }, [])

  // 공개 승인된 메인 후기가 없으면 영역과 구분선·여백 모두 숨김
  if (reviews.length === 0) {
    return null
  }

  const gridClass =
    reviews.length === 1
      ? 'mt-20 grid grid-cols-1 max-w-md mx-auto gap-10'
      : reviews.length === 2
      ? 'mt-20 grid grid-cols-1 md:grid-cols-2 max-w-4xl mx-auto gap-10'
      : 'mt-20 grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-3'

  return (
    <>
      <div className="gold-divider my-0" />
      <section
        className="relative w-full overflow-hidden py-[var(--main-gap-section-half)]"
        style={{ background: 'transparent' }}
      >
        <div className="container-premium">
          {/* 상단: 배지 + 타이틀 (기존 디자인·크기·여백 유지) */}
          <div className="text-center">
            <Reveal delayMs={100}>
              <div className="mb-6 inline-block">
                <div
                  className="rounded-full p-[1px]"
                  style={{
                    background: 'linear-gradient(135deg, var(--accent-gold), #D4B2A7)',
                    boxShadow: '0 2px 12px rgba(212, 178, 167, 0.15)',
                  }}
                >
                  <p
                    className="px-6 py-2 rounded-full"
                    style={{
                      color: '#f3eefe',
                      letterSpacing: '0.2em',
                      fontSize: '0.8rem',
                      fontWeight: 500,
                      background: 'rgba(59, 15, 27, 0.6)',
                    }}
                  >
                    실제 구매자 후기
                  </p>
                </div>
              </div>
            </Reveal>

            <Reveal delayMs={200}>
              <h2 className="text-[27px] md:text-[43px] lg:text-[54px] font-elegant font-bold mt-4 text-[#F5F5F5] leading-[1.3]">
                후기로 증명된 &apos;구조 해석&apos; 리포트
              </h2>
            </Reveal>

            <Reveal delayMs={300}>
              <p className="text-base md:text-lg max-w-3xl mx-auto mt-10 text-[#EDE6DA] opacity-80 leading-relaxed">
                감정 위로가 아니라, 관계의 패턴을 &apos;명확히&apos; 정리해준다는 평가가 많아요.
              </p>
            </Reveal>
          </div>

          {/* 후기 카드 그리드 (기존 main-card-glass 카드 디자인 그대로 유지) */}
          <div className={gridClass}>
            {reviews.map((review, index) => {
              const safeRating = Math.min(5, Math.max(1, Math.trunc(review.rating || 5)))
              const stars = '★'.repeat(safeRating) + '☆'.repeat(5 - safeRating)
              return (
                <Reveal key={review.id} delayMs={400 + index * 100}>
                  <div className="main-card-glass w-full p-8 h-full flex flex-col justify-between">
                    <div>
                      {/* 별점 - 골드 */}
                      <div className="mb-4">
                        <div className="flex items-center gap-1">
                          <span
                            className="text-xl tracking-wide"
                            style={{
                              color: 'var(--accent-gold)',
                              filter: 'drop-shadow(0 0 4px var(--accent-gold-soft))',
                            }}
                          >
                            {stars}
                          </span>
                        </div>
                      </div>

                      <p className="text-base md:text-lg mb-8 leading-relaxed text-[#F5F5F5] font-light italic whitespace-pre-wrap break-keep">
                        &ldquo;{review.content}&rdquo;
                      </p>
                    </div>

                    <div>
                      {/* 상품명 / 체험단 구분 태그 (기존 버건디·골드 톤 유지) */}
                      <div className="flex flex-wrap gap-2 mb-4">
                        {review.product_name && (
                          <span
                            className="px-3 py-1 rounded-full text-xs border"
                            style={{
                              background: 'var(--accent-gold-soft)',
                              borderColor: 'rgba(212, 178, 167, 0.15)',
                              color: 'var(--accent-gold)',
                            }}
                          >
                            #{review.product_name}
                          </span>
                        )}
                        {review.review_type === 'experience_group' && (
                          <span
                            className="px-3 py-1 rounded-full text-xs border"
                            style={{
                              background: 'rgba(110, 35, 52, 0.35)',
                              borderColor: 'rgba(212, 178, 167, 0.2)',
                              color: '#EDE6DA',
                            }}
                          >
                            {translateReviewTypeLabel(review.review_type)}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-[#EDE6DA] opacity-55">
                        {review.display_name}
                      </p>
                    </div>
                  </div>
                </Reveal>
              )
            })}
          </div>
        </div>
      </section>
    </>
  )
}
