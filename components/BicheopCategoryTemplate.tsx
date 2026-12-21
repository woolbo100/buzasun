import React from 'react'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import GlobalBackground from '@/components/GlobalBackground'
import Reveal from '@/components/Reveal'
import BirokCategoryTabs from '@/components/birok/BirokCategoryTabs'
import BirokPostGridClient from '@/components/birok/BirokPostGridClient'
import { BIROK_PAGE_SIZE, getBicheopPostsPage } from '@/lib/bicheop'

interface BicheopCategoryTemplateProps {
  category: string;
  categoryName: string;
  description: string;
  page?: number;
}

export default function BicheopCategoryTemplate({
  category,
  categoryName,
  description,
  page = 1,
}: BicheopCategoryTemplateProps) {
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1
  const pageData = getBicheopPostsPage({
    category,
    page: safePage,
    limit: BIROK_PAGE_SIZE,
  })

  // 카테고리 탭 목록 (현재 탭이 활성화되도록 active 처리)
  const categories = [
    { name: '전체', href: '/birok', active: false },
    { name: '연애비록', href: '/birok/love', active: category === 'love' },
    { name: '재회비록', href: '/birok/reunion', active: category === 'reunion' },
    { name: '풍요비록', href: '/birok/abundance', active: category === 'abundance' },
    { name: '매력비록', href: '/birok/charm', active: category === 'charm' },
    { name: '마음비록', href: '/birok/mind', active: category === 'mind' },
  ]

  return (
    <main className="relative min-h-screen bg-[#0a0514] text-white selection:bg-[#BA8D7E] selection:text-black font-sans">
      <GlobalBackground src="/image/love-code-bg.png" brightCenter={true}>
        <Navigation />

        <div className="relative z-10 pt-40 pb-24">
          <div className="container-premium max-w-7xl mx-auto px-6">
            
            {/* 상단 타이틀 영역 */}
            <section className="text-center mb-16">
              <Reveal delayMs={100}>
                <div className="mb-4 flex justify-center items-center gap-2">
                  <span className="h-[1px] w-6 bg-[#BA8D7E]/30"></span>
                  <span className="text-xs md:text-sm font-bold tracking-[0.3em] text-[#BA8D7E] uppercase font-elegant">
                    {category.toUpperCase()} BIROK
                  </span>
                  <span className="h-[1px] w-6 bg-[#BA8D7E]/30"></span>
                </div>
                <h1 className="text-5xl md:text-7xl font-elegant font-bold text-white mb-6 tracking-wide leading-tight">
                  {categoryName.slice(0, -2)}<span className="text-[#BA8D7E]">{categoryName.slice(-2)}</span> <span className="text-[#BA8D7E] font-normal font-serif text-3xl md:text-5xl">(秘錄)</span>
                </h1>
                <p className="text-sm md:text-base text-[#EDE6DA] opacity-75 max-w-xl mx-auto break-keep leading-relaxed font-light font-elegant italic">
                  “{description}”
                </p>
              </Reveal>
            </section>

            {/* 카테고리 탭 메뉴 */}
            <Reveal delayMs={150}>
              <BirokCategoryTabs categories={categories} />
            </Reveal>

            {/* 글 목록 카드 그리드 + '비록 더 보기' (최초 9개, 9개씩 추가 로드, SEO ?page 지원) */}
            <BirokPostGridClient
              categoryKey={category}
              basePath={`/birok/${category}`}
              initialPosts={pageData.items}
              initialPage={pageData.page}
              pageSize={pageData.limit}
              totalCount={pageData.totalCount}
              initialHasMore={pageData.hasMore}
            />

          </div>
        </div>

        <Footer />
      </GlobalBackground>
    </main>
  )
}
