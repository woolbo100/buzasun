'use client'

import Link from 'next/link'
import Image from 'next/image'
import Reveal from './Reveal'

const ebooks = [
  {
    title: "연애비급",
    editorialTitle: "연애비급 (戀愛秘笈)",
    hookCopy: "쫓아가는 연애를 끝내고, 사랑의 주도권을 되찾다.",
    desc: "반복되는 연애 패턴을 이해하고, 나만의 매력과 관계의 균형을 설계하는 실전 심리 비급. 상대의 마음에 휘둘리지 않는 단단한 나를 만들어갑니다.",
    href: "/reports/love-secret",
    subLabel: "매력 각성 · 관계 심리 비급",
    galleryImage: "/image/archive-love-secret.webp",
    editorialImage: "/image/feature-love-secret.webp",
  },
  {
    title: "재회비방",
    editorialTitle: "재회비방 (再會秘方)",
    hookCopy: "떠나간 인연 앞에서, 다시 나의 가치를 세우다.",
    desc: "매달림과 설득이 아닌 심리적 거리와 관계의 재정립. 이별의 원인을 해독하고, 더욱 단단해진 나로 새로운 관계의 가능성을 준비합니다.",
    href: "/reports/reunion-secret",
    subLabel: "관계 회복 · 역전 비방",
    galleryImage: "/image/archive-reunion-secret.webp",
    editorialImage: "/image/feature-reunion-secret.webp",
  },
  {
    title: "풍요비책",
    editorialTitle: "풍요비책 (豐饒秘策)",
    hookCopy: "상태를 바꾸면, 현실을 바라보는 방식이 달라진다.",
    desc: "무의식에 자리 잡은 결핍의 패턴을 발견하고, 내면의 정화와 상태 전환을 통해 풍요의 감각을 일상에 체화하는 마음공부 실전 가이드입니다.",
    href: "/reports/abundance-secret",
    subLabel: "상태 · 주파수 비책",
    galleryImage: "/image/archive-abundance-secret.webp",
    editorialImage: "/image/feature-abundance-secret.webp",
  },
  {
    title: "선천코드 비기",
    editorialTitle: "선천코드 비기 (先天秘記)",
    hookCopy: "나를 이해하는 순간, 삶을 바라보는 시선이 달라진다.",
    desc: "사주 오행에 담긴 나만의 선천코드를 읽고, 타고난 강점과 매력, 반복되는 삶의 패턴을 발견합니다. 주어진 숙명 위에서 나다운 선택을 설계하는 자기이해의 지침서입니다.",
    href: "/reports/seoncheon-code-bigi",
    subLabel: "선천코드 · 명리 비기",
    galleryImage: "/image/archive-seoncheon-code-bigi.webp",
    editorialImage: "/image/feature-seoncheon-code-bigi.webp",
  },
] as const

