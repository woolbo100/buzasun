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

export default async function BicheopPostDetailPage({ params }: PostDetailPageProps) {
  const post = getBicheopPostBySlug(params.slug)

  // 글이 없으면 Next.js의 404 페이지로 정중하게 보냅니다
  if (!post) {
    notFound()
  }

  // 게시글별 개별 CTA가 상품(product) 유형인 경우에만 실제 DB 활성 상품 여부를 검증한다.
  // CTA가 미지정이거나 비활성화(none/false)이면 임의 CTA를 삽입하지 않고 DB 조회도 생략한다.
  let activeProducts: ActiveProductCtaRecord[] = []
  if (post.cta && post.cta.enabled !== false && post.cta.type === 'product' && post.cta.target) {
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
    // 카테고리 기본 CTA DB 연동은 STEP 16-A-3에서 연결 (현재는 미지정)
    categoryDefaultCta: null,
    activeProducts,
  })

  // 관련 글 추천 로직: 같은 카테고리에 속한 글 2개를 가져옵니다 (현재 읽고 있는 글 제외)
  const allPosts = getBicheopPosts()
  let relatedPosts = allPosts
    .filter(p => p.slug !== post.slug && (p.category === post.category || (post.category === 'mind' && p.category === 'mind-study')))
    .slice(0, 2)

  // 만약 같은 카테고리의 다른 글이 부족하면, 카테고리 관계없이 최신 글을 추천합니다
  if (relatedPosts.length < 2) {
    const extraPosts = allPosts
      .filter(p => p.slug !== post.slug && !relatedPosts.some(r => r.slug === p.slug))
      .slice(0, 2 - relatedPosts.length)
    relatedPosts = [...relatedPosts, ...extraPosts]
  }

  return (
    <main className="detail-page relative min-h-screen bg-[#0a0514] text-white selection:bg-[#BA8D7E] selection:text-black font-sans">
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

        <div className="relative z-10 pt-40 pb-24">
          <div className="container-premium max-w-[1280px] mx-auto">
            
            {/* 뒤로 가기 링크 */}
            <Reveal delayMs={50}>
              <div className="mb-8">
                <Link
                  href="/birok"
                  className="inline-flex items-center gap-2 text-xs text-white/40 hover:text-[#BA8D7E] transition-colors duration-300 uppercase tracking-widest font-bold"
                >
                  <ArrowLeft className="w-4 h-4" /> 비록 목록으로 돌아가기
                </Link>
              </div>
            </Reveal>

            {/* 글 헤더 영역 (본문 한지 영역과 시각적 구분 유지) */}
            <header className="mb-10 pb-8 border-b border-white/10">
              <Reveal delayMs={100}>
                <div className="flex items-center gap-3 mb-4">
                  <span className="inline-block px-3 py-1 rounded-full text-[9px] font-bold tracking-widest text-[#BA8D7E] bg-[#2D0A1E]/80 border border-[#BA8D7E]/20 uppercase">
                    {post.categoryName}
                  </span>
                  <span className="text-[10px] text-white/30 tracking-widest font-mono flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-white/20" />
                    {post.date}
                  </span>
                </div>
                <h1 className="text-3xl md:text-4xl font-elegant font-bold text-white leading-snug mb-6 break-keep">
                  {post.title}
                </h1>
                <p className="text-sm md:text-base text-[#EDE6DA]/60 leading-relaxed font-light break-keep border-l-2 border-[#BA8D7E]/30 pl-4 py-1 italic">
                  {post.excerpt}
                </p>
              </Reveal>
            </header>

            {/* 한지 본문 컨테이너: 대표 이미지(최상단) → Markdown 본문(본문 이미지 포함) 통일 흐름 */}
            <Reveal delayMs={180}>
              <article className="px-6 py-8 sm:px-10 sm:py-12 md:px-16 md:py-14 lg:px-24 lg:py-16 xl:px-36 xl:py-20 border border-[#BA8D7E]/20 rounded-[32px] bg-[linear-gradient(180deg,rgba(255,240,242,0.96),rgba(244,227,215,0.96))] shadow-[0_25px_60px_rgba(45,10,30,0.12)] mb-10">
                <div className="max-w-[960px] mx-auto">
                  {/* 대표 이미지: 본문 이미지와 동일한 가로 너비·좌우 정렬·원본 비율 유지 (강제 잘림 방지, 중복 출력 금지) */}
                  {post.thumbnail && (
                    <figure className="mb-10 w-full">
                      <div className="w-full overflow-hidden rounded-2xl border border-[#BA8D7E]/25 bg-[#F4E3D7]/60 shadow-[0_12px_30px_rgba(45,10,30,0.1)]">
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
            </Reveal>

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

            {/* 3. 기존 관련 게시글 추천 영역 (디자인 유지) */}
            {relatedPosts.length > 0 && (
              <section className="border-t border-white/10 pt-14 mb-14">
                <Reveal>
                  <h3 className="text-lg md:text-xl font-elegant font-bold text-white tracking-widest mb-8 border-b border-white/5 pb-4">
                    다른 비록 기록 <span className="text-[#BA8D7E]">추천</span>
                  </h3>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    {relatedPosts.map((relatedPost) => (
                      <Link
                        key={relatedPost.slug}
                        href={`/birok/${relatedPost.slug}`}
                        className="gungjung-glass p-5 rounded-2xl border border-white/5 hover:border-[#BA8D7E]/30 hover:shadow-[0_10px_20px_rgba(186,141,126,0.05)] transition-all duration-300 flex gap-4 items-center group bg-white/[0.01]"
                      >
                        {/* 미니 썸네일 */}
                        <div className="relative w-16 h-16 rounded-lg overflow-hidden shrink-0 border border-white/10 bg-[#0a0514]">
                          <Image
                            src={relatedPost.thumbnail || '/image/product-love-report.png'}
                            alt={relatedPost.title}
                            fill
                            className="object-cover"
                          />
                        </div>
                        
                        {/* 간략 텍스트 */}
                        <div className="min-w-0">
                          <span className="text-[9px] tracking-wider text-[#BA8D7E] font-bold block mb-1">
                            {relatedPost.categoryName}
                          </span>
                          <h4 className="text-sm font-bold text-white group-hover:text-[#BA8D7E] transition-colors truncate mb-1">
                            {relatedPost.title}
                          </h4>
                          <span className="text-[9px] text-white/30 font-mono">
                            {relatedPost.date}
                          </span>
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
