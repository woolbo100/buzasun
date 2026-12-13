'use client'

import { useState } from 'react'
import Navigation from '@/components/Navigation'
import Hero from '@/components/Hero'
import WhySeoncheonCodeSection from '@/components/WhySeoncheonCodeSection'
import CompatibilityBanner from '@/components/CompatibilityBanner'
import AbundanceReportBanner from '@/components/AbundanceReportBanner'
import ProductCards from '@/components/ProductCards'
import Testimonials from '@/components/Testimonials'
import Ebooks from '@/components/Ebooks'
import FeaturedProducts from '@/components/FeaturedProducts'
import PhilosophySection from '@/components/PhilosophySection'
import NewsletterSignupSection from '@/components/newsletter/NewsletterSignupSection'
import Footer from '@/components/Footer'
import AdminModal from '@/components/AdminModal'
import BookmarkTassel from '@/components/BookmarkTassel'
import { useScrollAnimation } from '@/hooks/useScrollAnimation'
import GlobalBackground from '@/components/GlobalBackground'
import MobileIntroDoor from '@/components/MobileIntroDoor'
import PcHeroDoor from '@/components/PcHeroDoor'

export default function Home() {
  useScrollAnimation()

  // 모바일 인트로 딥 퍼플 심화 시점 메인홈 hero fade-in 연동
  const [isIntroTarget, setIsIntroTarget] = useState<boolean>(false)
  const [heroVisible, setHeroVisible] = useState<boolean>(false)

  const showSecretArchive = true;

  return (
    <main className="relative min-h-screen bg-[#0a0514]">
      {/* PC 최초 방문자 전용 3D 경첩 창호문 전체 화면 인트로 */}
      <PcHeroDoor />

      {/* 모바일 최초 방문자 전용 인트로 문 & 퍼플 한옥 오버레이 */}
      <MobileIntroDoor
        onIntroActive={(active) => setIsIntroTarget(active)}
        onCrossfadeStart={() => setHeroVisible(true)}
        onComplete={() => {
          setIsIntroTarget(false)
          setHeroVisible(true)
        }}
      />

      <GlobalBackground
        src="/image/baekdohwa-hero-garden-pc.webp"
        mobileSrc="/image/baekdohwa-hero-garden-mobile.webp"
      >
        {/* 네비게이션 & 메인 콘텐츠: 퍼플 오버레이가 짙어진 시점부터 900ms 동안 부드럽게 fade-in */}
        <div
          style={{
            opacity: isIntroTarget ? (heroVisible ? 1 : 0) : 1,
            visibility: 'visible',
            transition: 'opacity 900ms cubic-bezier(0.4, 0, 0.2, 1)',
            willChange: 'opacity',
          }}
        >
          <Navigation />

          {/* 실질적 콘텐츠 영역 */}
          <div className="relative z-10">
            <Hero />
            
            <div className="gold-divider my-0" />
            <WhySeoncheonCodeSection />

            <ProductCards />
            
            {/* 프리미엄 궁합 리포트 배너 - 연애 리포트(ProductCards) 아래로 이동 */}
            <CompatibilityBanner />

            {/* 선천코드 풍요 리포트 배너 */}
            <AbundanceReportBanner />
            
            <Testimonials />
            
            <div className="gold-divider my-0" />
            {showSecretArchive ? (
              <Ebooks />
            ) : (
              <FeaturedProducts />
            )}
            
            <div className="gold-divider my-0" />
            <PhilosophySection />

            <NewsletterSignupSection variant="full" source="homepage" />
            
            <Footer />
          </div>
        </div>

        <AdminModal />
      </GlobalBackground>
    </main>
  )
}
