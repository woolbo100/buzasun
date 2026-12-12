'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import { CheckCircle2, MailX, AlertTriangle } from 'lucide-react'
import { NEWSLETTER_BRAND } from '@/lib/newsletter'

function UnsubscribeContent() {
  const params = useSearchParams()
  const token = (params.get('token') || '').trim()
  const isPreview = params.get('preview') === '1'

  const [checking, setChecking] = useState(true)
  const [valid, setValid] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [done, setDone] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    async function checkToken() {
      if (isPreview) {
        setValid(true)
        setChecking(false)
        return
      }
      if (!token) {
        setValid(false)
        setChecking(false)
        return
      }
      try {
        const res = await fetch(`/api/newsletter/unsubscribe?token=${encodeURIComponent(token)}`, {
          cache: 'no-store',
        })
        const json = await res.json().catch(() => null)
        if (active) {
          setValid(Boolean(json?.valid))
        }
      } catch {
        if (active) setValid(false)
      } finally {
        if (active) setChecking(false)
      }
    }
    checkToken()
    return () => {
      active = false
    }
  }, [token, isPreview])

  const handleUnsubscribe = async () => {
    if (isPreview) {
      setDone(true)
      setMessage('미리보기 모드입니다. 실제 이메일의 수신 거부 링크를 클릭하면 로그인 없이 즉시 해지됩니다.')
      return
    }
    setProcessing(true)
    setMessage(null)
    try {
      const res = await fetch('/api/newsletter/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.ok) {
        setDone(true)
        setMessage(json.message)
      } else {
        setMessage(json?.message || '수신 거부 처리 중 오류가 발생했습니다.')
      }
    } catch {
      setMessage('네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      setProcessing(false)
    }
  }

  return (
    <div className="min-h-[65vh] flex items-center justify-center px-5 py-20">
      <div className="max-w-md w-full rounded-3xl bg-[#271120] border border-[#C7A97A]/40 p-8 text-center text-[#FAF3E8] space-y-5 shadow-xl">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-[#3A192D] border border-[#C7A97A]/50 mx-auto">
          {done ? (
            <CheckCircle2 className="w-7 h-7 text-emerald-300" />
          ) : !checking && !valid ? (
            <AlertTriangle className="w-7 h-7 text-amber-300" />
          ) : (
            <MailX className="w-7 h-7 text-[#E5C4BB]" />
          )}
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-bold tracking-[0.22em] text-[#DFC295] uppercase">
            {NEWSLETTER_BRAND.enBadge}
          </p>
          <h1 className="text-xl font-bold">
            {done
              ? '수신 거부가 완료되었습니다'
              : checking
              ? '수신 거부 링크를 확인하고 있습니다...'
              : valid
              ? '백도화의 비밀편지 수신 거부'
              : '유효하지 않거나 만료된 링크입니다'}
          </h1>
          <p className="text-xs sm:text-sm text-[#D8C7BC]/85 leading-relaxed">
            {done
              ? message
              : checking
              ? '잠시만 기다려 주세요.'
              : valid
              ? '로그인 없이 아래 버튼을 누르시면 광고성 이메일 수신이 즉시 중단됩니다. 주문·결제·환불 등 필수 서비스 안내는 정상 발송됩니다.'
              : '보안을 위해 만료되거나 잘못된 링크에서는 처리할 수 없습니다. 회원이신 경우 마이페이지에서 직접 수신을 철회하실 수 있습니다.'}
          </p>
        </div>

        {message && !done && (
          <p className="text-xs text-rose-200 bg-rose-950/60 border border-rose-400/40 rounded-xl px-4 py-2.5">
            {message}
          </p>
        )}

        <div className="pt-2 space-y-2.5">
          {!checking && valid && !done && (
            <button
              type="button"
              disabled={processing}
              onClick={handleUnsubscribe}
              className="w-full py-3.5 rounded-xl bg-[#6E2334] hover:bg-[#5A1B29] text-[#FAF5EC] text-sm font-bold border border-[#C7A97A]/60 transition disabled:opacity-50"
            >
              {processing ? '처리 중...' : '무료 수신 거부 확정하기'}
            </button>
          )}
          <Link
            href="/"
            className="block w-full py-3 rounded-xl bg-white/5 hover:bg-white/10 text-[#FAF3E8] text-sm font-semibold border border-white/15 transition"
          >
            백도화 홈으로 이동
          </Link>
        </div>
      </div>
    </div>
  )
}

export default function NewsletterUnsubscribePage() {
  return (
    <main className="min-h-screen bg-[#120714]">
      <Navigation />
      <div className="h-[72px]" />
      <Suspense fallback={<div className="min-h-[60vh]" />}>
        <UnsubscribeContent />
      </Suspense>
      <Footer />
    </main>
  )
}
