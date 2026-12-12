'use client'

import { Suspense, useState, useEffect } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import { hanjiFiberSvg } from '@/components/RecommendedForCards'
import { supabase } from '@/lib/supabase'
import { downloadSignedPdf } from '@/lib/client/download-file'
import { copyTextToClipboard } from '@/lib/client/copy-text'
import ShippingTrackingBox from '@/components/shipping/ShippingTrackingBox'
import OrderClaimModal, { OrderClaimStatusCard } from '@/components/orders/OrderClaimModal'
import {
  KeyRound,
  Mail,
  Search,
  ShieldCheck,
  Landmark,
  Package,
  AlertCircle,
  Loader2,
  CheckCircle2,
  UserPlus,
  Download,
  ArrowLeft,
  RefreshCw,
  Copy,
  HelpCircle,
} from 'lucide-react'

const inputStyleClass =
  'w-full pl-10 pr-4 py-3 rounded-xl border border-[#C7A97A]/70 bg-[#FCFBF8] text-sm text-[#2B211E] placeholder:text-[#9A8D82] focus:outline-none focus:bg-[#FFF5F7] focus:border-[#6E2334] focus:ring-2 focus:ring-[#6E2334]/15 transition-colors [&:-webkit-autofill]:shadow-[inset_0_0_0_1000px_#FFF5F7] [&:-webkit-autofill]:[-webkit-text-fill-color:#2B211E]'

function mapOtpVerifyErrorMessage(code?: string, fallback?: string): string {
  switch (code) {
    case 'INVALID_OTP_INPUT':
      return '인증번호를 다시 확인해 주세요.'
    case 'INVALID_OR_EXPIRED':
      return '인증번호가 올바르지 않거나 만료되었습니다. 인증번호 다시 받기 버튼을 이용해 주세요.'
    case 'LOCKED':
    case 'MAX_ATTEMPTS':
    case 'IP_VERIFY_RATE_LIMITED':
    case 'EMAIL_VERIFY_RATE_LIMITED':
    case 'RATE_LIMITED':
    case 'COOLDOWN':
      return '요청 횟수를 초과했습니다. 잠시 후 다시 시도해 주세요.'
    default:
      return fallback || '일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'
  }
}

