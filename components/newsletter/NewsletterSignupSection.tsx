'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Mail, CheckCircle2, AlertCircle, LogIn } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { NEWSLETTER_BRAND } from '@/lib/newsletter'
import { CRM_MARKETING_CONSENT_NOTICE, CRM_MARKETING_CONSENT_VERSION } from '@/lib/crm'

interface NewsletterSignupSectionProps {
  variant?: 'full' | 'birok' | 'compact'
  source?: string
}

export default function NewsletterSignupSection({
  variant = 'full',
  source = 'homepage',
}: NewsletterSignupSectionProps) {
  const [email, setEmail] = useState('')
  const [isLoggedInMember, setIsLoggedInMember] = useState(false)
  const [marketingAgreed, setMarketingAgreed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<{
    type: 'ok' | 'info' | 'err'
    text: string
    requiresLogin?: boolean
  } | null>(null)
  const [showNoticeDetail, setShowNoticeDetail] = useState(false)
  const [loginReturnUrl, setLoginReturnUrl] = useState('/login?returnUrl=%2Fbirok%23baekdohwa-letter')

  useEffect(() => {
    let active = true
    if (typeof window !== 'undefined') {
      const currentTarget = `${window.location.pathname}${window.location.search}#baekdohwa-letter`
      setLoginReturnUrl(`/login?returnUrl=${encodeURIComponent(currentTarget)}`)
    }
    const syncSession = (userEmail?: string | null) => {
      if (!active) return
      if (userEmail) {
        setEmail(userEmail)
        setIsLoggedInMember(true)
      } else {
        setIsLoggedInMember(false)
      }
    }
    supabase.auth.getSession().then(({ data }) => {
      syncSession(data.session?.user?.email)
    })
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      syncSession(session?.user?.email)
    })
    return () => {
      active = false
      authListener?.subscription?.unsubscribe()
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setResult(null)
    if (!email.trim()) {
      setResult({ type: 'err', text: '이메일 주소를 입력해 주세요.' })
      return
    }
    if (!marketingAgreed) {
      setResult({ type: 'err', text: '이메일 마케팅 정보 수신 동의에 체크해 주세요.' })
      return
    }

    setSubmitting(true)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const accessToken = sessionData.session?.access_token
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`

      const params =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null

      const res = await fetch('/api/newsletter/subscribe', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email: email.trim(),
          marketingAgreed: true,
          source,
          utmSource: params?.get('utm_source') || undefined,
          utmMedium: params?.get('utm_medium') || undefined,
          utmCampaign: params?.get('utm_campaign') || undefined,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        setResult({
          type: 'err',
          text: json?.message || '구독 신청 처리 중 오류가 발생했습니다.',
        })
        return
      }

      const requiresLogin = json.mode === 'member_login_required'
      const isInfo =
        requiresLogin ||
        json.mode === 'member_already_subscribed' ||
        json.mode === 'guest_already_subscribed'
      setResult({ type: isInfo ? 'info' : 'ok', text: json.message, requiresLogin })
      if (!isLoggedInMember && !isInfo) {
        setEmail('')
        setMarketingAgreed(false)
      }
    } catch {
      setResult({ type: 'err', text: '네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' })
    } finally {
      setSubmitting(false)
    }
  }

  // 구매 완료 페이지용 기존 컴팩트 안내 유지
  if (variant === 'compact') {
    return (
      <section className="rounded-2xl bg-[#2B1322] border border-[#C7A97A]/40 p-5 sm:p-6 text-[#F8EFE3] shadow-sm space-y-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.22em] text-[#D8BC8E] uppercase">
            <Mail className="w-3.5 h-3.5" />
            <span>{NEWSLETTER_BRAND.enBadge}</span>
          </div>
          <h3 className="text-base sm:text-lg font-bold text-[#FAF5EC]">
            {NEWSLETTER_BRAND.koName} 받아보기
          </h3>
          <p className="text-xs text-[#E5D6C8]/85 leading-relaxed">
            {NEWSLETTER_BRAND.description}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="customer-rose-inputs space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              readOnly={isLoggedInMember}
              placeholder="이메일 주소를 입력해 주세요"
              aria-label="비밀편지 구독 이메일"
              className="flex-1 rounded-xl px-4 py-3 text-sm border border-[#C7A97A]/40 focus:outline-none"
            />
            <button
              type="submit"
              disabled={submitting}
              className="shrink-0 px-5 py-3 rounded-xl bg-[#6E2334] hover:bg-[#5A1B29] text-[#FAF5EC] text-xs sm:text-sm font-bold border border-[#C7A97A]/60 transition disabled:opacity-50"
            >
              {submitting ? '신청 중...' : NEWSLETTER_BRAND.ctaLabel}
            </button>
          </div>

          <label className="flex items-start gap-2 cursor-pointer text-[11px] text-[#E8D8CC]">
            <input
              type="checkbox"
              checked={marketingAgreed}
              onChange={(e) => setMarketingAgreed(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 rounded accent-[#E5C4BB] shrink-0"
            />
            <span className="leading-relaxed">
              <strong className="text-[#E5C4BB]">[선택]</strong> 이메일 마케팅 정보 수신 및 개인정보 수집·이용에 동의합니다. ({NEWSLETTER_BRAND.subNotice})
            </span>
          </label>

          {result && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 border ${
                result.type === 'err'
                  ? 'bg-rose-950/60 border-rose-400/40 text-rose-100'
                  : 'bg-[#291C30]/95 border-[#80664E] text-[#DDC3B5]'
              }`}
            >
              {result.type === 'err' ? (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#C7A97A]" />
              )}
              <div className="space-y-1.5 leading-relaxed">
                {result.text.split('\n').map((line, idx) => (
                  <p key={idx} className={idx === 0 && result.type === 'ok' ? 'font-bold' : ''}>
                    {line}
                  </p>
                ))}
                {result.requiresLogin && (
                  <Link
                    href={loginReturnUrl}
                    className="inline-flex items-center gap-1.5 mt-1 px-3 py-1.5 rounded-lg bg-[#6E2334] hover:bg-[#5A1B29] text-white text-[11px] font-semibold border border-[#C7A97A]/50 transition-colors"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    로그인하고 이어서 구독하기
                  </Link>
                )}
              </div>
            </div>
          )}
        </form>
      </section>
    )
  }

  // 메인페이지 하단 & 비록 게시글 하단 공통: 배경색 없는 슬림 다크 플럼 글래스 카드
  const card = (
    <div className="main-card-glass rounded-2xl border border-white/10 px-6 py-6 md:px-9 md:py-7">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5 lg:gap-10">
        {/* 좌측: 작은 영문 배지 + 제목 + 짧은 설명 */}
        <div className="space-y-1.5 lg:max-w-[44%]">
          <span className="block text-[10px] md:text-[11px] font-semibold tracking-[0.28em] text-[#EBD5CD]/75 uppercase">
            {NEWSLETTER_BRAND.enBadge}
          </span>
          <h2 className="text-lg md:text-xl font-elegant font-bold text-white leading-snug break-keep">
            당신에게 전하는 작은 이야기
          </h2>
          <p className="text-xs md:text-[13px] text-[#D4B2A7] leading-relaxed break-keep">
            사랑과 관계, 나를 알아가는 이야기와 백도화의 새로운 소식을 전해드립니다.
          </p>
        </div>

        {/* 우측: 다크 이메일 입력창 + 버건디 버튼 가로 배치 & 하단 동의 체크박스 */}
        <form onSubmit={handleSubmit} className="flex-1 lg:max-w-[52%] space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              readOnly={isLoggedInMember}
              placeholder="이메일 주소를 입력해 주세요"
              aria-label="소식 받기 이메일 주소"
              className="flex-1 min-w-0 rounded-xl bg-[#160B1E]/75 border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-[#D4B2A7]/65 focus:outline-none focus:border-[#D4B2A7]/60 transition-colors"
            />
            <button
              type="submit"
              disabled={submitting}
              className="shrink-0 px-5 py-2.5 rounded-xl bg-[#5A1627] hover:bg-[#6E2334] text-white text-xs sm:text-sm font-semibold border border-[#D4B2A7]/50 hover:border-[#EBD5CD]/70 transition-colors disabled:opacity-50"
            >
              {submitting ? '신청 중...' : '소식 받기'}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <label className="flex items-center gap-2 cursor-pointer text-[11px] sm:text-xs text-[#EBD5CD]/85">
              <input
                type="checkbox"
                checked={marketingAgreed}
                onChange={(e) => setMarketingAgreed(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#D4B2A7] shrink-0"
              />
              <span>
                <span className="text-white font-medium">[선택]</span> 이메일 마케팅 정보 수신 동의
              </span>
            </label>

            <button
              type="button"
              onClick={() => setShowNoticeDetail((v) => !v)}
              className="text-[11px] text-[#D4B2A7]/90 hover:text-white underline underline-offset-2 transition-colors"
            >
              {showNoticeDetail ? '개인정보 안내 닫기' : '개인정보 수집·이용 안내'}
            </button>
          </div>

          {showNoticeDetail && (
            <div className="rounded-xl bg-[#120819]/70 border border-white/10 px-3.5 py-3 text-[11px] text-[#EBD5CD]/80 space-y-1 leading-relaxed">
              <p>• 이용 목적: {CRM_MARKETING_CONSENT_NOTICE.purpose}</p>
              <p>• 수집 항목: {CRM_MARKETING_CONSENT_NOTICE.items}</p>
              <p>• 보유 기간: {CRM_MARKETING_CONSENT_NOTICE.retention}</p>
              <p>• 철회 방법: 이메일 하단 무료 수신 거부 링크 또는 마이페이지에서 언제든 해지 가능</p>
              <p>
                • {CRM_MARKETING_CONSENT_NOTICE.refusal} (기준 버전: {CRM_MARKETING_CONSENT_VERSION})
              </p>
            </div>
          )}

          {result && (
            <div
              className={`rounded-xl px-3.5 py-2 text-xs flex items-start gap-2 border ${
                result.type === 'err'
                  ? 'bg-rose-950/60 border-rose-300/35 text-rose-100'
                  : 'bg-[#291C30]/95 border-[#80664E] text-[#DDC3B5]'
              }`}
            >
              {result.type === 'err' ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#C7A97A]" />
              )}
              <div className="space-y-1.5 leading-relaxed">
                {result.text.split('\n').map((line, idx) => (
                  <p key={idx} className={idx === 0 && result.type === 'ok' ? 'font-bold' : ''}>
                    {line}
                  </p>
                ))}
                {result.requiresLogin && (
                  <Link
                    href={loginReturnUrl}
                    className="inline-flex items-center gap-1.5 mt-1 px-3 py-1.5 rounded-lg bg-[#6E2334] hover:bg-[#5A1B29] text-white text-[11px] font-semibold border border-[#C7A97A]/50 transition-colors"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    로그인하고 이어서 구독하기
                  </Link>
                )}
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  )

  if (variant === 'birok') {
    return (
      <section id="baekdohwa-letter" className="mb-16">
        {card}
      </section>
    )
  }

  return (
    <section id="baekdohwa-letter" className="relative py-8 md:py-10">
      <div className="container-premium relative z-10">{card}</div>
    </section>
  )
}
