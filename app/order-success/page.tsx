'use client'

import { useEffect, useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import { supabase } from '@/lib/supabase'
import { Check, ShieldCheck, Landmark, Copy, CheckCircle, AlertCircle, BookOpen, Home } from 'lucide-react'
import { finalizeCartAfterVerifiedOrder } from '@/hooks/useCart'
import { hanjiFiberSvg } from '@/components/RecommendedForCards'
import { copyTextToClipboard } from '@/lib/client/copy-text'
import NewsletterSignupSection from '@/components/newsletter/NewsletterSignupSection'
import { trackExternalBrowserEvent } from '@/lib/tracking/browser-bridge'

interface VerifiedOrderSummary {
  merchant_uid: string
  buyer_type: 'member' | 'guest' | string
  order_status: string
  payment_status: string
  payment_method: string | null
  shipping_fee?: number
  total_amount: number
  product_id?: string | null
  product_name: string
  is_test?: boolean
  created_at: string
  has_ebook: boolean
  has_report: boolean
  has_physical?: boolean
  bank_snapshot: {
    depositorName: string | null
    bankName: string | null
    bankAccount: string | null
    accountHolder: string | null
    paymentNotice: string | null
  } | null
}

function SuccessContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const merchantUid = (searchParams.get('merchant_uid') || '').trim()
  const fromCart = searchParams.get('from_cart') === '1'
  const directBuy = searchParams.get('direct_buy') === '1'
  const impUid = (searchParams.get('imp_uid') || '').trim()
  const impSuccessParam = (searchParams.get('imp_success') || searchParams.get('success') || '').trim().toLowerCase()
  const errorMsgParam = (searchParams.get('error_msg') || '').trim()
  const errorCodeParam = (searchParams.get('error_code') || '').trim()

  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [order, setOrder] = useState<VerifiedOrderSummary | null>(null)
  const [copied, setCopied] = useState(false)
  const [copiedOrderUid, setCopiedOrderUid] = useState(false)

  useEffect(() => {
    let cancelled = false

    async function loadVerifiedOrder() {
      // 모바일 PG 결제 취소·실패 복귀 시 실패 안내 페이지로 즉시 이동
      if (impSuccessParam === 'false') {
        const msg = errorMsgParam || '결제가 취소되었거나 실패했습니다.'
        const code = errorCodeParam || 'PAYMENT_CANCELLED'
        router.replace(`/checkout/fail?error_msg=${encodeURIComponent(msg)}&error_code=${encodeURIComponent(code)}`)
        return
      }

      if (!merchantUid) {
        setErrorMessage('주문번호가 확인되지 않았습니다. 마이페이지 또는 비회원 주문 조회에서 확인해 주세요.')
        setLoading(false)
        return
      }

      try {
        setLoading(true)
        const { data: sessionData } = await supabase.auth.getSession()
        const accessToken = sessionData.session?.access_token
        const guestToken =
          typeof window !== 'undefined'
            ? window.sessionStorage.getItem(`bdh_guest_token_${merchantUid}`)
            : null

        // 모바일 리다이렉트(imp_uid 존재) 시 URL 파라미터를 신뢰하지 않고 서버 결제 검증 API를 반드시 거침
        let completeFailureMessage: string | null = null
        if (impUid) {
          try {
            const completeHeaders: Record<string, string> = {
              'Content-Type': 'application/json',
            }
            if (accessToken) completeHeaders.Authorization = `Bearer ${accessToken}`

            const completeRes = await fetch('/api/payments/complete', {
              method: 'POST',
              headers: completeHeaders,
              body: JSON.stringify({
                impUid,
                merchantUid,
                ...(guestToken ? { guestAccessToken: guestToken } : {}),
              }),
              cache: 'no-store',
            })
            const completeJson = await completeRes.json().catch(() => null)
            if (!completeRes.ok || !completeJson?.ok) {
              completeFailureMessage =
                completeJson?.message ||
                '결제 승인 확인 중 오류가 발생했습니다. 잠시 후 마이페이지 또는 비회원 주문 조회에서 상태를 확인해 주세요.'
            } else if (typeof window !== 'undefined') {
              // 새로고침 시 중복 검증 요청을 줄이기 위해 일회성 PG 쿼리 파라미터만 정리
              const cleanUrl = `/order-success?merchant_uid=${encodeURIComponent(merchantUid)}${directBuy ? '&direct_buy=1' : fromCart ? '&from_cart=1' : ''}`
              window.history.replaceState(null, '', cleanUrl)
            }
          } catch {
            completeFailureMessage =
              '결제 검증 요청 중 네트워크 오류가 발생했습니다. 잠시 후 주문 조회 화면에서 확인해 주세요.'
          }
        }

        const headers: Record<string, string> = {}
        if (accessToken) headers.Authorization = `Bearer ${accessToken}`
        if (guestToken) headers['X-Guest-Access-Token'] = guestToken

        const res = await fetch(
          `/api/orders/summary?merchant_uid=${encodeURIComponent(merchantUid)}`,
          { headers, cache: 'no-store' }
        )
        const json = await res.json().catch(() => null)

        if (!cancelled) {
          if (res.ok && json?.ok && json.order) {
            const verifiedOrder = json.order as VerifiedOrderSummary
            const alreadyPaid = verifiedOrder.order_status === 'paid' || verifiedOrder.payment_status === '결제완료'
            const isAcceptedBankTransfer =
              verifiedOrder.payment_method === 'bank_transfer' &&
              verifiedOrder.order_status === 'pending_deposit'
            if (completeFailureMessage && !alreadyPaid) {
              setErrorMessage(completeFailureMessage)
            } else {
              setOrder(verifiedOrder)
              // 실결제 완료(paid) + 비테스트 주문인 경우에만 브라우저 GA4 purchase / Meta Purchase 브릿지 호출
              // (무통장 입금대기 pending_deposit, 실패/취소, 테스트 주문, 새로고침 중복은 자동 차단)
              if (alreadyPaid && !verifiedOrder.is_test) {
                trackExternalBrowserEvent({
                  eventType: 'purchase_complete',
                  path: '/order-success',
                  orderId: verifiedOrder.merchant_uid,
                  productId: verifiedOrder.product_id || null,
                  amount: Number(verifiedOrder.total_amount || 0),
                })
              }
              // 서버에서 결제가 완료되었거나 무통장 주문이 정상 접수(입금 대기)된 경우에만 장바구니/직접구매 항목 정리
              if (alreadyPaid || isAcceptedBankTransfer) {
                if (directBuy) {
                  finalizeCartAfterVerifiedOrder(verifiedOrder.merchant_uid, { mode: 'direct' })
                } else if (fromCart) {
                  finalizeCartAfterVerifiedOrder(verifiedOrder.merchant_uid, { mode: 'cart' })
                }
              }
            }
          } else {
            setErrorMessage(
              completeFailureMessage ||
                json?.message ||
                '서버에서 검증된 주문 정보를 불러올 수 없습니다. 아래 주문 조회 메뉴를 이용해 주세요.'
            )
          }
        }
      } catch {
        if (!cancelled) {
          setErrorMessage('주문 정보를 확인하는 중 네트워크 오류가 발생했습니다.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadVerifiedOrder()
    return () => {
      cancelled = true
    }
  }, [merchantUid, fromCart, directBuy, impUid, impSuccessParam, errorMsgParam, errorCodeParam, router])

  const handleCopyAccount = async () => {
    if (!order?.bank_snapshot?.bankAccount) return
    const ok = await copyTextToClipboard(order.bank_snapshot.bankAccount)
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  const handleCopyOrderUid = async () => {
    if (!order?.merchant_uid) return
    const ok = await copyTextToClipboard(order.merchant_uid)
    if (ok) {
      setCopiedOrderUid(true)
      setTimeout(() => setCopiedOrderUid(false), 2000)
    }
  }

  useEffect(() => {
    if (order?.buyer_type === 'guest' && order?.merchant_uid && typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem('bdh_last_order_success_uid', order.merchant_uid)
      } catch {
        // ignore storage errors
      }
    }
  }, [order])

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center px-4">
        <p className="text-[#6E2334] animate-pulse tracking-wider text-[17px] font-medium text-center">
          서버에서 검증된 주문 정보를 불러오는 중입니다...
        </p>
      </div>
    )
  }

  if (errorMessage || !order) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="bg-[#FCFBF8] border border-[#DED5C5] rounded-2xl p-8 text-center shadow-sm space-y-5">
          <div className="w-14 h-14 mx-auto rounded-full bg-[#6E2334]/10 border border-[#6E2334]/30 flex items-center justify-center text-[#6E2334]">
            <AlertCircle className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold text-[#2B211E]">주문 확인 안내</h1>
          <p className="text-[15px] text-[#5C4D45] leading-relaxed">
            {errorMessage || '주문 내역을 확인할 수 없습니다.'}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <Link
              href="/mypage"
              className="px-6 py-3.5 rounded-xl bg-[#6E2334] text-[#FAF8F3] font-bold text-[15px] border border-[#C7A97A] hover:bg-[#5A1B29] transition"
            >
              회원 마이페이지
            </Link>
            <Link
              href="/orders/guest"
              className="px-6 py-3.5 rounded-xl bg-[#FAF5EC] text-[#6E2334] font-bold text-[15px] border border-[#C7A97A] hover:bg-[#F1E8D9] transition"
            >
              비회원 주문 조회 (이메일 인증)
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const isAwaitingDeposit =
    order.payment_method === 'bank_transfer_manual' &&
    (order.order_status === 'awaiting_deposit' || order.payment_status === '입금대기')
  const isPaid = order.order_status === 'paid' || order.payment_status === '결제완료'

  return (
    <div className="max-w-2xl mx-auto px-4 py-12 md:py-16 space-y-6">
      <div className="bg-[#FCFBF8] border border-[#DED5C5] rounded-2xl p-7 md:p-10 shadow-sm space-y-6">
        <div className="text-center space-y-3">
          <div className="w-16 h-16 mx-auto rounded-full bg-[#6E2334] border-2 border-[#C7A97A] flex items-center justify-center text-[#FAF8F3]">
            {isAwaitingDeposit ? <Landmark className="w-8 h-8" /> : <Check className="w-8 h-8" />}
          </div>
          <p className="text-[12px] tracking-[0.22em] font-bold text-[#9B7847] uppercase">
            {isAwaitingDeposit ? 'BANK TRANSFER PENDING' : isPaid ? 'PAYMENT VERIFIED' : 'ORDER STATUS'}
          </p>
          <h1 className="text-2xl md:text-3xl font-bold text-[#2B211E]">
            {isAwaitingDeposit
              ? '무통장 입금 주문이 접수되었습니다'
              : isPaid
              ? '결제 및 주문이 정상 완료되었습니다'
              : '주문 상태를 확인해 주세요'}
          </h1>
          <p className="text-[14px] text-[#6F6259] leading-relaxed">
            {isAwaitingDeposit
              ? '아래 지정 계좌로 입금해 주시면 관리자 확인 후 구매 완료 안내와 함께 이용 권한이 활성화됩니다.'
              : '서버 결제 검증이 완료되었습니다. 아래 마이페이지 또는 비회원 주문 조회에서 콘텐츠를 확인하실 수 있습니다.'}
          </p>
        </div>

        <div className="rounded-xl bg-[#F7F3EB] border border-[#DED5C5] p-5 space-y-3 text-[14px]">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className="text-[#6F6259]">주문번호</span>
              <div className="flex items-center gap-2 flex-wrap justify-end">
                <span className="font-mono font-bold text-[#2B211E] break-all">{order.merchant_uid}</span>
                <button
                  type="button"
                  onClick={handleCopyOrderUid}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FFFFFF] border border-[#C7A97A] text-[#6E2334] text-[12px] font-bold hover:bg-[#FAF5EC] transition"
                >
                  {copiedOrderUid ? <CheckCircle className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedOrderUid ? '복사됨' : '주문번호 복사'}</span>
                </button>
              </div>
            </div>
            {copiedOrderUid && (
              <p className="text-[12px] font-semibold text-[#6E2334] text-right">
                주문번호가 복사되었습니다.
              </p>
            )}
            {order.buyer_type === 'guest' && (
              <p className="text-[12px] text-[#6F6259] leading-relaxed break-keep">
                비회원 주문 조회 시 필요한 번호입니다. 주문 안내 이메일에서도 확인하실 수 있습니다.
              </p>
            )}
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-[#6F6259]">주문 상품</span>
            <span className="font-bold text-[#2B211E] text-right">{order.product_name}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-[#6F6259]">결제 상태</span>
            <span className="font-bold text-[#6E2334]">{order.payment_status}</span>
          </div>
          {(order.has_physical || Number(order.shipping_fee || 0) > 0) && (
            <div className="flex justify-between gap-3">
              <span className="text-[#6F6259]">배송비</span>
              <span className="font-medium text-[#2B211E]">
                {Number(order.shipping_fee || 0) === 0
                  ? '무료 배송'
                  : `${Number(order.shipping_fee || 0).toLocaleString()}원`}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-3 pt-2 border-t border-[#DED5C5]">
            <span className="text-[#6F6259]">최종 결제금액</span>
            <span className="text-[18px] font-bold text-[#6E2334]">
              {Number(order.total_amount || 0).toLocaleString()}원
            </span>
          </div>
        </div>

        {isAwaitingDeposit && order.bank_snapshot && (
          <div className="rounded-xl bg-[#FAF5EC] border border-[#C7A97A] p-5 space-y-3 text-[14px]">
            <div className="flex items-center gap-2 text-[#6E2334] font-bold">
              <Landmark className="w-4 h-4" />
              <span>무통장 입금 계좌 안내</span>
            </div>
            <div className="space-y-1.5 text-[#2B211E]">
              <p>
                <span className="text-[#6F6259]">은행명:</span> {order.bank_snapshot.bankName || '-'}
              </p>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p>
                  <span className="text-[#6F6259]">계좌번호:</span>{' '}
                  <strong>{order.bank_snapshot.bankAccount || '-'}</strong>
                </p>
                {order.bank_snapshot.bankAccount && (
                  <button
                    type="button"
                    onClick={handleCopyAccount}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6E2334] text-[#FAF8F3] text-[12px] font-bold hover:bg-[#5A1B29] transition"
                  >
                    {copied ? <CheckCircle className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? '복사됨' : '계좌번호 복사'}
                  </button>
                )}
              </div>
              <p>
                <span className="text-[#6F6259]">예금주:</span> {order.bank_snapshot.accountHolder || '-'}
              </p>
              <p>
                <span className="text-[#6F6259]">입금자명:</span> {order.bank_snapshot.depositorName || '-'}
              </p>
            </div>
            {order.bank_snapshot.paymentNotice && (
              <p className="text-[12px] text-[#6F6259] pt-2 border-t border-[#DED5C5]">
                {order.bank_snapshot.paymentNotice}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Link
            href={
              order.buyer_type === 'guest'
                ? `/orders/guest?merchant_uid=${encodeURIComponent(order.merchant_uid)}&from=order_success`
                : order.has_ebook
                ? '/mypage?tab=ebooks'
                : order.has_report
                ? '/mypage?tab=reports'
                : '/mypage?tab=orders'
            }
            className="flex-1 min-h-[52px] px-6 py-3.5 rounded-xl bg-[#6E2334] text-[#FAF8F3] font-bold text-[15px] border border-[#C7A97A] hover:bg-[#5A1B29] transition flex items-center justify-center gap-2"
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>구매한 상품 확인하기</span>
          </Link>
          <Link
            href="/"
            className="min-h-[52px] px-6 py-3.5 rounded-xl bg-[#FAF5EC] text-[#2B211E] font-bold text-[15px] border border-[#DED5C5] hover:border-[#C7A97A] transition flex items-center justify-center gap-2"
          >
            <Home className="w-4 h-4 shrink-0" />
            <span>백도화 홈으로 돌아가기</span>
          </Link>
        </div>

        <p className="flex items-center justify-center gap-1.5 text-[12px] text-[#6F6259]">
          <ShieldCheck className="w-4 h-4 text-[#6E2334]" />
          <span>이 페이지는 새로고침해도 중복 주문이나 중복 결제가 발생하지 않습니다.</span>
        </p>

        <NewsletterSignupSection variant="compact" source="order_success" />
      </div>
    </div>
  )
}

export default function OrderSuccessPage() {
  return (
    <main className="relative min-h-screen bg-[#F7F3EB] text-[#2B211E] overflow-x-clip">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.14]"
        style={{ backgroundImage: hanjiFiberSvg }}
      />
      <div className="relative z-10">
        <Navigation />
        <div className="h-[68px] md:h-[72px] w-full bg-[#24131E] border-b border-[#C7A97A]/35" />
        <Suspense
          fallback={
            <div className="min-h-[60vh] flex items-center justify-center">
              <p className="text-[#6E2334]">주문 정보를 불러오는 중입니다...</p>
            </div>
          }
        >
          <SuccessContent />
        </Suspense>
        <Footer />
      </div>
    </main>
  )
}
