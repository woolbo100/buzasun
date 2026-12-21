import React from 'react'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import GlobalBackground from '@/components/GlobalBackground'
import Reveal from '@/components/Reveal'
import NewsletterSignupSection from '@/components/newsletter/NewsletterSignupSection'
import BirokCategoryTabs from '@/components/birok/BirokCategoryTabs'
import BirokPostGridClient from '@/components/birok/BirokPostGridClient'
import { BIROK_PAGE_SIZE, getBicheopPostsPage } from '@/lib/bicheop'

export const metadata = {
  alternates: { canonical: '/birok' },
  title: '비록 | 백도화 매력학당',
  description: '백도화의 비록은 사랑, 재회, 풍요, 매력, 마음의 흐름을 읽어 내 인연과 운명의 결을 읽는 은밀한 기록입니다.',
}

interface BicheopListPageProps {
  searchParams?: {
    page?: string
  }
}

export default function BicheopListPage({ searchParams }: BicheopListPageProps) {
  const rawPage = Number(searchParams?.page || '1')
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1
  const pageData = getBicheopPostsPage({
    category: 'all',
    page,
    limit: BIROK_PAGE_SIZE,
  })

  // 카테고리 탭 리스트 정의
  const categories = [
    { name: '전체', href: '/birok', active: true },
    { name: '연애비록', href: '/birok/love', active: false },
    { name: '재회비록', href: '/birok/reunion', active: false },
    { name: '풍요비록', href: '/birok/abundance', active: false },
    { name: '매력비록', href: '/birok/charm', active: false },
    { name: '마음비록', href: '/birok/mind', active: false },
  ]

  return (
    <main className="relative min-h-screen bg-[#0a0514] text-white selection:bg-[#BA8D7E] selection:text-black font-sans">
      <GlobalBackground src="/image/love-code-bg.png" brightCenter={true}>
        <Navigation />

        <div className="relative z-10 pt-40 pb-16">
          <div className="container-premium max-w-7xl mx-auto px-6">
            
            {/* 상단 타이틀 영역 */}
            <section className="text-center mb-16">
              <Reveal delayMs={100}>
                <div className="mb-4 flex justify-center items-center gap-2">
                  <span className="h-[1px] w-6 bg-[#BA8D7E]/30"></span>
                  <span className="text-xs md:text-sm font-bold tracking-[0.3em] text-[#BA8D7E] uppercase font-elegant">
                    Secret Records
                  </span>
                  <span className="h-[1px] w-6 bg-[#BA8D7E]/30"></span>
                </div>
                <h1 className="text-5xl md:text-7xl font-elegant font-bold text-white mb-6 tracking-wide leading-tight">
                  비<span className="text-[#BA8D7E]">록</span> <span className="text-[#BA8D7E] font-normal font-serif text-3xl md:text-5xl">(秘錄)</span>
                </h1>
                <p className="text-[19px] sm:text-xl md:text-[22px] text-[#EDE6DA] opacity-75 max-w-3xl mx-auto break-keep leading-[1.8] font-light font-elegant italic">
                  백도화의 비록은 사랑, 재회, 풍요, 매력, 마음의 흐름을 읽어<br />
                  내 인연과 운명의 결을 읽는 은밀한 기록입니다.
                </p>
              </Reveal>
            </section>

            {/* 카테고리 탭 메뉴 */}
            <Reveal delayMs={150}>
              <BirokCategoryTabs categories={categories} />
            </Reveal>

            {/* 글 목록 카드 그리드 + '비록 더 보기' (최초 9개, 9개씩 추가 로드, SEO ?page 지원) */}
            <BirokPostGridClient
              categoryKey="all"
              basePath="/birok"
              initialPosts={pageData.items}
              initialPage={pageData.page}
              pageSize={pageData.limit}
              totalCount={pageData.totalCount}
              initialHasMore={pageData.hasMore}
            />

          </div>
        </div>

        <div className="relative z-10 pb-8">
          <div className="container-premium max-w-7xl mx-auto px-6">
            <NewsletterSignupSection variant="birok" source="birok_hub" />
          </div>
        </div>

        <Footer />
      </GlobalBackground>
    </main>
  )
}
