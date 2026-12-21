import React from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import GlobalBackground from '@/components/GlobalBackground'
import Reveal from '@/components/Reveal'
import MarkdownRenderer from '@/components/MarkdownRenderer'
import ContentCtaCard from '@/components/marketing/ContentCtaCard'
import ContentShareBar from '@/components/marketing/ContentShareBar'
import NewsletterSignupSection from '@/components/newsletter/NewsletterSignupSection'
import { getBicheopPostBySlug, getBicheopPosts } from '@/lib/bicheop'
import {
  resolveEffectiveContentCtaPure,
  type ActiveProductCtaRecord,
  type ContentCtaInput,
} from '@/lib/marketing-cta'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { DEFAULT_OG_IMAGE, SITE_NAME, SITE_URL } from '@/lib/seo'
import JsonLd from '@/components/seo/JsonLd'
import { buildBlogPostingJsonLd, buildBreadcrumbJsonLd } from '@/lib/jsonld'
import { Calendar, BookOpen, ArrowLeft, ArrowRight } from 'lucide-react'

interface PostDetailPageProps {
  params: {
    slug: string;
  };
}

// 검색엔진 노출을 위한 동적 메타태그(SEO) 생성기
export async function generateMetadata({ params }: PostDetailPageProps): Promise<Metadata> {
  const post = getBicheopPostBySlug(params.slug)
  if (!post) {
    return {
      title: '비록 기록을 찾을 수 없습니다 | 백도화',
    }
  }
  const rawTitle = post.seoTitle || post.title
  const title = rawTitle.includes('백도화') ? rawTitle : `${rawTitle} | 백도화 매력학당`
  const description = post.seoDescription || post.excerpt
  const ogImage = post.thumbnail || DEFAULT_OG_IMAGE

  return {
    title,
    description,
    alternates: {
      canonical: `/birok/${post.slug}`,
    },
    ...(post.seoIndexable === false
      ? {
          robots: {
            index: false,
            follow: false,
          },
        }
      : {}),
    openGraph: {
      title,
      description,
      type: 'article',
      siteName: SITE_NAME,
      locale: 'ko_KR',
      url: `${SITE_URL}/birok/${post.slug}`,
      images: [
        {
          url: ogImage,
          alt: post.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImage],
    },
  }
}

// 비록 카테고리별 관련 리포트·전자책 기본 CTA 매핑 (기존 활성 상품 검증 구조와 연동)
const BIROK_CATEGORY_DEFAULT_CTA_MAP: Record<string, ContentCtaInput> = {
  love: {
    enabled: true,
    type: 'product',
    target: 'baekdohwa-report',
    productLabel: '선천코드 연애 리포트',
    imageUrl: '/image/baekdohwa-love-destiny.webp',
    title: '반복되는 연애 패턴, 나의 선천코드로 읽어보세요',
    description:
      '타고난 연애 기질과 끌리는 인연의 구조, 관계가 어긋나는 결정적 지점을 개인 맞춤 리포트로 정리해 드립니다.',
    buttonLabel: '상품 보기',
  },
  reunion: {
    enabled: true,
    type: 'product',
    target: 'reunion-secret-method',
    productLabel: '재회비방 (시크릿 솔루션)',
    imageUrl: '/image/reunion-secret-book-showcase.webp',
    title: '흔들리는 이별 뒤, 관계의 주도권을 되찾는 기준',
    description:
      '조급한 매달림 대신 감정과 거리를 정돈해 흐름을 바꾸는 현실적인 재회 지침서를 만나보세요.',
    buttonLabel: '상품 보기',
  },
  abundance: {
    enabled: true,
    type: 'product',
    target: 'abundance-report',
    productLabel: '선천코드 풍요 리포트',
    imageUrl: '/image/baekdohwa-wealth-destiny.webp',
    title: '나에게 맞는 풍요의 흐름과 재물 그릇을 확인해 보세요',
    description:
      '타고난 재능과 돈을 대하는 패턴을 분석해 무리 없이 커지는 나만의 풍요 방향을 제안합니다.',
    buttonLabel: '상품 보기',
  },
  charm: {
    enabled: true,
    type: 'product',
    target: 'love-secret-ebook',
    productLabel: '연애비급 (매력 시그널)',
    imageUrl: '/image/love-secret-book-showcase.webp',
    title: '억지로 꾸미지 않아도 끌리는 나만의 매력 시그널',
    description:
      '고유한 분위기와 관계의 주도권을 깨우는 백도화 매력 전략과 실천 방법을 한 권에 담았습니다.',
    buttonLabel: '상품 보기',
  },
  mind: {
    enabled: true,
    type: 'product',
    target: 'seoncheon-code-bigi',
    productLabel: '선천코드 비기',
    imageUrl: '/image/seoncheon-code-secret-book.webp',
    title: '내 안의 기질과 마음의 결을 깊이 이해하는 첫걸음',
    description:
      '오행과 선천코드의 원리로 나의 성향과 반복되는 감정의 구조를 차분히 읽어내는 비밀 도감입니다.',
    buttonLabel: '상품 보기',
  },
}

function getBirokCategoryDefaultCta(category: string): ContentCtaInput | null {
  const normalized = category === 'mind-study' ? 'mind' : category
  return BIROK_CATEGORY_DEFAULT_CTA_MAP[normalized] || BIROK_CATEGORY_DEFAULT_CTA_MAP.love
}

export default async function BicheopPostDetailPage({ params }: PostDetailPageProps) {
  const post = getBicheopPostBySlug(params.slug)

  // 글이 없으면 Next.js의 404 페이지로 정중하게 보냅니다
  if (!post) {
    notFound()
  }

  const categoryDefaultCta = getBirokCategoryDefaultCta(post.category)
  const needsProductLookup =
    (post.cta && post.cta.enabled !== false && post.cta.type === 'product' && Boolean(post.cta.target)) ||
    (!post.cta && categoryDefaultCta?.type === 'product' && Boolean(categoryDefaultCta.target))

  // 게시글 개별 CTA 또는 카테고리 기본 상품 CTA가 필요한 경우에만 실제 DB 활성 상품 여부를 검증한다.
  let activeProducts: ActiveProductCtaRecord[] = []
  if (needsProductLookup) {
    try {
      const admin = createSupabaseAdminClient()
      const { data: prodRows } = await admin
        .from('products')
        .select('id, product_id, slug, name, type, is_active')
        .eq('is_active', true)
      activeProducts = (prodRows || []) as ActiveProductCtaRecord[]
    } catch {
      activeProducts = []
    }
  }

  const resolvedCta = resolveEffectiveContentCtaPure({
    contentSlug: post.slug,
    category: post.category,
    postCta: post.cta ?? null,
    categoryDefaultCta,
    activeProducts,
  })

  // 관련 비록 추천 로직: 같은 카테고리·태그 겹침 등 관련성이 높은 글을 우선 정렬하여 3개 선정
  const allPosts = getBicheopPosts()
  const currentTags = new Set((post.tags || []).map((t) => t.trim().toLowerCase()))
  const normalizedCurrentCategory = post.category === 'mind-study' ? 'mind' : post.category

  const relatedPosts = allPosts
    .filter((p) => p.slug !== post.slug)
    .map((candidate) => {
      const candidateCategory = candidate.category === 'mind-study' ? 'mind' : candidate.category
      const sameCategoryScore = candidateCategory === normalizedCurrentCategory ? 100 : 0
      const sharedTagCount = (candidate.tags || []).reduce(
        (acc, tag) => acc + (currentTags.has(tag.trim().toLowerCase()) ? 1 : 0),
        0
      )
      const dateScore = new Date(candidate.date).getTime() || 0
      return {
        post: candidate,
        relevanceScore: sameCategoryScore + sharedTagCount * 15,
        dateScore,
      }
    })
    .sort((a, b) => b.relevanceScore - a.relevanceScore || b.dateScore - a.dateScore)
    .slice(0, 3)
    .map((item) => item.post)

  return (
    <main className="detail-page relative min-h-screen bg-[#0a0514] text-white selection:bg-[#F8DCE0] selection:text-[#2D0A1E] font-sans">
      {post.seoIndexable !== false && (
        <>
          <JsonLd data={buildBlogPostingJsonLd(post)} />
          <JsonLd
            data={buildBreadcrumbJsonLd([
              { name: '홈', path: '/' },
              { name: '비록', path: '/birok' },
              { name: post.title, path: `/birok/${post.slug}` },
            ])}
          />
        </>
      )}
      <GlobalBackground src="/image/love-code-bg.png" brightCenter={true}>
        <Navigation />

        <div className="relative z-10 pt-32 sm:pt-36 md:pt-40 pb-24">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 w-full">
            
            {/* 뒤로 가기 링크 */}
            <div className="mb-6">
              <Link
                href="/birok"
                className="inline-flex items-center gap-2 text-xs sm:text-[13px] text-[#EDE6DA]/85 hover:text-[#EBD5CD] transition-colors duration-300 uppercase tracking-widest font-semibold"
              >
                <ArrowLeft className="w-4 h-4" /> 비록 목록으로 돌아가기
              </Link>
            </div>

            {/* 글 헤더 영역: 백도화 궁중유리 감성의 글라스 박스 (본문 한지 박스와 좌우 정렬 일치) */}
            <header className="birok-header-glass w-full rounded-[24px] md:rounded-[28px] px-5 py-7 sm:px-9 sm:py-9 md:px-12 md:py-11 mb-7 md:mb-9">
              <div className="flex flex-wrap items-center gap-3 mb-4 md:mb-5">
                <span className="inline-flex items-center px-3.5 py-1 rounded-full text-[11px] font-bold tracking-[0.14em] text-[#EBD5CD] bg-[#3B0F1B]/85 border border-[#D4B2A7]/35">
                  {post.categoryName}
                </span>
                <span className="text-xs sm:text-[13px] text-[#EDE6DA]/75 tracking-wider font-mono flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#D4B2A7]/80" />
                  {post.date}
                </span>
              </div>
              <h1 className="text-[26px] sm:text-3xl md:text-[38px] lg:text-[42px] font-elegant font-bold text-[#FAF7F2] leading-[1.35] tracking-tight mb-5 break-keep">
                {post.title}
              </h1>
              <p className="text-[15px] sm:text-base md:text-[18px] text-[#EDE6DA]/90 leading-[1.75] font-light break-keep border-l-2 border-[#D4B2A7]/55 pl-4 sm:pl-5 py-0.5 max-w-[920px]">
                {post.excerpt}
              </p>
            </header>

            {/* 한지 본문 컨테이너: 따뜻한 크림 베이지 한지 질감 + 대표 이미지(넓게) → 본문 텍스트(읽기 편한 폭) */}
            <article className="birok-hanji-article relative overflow-hidden w-full px-4 py-7 sm:px-8 sm:py-10 md:px-12 md:py-12 lg:px-16 lg:py-14 rounded-[24px] md:rounded-[30px] mb-10">
              <div className="relative z-10">
                {/* 대표 이미지: 본문 이미지와 동일한 최대 폭·좌우 정렬·원본 비율 유지 (강제 잘림 방지, 중복 출력 금지) */}
                {post.thumbnail && (
                  <figure className="max-w-[1040px] mx-auto mb-9 md:mb-12 w-full">
                    <div className="w-full overflow-hidden rounded-2xl border border-[#C9B396]/45 bg-[#EFE6D6]/70 shadow-[0_12px_32px_rgba(43,33,30,0.09)]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={post.thumbnail}
                        alt={post.title}
                        decoding="async"
                        fetchPriority="high"
                        className="block w-full max-w-full h-auto object-contain"
                      />
                    </div>
                  </figure>
                )}

                <MarkdownRenderer content={post.content} isLight={true} />
              </div>
            </article>

            {/* 1. 설정된 관련 상품 또는 무료 테스트 CTA (미지정·비활성 시 렌더링하지 않음) */}
            {resolvedCta && (
              <Reveal delayMs={205}>
                <ContentCtaCard cta={resolvedCta} contentSlug={post.slug} />
              </Reveal>
            )}

            {/* 2. 콘텐츠 공식 URL 공유(카카오톡·모바일 공유·링크 복사) */}
            <Reveal delayMs={215}>
              <ContentShareBar
                path={`/birok/${post.slug}`}
                title={post.title}
                excerpt={post.seoDescription || post.excerpt}
                imageUrl={post.thumbnail || DEFAULT_OG_IMAGE}
                contentSlug={post.slug}
              />
            </Reveal>

            {/* 3. 관련 비록 추천 영역: 이미지 중심 세로형 카드 3개 (PC 3열 · 태블릿 2열 · 모바일 1열) */}
            {relatedPosts.length > 0 && (
              <section className="border-t border-[#D4B2A7]/15 pt-10 md:pt-12 mb-10 md:mb-12 w-full">
                <Reveal>
                  <div className="flex items-end justify-between gap-4 mb-6 md:mb-8">
                    <div>
                      <span className="block text-[10px] sm:text-[11px] font-semibold tracking-[0.26em] text-[#D4B2A7]/80 uppercase mb-1.5">
                        RECOMMENDED ARCHIVE
                      </span>
                      <h3 className="text-xl sm:text-2xl font-elegant font-bold text-[#FAF7F2] tracking-tight">
                        함께 읽으면 좋은 <span className="text-[#D4B2A7]">비록</span>
                      </h3>
                    </div>
                    <Link
                      href="/birok"
                      className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-[#D4B2A7]/85 hover:text-[#FAF7F2] transition-colors shrink-0"
                    >
                      전체 비록 보기 <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {relatedPosts.map((relatedPost) => (
                      <Link
                        key={relatedPost.slug}
                        href={`/birok/${relatedPost.slug}`}
                        className="main-card-glass rounded-[22px] border border-[#C7A97A]/20 hover:border-[#C7A97A]/45 overflow-hidden flex flex-col h-full group transition-all duration-400"
                      >
                        {/* 대표 이미지: 통일된 16:10 비율로 크게 노출 */}
                        <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#120819] border-b border-[#D4B2A7]/15">
                          <Image
                            src={relatedPost.thumbnail || '/image/product-love-report.png'}
                            alt={relatedPost.title}
                            fill
                            sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw"
                            className="object-cover transition-transform duration-700 group-hover:scale-105"
                          />
                          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#120819]/55 via-transparent to-transparent" />
                          <span className="absolute top-3.5 left-3.5 inline-flex items-center px-3 py-1 rounded-full text-[10px] font-bold tracking-[0.12em] text-[#EBD5CD] bg-[#3B0F1B]/90 border border-[#D4B2A7]/35 backdrop-blur-sm">
                            {relatedPost.categoryName}
                          </span>
                        </div>

                        {/* 텍스트 콘텐츠: 제목 + 짧은 소개 + 하단 통일 정렬(날짜 · 비록 읽기) */}
                        <div className="px-4 py-5 sm:px-5 sm:py-5 flex flex-col flex-1">
                          <h4 className="text-[17px] sm:text-[18px] font-elegant font-bold text-[#FAF7F2] group-hover:text-[#EBD5CD] transition-colors leading-snug line-clamp-2 break-keep mb-2">
                            {relatedPost.title}
                          </h4>
                          <p className="text-[13.5px] sm:text-sm text-[#EDE6DA]/75 leading-relaxed line-clamp-2 break-keep mb-4 flex-1">
                            {relatedPost.excerpt}
                          </p>
                          <div className="mt-auto pt-3.5 border-t border-[#C7A97A]/15 flex items-center justify-between gap-3">
                            <span className="text-[11px] sm:text-xs text-[#EDE6DA]/55 font-mono leading-none">
                              {relatedPost.date}
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-semibold text-[#D4B2A7] group-hover:text-[#FAF7F2] transition-colors leading-none">
                              비록 읽기
                              <ArrowRight className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-x-1" />
                            </span>
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                </Reveal>
              </section>
            )}

            {/* 4. 기존 뉴스레터 구독 영역 (디자인 유지) */}
            <Reveal delayMs={230}>
              <NewsletterSignupSection variant="birok" source="birok_article" />
            </Reveal>

          </div>
        </div>

        <Footer />
      </GlobalBackground>
    </main>
  )
}