export default function Ebooks() {
  return (
    <section id="secret-archive" className="relative w-full overflow-hidden py-[var(--main-gap-section-half)] scroll-mt-28" style={{ background: 'transparent' }}>
      <Reveal delayMs={200}>
        <div className="container-premium">
          {/* 섹션 헤더 */}
          <div className="text-center mb-[var(--main-gap-title-gallery)]">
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
                    시크릿 비첩 4종
                  </p>
                </div>
              </div>
            </Reveal>

            <Reveal delayMs={200}>
              <div className="flex flex-col items-center justify-center gap-4 mb-8">
                <h2 className="text-3xl md:text-5xl lg:text-6xl font-elegant font-bold text-[#F5F5F5]">
                  백도화 시크릿 비첩 아카이브
                </h2>
                <Link
                  href="/ebooks"
                  className="hidden md:inline-flex items-center gap-2 text-base md:text-lg font-medium transition-all duration-300 ml-4 relative group/link"
                  style={{
                    color: 'var(--accent-gold)',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.filter = 'drop-shadow(0 0 8px var(--accent-gold-soft))'
                    e.currentTarget.style.transform = 'translateX(2px)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.filter = 'none'
                    e.currentTarget.style.transform = 'translateX(0)'
                  }}
                >
                  전체 보기
                  <span className="transition-transform duration-300 group-hover/link:translate-x-1">→</span>
                  <span
                    className="absolute bottom-0 left-0 w-0 h-0.5 transition-all duration-300 group-hover/link:w-full"
                    style={{
                      background: 'var(--accent-gold)',
                      boxShadow: '0 0 6px var(--accent-gold-soft)',
                    }}
                  />
                </Link>
              </div>
            </Reveal>

            <Reveal delayMs={300}>
              <p className="text-base md:text-lg max-w-3xl mx-auto text-[#EDE6DA] opacity-80 leading-relaxed">
                연애·풍요·재회의 '기준'을 만드는 4권의 시크릿 비첩.<br />
                지금 당신에게 필요한 흐름부터 선택하세요.
              </p>
            </Reveal>
          </div>

          {/* [상단] 한 줄 4개 작은 컬렉션 티저 갤러리 */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-6 mb-[var(--main-gap-gallery-detail)]">
            {ebooks.map((ebook, index) => (
              <Reveal key={`teaser-${ebook.href}`} delayMs={80 * index}>
                <Link
                  href={ebook.href}
                  className="group block relative aspect-[3/4] rounded-xl overflow-hidden border border-white/10 hover:border-[#D8BFA3]/65 bg-[#120816]/60 transition-all duration-500 shadow-[0_12px_36px_rgba(0,0,0,0.4)]"
                >
                  <Image
                    src={ebook.galleryImage}
                    alt={ebook.title}
                    fill
                    sizes="(max-width: 768px) 50vw, 25vw"
                    className="object-cover transition-all duration-700 ease-out group-hover:scale-[1.03] group-hover:brightness-110"
                  />
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(10,5,20,0.05) 45%, rgba(10,5,20,0.65) 78%, rgba(10,5,20,0.92) 100%)',
                    }}
                  />
                  <div className="absolute inset-x-0 bottom-0 p-4 md:p-5 flex items-end justify-between gap-2">
                    <h3 className="text-base md:text-lg font-elegant font-bold text-[#F5F5F5] group-hover:text-[var(--accent-gold-light)] transition-colors duration-500">
                      {ebook.title}
                    </h3>
                    <span className="text-xs text-[#D8BFA3]/75 group-hover:text-[#F5E6D3] group-hover:translate-x-0.5 transition-all duration-500">
                      →
                    </span>
                  </div>
                </Link>
              </Reveal>
            ))}
          </div>

          {/* [하단] 4권 교차형 에디토리얼 블록 (1,3: 이미지 좌 / 2,4: 이미지 우) */}
          <div className="flex flex-col gap-[var(--main-gap-banner-stack)]">
            {ebooks.map((ebook, index) => {
              const isImageRight = index % 2 === 1
              return (
                <Reveal key={`editorial-${ebook.href}`} delayMs={100 + index * 80}>
                  <div className="main-card-glass rounded-3xl overflow-hidden group">
                    <div className="flex flex-col md:flex-row items-stretch">
                      {/* 이미지 영역 (PC 45%, 4종 동일 비율·높이 통일) */}
                      <div
                        className={`relative w-full md:w-[45%] shrink-0 min-h-[290px] sm:min-h-[320px] md:min-h-[400px] overflow-hidden ${
                          isImageRight ? 'md:order-2' : 'md:order-1'
                        }`}
                      >
                        <Image
                          src={ebook.editorialImage}
                          alt={ebook.title}
                          fill
                          sizes="(max-width: 768px) 100vw, 45vw"
                          className="object-cover object-center transition-all duration-700 ease-out group-hover:scale-[1.03] group-hover:brightness-105"
                        />
                        <div
                          className="absolute inset-0 pointer-events-none"
                          style={{
                            background: isImageRight
                              ? 'linear-gradient(90deg, rgba(16,8,28,0.45) 0%, transparent 45%)'
                              : 'linear-gradient(270deg, rgba(16,8,28,0.45) 0%, transparent 45%)',
                          }}
                        />
                      </div>

                      {/* 텍스트 영역 (PC 55%, 세로 중앙 정렬 유지) */}
                      <div
                        className={`w-full md:w-[55%] p-8 md:p-12 lg:p-14 flex flex-col justify-center text-left ${
                          isImageRight ? 'md:order-1' : 'md:order-2'
                        }`}
                      >
                        <div className="mb-4">
                          <span
                            className="inline-block px-3.5 py-1 rounded-full border text-[10px] md:text-xs tracking-wider"
                            style={{
                              borderColor: 'rgba(216, 191, 163, 0.3)',
                              background: 'rgba(59, 15, 27, 0.4)',
                              color: 'var(--text-ivory)',
                            }}
                          >
                            {ebook.subLabel}
                          </span>
                        </div>

                        <h3 className="text-2xl sm:text-3xl md:text-[34px] leading-snug font-elegant font-bold mb-3 text-[#F5F5F5] group-hover:text-[var(--accent-gold-light)] transition-colors duration-500">
                          {ebook.editorialTitle}
                        </h3>

                        <p className="text-[17px] sm:text-[18px] md:text-[20px] font-elegant font-medium leading-relaxed text-[var(--accent-gold)] opacity-95 mb-3.5 break-keep">
                          {ebook.hookCopy}
                        </p>

                        <p className="text-[15px] sm:text-[16px] md:text-[17px] leading-[1.75] mb-7 md:mb-8 text-[#EDE6DA]/85 group-hover:text-[#EDE6DA] transition-colors font-light break-keep max-w-xl">
                          {ebook.desc}
                        </p>

                        <div>
                          <Link
                            href={ebook.href}
                            className="inline-flex items-center justify-center gap-2.5 min-w-[180px] h-[50px] px-7 rounded-xl border border-[#D8BFA3]/40 text-[var(--accent-gold)] bg-[#3B0F1B]/30 hover:bg-[#3B0F1B]/60 hover:border-[#D8BFA3]/80 transition-all duration-500 text-[15px] md:text-[16px] font-bold tracking-widest"
                          >
                            자세히 보기
                            <span className="transition-transform duration-500 group-hover:translate-x-1">→</span>
                          </Link>
                        </div>
                      </div>
                    </div>
                  </div>
                </Reveal>
              )
            })}
          </div>
        </div>
      </Reveal>
    </section>
  )
}
