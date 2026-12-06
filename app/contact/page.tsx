'use client'

import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import GlobalBackground from '@/components/GlobalBackground'
import Reveal from '@/components/Reveal'
import { Mail, MessageCircle, Clock, Truck, ShieldCheck, HelpCircle } from 'lucide-react'

const CARD_CLASS =
  'h-full flex flex-col rounded-[14px] p-7 md:p-9 border border-[rgba(212,178,167,0.22)] hover:border-[rgba(212,178,167,0.42)] bg-[linear-gradient(135deg,rgba(26,15,46,0.52)_0%,rgba(12,6,24,0.54)_100%)] backdrop-blur-[8px] shadow-[0_12px_36px_rgba(0,0,0,0.4)] transition-colors duration-300'

const ICON_BOX_CLASS =
  'w-11 h-11 rounded-full bg-[rgba(212,178,167,0.1)] border border-[rgba(212,178,167,0.25)] flex items-center justify-center text-[var(--accent-gold)] shrink-0'

export default function ContactPage() {
  return (
    <main className="relative min-h-screen bg-[#0a0514] text-white">
      <GlobalBackground src="/image/main.png">
        <Navigation />

        <div className="relative z-10 pt-36 md:pt-44 pb-24 md:pb-32">
          <div className="container-premium max-w-7xl mx-auto px-6">
            {/* 상단 타이틀 영역 (비록 페이지 기준 통일) */}
            <section className="text-center mb-14 md:mb-20">
              <Reveal delayMs={100}>
                <div className="mb-4 flex justify-center items-center gap-2.5">
                  <span className="h-[1px] w-6 bg-[var(--accent-gold)]/40" />
                  <span className="text-xs md:text-sm font-bold tracking-[0.32em] text-[var(--accent-gold)] uppercase font-elegant">
                    CUSTOMER CARE
                  </span>
                  <span className="h-[1px] w-6 bg-[var(--accent-gold)]/40" />
                </div>

                <h1 className="text-4xl sm:text-5xl md:text-7xl font-elegant font-bold text-white mb-4 tracking-wide leading-tight">
                  문의하기
                </h1>

                <div className="flex justify-center -mt-1 mb-4 md:-mt-2 md:mb-5 pointer-events-none select-none">
                  <img
                    src="/image/baekdohwa-rose-gold-divider.png"
                    alt=""
                    aria-hidden="true"
                    className="w-[180px] sm:w-[220px] md:w-[260px] max-w-full h-auto object-contain opacity-85"
                  />
                </div>

                <p className="text-[17px] sm:text-lg md:text-[20px] text-[#EDE6DA]/85 max-w-2xl mx-auto break-keep leading-[1.8] font-light font-elegant">
                  당신의 소중한 이야기에 귀 기울이겠습니다.<br />
                  궁금한 점이 있다면 언제든 편하게 문의해 주세요.
                </p>
              </Reveal>
            </section>

            {/* 상단 4개 카드: 2열 2행 (PC 가로 32px / 세로 44px, 모바일 1열) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-y-8 md:gap-x-8 md:gap-y-11">
              {/* 1. 고객센터 안내 */}
              <Reveal delayMs={180}>
                <div className={CARD_CLASS}>
                  <div className="flex items-center gap-4 mb-5">
                    <div className={ICON_BOX_CLASS}>
                      <HelpCircle className="w-5 h-5" />
                    </div>
                    <h2 className="text-2xl md:text-[28px] font-elegant font-bold text-[#F5F2EB]">
                      고객센터 안내
                    </h2>
                  </div>
                  <div className="text-[16px] md:text-[17px] text-[#EDE6DA]/85 leading-[1.75] break-keep font-light">
                    <p>
                      백도화 매력학당은 고객님의 소중한 목소리에 항상 귀를 기울이고 있습니다. 서비스 이용 중 불편함이나 궁금한 점이 있으시면 아래 채널로 문의 바랍니다.
                    </p>
                  </div>
                </div>
              </Reveal>

              {/* 2. 실시간 문의 */}
              <Reveal delayMs={240}>
                <div className={CARD_CLASS}>
                  <div className="flex items-center gap-4 mb-5">
                    <div className={ICON_BOX_CLASS}>
                      <MessageCircle className="w-5 h-5" />
                    </div>
                    <h2 className="text-2xl md:text-[28px] font-elegant font-bold text-[#F5F2EB]">
                      실시간 문의
                    </h2>
                  </div>
                  <div className="space-y-4">
                    <a
                      href="https://pf.kakao.com/_CxdfxgG"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-3 w-full h-[58px] px-6 rounded-xl bg-[linear-gradient(110deg,#552334_0%,#431a2a_55%,#32141f_100%)] hover:bg-[linear-gradient(110deg,#64293d_0%,#522034_55%,#3e1927_100%)] border border-[rgba(212,178,167,0.45)] hover:border-[rgba(235,213,205,0.85)] text-[#F5E6D3] text-[17px] md:text-[18px] font-semibold tracking-wide transition-all duration-300"
                    >
                      <span className="w-6 h-6 flex items-center justify-center shrink-0">
                        <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                          <path d="M12 3c-4.97 0-9 3.185-9 7.115 0 2.558 1.712 4.8 4.37 6.042l-.845 3.125c-.102.378.121.758.488.825.105.02.21.02.315 0l3.73-2.482c.31.03.623.045.942.045 4.97 0 9-3.185 9-7.115S16.97 3 12 3z" />
                        </svg>
                      </span>
                      <span>카카오채널 문의하기</span>
                    </a>

                    <a
                      href="mailto:buzasun@naver.com"
                      className="flex items-center gap-4 px-5 py-3.5 rounded-xl bg-[rgba(26,15,46,0.45)] hover:bg-[rgba(38,22,64,0.6)] border border-[rgba(212,178,167,0.2)] hover:border-[rgba(212,178,167,0.45)] transition-all duration-300"
                    >
                      <Mail className="w-5 h-5 text-[var(--accent-gold)] shrink-0" />
                      <div>
                        <p className="text-[11px] text-[var(--accent-gold)]/75 uppercase tracking-[0.2em]">
                          Email Inquiry
                        </p>
                        <p className="text-[16px] md:text-[17px] font-medium text-[#EDE6DA]">
                          buzasun@naver.com
                        </p>
                      </div>
                    </a>
                  </div>
                </div>
              </Reveal>

              {/* 3. 운영시간 */}
              <Reveal delayMs={300}>
                <div className={CARD_CLASS}>
                  <div className="flex items-center gap-4 mb-5">
                    <div className={ICON_BOX_CLASS}>
                      <Clock className="w-5 h-5" />
                    </div>
                    <h2 className="text-2xl md:text-[28px] font-elegant font-bold text-[#F5F2EB]">
                      운영시간
                    </h2>
                  </div>
                  <div className="space-y-3.5 text-[#EDE6DA]/85 text-[16px] md:text-[17px] leading-[1.7] font-light">
                    <div className="flex justify-between items-center border-b border-[rgba(212,178,167,0.14)] pb-2.5">
                      <span>평일 (월-금)</span>
                      <span className="font-semibold text-[#F5F2EB]">10:00 - 18:00</span>
                    </div>
                    <div className="flex justify-between items-center border-b border-[rgba(212,178,167,0.14)] pb-2.5">
                      <span>점심시간</span>
                      <span className="font-semibold text-[#F5F2EB]">12:30 - 13:30</span>
                    </div>
                    <div className="flex justify-between items-center text-[#EDE6DA]/60 pt-1">
                      <span>주말 및 공휴일</span>
                      <span>휴무 (채널 문의 가능)</span>
                    </div>
                  </div>
                </div>
              </Reveal>

              {/* 4. 배송 및 리포트 안내 */}
              <Reveal delayMs={360}>
                <div className={CARD_CLASS}>
                  <div className="flex items-center gap-4 mb-5">
                    <div className={ICON_BOX_CLASS}>
                      <Truck className="w-5 h-5" />
                    </div>
                    <h2 className="text-2xl md:text-[28px] font-elegant font-bold text-[#F5F2EB]">
                      배송 및 리포트 안내
                    </h2>
                  </div>
                  <div className="space-y-4 text-[#EDE6DA]/85 text-[16px] md:text-[17px] leading-[1.75] break-keep font-light">
                    <div>
                      <p className="font-semibold text-[var(--accent-gold)] mb-1">[실물 상품 배송]</p>
                      <p>
                        결제 완료 후 평일 기준 2-3일 이내에 출고됩니다. 제주 및 도서산간 지역은 추가 배송비가 발생할 수 있습니다.
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-[var(--accent-gold)] mb-1">[디지털 리포트 발송]</p>
                      <p>
                        개인 맞춤 제작 상품으로, 주문 시 입력하신 이메일로 24시간 이내(영업일 기준) 발송해 드립니다.
                      </p>
                    </div>
                  </div>
                </div>
              </Reveal>
            </div>

            {/* 5. 환불 정책 요약 (하단 전체 폭 가로형 카드, 2열 내부 구성) */}
            <div className="mt-8 md:mt-11">
              <Reveal delayMs={420}>
                <div className={CARD_CLASS}>
                  <div className="flex items-center gap-4 mb-5">
                    <div className={ICON_BOX_CLASS}>
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <h2 className="text-2xl md:text-[28px] font-elegant font-bold text-[#F5F2EB]">
                      환불 정책 요약
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-10 text-[#EDE6DA]/85 text-[16px] md:text-[17px] leading-[1.75] break-keep font-light">
                    <div className="space-y-2">
                      <p className="font-semibold text-[#F5F2EB]">디지털 상품 (리포트/전자책)</p>
                      <p>
                        콘텐츠 특성상 열람 혹은 발송 후에는 환불이 불가합니다. 단, 오기재나 파일 오류 시 즉시 재발송해 드립니다.
                      </p>
                    </div>
                    <div className="space-y-2">
                      <p className="font-semibold text-[#F5F2EB]">실물 상품</p>
                      <p>
                        상품 수령 후 7일 이내에 반품/교환 신청이 가능합니다. 단, 상품이 훼손된 경우 환불이 제한될 수 있습니다.
                      </p>
                    </div>
                  </div>

                  <div className="mt-7 pt-5 border-t border-[rgba(212,178,167,0.14)] text-center">
                    <p className="text-sm text-[#EDE6DA]/55">
                      상세한 내용은 이용약관 및 환불 정책 페이지를 참고해주세요.
                    </p>
                  </div>
                </div>
              </Reveal>
            </div>
          </div>
        </div>

        <Footer />
      </GlobalBackground>
    </main>
  )
}
