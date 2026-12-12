'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { authFetch } from '@/lib/auth-fetch'
import {
  INQUIRY_CATEGORIES,
  type CustomerInquiryView,
  type InquiryCategory,
} from '@/lib/inquiry'
import {
  Lock,
  Send,
  Search,
  Eye,
  EyeOff,
  CheckCircle2,
  Loader2,
  ChevronDown,
  ChevronUp,
  LogIn,
} from 'lucide-react'

type PanelMode = 'idle' | 'write' | 'success' | 'lookup'

function formatKoreanDateTime(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export default function PrivateInquirySection() {
  const [mode, setMode] = useState<PanelMode>('idle')
  const [authChecked, setAuthChecked] = useState(false)
  const [isMember, setIsMember] = useState(false)

  // 문의 작성 상태
  const [category, setCategory] = useState<InquiryCategory>('product_service')
  const [customerName, setCustomerName] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [password, setPassword] = useState('')
  const [showWritePassword, setShowWritePassword] = useState(false)
  const [privacyAgreed, setPrivacyAgreed] = useState(false)
  const [clientRequestId, setClientRequestId] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `inq-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  )
  const [submitting, setSubmitting] = useState(false)
  const [writeError, setWriteError] = useState<string | null>(null)

  // 내 문의 확인 상태
  const [lookupEmail, setLookupEmail] = useState('')
  const [lookupPassword, setLookupPassword] = useState('')
  const [showLookupPassword, setShowLookupPassword] = useState(false)
  const [lookupLoading, setLookupLoading] = useState(false)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [hasSearched, setHasSearched] = useState(false)
  const [inquiries, setInquiries] = useState<CustomerInquiryView[]>([])
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const loadMemberInquiries = useCallback(async () => {
    try {
      setLookupLoading(true)
      setLookupError(null)
      const res = await authFetch('/api/inquiries/my', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '문의 내역을 불러오지 못했습니다.')
      }
      const list: CustomerInquiryView[] = json.inquiries || []
      setInquiries(list)
      setHasSearched(true)
      if (list.length > 0) setExpandedId(list[0].id)
    } catch (err: any) {
      setLookupError(err?.message || '문의 조회 중 오류가 발생했습니다.')
    } finally {
      setLookupLoading(false)
    }
  }, [])

  // 로그인 세션 확인 및 회원명·이메일 자동 채움
  useEffect(() => {
    let active = true
    async function initAuth() {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession()
        if (!active) return
        if (session?.user) {
          setIsMember(true)
          const metaName =
            session.user.user_metadata?.full_name ||
            session.user.user_metadata?.name ||
            ''
          const email = session.user.email || ''
          setCustomerName((prev) => prev || String(metaName).trim())
          setCustomerEmail((prev) => prev || email)
          // 로그인 후 복귀 쿼리(?mode=my-inquiries)가 있으면 자동으로 내 문의 확인 열기
          if (typeof window !== 'undefined') {
            const sp = new URLSearchParams(window.location.search)
            if (sp.get('mode') === 'my-inquiries') {
              setMode('lookup')
              loadMemberInquiries()
            }
          }
        } else {
          setIsMember(false)
        }
      } finally {
        if (active) setAuthChecked(true)
      }
    }
    initAuth()
    return () => {
      active = false
    }
  }, [loadMemberInquiries])

  const openWrite = () => {
    setWriteError(null)
    setMode('write')
  }

  const openLookup = () => {
    setLookupError(null)
    setMode('lookup')
    if (isMember) {
      loadMemberInquiries()
    }
  }

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setWriteError(null)

    if (!customerName.trim()) {
      setWriteError('고객명을 입력해 주세요.')
      return
    }
    if (!customerEmail.trim()) {
      setWriteError('이메일을 입력해 주세요.')
      return
    }
    if (!title.trim()) {
      setWriteError('문의 제목을 입력해 주세요.')
      return
    }
    if (!content.trim()) {
      setWriteError('문의 내용을 입력해 주세요.')
      return
    }
    if (!isMember && password.length < 8) {
      setWriteError('비회원 문의 확인용 비밀번호는 8자 이상 입력해 주세요.')
      return
    }
    if (!privacyAgreed) {
      setWriteError('개인정보 수집 및 이용에 동의해 주세요.')
      return
    }

    try {
      setSubmitting(true)
      const fetchFn = isMember ? authFetch : fetch
      const res = await fetchFn('/api/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_request_id: clientRequestId,
          category,
          customer_name: customerName.trim(),
          customer_email: customerEmail.trim(),
          title: title.trim(),
          content: content.trim(),
          ...(isMember ? {} : { password }),
          privacy_agreed: true,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '문의 접수에 실패했습니다.')
      }

      // 작성 폼 초기화 및 다음 문의를 위한 새 멱등성 ID 발급
      setTitle('')
      setContent('')
      setPassword('')
      setPrivacyAgreed(false)
      setClientRequestId(
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `inq-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      )
      setMode('success')
    } catch (err: any) {
      setWriteError(err?.message || '문의 접수 중 오류가 발생했습니다.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleGuestLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (lookupLoading) return
    setLookupError(null)

    try {
      setLookupLoading(true)
      const res = await fetch('/api/inquiries/guest-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: lookupEmail.trim(),
          password: lookupPassword,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        setInquiries([])
        setHasSearched(true)
        setLookupError(json?.message || '이메일 또는 문의 비밀번호를 다시 확인해 주세요.')
        return
      }
      const list: CustomerInquiryView[] = json.inquiries || []
      setInquiries(list)
      setHasSearched(true)
      setExpandedId(list.length > 0 ? list[0].id : null)
    } catch {
      setLookupError('문의 조회 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      setLookupLoading(false)
    }
  }

  const statusBadgeClass = (status: CustomerInquiryView['status']) => {
    if (status === 'answered') {
      return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35'
    }
    if (status === 'in_progress') {
      return 'bg-sky-500/20 text-sky-200 border-sky-400/35'
    }
    return 'bg-[#6E2334]/55 text-[#F5E6D3] border-[rgba(212,178,167,0.45)]'
  }

  return (
    <section id="private-inquiry" className="mt-16 md:mt-24 scroll-mt-28">
      <div className="rounded-[16px] p-7 md:p-11 border border-[rgba(212,178,167,0.24)] bg-[linear-gradient(135deg,rgba(26,15,46,0.62)_0%,rgba(12,6,24,0.68)_100%)] backdrop-blur-[10px] shadow-[0_14px_40px_rgba(0,0,0,0.45)]">
        {/* 헤더 */}
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6 border-b border-[rgba(212,178,167,0.18)] pb-6">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="h-[1px] w-5 bg-[var(--accent-gold)]/50" />
              <span className="text-xs font-bold tracking-[0.3em] text-[var(--accent-gold)] uppercase font-elegant">
                PRIVATE SUPPORT
              </span>
            </div>
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-elegant font-bold text-[#F5F2EB] tracking-wide flex items-center gap-2.5">
              <Lock className="w-6 h-6 text-[var(--accent-gold)] shrink-0" />
              비공개 1:1 문의
            </h2>
            <p className="mt-2 text-sm sm:text-[15px] text-[#EDE6DA]/75 font-light break-keep">
              궁금한 사항을 남겨주시면 정성껏 답변해 드립니다. 문의 내용은 고객님과 관리자만 확인할 수 있습니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={openWrite}
              className={`inline-flex items-center justify-center gap-2 h-[48px] px-5 rounded-xl text-sm font-semibold transition-all duration-200 ${
                mode === 'write'
                  ? 'bg-[linear-gradient(110deg,#64293d_0%,#4b1e30_100%)] border border-[rgba(235,213,205,0.85)] text-[#FAF8F3]'
                  : 'bg-[linear-gradient(110deg,#552334_0%,#431a2a_55%,#32141f_100%)] hover:bg-[linear-gradient(110deg,#64293d_0%,#522034_55%,#3e1927_100%)] border border-[rgba(212,178,167,0.45)] text-[#F5E6D3]'
              }`}
            >
              <Send className="w-4 h-4" />
              1:1 문의하기
            </button>
            <button
              type="button"
              onClick={openLookup}
              className={`inline-flex items-center justify-center gap-2 h-[48px] px-5 rounded-xl text-sm font-semibold border transition-all duration-200 ${
                mode === 'lookup'
                  ? 'bg-[rgba(212,178,167,0.18)] border-[rgba(212,178,167,0.75)] text-[#FAF8F3]'
                  : 'bg-[rgba(26,15,46,0.45)] hover:bg-[rgba(38,22,64,0.65)] border-[rgba(212,178,167,0.3)] text-[#EDE6DA]'
              }`}
            >
              <Search className="w-4 h-4" />
              내 문의 확인
            </button>
          </div>
        </div>

        {/* 1) 문의 작성 폼 */}
        {mode === 'write' && (
          <form onSubmit={handleCreateSubmit} className="mt-8 space-y-5">
            {writeError && (
              <div className="rounded-xl border border-rose-400/40 bg-rose-950/35 px-4 py-3 text-xs sm:text-sm text-rose-200">
                {writeError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#EDE6DA]/80 mb-1.5">
                  문의 유형 <span className="text-rose-300">*</span>
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as InquiryCategory)}
                  className="w-full rounded-xl border border-[rgba(212,178,167,0.28)] bg-[#140921]/85 px-4 py-3 text-sm text-[#FAF8F3] focus:outline-none focus:border-[var(--accent-gold)]"
                >
                  {INQUIRY_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value} className="bg-[#1A0B2E] text-white">
                      {c.label}
                    </option>
                  ))}
                </select>
                {category === 'cancel_refund' && (
                  <p className="mt-1.5 text-[11px] text-amber-200/85 break-keep">
                    ※ 취소·환불 관련 문의는 상담용이며 공식 취소·환불 신청 및 처리 절차를 대체하지 않습니다.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#EDE6DA]/80 mb-1.5">
                  고객명 <span className="text-rose-300">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="성함을 입력해 주세요"
                  className="w-full rounded-xl border border-[rgba(212,178,167,0.28)] bg-[#140921]/85 px-4 py-3 text-sm text-[#FAF8F3] placeholder:text-white/30 focus:outline-none focus:border-[var(--accent-gold)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#EDE6DA]/80 mb-1.5">
                  답변 안내받을 이메일 <span className="text-rose-300">*</span>
                </label>
                <input
                  type="email"
                  required
                  maxLength={160}
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="example@email.com"
                  className="w-full rounded-xl border border-[rgba(212,178,167,0.28)] bg-[#140921]/85 px-4 py-3 text-sm text-[#FAF8F3] placeholder:text-white/30 focus:outline-none focus:border-[var(--accent-gold)]"
                />
              </div>

              {!isMember && authChecked && (
                <div>
                  <label className="block text-xs font-semibold text-[#EDE6DA]/80 mb-1.5">
                    문의 확인용 비밀번호 (8자 이상) <span className="text-rose-300">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showWritePassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      maxLength={100}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="답변 확인 시 사용할 비밀번호 (8자 이상)"
                      className="w-full rounded-xl border border-[rgba(212,178,167,0.28)] bg-[#140921]/85 pl-4 pr-11 py-3 text-sm text-[#FAF8F3] placeholder:text-white/30 focus:outline-none focus:border-[var(--accent-gold)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowWritePassword((v) => !v)}
                      aria-label={showWritePassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#EDE6DA]/60 hover:text-[var(--accent-gold)]"
                    >
                      {showWritePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#EDE6DA]/80 mb-1.5">
                문의 제목 <span className="text-rose-300">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="문의 제목을 입력해 주세요"
                className="w-full rounded-xl border border-[rgba(212,178,167,0.28)] bg-[#140921]/85 px-4 py-3 text-sm text-[#FAF8F3] placeholder:text-white/30 focus:outline-none focus:border-[var(--accent-gold)]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#EDE6DA]/80 mb-1.5">
                문의 내용 <span className="text-rose-300">*</span>
              </label>
              <textarea
                required
                rows={5}
                maxLength={4000}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="궁금한 내용을 편하게 남겨주세요. (문의 내용은 고객님과 관리자만 확인할 수 있습니다.)"
                className="w-full rounded-xl border border-[rgba(212,178,167,0.28)] bg-[#140921]/85 px-4 py-3 text-sm text-[#FAF8F3] placeholder:text-white/30 focus:outline-none focus:border-[var(--accent-gold)] resize-y"
              />
            </div>

            <div className="rounded-xl border border-[rgba(212,178,167,0.2)] bg-black/25 px-4 py-3.5">
              <label className="flex items-start gap-2.5 text-xs sm:text-sm text-[#EDE6DA]/85 cursor-pointer">
                <input
                  type="checkbox"
                  checked={privacyAgreed}
                  onChange={(e) => setPrivacyAgreed(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[#D4B2A7]"
                />
                <span className="break-keep">
                  <strong>[필수] 개인정보 수집 및 이용에 동의합니다.</strong> (수집 항목: 고객명, 이메일, 문의 유형·제목·내용
                  {!isMember ? ', 문의 확인용 비밀번호(복호화할 수 없는 안전한 단방향 해시 저장)' : ''} / 이용 목적: 비공개 1:1 문의 접수·본인 확인 및 답변 안내 / 보유 기간: 일반 문의 답변 완료 후 6개월, 소비자 불만·분쟁처리 기록은 전자상거래법 시행령 제6조에 따라 3년 보관 후 파기 ·{' '}
                  <Link href="/privacy" className="underline text-[var(--accent-gold)]">
                    개인정보처리방침 보기
                  </Link>
                  )
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setMode('idle')}
                className="px-5 py-3 rounded-xl border border-white/15 text-sm text-[#EDE6DA]/75 hover:bg-white/5"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[linear-gradient(110deg,#6E2334_0%,#4D1827_100%)] border border-[rgba(212,178,167,0.55)] text-sm font-bold text-[#FAF8F3] hover:brightness-110 disabled:opacity-50"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting ? '접수 중...' : '비공개 문의 등록하기'}
              </button>
            </div>
          </form>
        )}

        {/* 2) 접수 완료 안내 */}
        {mode === 'success' && (
          <div className="mt-8 rounded-2xl border border-[rgba(212,178,167,0.3)] bg-black/25 p-7 md:p-9 text-center space-y-4">
            <CheckCircle2 className="w-11 h-11 text-[var(--accent-gold)] mx-auto" />
            <h3 className="text-xl md:text-2xl font-elegant font-bold text-[#FAF8F3]">
              문의가 정상적으로 접수되었습니다.
            </h3>
            <p className="text-sm md:text-base text-[#EDE6DA]/80 max-w-lg mx-auto leading-relaxed break-keep">
              남겨주신 문의는 확인 후 정성껏 답변해 드리겠습니다.
              <br />
              답변이 등록되면 입력하신 이메일로 안내해 드립니다.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-3">
              <button
                type="button"
                onClick={openLookup}
                className="px-6 py-3 rounded-xl bg-[linear-gradient(110deg,#6E2334_0%,#4D1827_100%)] border border-[rgba(212,178,167,0.55)] text-sm font-semibold text-[#FAF8F3] hover:brightness-110"
              >
                내 문의 확인
              </button>
              <button
                type="button"
                onClick={() => setMode('idle')}
                className="px-6 py-3 rounded-xl border border-[rgba(212,178,167,0.3)] bg-white/5 text-sm text-[#EDE6DA] hover:bg-white/10"
              >
                고객센터로 돌아가기
              </button>
            </div>
          </div>
        )}

        {/* 3) 내 문의 확인 */}
        {mode === 'lookup' && (
          <div className="mt-8 space-y-6">
            {!isMember && authChecked && (
              <div className="space-y-5">
                <div className="rounded-xl border border-[rgba(212,178,167,0.22)] bg-black/25 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <p className="text-xs sm:text-sm text-[#EDE6DA]/80 break-keep">
                    회원으로 작성하신 문의는 로그인 후 별도 비밀번호 없이 바로 확인하실 수 있습니다.
                  </p>
                  <Link
                    href="/login?next=%2Fsupport%3Fmode%3Dmy-inquiries%23private-inquiry"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-[rgba(212,178,167,0.45)] bg-[rgba(212,178,167,0.12)] text-xs font-semibold text-[var(--accent-gold)] hover:bg-[rgba(212,178,167,0.2)] shrink-0"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    회원 로그인하기
                  </Link>
                </div>

                <form
                  onSubmit={handleGuestLookupSubmit}
                  className="rounded-xl border border-[rgba(212,178,167,0.22)] bg-black/25 p-5 space-y-4"
                >
                  <p className="text-sm font-semibold text-[#FAF8F3]">비회원 문의 확인</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <input
                      type="email"
                      required
                      value={lookupEmail}
                      onChange={(e) => setLookupEmail(e.target.value)}
                      placeholder="문의 시 입력한 이메일"
                      className="w-full rounded-xl border border-[rgba(212,178,167,0.28)] bg-[#140921]/85 px-4 py-3 text-sm text-[#FAF8F3] placeholder:text-white/30 focus:outline-none focus:border-[var(--accent-gold)]"
                    />
                    <div className="relative">
                      <input
                        type={showLookupPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={lookupPassword}
                        onChange={(e) => setLookupPassword(e.target.value)}
                        placeholder="문의 확인용 비밀번호"
                        className="w-full rounded-xl border border-[rgba(212,178,167,0.28)] bg-[#140921]/85 pl-4 pr-11 py-3 text-sm text-[#FAF8F3] placeholder:text-white/30 focus:outline-none focus:border-[var(--accent-gold)]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLookupPassword((v) => !v)}
                        aria-label={showLookupPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#EDE6DA]/60 hover:text-[var(--accent-gold)]"
                      >
                        {showLookupPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <p className="text-[11px] text-[#EDE6DA]/55 break-keep">
                      비밀번호를 분실하신 경우 카카오톡 채널 또는 이메일(buzasun@naver.com) 고객센터로 문의해 주세요.
                    </p>
                    <button
                      type="submit"
                      disabled={lookupLoading}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[linear-gradient(110deg,#6E2334_0%,#4D1827_100%)] border border-[rgba(212,178,167,0.5)] text-sm font-semibold text-[#FAF8F3] hover:brightness-110 disabled:opacity-50 shrink-0"
                    >
                      {lookupLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                      내 문의 확인
                    </button>
                  </div>
                </form>
              </div>
            )}

            {lookupError && (
              <div className="rounded-xl border border-rose-400/40 bg-rose-950/35 px-4 py-3 text-xs sm:text-sm text-rose-200">
                {lookupError}
              </div>
            )}

            {lookupLoading ? (
              <div className="py-12 text-center text-[#EDE6DA]/70 flex flex-col items-center gap-2">
                <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-gold)]" />
                <span className="text-sm">문의 내역을 확인하는 중입니다...</span>
              </div>
            ) : hasSearched && inquiries.length === 0 && !lookupError ? (
              <div className="py-12 text-center text-sm text-[#EDE6DA]/60 rounded-xl border border-white/10 bg-black/20">
                등록된 문의 내역이 없습니다.
              </div>
            ) : inquiries.length > 0 ? (
              <div className="space-y-3">
                {inquiries.map((inq) => {
                  const isExpanded = expandedId === inq.id
                  return (
                    <div
                      key={inq.id}
                      className="rounded-xl border border-[rgba(212,178,167,0.22)] bg-black/25 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : inq.id)}
                        className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-white/[0.03] transition-colors"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${statusBadgeClass(
                                inq.status
                              )}`}
                            >
                              {inq.statusLabel}
                            </span>
                            <span className="text-xs text-[var(--accent-gold)]/85">
                              {inq.categoryLabel}
                            </span>
                            <span className="text-xs text-[#EDE6DA]/50">
                              접수일 {formatKoreanDateTime(inq.createdAt)}
                            </span>
                          </div>
                          <p className="text-sm sm:text-base font-semibold text-[#FAF8F3] truncate">
                            {inq.title}
                          </p>
                        </div>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#EDE6DA]/60 shrink-0" />
                        )}
                      </button>

                      {isExpanded && (
                        <div className="px-5 pb-5 pt-2 border-t border-white/10 space-y-4">
                          <div>
                            <p className="text-[11px] font-semibold text-[var(--accent-gold)]/80 mb-1.5">
                              문의 내용
                            </p>
                            <p className="text-sm text-[#EDE6DA]/90 leading-relaxed whitespace-pre-wrap break-keep">
                              {inq.content}
                            </p>
                          </div>

                          {inq.status === 'answered' && inq.adminReply ? (
                            <div className="rounded-xl border border-[rgba(212,178,167,0.3)] bg-[#231036]/70 p-4 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[var(--accent-gold)]">
                                  백도화 관리자 답변
                                </span>
                                {inq.answeredAt && (
                                  <span className="text-[11px] text-[#EDE6DA]/55">
                                    답변 완료일 {formatKoreanDateTime(inq.answeredAt)}
                                  </span>
                                )}
                              </div>
                              <p className="text-sm text-[#FAF8F3] leading-relaxed whitespace-pre-wrap break-keep">
                                {inq.adminReply}
                              </p>
                            </div>
                          ) : (
                            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs text-[#EDE6DA]/65">
                              담당자가 문의 내용을 확인하고 있습니다. 답변이 등록되면 이메일로 안내해 드리겠습니다.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  )
}
