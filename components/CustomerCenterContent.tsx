'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import GlobalBackground from '@/components/GlobalBackground'
import Reveal from '@/components/Reveal'
import PrivateInquirySection from '@/components/PrivateInquirySection'
import {
  Mail,
  MessageCircle,
  Clock,
  Pin,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Loader2,
  AlertCircle,
  Bell,
} from 'lucide-react'

const CARD_CLASS =
  'h-full flex flex-col rounded-[14px] p-7 md:p-9 border border-[rgba(212,178,167,0.22)] hover:border-[rgba(212,178,167,0.42)] bg-[linear-gradient(135deg,rgba(26,15,46,0.52)_0%,rgba(12,6,24,0.54)_100%)] backdrop-blur-[8px] shadow-[0_12px_36px_rgba(0,0,0,0.4)] transition-colors duration-300'

const ICON_BOX_CLASS =
  'w-11 h-11 rounded-full bg-[rgba(212,178,167,0.1)] border border-[rgba(212,178,167,0.25)] flex items-center justify-center text-[var(--accent-gold)] shrink-0'

interface PublicNoticeItem {
  id: string
  displayNo: number
  title: string
  content: string
  image_url: string | null
  is_pinned: boolean
  created_at: string
}

function formatKoreanDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}.${m}.${day}`
}

export default function CustomerCenterContent() {
  const [notices, setNotices] = useState<PublicNoticeItem[]>([])
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedNotice, setSelectedNotice] = useState<PublicNoticeItem | null>(null)
  const listScrollYRef = useRef<number | null>(null)
  const selectedNoticeRef = useRef<PublicNoticeItem | null>(null)

  useEffect(() => {
    selectedNoticeRef.current = selectedNotice
  }, [selectedNotice])

  const fetchNotices = useCallback(async (targetPage: number) => {
    try {
      setLoading(true)
      setError(null)
      const res = await fetch(`/api/notices?page=${targetPage}&pageSize=10`, {
        cache: 'no-store',
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '공지사항을 불러오지 못했습니다.')
      }
      setNotices(json.notices || [])
      setPage(json.pagination?.page || targetPage)
      setTotalPages(json.pagination?.totalPages || 1)
      setTotalCount(json.pagination?.totalCount || 0)
    } catch (err: any) {
      setError(err?.message || '공지사항을 불러오는 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchNotices(page)
  }, [fetchNotices, page])

  // /contact#notices 또는 /support#notices 직접 접근 시 공지사항 영역으로 스크롤
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#notices') {
      const el = document.getElementById('notices')
      if (el) {
        setTimeout(() => {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }, 120)
      }
    }
  }, [])

  // 브라우저 뒤로 가기(←) 클릭 시 이전 페이지(예: 비밀상점)로 이탈하지 않고 공지사항 목록으로 복귀
  useEffect(() => {
    if (typeof window === 'undefined') return
    const handlePopState = () => {
      if (selectedNoticeRef.current) {
        setSelectedNotice(null)
        const savedY = listScrollYRef.current
        if (savedY !== null) {
          requestAnimationFrame(() => {
            window.scrollTo({ top: savedY, behavior: 'auto' })
          })
        }
      }
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const handleOpenNotice = (item: PublicNoticeItem) => {
    if (typeof window !== 'undefined') {
      listScrollYRef.current = window.scrollY
      try {
        window.history.pushState(
          { bdhNoticeDetail: true, noticeId: item.id },
          '',
          `${window.location.pathname}#notice-${item.id}`
        )
      } catch {
        // ignore history errors
      }
    }
    setSelectedNotice(item)
    const el = document.getElementById('notices')
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  const handleCloseNotice = () => {
    setSelectedNotice(null)
    if (typeof window !== 'undefined') {
      try {
        window.history.replaceState(null, '', `${window.location.pathname}#notices`)
      } catch {
        // ignore history errors
      }
      const savedY = listScrollYRef.current
      if (savedY !== null) {
        requestAnimationFrame(() => {
          window.scrollTo({ top: savedY, behavior: 'auto' })
        })
      }
    }
  }

  return (
    <main className="relative min-h-screen bg-[#0a0514] text-white">
      <GlobalBackground src="/image/main.png">
        <Navigation />

        <div className="relative z-10 pt-36 md:pt-44 pb-24 md:pb-32">
          <div className="container-premium max-w-7xl mx-auto px-6">
            {/* 상단 타이틀 영역 */}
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
                  고객센터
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

            {/* 실시간 문의 + 운영시간 카드 (PC 2열 / 모바일 1열) */}
            <section className="grid grid-cols-1 md:grid-cols-2 gap-y-8 md:gap-x-8">
              {/* 1. 실시간 문의 */}
              <Reveal delayMs={180}>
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

              {/* 2. 운영시간 */}
              <Reveal delayMs={240}>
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
            </section>

            {/* 공지사항 게시판 영역 (넓은 단독 영역, 별도 탭 없음) */}
            <section id="notices" className="mt-16 md:mt-24 scroll-mt-28">
              <Reveal delayMs={300}>
                <div
                  className={`rounded-[16px] p-7 md:p-11 border border-[rgba(212,178,167,0.24)] backdrop-blur-[10px] shadow-[0_14px_40px_rgba(0,0,0,0.45)] transition-colors duration-300 ${
                    selectedNotice
                      ? 'bg-[linear-gradient(135deg,rgba(22,12,38,0.88)_0%,rgba(12,6,24,0.90)_100%)]'
                      : 'bg-[linear-gradient(135deg,rgba(26,15,46,0.58)_0%,rgba(12,6,24,0.62)_100%)]'
                  }`}
                >
                  {/* 공지사항 헤더 */}
                  <div className="mb-8 md:mb-10 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-[rgba(212,178,167,0.18)] pb-6">
                    <div>
                      <div className="flex items-center gap-2 mb-2">
                        <span className="h-[1px] w-5 bg-[var(--accent-gold)]/50" />
                        <span className="text-xs font-bold tracking-[0.3em] text-[var(--accent-gold)] uppercase font-elegant">
                          NOTICE
                        </span>
                      </div>
                      <h2 className="text-2xl sm:text-3xl md:text-4xl font-elegant font-bold text-[#F5F2EB] tracking-wide">
                        공지사항
                      </h2>
                      <p className="mt-2 text-sm sm:text-[15px] text-[#EDE6DA]/70 font-light break-keep">
                        백도화 매력학당의 새로운 소식과 서비스 이용 안내를 확인하실 수 있습니다.
                      </p>
                    </div>
                    {!selectedNotice && totalCount > 0 && (
                      <p className="text-xs text-[var(--accent-gold)]/80 shrink-0">
                        총 {totalCount.toLocaleString()}건
                      </p>
                    )}
                  </div>

                  {/* 상세보기 뷰 */}
                  {selectedNotice ? (
                    <article className="space-y-6">
                      <div className="border-b border-[rgba(212,178,167,0.16)] pb-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {selectedNotice.is_pinned && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#6E2334]/70 text-[#F5E6D3] border border-[rgba(212,178,167,0.45)]">
                                <Pin className="w-3 h-3" />
                                중요 공지
                              </span>
                            )}
                            <span className="text-xs sm:text-sm text-[#EDE6DA]/80">
                              작성일 {formatKoreanDate(selectedNotice.created_at)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handleCloseNotice}
                            className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-[#EDE6DA]/80 hover:text-[var(--accent-gold)] transition-colors"
                          >
                            <ArrowLeft className="w-4 h-4" />
                            목록으로
                          </button>
                        </div>
                        <h3 className="text-xl sm:text-2xl md:text-[26px] font-elegant font-bold text-[#F5F2EB] leading-snug break-keep">
                          {selectedNotice.title}
                        </h3>
                      </div>

                      {selectedNotice.image_url && (
                        <div className="my-8 md:my-10 flex justify-start">
                          <div className="inline-flex max-w-full rounded-xl overflow-hidden border border-[rgba(212,178,167,0.25)] bg-black/20 shadow-[0_10px_28px_rgba(0,0,0,0.35)]">
                            <img
                              src={selectedNotice.image_url}
                              alt={selectedNotice.title}
                              className="block w-auto max-w-full h-auto max-h-[680px] object-contain"
                            />
                          </div>
                        </div>
                      )}

                      <div className="py-2 space-y-5 text-[17px] sm:text-[18px] text-[#F5EFE6] leading-[1.85] break-words font-normal">
                        {selectedNotice.content.split(/\n{2,}/).map((paragraph, pIdx) => (
                          <p key={pIdx} className="whitespace-pre-line">
                            {paragraph}
                          </p>
                        ))}
                      </div>

                      <div className="pt-6 border-t border-[rgba(212,178,167,0.16)] flex justify-start">
                        <button
                          type="button"
                          onClick={handleCloseNotice}
                          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[rgba(26,15,46,0.55)] hover:bg-[rgba(45,25,75,0.7)] border border-[rgba(212,178,167,0.35)] hover:border-[rgba(235,213,205,0.75)] text-sm font-semibold text-[#F5E6D3] transition-all"
                        >
                          <ArrowLeft className="w-4 h-4" />
                          목록으로 돌아가기
                        </button>
                      </div>
                    </article>
                  ) : loading ? (
                    <div className="py-16 flex flex-col items-center justify-center gap-3 text-[#EDE6DA]/65">
                      <Loader2 className="w-7 h-7 animate-spin text-[var(--accent-gold)]" />
                      <p className="text-sm">공지사항을 불러오는 중입니다...</p>
                    </div>
                  ) : error ? (
                    <div className="py-14 px-6 rounded-xl border border-rose-400/25 bg-rose-950/20 text-center space-y-3">
                      <AlertCircle className="w-8 h-8 text-rose-300 mx-auto" />
                      <p className="text-sm text-rose-200/90">{error}</p>
                      <button
                        type="button"
                        onClick={() => fetchNotices(page)}
                        className="px-4 py-2 rounded-lg text-xs font-semibold border border-[rgba(212,178,167,0.4)] text-[#F5E6D3] hover:bg-white/10 transition-colors"
                      >
                        다시 불러오기
                      </button>
                    </div>
                  ) : notices.length === 0 ? (
                    <div className="py-16 px-6 rounded-xl border border-dashed border-[rgba(212,178,167,0.2)] bg-black/15 text-center space-y-3">
                      <Bell className="w-8 h-8 text-[var(--accent-gold)]/60 mx-auto" />
                      <p className="text-base font-medium text-[#F5F2EB]/90">
                        현재 등록된 공지사항이 없습니다.
                      </p>
                      <p className="text-xs sm:text-sm text-[#EDE6DA]/60 font-light">
                        새로운 소식이나 안내 사항이 등록되면 이곳에서 가장 먼저 확인하실 수 있습니다.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* 데스크톱/모바일 공용 반응형 게시판 리스트 */}
                      <div className="divide-y divide-[rgba(212,178,167,0.14)] border-b border-[rgba(212,178,167,0.16)]">
                        {/* 테이블 헤더 (PC) */}
                        <div className="hidden md:grid md:grid-cols-[80px_1fr_130px] gap-4 px-4 py-3 text-xs font-semibold text-[var(--accent-gold)]/80 tracking-wider uppercase">
                          <span className="text-center">번호</span>
                          <span>제목</span>
                          <span className="text-right">작성일</span>
                        </div>

                        {notices.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleOpenNotice(item)}
                            className={`group w-full text-left px-3 md:px-4 py-4 md:py-4.5 grid grid-cols-1 md:grid-cols-[80px_1fr_130px] gap-2 md:gap-4 items-center transition-colors ${
                              item.is_pinned
                                ? 'bg-[rgba(110,35,52,0.18)] hover:bg-[rgba(110,35,52,0.28)]'
                                : 'hover:bg-white/[0.04]'
                            }`}
                          >
                            {/* 번호 / 중요 배지 */}
                            <div className="flex items-center md:justify-center gap-2">
                              {item.is_pinned ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#6E2334]/75 text-[#F5E6D3] border border-[rgba(212,178,167,0.4)]">
                                  <Pin className="w-3 h-3" />
                                  중요
                                </span>
                              ) : (
                                <span className="text-xs md:text-sm text-[#EDE6DA]/80 font-mono">
                                  {item.displayNo}
                                </span>
                              )}
                              <span className="md:hidden text-xs text-[#EDE6DA]/80 ml-auto">
                                {formatKoreanDate(item.created_at)}
                              </span>
                            </div>

                            {/* 제목 */}
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-[15px] md:text-[16px] font-medium text-[#F5F2EB] group-hover:text-[var(--accent-gold)] transition-colors truncate">
                                {item.title}
                              </span>
                            </div>

                            {/* 작성일 (PC) */}
                            <span className="hidden md:block text-right text-sm text-[#EDE6DA]/80 font-light">
                              {formatKoreanDate(item.created_at)}
                            </span>
                          </button>
                        ))}
                      </div>

                      {/* 페이지네이션 */}
                      {totalPages > 1 && (
                        <div className="mt-8 flex items-center justify-center gap-2">
                          <button
                            type="button"
                            disabled={page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                            className="w-9 h-9 rounded-lg border border-[rgba(212,178,167,0.25)] flex items-center justify-center text-[#EDE6DA] hover:bg-white/10 disabled:opacity-35 disabled:pointer-events-none"
                            aria-label="이전 페이지"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pNum) => (
                            <button
                              key={pNum}
                              type="button"
                              onClick={() => setPage(pNum)}
                              className={`w-9 h-9 rounded-lg text-sm font-semibold transition-all ${
                                pNum === page
                                  ? 'bg-[#6E2334] text-[#F5E6D3] border border-[rgba(212,178,167,0.65)]'
                                  : 'border border-[rgba(212,178,167,0.2)] text-[#EDE6DA]/70 hover:bg-white/10 hover:text-white'
                              }`}
                            >
                              {pNum}
                            </button>
                          ))}
                          <button
                            type="button"
                            disabled={page >= totalPages}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                            className="w-9 h-9 rounded-lg border border-[rgba(212,178,167,0.25)] flex items-center justify-center text-[#EDE6DA] hover:bg-white/10 disabled:opacity-35 disabled:pointer-events-none"
                            aria-label="다음 페이지"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </Reveal>
            </section>

            {/* 비공개 1:1 문의 영역 (공지사항 아래) */}
            <PrivateInquirySection />
          </div>
        </div>

        <Footer />
      </GlobalBackground>
    </main>
  )
}
