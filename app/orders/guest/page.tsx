'use client'

import { useState, useEffect } from 'react'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import GlobalBackground from '@/components/GlobalBackground'
import { supabase } from '@/lib/supabase'
import { downloadSignedPdf } from '@/lib/client/download-file'
import { KeyRound, Mail, Search, ShieldCheck, Landmark, Package, AlertCircle, Loader2, CheckCircle2, UserPlus, Download } from 'lucide-react'

export default function GuestOrderLookupPage() {
  const [merchantUid, setMerchantUid] = useState('')
  const [email, setEmail] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [step, setStep] = useState<'request' | 'verify' | 'result'>('request')
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [order, setOrder] = useState<any>(null)
  const [memberSessionToken, setMemberSessionToken] = useState<string | null>(null)
  const [claiming, setClaiming] = useState(false)
  const [claimedDone, setClaimedDone] = useState(false)
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null)
  const [downloadFeedback, setDownloadFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const handleGuestDownload = async (ent: any) => {
    if (!order || !accessToken || downloadingKey) return
    const key = ent.id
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

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setMemberSessionToken(data.session?.access_token ?? null)
    })
  }, [])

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
      const json = await res.json()
      if (!res.ok || !json.ok) {
        setErrorMsg(json.message || '인증번호 요청에 실패했습니다.')
        return
      }
      setNotice(json.message)
      setStep('verify')
    } catch {
      setErrorMsg('인증번호 요청 중 네트워크 오류가 발생했습니다.')
    } finally {
      setLoading(false)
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
      const verifyJson = await verifyRes.json()
      if (!verifyRes.ok || !verifyJson.ok || !verifyJson.accessToken) {
        setErrorMsg(verifyJson.message || '인증번호 확인에 실패했습니다.')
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
      const orderJson = await orderRes.json()
      if (!orderRes.ok || !orderJson.ok || !orderJson.order) {
        setErrorMsg(orderJson.message || '주문 정보를 불러오지 못했습니다.')
        return
      }

      setOrder(orderJson.order)
      setStep('result')
    } catch {
      setErrorMsg('인증 확인 중 오류가 발생했습니다.')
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

  return (
    <GlobalBackground src="/image/main4.png">
      <div className="min-h-screen bg-[#F9F7F2]/90 text-[#2C2420] flex flex-col">
        <Navigation />

      <main className="flex-1 pt-28 pb-20 px-4 relative z-10">
        <div className="max-w-xl mx-auto space-y-6">
          <div className="text-center space-y-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#4A0E0E]/10 text-[#4A0E0E] text-xs font-bold">
              <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
              비회원 주문 안전 조회
            </span>
            <h1 className="text-2xl md:text-3xl font-bold text-[#4A0E0E]">비회원 주문 조회 및 복구</h1>
            <p className="text-sm text-[#6B5E57]">
              주문번호와 구매 시 입력한 이메일 인증을 통해 내 주문 내역과 이용 권한을 안전하게 확인합니다.
            </p>
          </div>

          {errorMsg && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {notice && (
            <div className="p-4 rounded-xl bg-amber-50 border border-[#D4AF37]/40 text-[#4A0E0E] text-sm flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-[#D4AF37]" />
              <span>{notice}</span>
            </div>
          )}

          {step === 'request' && (
            <form onSubmit={handleRequestOtp} className="bg-white/90 border border-[#D4AF37]/30 rounded-2xl p-6 md:p-8 shadow-sm space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#4A0E0E] mb-1.5">주문번호</label>
                <div className="relative">
                  <Search className="w-4 h-4 text-[#8C7A6B] absolute left-3.5 top-3.5" />
                  <input
                    type="text"
                    required
                    value={merchantUid}
                    onChange={(e) => setMerchantUid(e.target.value)}
                    placeholder="예: ORDER_20261205_..."
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-[#D4AF37]/30 bg-[#F9F7F2]/60 text-sm focus:outline-none focus:border-[#4A0E0E]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#4A0E0E] mb-1.5">구매 시 입력한 이메일</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#8C7A6B] absolute left-3.5 top-3.5" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="example@email.com"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-[#D4AF37]/30 bg-[#F9F7F2]/60 text-sm focus:outline-none focus:border-[#4A0E0E]"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 rounded-xl bg-[#4A0E0E] hover:bg-[#3A0A0A] text-[#F9F7F2] font-bold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                이메일 인증번호 받기
              </button>
            </form>
          )}

          {step === 'verify' && (
            <form onSubmit={handleVerifyOtp} className="bg-white/90 border border-[#D4AF37]/30 rounded-2xl p-6 md:p-8 shadow-sm space-y-4">
              <div className="text-xs text-[#6B5E57] bg-[#F9F7F2] p-3 rounded-xl border border-[#D4AF37]/20">
                주문번호 <strong className="text-[#4A0E0E]">{merchantUid}</strong> · 이메일 <strong className="text-[#4A0E0E]">{email}</strong>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#4A0E0E] mb-1.5">6자리 인증번호</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#8C7A6B] absolute left-3.5 top-3.5" />
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="숫자 6자리 입력"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-[#D4AF37]/30 bg-[#F9F7F2]/60 text-sm tracking-widest font-mono focus:outline-none focus:border-[#4A0E0E]"
                  />
                </div>
              </div>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => { setStep('request'); setOtpCode(''); setErrorMsg(null); }}
                  className="px-4 py-3 rounded-xl border border-[#D4AF37]/40 text-sm text-[#4A0E0E]"
                >
                  이전
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-3 rounded-xl bg-[#4A0E0E] hover:bg-[#3A0A0A] text-[#F9F7F2] font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  인증번호 확인 및 주문 조회
                </button>
              </div>
            </form>
          )}

          {step === 'result' && order && (
            <div className="bg-white/95 border border-[#D4AF37]/40 rounded-2xl p-6 md:p-8 shadow-sm space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-[#D4AF37]/20">
                <div>
                  <p className="text-xs text-[#8C7A6B]">주문번호</p>
                  <p className="font-mono font-bold text-[#4A0E0E] text-sm">{order.merchant_uid}</p>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-[#4A0E0E]/10 text-[#4A0E0E]">
                  {order.payment_status}
                </span>
              </div>

              {order.payment_status === '결제대기' && order.payment_method === 'bank_transfer_manual' && (
                <div className="p-4 rounded-xl bg-[#F9F7F2] border border-[#D4AF37]/40 space-y-2 text-sm">
                  <p className="font-bold text-[#4A0E0E] flex items-center gap-1.5">
                    <Landmark className="w-4 h-4 text-[#D4AF37]" />
                    무통장 입금 안내 (입금 확인 전까지 상품 이용이 제한됩니다)
                  </p>
                  <p>은행/계좌: {order.bank_name} {order.bank_account_number} ({order.bank_account_holder})</p>
                  <p>입금 금액: <strong>₩{Number(order.total_amount).toLocaleString()}</strong> · 입금자명: <strong>{order.depositor_name}</strong></p>
                  {order.bank_payment_notice && <p className="text-xs text-[#6B5E57]">{order.bank_payment_notice}</p>}
                </div>
              )}

              {(order.payment_status === '환불완료' || order.payment_status === '취소완료' || order.refund_status === 'partial_review_required') && (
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
                <p className="text-xs font-bold text-[#4A0E0E] flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-[#D4AF37]" />
                  주문 상품
                </p>
                {order.items?.map((item: any) => (
                  <div key={item.id} className="p-3 rounded-xl bg-[#F9F7F2] border border-[#D4AF37]/20 flex justify-between text-sm">
                    <span>{item.product_name} ({item.quantity}개)</span>
                    <span className="font-bold text-[#4A0E0E]">₩{Number(item.line_total).toLocaleString()}</span>
                  </div>
                ))}
              </div>

              {order.items?.some((i: any) => i.product_type === 'physical') && (
                <div className="p-4 rounded-xl bg-[#F9F7F2] border border-[#D4AF37]/30 space-y-1.5 text-sm text-[#4A0E0E]">
                  <div className="flex items-center justify-between">
                    <p className="font-bold">실물 배송 안내</p>
                    <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#D4AF37]/40 text-xs font-bold">
                      {order.shipping_status === 'delivered'
                        ? '배송완료'
                        : order.shipping_status === 'shipped'
                        ? '배송중'
                        : order.shipping_status === 'preparing'
                        ? '배송 준비중'
                        : order.payment_status === '결제완료'
                        ? '배송 대기'
                        : '입금/결제 확인 후 발송'}
                    </span>
                  </div>
                  <p className="text-xs text-[#6B5E57]">
                    배송비: {Number(order.shipping_fee || 0) === 0 ? '무료 배송' : `₩${Number(order.shipping_fee || 0).toLocaleString()}`}
                  </p>
                  {order.courier && order.tracking_number && (
                    <p className="text-xs">
                      택배사/송장번호: <strong>{order.courier}</strong> · <strong>{order.tracking_number}</strong>
                    </p>
                  )}
                  {order.address && (
                    <p className="text-xs text-[#6B5E57]">
                      배송지: {order.receiver_name ? `${order.receiver_name} / ` : ''}
                      {order.zipcode ? `(${order.zipcode}) ` : ''}
                      {order.address} {order.detail_address || ''}
                    </p>
                  )}
                </div>
              )}

              {order.payment_status === '결제완료' && order.refund_status !== 'partial_review_required' && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#4A0E0E]">활성 구매 권한 ({order.entitlements?.length || 0}건)</p>
                  {order.entitlements?.length > 0 ? (
                    <div className="space-y-1.5">
                      {order.entitlements.map((ent: any) => {
                        const isEbook = ent.entitlement_type === 'ebook'
                        const canDownload = isEbook || order.report_review_status === 'approved'
                        return (
                          <div key={ent.id} className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
                            <div>
                              <p className="font-bold">{isEbook ? '전자책 PDF 다운로드' : '개인 맞춤 리포트 PDF 다운로드'}</p>
                              {!isEbook && !canDownload && (
                                <p className="text-[11px] text-emerald-700 mt-0.5">리포트 제작·검수 완료 후 다운로드가 활성화됩니다.</p>
                              )}
                            </div>
                            {canDownload ? (
                              <button
                                type="button"
                                disabled={Boolean(downloadingKey)}
                                onClick={() => handleGuestDownload(ent)}
                                className="px-3.5 py-2 rounded-lg bg-[#4A0E0E] text-[#F9F7F2] font-bold flex items-center gap-1.5 disabled:opacity-40"
                              >
                                {downloadingKey === ent.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                                다운로드
                              </button>
                            ) : (
                              <span className="font-bold text-emerald-700">제작·검수 중</span>
                            )}
                          </div>
                        )
                      })}
                      {downloadFeedback && (
                        downloadFeedback.type === 'success' ? (
                          <div className="text-xs p-3 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-800 space-y-1 leading-relaxed break-keep">
                            <p className="font-bold flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                              <span>다운로드가 시작되었습니다.</span>
                            </p>
                            <p className="font-normal text-emerald-700/90">
                              구매하신 콘텐츠는 나의 비밀서재에서 다시 다운로드하실 수 있습니다.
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
                    <p className="text-xs text-[#6B5E57]">활성화된 디지털 상품 권한이 없습니다.</p>
                  )}
                </div>
              )}

              {memberSessionToken && !claimedDone && (
                <button
                  type="button"
                  disabled={claiming}
                  onClick={handleClaimToMember}
                  className="w-full py-3 rounded-xl border-2 border-[#4A0E0E] text-[#4A0E0E] hover:bg-[#4A0E0E] hover:text-white font-bold text-sm transition-colors flex items-center justify-center gap-2"
                >
                  {claiming ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                  현재 로그인된 내 회원 계정에 이 주문 연결하기
                </button>
              )}
            </div>
          )}
        </div>
      </main>

      <Footer />
      </div>
    </GlobalBackground>
  )
}
