'use client'

import { useEffect, useState } from 'react'
import { Mail, Sparkles, CheckCircle2, AlertCircle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { NEWSLETTER_BRAND } from '@/lib/newsletter'
import { CRM_MARKETING_CONSENT_NOTICE, CRM_MARKETING_CONSENT_VERSION } from '@/lib/crm'

interface NewsletterSignupSectionProps {
  variant?: 'full' | 'compact'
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
  const [result, setResult] = useState<{ type: 'ok' | 'info' | 'err'; text: string } | null>(null)
  const [showNoticeDetail, setShowNoticeDetail] = useState(false)

  useEffect(() => {
    let active = true
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      const userEmail = data.session?.user?.email
      if (userEmail) {
        setEmail(userEmail)
        setIsLoggedInMember(true)
      }
    })
    return () => {
      active = false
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

      const isInfo =
        json.mode === 'member_login_required' ||
        json.mode === 'member_already_subscribed' ||
        json.mode === 'guest_already_subscribed'
      setResult({ type: isInfo ? 'info' : 'ok', text: json.message })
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
                  : 'bg-emerald-950/50 border-emerald-400/40 text-emerald-100'
              }`}
            >
              {result.type === 'err' ? (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{result.text}</span>
            </div>
          )}
        </form>
      </section>
    )
  }

  return (
    <section
      id="baekdohwa-letter"
      className="relative py-20 sm:py-24 px-5 sm:px-8 bg-gradient-to-b from-[#160A18] via-[#220F20] to-[#120714] border-t border-[#C7A97A]/25"
    >
      <div className="max-w-3xl mx-auto">
        <div className="relative rounded-3xl bg-[#271120]/90 border border-[#C7A97A]/35 p-7 sm:p-11 shadow-[0_20px_60px_rgba(0,0,0,0.45)] backdrop-blur-md">
          <div className="text-center space-y-3 mb-8">
            <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#3A192D] border border-[#C7A97A]/40 text-[11px] font-bold tracking-[0.26em] text-[#DFC295] uppercase">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{NEWSLETTER_BRAND.enBadge}</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-serif font-bold text-[#FAF3E8] tracking-tight">
              {NEWSLETTER_BRAND.koName}
            </h2>
            <p className="text-base sm:text-lg font-medium text-[#E5C4BB]">
              {NEWSLETTER_BRAND.headline}
            </p>
            <p className="text-xs sm:text-sm text-[#D8C7BC]/85 max-w-xl mx-auto leading-relaxed">
              {NEWSLETTER_BRAND.description}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="customer-rose-inputs max-w-xl mx-auto space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                readOnly={isLoggedInMember}
                placeholder="편지를 받아보실 이메일 주소를 입력해 주세요"
                aria-label="비밀편지 구독 이메일"
                className="flex-1 rounded-2xl px-4 py-3.5 text-sm border border-[#C7A97A]/40 focus:outline-none"
              />
              <button
                type="submit"
                disabled={submitting}
                className="shrink-0 px-6 py-3.5 rounded-2xl bg-[#6E2334] hover:bg-[#5A1B29] text-[#FAF5EC] text-sm font-bold border border-[#C7A97A]/65 shadow-[0_8px_24px_rgba(0,0,0,0.3)] transition disabled:opacity-50"
              >
                {submitting ? '신청 중...' : NEWSLETTER_BRAND.ctaLabel}
              </button>
            </div>

            {isLoggedInMember && (
              <p className="text-[11px] text-[#DFC295]/85 pl-1">
                로그인하신 회원 이메일이 자동으로 연결됩니다.
              </p>
            )}

            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2">
              <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#EFE3D8]">
                <input
                  type="checkbox"
                  checked={marketingAgreed}
                  onChange={(e) => setMarketingAgreed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded accent-[#E5C4BB] shrink-0"
                />
                <span className="leading-relaxed">
                  <strong className="text-[#E5C4BB]">{CRM_MARKETING_CONSENT_NOTICE.title}</strong>
                  <span className="block text-[11px] text-[#D8C7BC]/75 mt-0.5">
                    {NEWSLETTER_BRAND.subNotice} 비회원 신청 시 이메일 소유 확인 후 구독이 완료됩니다.
                  </span>
                </span>
              </label>

              <button
                type="button"
                onClick={() => setShowNoticeDetail((v) => !v)}
                className="text-[11px] text-[#DFC295] hover:underline pl-6"
              >
                {showNoticeDetail ? '개인정보 수집·이용 안내 닫기 ▲' : '개인정보 수집·이용 안내 보기 ▼'}
              </button>

              {showNoticeDetail && (
                <div className="pl-6 pt-1 text-[11px] text-[#D8C7BC]/80 space-y-1 leading-relaxed border-t border-white/10">
                  <p>• 이용 목적: {CRM_MARKETING_CONSENT_NOTICE.purpose}</p>
                  <p>• 수집 항목: {CRM_MARKETING_CONSENT_NOTICE.items}</p>
                  <p>• 보유 기간: {CRM_MARKETING_CONSENT_NOTICE.retention}</p>
                  <p>• 철회 방법: 이메일 하단 무료 수신 거부 링크 또는 마이페이지에서 언제든 해지 가능</p>
                  <p>• {CRM_MARKETING_CONSENT_NOTICE.refusal} (기준 버전: {CRM_MARKETING_CONSENT_VERSION})</p>
                </div>
              )}
            </div>

            {result && (
              <div
                className={`rounded-2xl px-4 py-3 text-xs sm:text-sm flex items-start gap-2.5 border ${
                  result.type === 'err'
                    ? 'bg-rose-950/70 border-rose-400/40 text-rose-100'
                    : 'bg-emerald-950/60 border-emerald-400/40 text-emerald-100'
                }`}
              >
                {result.type === 'err' ? (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{result.text}</span>
              </div>
            )}
          </form>
        </div>
      </div>
    </section>
  )
}