function GuestOrderLookupContent() {
  const searchParams = useSearchParams()
  const urlMerchantUid = (searchParams.get('merchant_uid') || searchParams.get('merchantUid') || '').trim()
  const fromParam = (searchParams.get('from') || '').trim()

  const [merchantUid, setMerchantUid] = useState('')
  const [autoFilledUid, setAutoFilledUid] = useState(false)
  const [canReturnToOrderSuccess, setCanReturnToOrderSuccess] = useState(false)
  const [email, setEmail] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [step, setStep] = useState<'request' | 'verify' | 'result'>('request')
  const [loading, setLoading] = useState(false)
  const [resending, setResending] = useState(false)
  const [cooldownRemaining, setCooldownRemaining] = useState(0)
  const [otpTtlSeconds, setOtpTtlSeconds] = useState(600)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [order, setOrder] = useState<any>(null)
  const [memberSessionToken, setMemberSessionToken] = useState<string | null>(null)
  const [claiming, setClaiming] = useState(false)
  const [claimedDone, setClaimedDone] = useState(false)
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null)
  const [downloadFeedback, setDownloadFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [copiedOrderUid, setCopiedOrderUid] = useState(false)
  const [copiedAccount, setCopiedAccount] = useState(false)
  const [isClaimModalOpen, setIsClaimModalOpen] = useState(false)

  const refreshGuestOrder = async () => {
    if (!order?.merchant_uid || !accessToken) return
    try {
      const res = await fetch('/api/orders/guest/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ merchantUid: order.merchant_uid, accessToken }),
      })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.ok && json.order) {
        setOrder(json.order)
      }
    } catch {
      // ignore refresh error
    }
  }

  useEffect(() => {
    if (urlMerchantUid) {
      setMerchantUid((prev) => prev || urlMerchantUid)
      setAutoFilledUid(true)
      if (fromParam === 'order_success' && typeof window !== 'undefined') {
        try {
          const lastUid = window.sessionStorage.getItem('bdh_last_order_success_uid')
          if (lastUid && lastUid === urlMerchantUid) {
            setCanReturnToOrderSuccess(true)
          }
        } catch {
          setCanReturnToOrderSuccess(false)
        }
      }
    }
  }, [urlMerchantUid, fromParam])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setMemberSessionToken(data.session?.access_token ?? null)
    })
  }, [])

  useEffect(() => {
    if (cooldownRemaining <= 0) return
    const timer = window.setInterval(() => {
      setCooldownRemaining((prev) => (prev > 1 ? prev - 1 : 0))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldownRemaining])

  const handleCopyOrderUid = async (targetUid: string) => {
    const ok = await copyTextToClipboard(targetUid)
    if (ok) {
      setCopiedOrderUid(true)
      window.setTimeout(() => setCopiedOrderUid(false), 2000)
    }
  }

  const handleCopyAccount = async (account: string) => {
    const ok = await copyTextToClipboard(account)
    if (ok) {
      setCopiedAccount(true)
      window.setTimeout(() => setCopiedAccount(false), 2000)
    }
  }

  const handleGuestDownload = async (ent: any, asset?: { id: string; display_name?: string }) => {
    if (!order || !accessToken || downloadingKey) return
    const key = asset ? `${ent.id}:asset:${asset.id}` : ent.id
    try {
      setDownloadingKey(key)
      setDownloadFeedback(null)
      const isEbook = ent.entitlement_type === 'ebook'
      const endpoint = isEbook ? '/api/downloads/ebook' : '/api/downloads/report'
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          ebookId: isEbook ? ent.ebook_id : undefined,
          fulfillmentId: !isEbook ? ent.fulfillment_id || undefined : undefined,
          assetId: asset?.id || undefined,
          merchantUid: order.merchant_uid,
          accessToken,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok || !json.signedUrl) {
        throw new Error(json?.message || '다운로드 링크 발급에 실패했습니다.')
      }
      await downloadSignedPdf(json.signedUrl, json.fileName || 'baekdohwa-document.pdf')
      setDownloadFeedback({
        type: 'success',
        text: '다운로드가 시작되었습니다.',
      })
    } catch (err: any) {
      setDownloadFeedback({
        type: 'error',
        text: err?.message || '다운로드 중 오류가 발생했습니다. 다시 시도해 주세요.',
      })
    } finally {
      setDownloadingKey(null)
    }
  }

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setNotice(null)
    try {
      setLoading(true)
      const res = await fetch('/api/orders/guest/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ merchantUid: merchantUid.trim(), email: email.trim() }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        if (res.status === 429) {
          setCooldownRemaining(Number(json?.cooldownSeconds) || 60)
          setErrorMsg('잠시 후 다시 시도해 주세요.')
        } else {
          setErrorMsg(json?.message || '인증번호 요청에 실패했습니다.')
        }
        return
      }
      setOtpCode('')
      setCooldownRemaining(Number(json?.cooldownSeconds) || 60)
      if (Number(json?.ttlSeconds) > 0) {
        setOtpTtlSeconds(Number(json.ttlSeconds))
      }
      setNotice(json.message)
      setStep('verify')
    } catch {
      setErrorMsg('일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      setLoading(false)
    }
  }

  const handleResendOtp = async () => {
    if (resending || loading || cooldownRemaining > 0) return
    setErrorMsg(null)
    setNotice(null)
    try {
      setResending(true)
      const res = await fetch('/api/orders/guest/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ merchantUid: merchantUid.trim(), email: email.trim() }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        if (res.status === 429) {
          setCooldownRemaining(Number(json?.cooldownSeconds) || 60)
          setErrorMsg('요청 횟수를 초과했거나 재발급 대기 시간입니다. 잠시 후 다시 시도해 주세요.')
        } else {
          setErrorMsg(json?.message || '새로운 인증번호 발송에 실패했습니다. 잠시 후 다시 시도해 주세요.')
        }
        return
      }
      setOtpCode('')
      setCooldownRemaining(Number(json?.cooldownSeconds) || 60)
      if (Number(json?.ttlSeconds) > 0) {
        setOtpTtlSeconds(Number(json.ttlSeconds))
      }
      setNotice('새로운 인증번호를 이메일로 보내드렸습니다. 이메일을 확인해 주세요.')
    } catch {
      setErrorMsg('일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      setResending(false)
    }
  }

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setNotice(null)
    try {
      setLoading(true)
      const verifyRes = await fetch('/api/orders/guest/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          merchantUid: merchantUid.trim(),
          email: email.trim(),
          otpCode: otpCode.trim(),
        }),
      })
      const verifyJson = await verifyRes.json().catch(() => null)
      if (!verifyRes.ok || !verifyJson?.ok || !verifyJson?.accessToken) {
        setErrorMsg(mapOtpVerifyErrorMessage(verifyJson?.code, verifyJson?.message))
        return
      }

      const token = verifyJson.accessToken as string
      setAccessToken(token)

      const orderRes = await fetch('/api/orders/guest/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ merchantUid: merchantUid.trim(), accessToken: token }),
      })
      const orderJson = await orderRes.json().catch(() => null)
      if (!orderRes.ok || !orderJson?.ok || !orderJson?.order) {
        setErrorMsg(orderJson?.message || '일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.')
        return
      }

      setOrder(orderJson.order)
      setStep('result')
    } catch {
      setErrorMsg('일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      setLoading(false)
    }
  }

  const handleClaimToMember = async () => {
    if (!memberSessionToken || !accessToken || !order?.merchant_uid) return
    setErrorMsg(null)
    try {
      setClaiming(true)
      const res = await fetch('/api/orders/guest/claim', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberSessionToken}`,
        },
        cache: 'no-store',
        body: JSON.stringify({
          merchantUid: order.merchant_uid,
          accessToken,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) {
        setErrorMsg(json.message || '회원 계정 연결에 실패했습니다.')
        return
      }
      setClaimedDone(true)
      setNotice('이 주문과 구매 권한이 현재 로그인된 회원 계정에 안전하게 연결되었습니다.')
    } catch {
      setErrorMsg('회원 계정 연결 중 오류가 발생했습니다.')
    } finally {
      setClaiming(false)
    }
  }

  const ttlMinutes = Math.max(1, Math.round(otpTtlSeconds / 60))

  return (
    <main className="customer-rose-inputs relative min-h-screen bg-[#F7F3EB] text-[#2B211E] overflow-x-clip">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.14]"
        style={{ backgroundImage: hanjiFiberSvg }}
      />
      <div className="relative z-10 flex flex-col min-h-screen">
        <Navigation />
        <div className="h-[68px] md:h-[72px] w-full bg-[#24131E] border-b border-[#C7A97A]/35" />

        <div className="flex-1 py-12 md:py-16 px-4">
          <div className="max-w-xl mx-auto space-y-6">
            <div className="text-center space-y-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#6E2334]/10 text-[#6E2334] text-xs font-bold border border-[#C7A97A]/40">
                <ShieldCheck className="w-3.5 h-3.5 text-[#C7A97A]" />
                비회원 주문 안전 조회
              </span>
              <h1 className="text-2xl md:text-3xl font-bold text-[#6E2334]">비회원 주문 조회 및 복구</h1>
              <p className="text-sm text-[#6F6259] break-keep">
                주문번호와 구매 시 입력한 이메일 인증을 통해 내 주문 내역과 이용 권한을 안전하게 확인합니다.
              </p>
            </div>

            {errorMsg && (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span className="break-keep">{errorMsg}</span>
              </div>
            )}

            {notice && (
              <div className="p-4 rounded-xl bg-[#FAF5EC] border border-[#C7A97A]/60 text-[#6E2334] text-sm flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-[#6E2334]" />
                <span className="break-keep">{notice}</span>
              </div>
            )}

            {step === 'request' && (
              <div className="space-y-4">
                <form
                  onSubmit={handleRequestOtp}
                  className="bg-[#FCFBF8] border border-[#C7A97A]/50 rounded-2xl p-6 md:p-8 shadow-sm space-y-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label htmlFor="guest-merchant-uid" className="block text-xs font-bold text-[#6E2334]">
                        주문번호
                      </label>
                      {autoFilledUid && (
                        <span className="text-[11px] font-bold text-[#6E2334] bg-[#6E2334]/10 px-2 py-0.5 rounded-md">
                          주문번호 자동 입력됨
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <Search className="w-4 h-4 text-[#8C7A6B] absolute left-3.5 top-3.5 pointer-events-none" />
                      <input
                        id="guest-merchant-uid"
                        type="text"
                        required
                        value={merchantUid}
                        onChange={(e) => {
                          setMerchantUid(e.target.value)
                          if (autoFilledUid) setAutoFilledUid(false)
                        }}
                        placeholder="예: BDH-20261208-..."
                        className={inputStyleClass}
                      />
                    </div>
                    {autoFilledUid && (
                      <p className="mt-1.5 text-[12px] text-[#6E2334] font-medium">
                        주문번호가 자동으로 입력되었습니다. 구매 시 입력한 이메일을 입력해 주세요.
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="guest-email" className="block text-xs font-bold text-[#6E2334] mb-1.5">
                      구매 시 입력한 이메일
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#8C7A6B] absolute left-3.5 top-3.5 pointer-events-none" />
                      <input
                        id="guest-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="example@email.com"
                        className={inputStyleClass}
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3 pt-1">
                    {canReturnToOrderSuccess && (
                      <Link
                        href={`/order-success?merchant_uid=${encodeURIComponent(urlMerchantUid)}`}
                        className="sm:w-auto px-5 py-3.5 rounded-xl bg-[#FAF5EC] hover:bg-[#F1E8D9] text-[#6E2334] border border-[#C7A97A] font-bold text-sm transition-colors flex items-center justify-center gap-1.5 shrink-0"
                      >
                        <ArrowLeft className="w-4 h-4" />
                        이전으로
                      </Link>
                    )}
                    <button
                      type="submit"
                      disabled={loading}
                      className="flex-1 py-3.5 rounded-xl bg-[#6E2334] hover:bg-[#5A1B29] text-[#FAF8F3] border border-[#C7A97A] font-bold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                      이메일 인증번호 받기
                    </button>
                  </div>
                </form>

                {/* 주문번호 안내 영역 */}
                <div className="bg-[#FAF5EC] border border-[#DED5C5] rounded-2xl p-5 space-y-2 text-xs text-[#5C4D45] leading-relaxed break-keep">
                  <p className="font-bold text-[#6E2334] flex items-center gap-1.5 text-sm">
                    <HelpCircle className="w-4 h-4 text-[#C7A97A] shrink-0" />
                    주문번호를 모르시나요?
                  </p>
                  {canReturnToOrderSuccess && (
                    <p>
                      방금 주문하셨다면 <strong className="text-[#6E2334]">&lsquo;이전으로&rsquo;</strong> 버튼을 눌러 주문 접수 완료 화면에서 주문번호를 확인하고 복사하실 수 있습니다.
                    </p>
                  )}
                  <p>
                    구매 시 입력하신 이메일의 주문 접수 또는 결제 완료 안내 메일에서도 주문번호를 확인하실 수 있습니다.
                  </p>
                  <p className="text-[#6F6259]">메일이 보이지 않는 경우 스팸메일함을 확인해 주세요.</p>
                  <div className="pt-1">
                    <Link
                      href="/support"
                      className="inline-flex items-center gap-1 font-bold text-[#6E2334] underline underline-offset-4 hover:text-[#5A1B29]"
                    >
                      고객지원 안내 바로가기
                    </Link>
                  </div>
                </div>
              </div>
            )}

            {step === 'verify' && (
              <form
                onSubmit={handleVerifyOtp}
                className="bg-[#FCFBF8] border border-[#C7A97A]/50 rounded-2xl p-6 md:p-8 shadow-sm space-y-4"
              >
                <div className="text-xs text-[#6F6259] bg-[#F7F3EB] p-3.5 rounded-xl border border-[#DED5C5] space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span>
                      주문번호 <strong className="font-mono text-[#6E2334]">{merchantUid}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyOrderUid(merchantUid)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFFFFF] border border-[#C7A97A] text-[#6E2334] text-[11px] font-bold hover:bg-[#FAF5EC] transition"
                    >
                      {copiedOrderUid ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedOrderUid ? '복사됨' : '주문번호 복사'}</span>
                    </button>
                  </div>
                  {copiedOrderUid && (
                    <p className="text-[11px] font-semibold text-[#6E2334]">주문번호가 복사되었습니다.</p>
                  )}
                  <p>
                    이메일 <strong className="text-[#2B211E]">{email}</strong>
                  </p>
                </div>

                <div>
                  <label htmlFor="guest-otp-code" className="block text-xs font-bold text-[#6E2334] mb-1.5">
                    6자리 인증번호
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#8C7A6B] absolute left-3.5 top-3.5 pointer-events-none" />
                    <input
                      id="guest-otp-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="숫자 6자리 입력"
                      className="w-full pl-10 pr-4 py-3 rounded-xl border border-[#C7A97A]/70 bg-[#FCFBF8] text-base font-bold text-[#6E2334] tracking-[0.35em] font-mono placeholder:text-[#9A8D82] placeholder:text-sm placeholder:font-sans placeholder:font-normal placeholder:tracking-normal focus:outline-none focus:bg-[#FFF5F7] focus:border-[#6E2334] focus:ring-2 focus:ring-[#6E2334]/15 transition-colors [&:-webkit-autofill]:shadow-[inset_0_0_0_1000px_#FFF5F7] [&:-webkit-autofill]:[-webkit-text-fill-color:#6E2334]"
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] text-[#6F6259]">
                    인증번호는 발송 후 {ttlMinutes}분간 유효합니다.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    disabled={loading || resending}
                    onClick={() => {
                      setStep('request')
                      setOtpCode('')
                      setErrorMsg(null)
                      setNotice(null)
                    }}
                    className="sm:w-auto px-4 py-3 rounded-xl bg-[#FAF5EC] hover:bg-[#F1E8D9] border border-[#C7A97A] text-sm font-bold text-[#6E2334] inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    이전으로
                  </button>
                  <button
                    type="submit"
                    disabled={loading || resending}
                    className="flex-1 py-3 rounded-xl bg-[#6E2334] hover:bg-[#5A1B29] text-[#FAF8F3] border border-[#C7A97A] font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
                  >
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    인증번호 확인 및 주문 조회
                  </button>
                </div>

                <div className="pt-2 border-t border-[#DED5C5] space-y-2">
                  <button
                    type="button"
                    disabled={resending || loading || cooldownRemaining > 0}
                    onClick={handleResendOtp}
                    className="w-full py-2.5 rounded-xl bg-[#FFFFFF] hover:bg-[#FAF5EC] border border-[#C7A97A]/70 text-xs font-bold text-[#6E2334] flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
                    <span>
                      {resending
                        ? '새로운 인증번호 발송 중...'
                        : cooldownRemaining > 0
                        ? `인증번호 다시 받기 (${cooldownRemaining}초 후 가능)`
                        : '인증번호 다시 받기'}
                    </span>
                  </button>
                  <p className="text-[11px] text-[#6F6259] text-center">
                    인증번호가 오지 않으면 스팸메일함을 확인해 주세요.
                  </p>
                </div>
              </form>
            )}

            {step === 'result' && order && (
              <div className="bg-[#FCFBF8] border border-[#C7A97A]/60 rounded-2xl p-6 md:p-8 shadow-sm space-y-6">
                <div className="space-y-1.5 pb-4 border-b border-[#DED5C5]">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <p className="text-xs text-[#6F6259]">주문번호</p>
                      <div className="flex items-center gap-2 flex-wrap mt-0.5">
                        <p className="font-mono font-bold text-[#6E2334] text-sm">{order.merchant_uid}</p>
                        <button
                          type="button"
                          onClick={() => handleCopyOrderUid(order.merchant_uid)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFFFFF] border border-[#C7A97A] text-[#6E2334] text-[11px] font-bold hover:bg-[#FAF5EC] transition"
                        >
                          {copiedOrderUid ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedOrderUid ? '복사됨' : '주문번호 복사'}</span>
                        </button>
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#6E2334]/10 text-[#6E2334] border border-[#C7A97A]/50">
                      {order.payment_status}
                    </span>
                  </div>
                  {copiedOrderUid && (
                    <p className="text-[11px] font-semibold text-[#6E2334]">주문번호가 복사되었습니다.</p>
                  )}
                </div>

                {order.payment_status === '결제대기' && order.payment_method === 'bank_transfer_manual' && (
                  <div className="p-4 rounded-xl bg-[#F7F3EB] border border-[#C7A97A] space-y-2 text-sm">
                    <p className="font-bold text-[#6E2334] flex items-center gap-1.5">
                      <Landmark className="w-4 h-4 text-[#C7A97A]" />
                      무통장 입금 안내 (입금 확인 전까지 상품 이용이 제한됩니다)
                    </p>
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <p>
                        은행/계좌: <strong>{order.bank_name} {order.bank_account_number}</strong> ({order.bank_account_holder})
                      </p>
                      {order.bank_account_number && (
                        <button
                          type="button"
                          onClick={() => handleCopyAccount(order.bank_account_number)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#6E2334] text-[#FAF8F3] text-[11px] font-bold hover:bg-[#5A1B29] transition"
                        >
                          {copiedAccount ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedAccount ? '복사됨' : '계좌번호 복사'}</span>
                        </button>
                      )}
                    </div>
                    {copiedAccount && (
                      <p className="text-[11px] font-semibold text-[#6E2334]">계좌번호가 복사되었습니다.</p>
                    )}
                    <p>
                      입금 금액: <strong>₩{Number(order.total_amount).toLocaleString()}</strong> · 입금자명:{' '}
                      <strong>{order.depositor_name}</strong>
                    </p>
                    {order.bank_payment_notice && <p className="text-xs text-[#6F6259]">{order.bank_payment_notice}</p>}
                  </div>
                )}

                {(order.payment_status === '환불완료' ||
                  order.payment_status === '취소완료' ||
                  order.refund_status === 'partial_review_required') && (
                  <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm space-y-1">
                    <p className="font-bold">
                      {order.refund_status === 'partial_review_required'
                        ? '부분 취소 확인 중 — 상품 접근이 일시 보류되었습니다.'
                        : '취소·환불 처리된 주문입니다. 구매 권한이 회수되어 상품 열람·다운로드가 불가합니다.'}
                    </p>
                    {order.refund_reason && <p className="text-xs">사유: {order.refund_reason}</p>}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#6E2334] flex items-center gap-1.5">
                    <Package className="w-4 h-4 text-[#C7A97A]" />
                    주문 상품
                  </p>
                  {order.items?.map((item: any) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-[#F7F3EB] border border-[#DED5C5] flex justify-between text-sm"
                    >
                      <span>
                        {item.product_name} ({item.quantity}개)
                      </span>
                      <span className="font-bold text-[#6E2334]">₩{Number(item.line_total).toLocaleString()}</span>
                    </div>
                  ))}
                </div>

                {order.items?.some((i: any) => i.product_type === 'physical') && (
                  <ShippingTrackingBox
                    shippingStatus={order.shipping_status}
                    paymentStatus={order.payment_status}
                    shippingFee={order.shipping_fee}
                    courier={order.courier}
                    trackingNumber={order.tracking_number}
                    receiverName={order.receiver_name}
                    zipcode={order.zipcode}
                    address={order.address}
                    detailAddress={order.detail_address}
                  />
                )}

                {order.payment_status === '결제완료' && order.refund_status !== 'partial_review_required' && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-[#6E2334]">활성 구매 권한 ({order.entitlements?.length || 0}건)</p>
                    {order.entitlements?.length > 0 ? (
                      <div className="space-y-2">
                        {order.entitlements.map((ent: any) => {
                          const isEbook = ent.entitlement_type === 'ebook'
                          const canDownload = isEbook || order.report_review_status === 'approved'
                          const titleLabel = isEbook
                            ? ent.ebook_title
                              ? `${ent.ebook_title} PDF 다운로드`
                              : '전자책 PDF 다운로드'
                            : '개인 맞춤 리포트 PDF 다운로드'
                          const additionalFiles = Array.isArray(ent.additional_files) ? ent.additional_files : []
                          return (
                            <div
                              key={ent.id}
                              className="p-3.5 rounded-xl bg-[#EBF5EE] border border-[#B7DEC4] text-xs text-[#22663D] space-y-2.5"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <div>
                                  <p className="font-bold">{titleLabel}</p>
                                  {!isEbook && !canDownload && (
                                    <p className="text-[11px] text-[#2D6E47] mt-0.5">
                                      리포트 제작·검수 완료 후 다운로드가 활성화됩니다.
                                    </p>
                                  )}
                                </div>
                                {canDownload ? (
                                  <button
                                    type="button"
                                    disabled={Boolean(downloadingKey)}
                                    onClick={() => handleGuestDownload(ent)}
                                    className="px-3.5 py-2 rounded-lg bg-[#6E2334] hover:bg-[#5A1B29] text-[#FAF8F3] font-bold flex items-center gap-1.5 disabled:opacity-40 shrink-0 transition-colors"
                                  >
                                    {downloadingKey === ent.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Download className="w-3.5 h-3.5" />
                                    )}
                                    다운로드
                                  </button>
                                ) : (
                                  <span className="font-bold text-[#22663D] shrink-0">제작·검수 중</span>
                                )}
                              </div>

                              {canDownload && additionalFiles.length > 0 && (
                                <div className="pt-2 border-t border-[#B7DEC4]/80 space-y-1.5">
                                  <p className="text-[11px] font-bold text-[#2D6E47]">
                                    함께 제공되는 파일 ({additionalFiles.length}개)
                                  </p>
                                  {additionalFiles.map((file: any) => {
                                    const assetKey = `${ent.id}:asset:${file.id}`
                                    return (
                                      <div
                                        key={file.id}
                                        className="flex items-center justify-between gap-2 bg-white/75 px-3 py-2 rounded-lg border border-[#B7DEC4]/70"
                                      >
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <span className="px-1.5 py-0.5 rounded bg-[#6E2334]/10 text-[#6E2334] text-[10px] font-bold uppercase shrink-0">
                                            {file.file_ext}
                                          </span>
                                          <span className="font-semibold text-[#2B211E] truncate">
                                            {file.display_name}
                                          </span>
                                        </div>
                                        <button
                                          type="button"
                                          disabled={Boolean(downloadingKey)}
                                          onClick={() => handleGuestDownload(ent, file)}
                                          className="px-2.5 py-1.5 rounded-lg bg-[#6E2334] hover:bg-[#5A1B29] text-[#FAF8F3] font-bold flex items-center gap-1 disabled:opacity-40 shrink-0 transition-colors"
                                        >
                                          {downloadingKey === assetKey ? (
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                          ) : (
                                            <Download className="w-3 h-3" />
                                          )}
                                          받기
                                        </button>
                                      </div>
                                    )
                                  })}
                                </div>
                              )}
                            </div>
                          )
                        })}
                        {downloadFeedback && (
                          downloadFeedback.type === 'success' ? (
                            <div className="text-xs p-3 rounded-xl border bg-[#EBF5EE] border-[#B7DEC4] text-[#22663D] space-y-1 leading-relaxed break-keep">
                              <p className="font-bold flex items-center gap-1.5">
                                <CheckCircle2 className="w-4 h-4 shrink-0 text-[#22663D]" />
                                <span>다운로드가 시작되었습니다.</span>
                              </p>
                              <p className="font-normal text-[#2D6E47]">
                                구매하신 콘텐츠는 비회원 주문 조회 및 이메일 인증을 통해 다시 다운로드하실 수 있습니다.
                              </p>
                            </div>
                          ) : (
                            <p className="text-xs p-3 rounded-xl border bg-rose-50 border-rose-200 text-rose-800">
                              {downloadFeedback.text}
                            </p>
                          )
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[#6F6259]">활성화된 디지털 상품 권한이 없습니다.</p>
                    )}
                  </div>
                )}

                {/* 취소·반품·환불 신청 현황 및 버튼 */}
                {order.latest_claim && (
                  <OrderClaimStatusCard claim={order.latest_claim} orderRefundStatus={order.refund_status} />
                )}
                {order.claim_eligibility?.canApply && order.claim_eligibility.buttonLabel && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setIsClaimModalOpen(true)}
                      className="px-4 py-2.5 rounded-xl border border-[#6E2334]/40 bg-[#FAF5EC] hover:bg-[#6E2334] hover:text-[#FAF8F3] text-xs font-bold text-[#6E2334] transition-colors"
                    >
                      {order.claim_eligibility.buttonLabel}
                    </button>
                  </div>
                )}

                {memberSessionToken && !claimedDone && (
                  <button
                    type="button"
                    disabled={claiming}
                    onClick={handleClaimToMember}
                    className="w-full py-3 rounded-xl border-2 border-[#6E2334] text-[#6E2334] hover:bg-[#6E2334] hover:text-[#FAF8F3] font-bold text-sm transition-colors flex items-center justify-center gap-2"
                  >
                    {claiming ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                    현재 로그인된 내 회원 계정에 이 주문 연결하기
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <Footer />
      </div>
      {order && order.claim_eligibility && (
        <OrderClaimModal
          open={isClaimModalOpen}
          onClose={() => setIsClaimModalOpen(false)}
          onSubmitted={() => {
            setIsClaimModalOpen(false)
            refreshGuestOrder()
          }}
          actorType="guest"
          guestAccessToken={accessToken}
          order={{
            id: order.id,
            merchantUid: order.merchant_uid,
            productName: order.product_name || order.product_title || '백도화 상품',
            totalAmount: Number(order.total_amount || 0),
            shippingFee: Number(order.shipping_fee || 0),
            paymentMethod: order.payment_method,
            paymentStatus: order.payment_status,
          }}
          eligibility={order.claim_eligibility}
          roundTripShippingFee={order.return_round_trip_shipping_fee ?? 6000}
        />
      )}
    </main>
  )
}

export default function GuestOrderLookupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F7F3EB] flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-[#6E2334]" />
        </div>
      }
    >
      <GuestOrderLookupContent />
    </Suspense>
  )
}
