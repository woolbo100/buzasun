'use client'

import Image from 'next/image'
import Reveal from './Reveal'

export default function WhySeoncheonCodeSection() {
  return (
    <section
      className="relative w-full overflow-hidden py-[var(--main-gap-section-half)]"
      style={{ background: 'transparent' }}
    >
      <div className="container-premium relative z-10 text-center">
        {/* 1. 배지 */}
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
                백도화가 선천코드를 읽는 이유
              </p>
            </div>
          </div>
        </Reveal>

        {/* 2. 제목 */}
        <Reveal delayMs={200}>
          <div className="flex flex-col items-center justify-center gap-4 mb-8">
            <h2 className="text-[27px] md:text-[43px] lg:text-[54px] font-elegant font-bold text-[#F5F5F5] leading-[1.3] md:leading-[1.3] lg:leading-[1.3] break-keep">
              연애도, 돈도.
              <br />
              왜 늘 비슷한 곳에서 막힐까요?
            </h2>
          </div>
        </Reveal>

        {/* 3. 설명 문구 */}
        <Reveal delayMs={300}>
          <div className="mb-10 md:mb-12">
            <p className="text-base md:text-lg max-w-3xl mx-auto text-[#EDE6DA]/90 leading-relaxed break-keep">
              다른 사람을 만나도, 마음이 깊어지면 또 내 마음부터 접습니다.
              <br className="hidden sm:inline" />{' '}
              이번 달엔 돈을 모아보려 했는데, 월말이면 다시 같은 걱정을 합니다.
            </p>
            <p className="mt-4 md:mt-5 text-[19px] md:text-[21px] font-elegant font-medium max-w-4xl mx-auto text-[#E5C4BB] leading-relaxed break-keep lg:whitespace-nowrap">
              장면은 달라져도, 익숙한 순간에 되풀이하는 반응과 선택에는 패턴이 있습니다.
            </p>
          </div>
        </Reveal>

        {/* 4. 16:9 가로 이미지 (오버레이/필터 없음, 원본 비율 전체 표시) */}
        <Reveal delayMs={350}>
          <div className="w-full">
            <div className="relative w-full aspect-video rounded-2xl md:rounded-[28px] overflow-hidden border border-[rgba(212,178,167,0.3)] shadow-[0_18px_46px_rgba(6,3,14,0.65)]">
              <Image
                src="/image/baekdohwa-garden-crossroads.webp"
                alt="분홍빛 노을이 비치는 한옥 창호 너머로 연못과 열린 문을 향해 갈라지는 두 돌길"
                fill
                sizes="(max-width: 1440px) 100vw, 1344px"
                className="object-contain"
              />
            </div>
          </div>
        </Reveal>

        {/* 5. 이미지 아래 문구 */}
        <Reveal delayMs={400}>
          <p className="text-base md:text-lg max-w-3xl mx-auto text-[#EDE6DA]/90 leading-relaxed break-keep mt-10 md:mt-12">
            백도화는 사람마다 타고난 기질을{' '}
            <span className="text-[#FAF7F2] font-semibold">&lsquo;선천코드&rsquo;</span>로 읽습니다.
            <br className="hidden sm:inline" />{' '}
            내가 어떤 순간에 익숙한 선택으로 돌아가는지 살펴보는 단서입니다.
          </p>
        </Reveal>

        {/* 6. 마지막 강조 문장 (피치핑크 포인트) */}
        <Reveal delayMs={450}>
          <p className="text-[22px] md:text-[26px] font-elegant font-semibold max-w-4xl mx-auto text-[#E5C4BB] leading-relaxed break-keep md:whitespace-nowrap mt-8 md:mt-10">
            내 패턴을 알아차리면, 다음번엔 다르게 선택할 수 있습니다.
          </p>
        </Reveal>
      </div>
    </section>
  )
}
