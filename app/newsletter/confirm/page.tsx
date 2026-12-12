'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import { CheckCircle2, AlertTriangle, Mail } from 'lucide-react'
import { NEWSLETTER_BRAND } from '@/lib/newsletter'

function ConfirmContent() {
  const params = useSearchParams()
  const token = (params.get('token') || '').trim()
  const legacyStatus = params.get('status')

  const [checking, setChecking] = useState(Boolean(token))
  const [valid, setValid] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [doneStatus, setDoneStatus] = useState<'confirmed' | 'already' | 'invalid' | null>(
    legacyStatus === 'confirmed' || legacyStatus === 'already' || legacyStatus === 'invalid'
      ? legacyStatus
      : null
  )
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!token) {
      setChecking(false)
      if (!legacyStatus) setDoneStatus('invalid')
      return
    }
    let active = true
    fetch(`/api/newsletter/confirm?check=1&token=${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => {
        if (!active) return
        setValid(Boolean(j?.valid))
        if (!j?.valid) setDoneStatus('invalid')
      })
      .catch(() => {
        if (active) setDoneStatus('invalid')
      })
      .finally(() => {
        if (active) setChecking(false)
      })
    return () => {
      active = false
    }
  }, [token, legacyStatus])

  const handleConfirm = async () => {
    if (!token) return
    setConfirming(true)
    setMessage(null)
    try {
      const res = await fetch('/api/newsletter/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.ok) {
        setDoneStatus(json.code === 'ALREADY_CONFIRMED' ? 'already' : 'confirmed')
        setMessage(json.message)
      } else {
        setDoneStatus('invalid')
        setMessage(json?.message || '확인 링크가 만료되었거나 올바르지 않습니다.')
      }
    } catch {
      setMessage('네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      setConfirming(false)
    }
  }

  const isOk = doneStatus === 'confirmed' || doneStatus === 'already'

  return (
    <div className="min-h-[65vh] flex items-center justify-center px-5 py-20">
      <div className="max-w-md w-full rounded-3xl bg-[#271120] border border-[#C7A97A]/40 p-8 text-center text-[#FAF3E8] space-y-5 shadow-xl">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-[#3A192D] border border-[#C7A97A]/50 mx-auto">
          {isOk ? (
            <CheckCircle2 className="w-7 h-7 text-emerald-300" />
          ) : doneStatus === 'invalid' ? (
            <AlertTriangle className="w-7 h-7 text-amber-300" />
          ) : (
            <Mail className="w-7 h-7 text-[#DFC295]" />
          )}
        </div>

        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.22em] text-[#DFC295] uppercase">
            <Mail className="w-3.5 h-3.5" />
            <span>{NEWSLETTER_BRAND.enBadge}</span>
          </div>
          <h1 className="text-xl font-bold">
            {doneStatus === 'confirmed'
              ? '비밀편지 구독 확인이 완료되었습니다'
              : doneStatus === 'already'
              ? '이미 구독 확인이 완료되었습니다'
              : doneStatus === 'invalid'
              ? '확인 링크가 유효하지 않거나 만료되었습니다'
              : checking
              ? '확인 링크를 검증하고 있습니다...'
              : '비밀편지 구독을 확정해 주세요'}
          </h1>
          <p className="text-xs sm:text-sm text-[#D8C7BC]/85 leading-relaxed">
            {message
              ? message
              : isOk
              ? '백도화의 비밀편지 구독자가 되신 것을 환영합니다. 언제든 이메일 하단 링크를 통해 무료로 해지하실 수 있습니다.'
              : doneStatus === 'invalid'
              ? '확인 링크의 유효기간(24시간)이 지났거나 이미 사용된 링크입니다. 백도화 홈페이지 하단에서 다시 구독을 신청해 주세요.'
              : '안전한 본인 확인을 위해 아래 버튼을 눌러 백도화의 비밀편지 구독을 최종 확정해 주세요.'}
          </p>
        </div>

        <div className="pt-2 space-y-2.5">
          {!checking && valid && !doneStatus && (
            <button
              type="button"
              disabled={confirming}
              onClick={handleConfirm}
              className="w-full py-3.5 rounded-xl bg-[#6E2334] hover:bg-[#5A1B29] text-[#FAF5EC] text-sm font-bold border border-[#C7A97A]/60 transition disabled:opacity-50"
            >
              {confirming ? '확정 처리 중...' : '비밀편지 구독 확정하기'}
            </button>
          )}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <Link
              href="/"
              className="flex-1 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-[#FAF3E8] text-sm font-semibold border border-white/15 transition"
            >
              백도화 홈으로 이동
            </Link>
            <Link
              href="/shop"
              className="flex-1 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-[#FAF3E8] text-sm font-semibold border border-white/15 transition"
            >
              비밀상점 둘러보기
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function NewsletterConfirmPage() {
  return (
    <main className="min-h-screen bg-[#120714]">
      <Navigation />
      <div className="h-[72px]" />
      <Suspense fallback={<div className="min-h-[60vh]" />}>
        <ConfirmContent />
      </Suspense>
      <Footer />
    </main>
  )
}
