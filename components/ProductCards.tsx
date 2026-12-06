'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import Reveal from './Reveal'
import { supabase } from '@/lib/supabase'

export default function ProductCards() {
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchProducts() {
      try {
        setLoading(true);
        const { data, error } = await supabase
          .from('products')
          .select('*')
          .eq('is_active', true)
          .eq('show_on_main', true)
          .order('sort_order', { ascending: true });

        if (!error && data) {
          setProducts(data);
        }
      } catch (err) {
        console.error("ProductCards: Failed to fetch products", err);
      } finally {
        setLoading(false);
      }
    }
    fetchProducts();
  }, []);

  return (
    <section className="relative w-full overflow-hidden py-16 md:py-20" style={{ background: 'transparent' }}>
      <div className="container-premium relative z-10">
        {/* [상단] 선천코드 리포트 3종 프리미엄 갤러리형 티저 */}
        <div className="mb-14 md:mb-16">
          <div className="text-center mb-14 md:mb-16">
            <Reveal delayMs={100}>
              <div className="mb-6 inline-block">
                <div
                  className="rounded-full p-[1px]"
                  style={{
                    background: 'linear-gradient(135deg, var(--accent-gold), #D4B2A7)',
                    boxShadow: '0 2px 8px rgba(212, 178, 167, 0.12)',
                  }}
                >
                  <p
                    className="px-6 py-2 rounded-full"
                    style={{
                      color: '#f3eefe',
                      letterSpacing: '0.2em',
                      fontSize: '0.8rem',
                      fontWeight: 500,
                      background: 'rgba(59, 15, 27, 0.5)',
                    }}
                  >
                    프리미엄 맞춤 분석 3종
                  </p>
                </div>
              </div>
            </Reveal>

            <Reveal delayMs={200}>
              <div className="flex flex-col items-center justify-center gap-4 mb-8">
                <h2 className="text-3xl md:text-5xl lg:text-6xl font-elegant font-bold text-[#F5F5F5]">
                  선천코드 프리미엄 리포트
                </h2>
              </div>
            </Reveal>

            <Reveal delayMs={300}>
              <p className="text-base md:text-lg max-w-3xl mx-auto text-[#EDE6DA] opacity-80 leading-relaxed">
                사랑과 인연, 풍요의 흐름 속에 숨겨진 나의 선천코드.<br />
                타고난 나를 이해하고 새로운 운명의 방향을 발견하세요.
              </p>
            </Reveal>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-8">
            {[
              {
                label: 'LOVE REPORT',
                title: '선천코드 연애 리포트',
                href: '/reports/baekdohwa-report',
                image: '/image/baekdohwa-gallery-report-love.webp',
              },
              {
                label: 'COMPATIBILITY REPORT',
                title: '선천코드 궁합 리포트',
                href: '/reports/premium-compatibility-report',
                image: '/image/baekdohwa-gallery-report-bond.webp',
              },
              {
                label: 'ABUNDANCE REPORT',
                title: '선천코드 풍요 리포트',
                href: '/reports/abundance-report',
                image: '/image/baekdohwa-gallery-report-wealth.webp',
              },
            ].map((item, idx) => (
              <Reveal key={item.href} delayMs={80 * idx}>
                <Link
                  href={item.href}
                  className="group block relative aspect-[3/4] rounded-2xl overflow-hidden border border-white/10 hover:border-[#D8BFA3]/65 bg-[#120816]/60 transition-all duration-500 shadow-[0_18px_50px_rgba(0,0,0,0.45)]"
                >
                  <Image
                    src={item.image}
                    alt={item.title}
                    fill
                    sizes="(max-width: 768px) 100vw, 33vw"
                    className="object-cover transition-all duration-700 ease-out group-hover:scale-[1.03] group-hover:brightness-110"
                  />
                  <div
                    className="absolute inset-0 pointer-events-none transition-opacity duration-500"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(10,5,20,0.05) 35%, rgba(10,5,20,0.55) 72%, rgba(10,5,20,0.92) 100%)',
                    }}
                  />
                  <div className="absolute inset-x-0 bottom-0 p-6 md:p-7 flex flex-col justify-end">
                    <span className="text-[10px] tracking-[0.28em] uppercase text-[#D8BFA3]/80 group-hover:text-[#F0D9C2] transition-colors duration-500 mb-1.5 font-semibold">
                      {item.label}
                    </span>
                    <h3 className="text-xl md:text-2xl font-elegant font-bold text-[#F5F5F5] group-hover:text-[var(--accent-gold-light)] transition-colors duration-500">
                      {item.title}
                    </h3>
                    <span className="mt-3 inline-flex items-center gap-1.5 text-xs tracking-[0.18em] uppercase text-[#D8BFA3]/75 group-hover:text-[#F5E6D3] transition-colors duration-500">
                      자세히 보기
                      <span className="transition-transform duration-500 group-hover:translate-x-1">→</span>
                    </span>
                  </div>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>

        <Reveal delayMs={0}>
          <div className="main-card-glass w-full rounded-[40px] overflow-hidden group relative">
            
            {/* [상단] 메인 배너 영역 (선천코드 연애 리포트) */}
            <div className="relative min-h-[500px] md:min-h-[600px] flex flex-col md:flex-row items-stretch">
              {/* Left Content Area */}
              <div className="relative z-10 w-full md:w-1/2 p-8 md:p-16 lg:p-20 flex flex-col justify-center text-left">
                <div className="mb-8 flex">
                  <div className="rounded-full p-[1px]" style={{ background: 'linear-gradient(135deg, var(--accent-gold), #D4B2A7)' }}>
                    <p className="px-6 py-1.5 rounded-full text-[10px] md:text-xs tracking-[0.2em] font-bold uppercase text-[#f3eefe] bg-[rgba(26,6,38,0.8)]">
                      심리학 + 자기계발 + 동양 철학 + 에너지 차원
                    </p>
                  </div>
                </div>
                
                <h2 className="text-3xl md:text-4xl lg:text-5xl font-elegant font-bold text-white mb-6 leading-tight group-hover:text-[var(--accent-gold-light)] transition-colors duration-500">
                  선천코드 연애 리포트
                </h2>
                
                <p className="text-base md:text-lg text-[var(--accent-gold-light)] opacity-90 mb-6 font-elegant italic tracking-wide">
                  선천코드 분석을 통해 당신의 연애 패턴, 이성복, 재회 가능성을 정밀하게 해독합니다.
                </p>
                
                <p className="text-base md:text-lg leading-relaxed mb-10 break-keep font-light text-[#EDE6DA] opacity-60">
                  연애는 우연이 아니라 타고난 흐름입니다.<br />
                  당신이 반복하는 사랑의 패턴과<br />
                  관계를 바꾸는 방향을 읽어드립니다.
                </p>

                <div className="hidden lg:block">
                  <Link
                    href="/reports/baekdohwa-report"
                    className="btn-primary inline-flex items-center px-10 py-5 rounded-xl font-bold tracking-widest text-lg transition-all duration-500 shadow-[0_10px_30px_rgba(212,178,167,0.2)] hover:scale-105"
                  >
                    연애 리포트 자세히 보기
                  </Link>
                </div>
              </div>

              {/* Right Image Area - Restored to standard layout with the fixed image */}
              <div className="relative md:absolute md:top-0 md:right-0 md:bottom-0 w-full md:w-1/2 min-h-[350px] md:min-h-full overflow-hidden z-0">
                <Image 
                  src="/image/love1.png" 
                  alt="Love Code Analysis"
                  fill
                  className="object-cover transition-transform duration-[5000ms] group-hover:scale-110"
                  priority
                />
              </div>
            </div>

            {/* [하단] 6개 분석 카드 섹션 */}
            <div className="relative z-20 px-6 md:px-16 lg:px-20 pb-20 pt-10 border-t border-[rgba(216,191,163,0.1)]">
              <div className="max-w-5xl mx-auto">
                <h3 className="text-center text-[#EDE6DA] opacity-30 text-xs md:text-sm tracking-[0.4em] mb-10 font-elegant uppercase">
                  Analysis Components
                </h3>
                
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-5">
                  {[
                    { title: '타고난 연애 성향 & 이상형' },
                    { title: '맞는 인연 vs 피해야 할 인연' },
                    { title: '반복되는 연애 패턴의 원인' },
                    { title: '내 코드에 숨겨진 남자복' },
                    { title: '타고난 코드가 만드는 연애의 흐름' },
                    { title: '관계를 바꾸는 실전 연애 조언' },
                  ].map((item, index) => (
                    <div
                      key={index}
                      className="main-card-glass rounded-xl p-4 md:p-6 flex flex-col justify-center items-center text-center group/card"
                      style={{
                        minHeight: '100px',
                      }}
                    >
                      <p className="text-sm md:text-base lg:text-lg font-medium text-[#EDE6DA] leading-relaxed break-keep group-hover/card:text-[var(--accent-gold-light)] transition-colors duration-500">
                        {item.title}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Mobile/Tablet CTA Button */}
                <div className="mt-10 text-center lg:hidden">
                  <Link
                    href="/reports/baekdohwa-report"
                    className="btn-primary inline-flex items-center px-8 py-5 rounded-xl font-bold tracking-widest text-base w-full sm:w-auto justify-center"
                  >
                    내 연애 코드 지금 확인하기
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </div>

      {/* Decorative Glows */}
      <div className="absolute top-1/4 -left-1/4 w-[500px] h-[500px] bg-[var(--accent-gold)]/5 blur-[60px] rounded-full pointer-events-none" />
      <div className="absolute bottom-1/4 -right-1/4 w-[500px] h-[500px] bg-[var(--accent-gold-soft)]/10 blur-[60px] rounded-full pointer-events-none" />
    </section>
  )
}
