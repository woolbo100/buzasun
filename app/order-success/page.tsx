'use client'

import { useEffect, useState, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import GlobalBackground from '@/components/GlobalBackground'
import Reveal from '@/components/Reveal'
import { supabase } from '@/lib/supabase'
import { Check, ShieldCheck, Mail, Truck, Home, ShoppingBag, Copy, CheckCircle, Landmark } from 'lucide-react'
import { getCartItems, clearCart } from '@/hooks/useCart'
import { hanjiFiberSvg } from '@/components/RecommendedForCards'

// 무통장입금 계좌 정보 설정
const BANK_TRANSFER_INFO = {
  bankName: "국민은행",
  accountNumber: "104302-04-250415",
  accountHolder: "이끌림"
}

// Supabase products 테이블의 실제 UUID 매핑
const PRODUCT_UUID_MAP: Record<string, string> = {
  'love-secret-ebook': 'bb61bbaa-365e-41d4-adc8-132f9043270d',
  'love-secret': 'bb61bbaa-365e-41d4-adc8-132f9043270d',
  'reunion-secret-method': '5594bf01-0b83-443d-8a33-1235b4053d82',
  'reunion-secret': '5594bf01-0b83-443d-8a33-1235b4053d82',
  'abundance-secret-guide': '10898351-7c14-4912-a970-f079dd477b1a',
  'abundance-secret': '10898351-7c14-4912-a970-f079dd477b1a',
  'abundance-report': 'c8928351-7c14-4912-a970-f079dd477b2c',
  'baekdohwa-report': '631a5aa2-5f39-4f13-9a40-32d1cf3570f5',
  'premium-compatibility-report': 'ad001df4-9a69-4f29-8cd3-6378b512c531',
  'pink-lady': '6472fa45-4657-4c71-a79f-6979ffad1dac',
  'miss-highlander': '2921df33-c570-488c-b4e7-618fbed5930c',
  'golden-forever-lady': '62ecefad-cb8d-43e0-983a-ac4655313cc4',
  'wangbitna-cream': '99325a06-3afe-40bf-8165-72a303be73d0',
  'premium-bookmark': 'a36e938d-0a6d-407c-88cf-6d3b4d3b52cc',
  'dubom': '4a21f657-460f-417f-b071-a31665f1a722'
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveProductUuid(rawId: string | null | undefined, typeHint?: string | null): string {
  if (!rawId) return 'bb61bbaa-365e-41d4-adc8-132f9043270d';
  if (PRODUCT_UUID_MAP[rawId]) return PRODUCT_UUID_MAP[rawId];
  if (UUID_REGEX.test(rawId)) return rawId;
  if (typeHint === 'physical') return '6472fa45-4657-4c71-a79f-6979ffad1dac';
  if (typeHint === 'digital_report') return '631a5aa2-5f39-4f13-9a40-32d1cf3570f5';
  return 'bb61bbaa-365e-41d4-adc8-132f9043270d';
}

function SuccessContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [order, setOrder] = useState<any>(null)
  const [copied, setCopied] = useState(false)
  const [bankInfo, setBankInfo] = useState(BANK_TRANSFER_INFO)

  // 관리자 설정(settings 테이블)에 등록된 입금 계좌가 조회되면 우선 표시, 미조회 시 기존 계좌 유지
  useEffect(() => {
    if (searchParams.get('payment_method') !== 'bank_transfer_manual') return
    let cancelled = false
    async function fetchBankSettings() {
      try {
        const { data, error } = await supabase
          .from('settings')
          .select('bank_name, bank_account, account_holder')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()

        if (!cancelled && !error && data && (data.bank_name || data.bank_account || data.account_holder)) {
          setBankInfo({
            bankName: data.bank_name || BANK_TRANSFER_INFO.bankName,
            accountNumber: data.bank_account || BANK_TRANSFER_INFO.accountNumber,
            accountHolder: data.account_holder || BANK_TRANSFER_INFO.accountHolder,
          })
        }
      } catch (err) {
        console.error('Failed to fetch bank settings:', err)
      }
    }
    fetchBankSettings()
    return () => {
      cancelled = true
    }
  }, [searchParams])

  const handleCopy = () => {
    if (typeof window !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(bankInfo.accountNumber)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  useEffect(() => {
    async function saveOrder() {
      const PAYMENT_MAINTENANCE_MODE = true;
      if (PAYMENT_MAINTENANCE_MODE) {
        setLoading(false)
        return
      }
      const isCart = searchParams.get('is_cart') === 'true'
      const isManual = searchParams.get('payment_method') === 'bank_transfer_manual'
      const paymentId = searchParams.get('payment_id') || (isManual ? `manual_${Date.now()}` : `manual_err_${Date.now()}`)
      const merchantUid = searchParams.get('merchant_uid') || `order_${Date.now()}`
      const productId = searchParams.get('productId')
      const name = searchParams.get('name')
      let email = searchParams.get('email')
      const phone = searchParams.get('phone')
      const amount = parseInt(searchParams.get('amount') || '0')
      const product_name = searchParams.get('product_name')
      const product_type = searchParams.get('product_type')
      
      const { data: { user } } = await supabase.auth.getUser();
      if (!email && user?.email) {
        email = user.email;
      }

      if ((!productId && !isCart) || !email) {
        setLoading(false)
        return
      }

      try {
        // 1. 중복 체크 (최근 1분 내 동일 결제 방지)
        let checkQuery = supabase
          .from('orders')
          .select('*');

        if (user?.id) {
          checkQuery = checkQuery.or(`customer_email.eq.${email},user_id.eq.${user.id}`);
        } else {
          checkQuery = checkQuery.eq('customer_email', email);
        }

        const { data: existingOrder } = await checkQuery
          .order('created_at', { ascending: false })
          .limit(1);

        if (existingOrder && existingOrder.length > 0) {
          const recent = existingOrder[0]
          const isTooRecent = (Date.now() - new Date(recent.created_at).getTime()) < 60000 // 1분 이내
          if (isTooRecent && recent.product_name === product_name && recent.amount === amount) {
            setOrder(recent)
            setLoading(false)
            return
          }
        }

        // 2. 주문 저장 데이터 구성 (DB check 제약조건: 결제완료/결제대기/환불완료, 접수완료/작성중/발송완료)
        const dbPaymentStatus = isManual ? '결제대기' : '결제완료';
        const isTestMode = process.env.NEXT_PUBLIC_PAYMENT_TEST_MODE === 'true';
        const rawStatus = searchParams.get('payment_status');
        
        if (rawStatus === 'test_paid' && process.env.NODE_ENV !== 'development' && !isTestMode) {
          console.error("Test payment not allowed in production without test mode enabled");
          setLoading(false);
          return;
        }

        let realProductUuid = '';
        let resolvedProductName = '';
        let formattedShippingMemo = '';

        const receiverName = searchParams.get('receiverName') || '';
        const zipcode = searchParams.get('zipcode') || '';
        const address = searchParams.get('address') || '';
        const detailAddress = searchParams.get('detailAddress') || '';
        const deliveryNote = searchParams.get('deliveryNote') || '';
        const orderNote = searchParams.get('orderNote') || '';

        if (isCart) {
          const cart = getCartItems()
          const hasPhysical = cart.some((i: any) => i.type === 'physical')

          const cartListText = cart.map((item: any, i: number) => 
            `${i + 1}. ${item.name} (수량: ${item.quantity}개, 옵션: ${item.option || '없음'}) - ₩${(item.price * item.quantity).toLocaleString()}`
          ).join('\n')

          formattedShippingMemo = [
            hasPhysical ? `[실물 상품 배송 정보]` : `[디지털 상품 주문 메모]`,
            isManual ? `- 결제수단: 무통장입금(bank_transfer_manual)` : '',
            isManual ? `- 주문상태: 입금대기` : '',
            hasPhysical ? `- 받는 분: ${receiverName || name || ''}` : `- 신청자: ${name || ''}`,
            `- 연락처: ${phone || ''}`,
            hasPhysical ? `- 우편번호: ${zipcode || ''}` : '',
            hasPhysical ? `- 주소: ${address || ''} ${detailAddress || ''}` : '',
            hasPhysical ? `- 배송 요청사항: ${deliveryNote || '없음'}` : '',
            `- 주문 요청사항: ${orderNote || '없음'}`,
            `- 주문번호: ${merchantUid}`,
            `- 결제식별코드: ${isManual ? 'N/A' : paymentId}`,
            `\n[주문 상품 목록]`,
            cartListText
          ].filter(Boolean).join('\n')

          const firstItemId = cart.length > 0 ? cart[0].id : null;
          realProductUuid = resolveProductUuid(firstItemId, hasPhysical ? 'physical' : 'digital_ebook');
          resolvedProductName = product_name || (cart.length === 1 ? cart[0].name : `${cart[0].name} 외 ${cart.length - 1}건`)
        } else {
          realProductUuid = resolveProductUuid(productId, product_type);
          resolvedProductName = product_name || '백도화 상품';

          if (product_type === 'physical' || productId === 'pink-lady' || productId === 'premium-bookmark' || productId === 'dubom') {
            const qty = searchParams.get('quantity')
            const unitPrice = searchParams.get('unit_price')
            formattedShippingMemo = [
              `[실물 상품 배송 정보]`,
              isManual ? `- 결제수단: 무통장입금(bank_transfer_manual)` : '',
              isManual ? `- 주문상태: 입금대기` : '',
              `- 상품명: ${resolvedProductName}`,
              qty ? `- 수량: ${qty}개` : '',
              unitPrice ? `- 상품단가: ₩${Number(unitPrice).toLocaleString()}` : '',
              `- 받는 분: ${receiverName || name || ''}`,
              `- 연락처: ${phone || ''}`,
              `- 우편번호: ${zipcode || ''}`,
              `- 주소: ${address || ''} ${detailAddress || ''}`,
              `- 배송 요청사항: ${deliveryNote || '없음'}`,
              `- 주문 요청사항: ${orderNote || '없음'}`,
              `- 주문번호: ${merchantUid}`,
              `- 결제식별코드: ${isManual ? 'N/A' : paymentId}`
            ].filter(Boolean).join('\n')
          } else {
            formattedShippingMemo = [
              `[디지털 상품 주문 메모]`,
              isManual ? `- 결제수단: 무통장입금(bank_transfer_manual)` : '',
              isManual ? `- 주문상태: 입금대기` : '',
              `- 신청자: ${name || ''}`,
              `- 연락처: ${phone || ''}`,
              `- 주문 요청사항: ${orderNote || '없음'}`,
              `- 주문번호: ${merchantUid}`,
              `- 결제식별코드: ${isManual ? 'N/A' : paymentId}`
            ].filter(Boolean).join('\n')
          }
        }

        const insertData = {
          product_id: realProductUuid,
          product_name: resolvedProductName,
          customer_name: name || user?.user_metadata?.name || '고객',
          customer_email: email,
          customer_phone: phone || '',
          amount: amount,
          payment_status: dbPaymentStatus,
          report_status: '접수완료',
          buyer_type: user ? 'member' : (searchParams.get('buyer_type') || 'guest'),
          user_id: user?.id || null,
          shipping_memo: formattedShippingMemo,
          birth_date: searchParams.get('birth_date') || null,
          birth_time: searchParams.get('birth_time') || null,
          gender: searchParams.get('gender') || null,
          partner_info: searchParams.get('partner_info') || [
            searchParams.get('partner_name') ? `이름: ${searchParams.get('partner_name')}` : '',
            searchParams.get('partner_birth_date') ? `생일: ${searchParams.get('partner_birth_date')}` : '',
            searchParams.get('partner_birth_time') ? `시간: ${searchParams.get('partner_birth_time')}` : '',
            searchParams.get('partner_gender') ? `성별: ${searchParams.get('partner_gender') === 'female' ? '여성' : '남성'}` : ''
          ].filter(Boolean).join(' | ') || null,
          product_title: searchParams.get('product_title') || resolvedProductName,
          payment_name: searchParams.get('payment_name') || resolvedProductName
        };

        const { error } = await supabase
          .from('orders')
          .insert([insertData]);

        if (error) {
          console.error("Supabase insert error details:", error);
          throw error;
        }

        if (isCart) {
          clearCart();
        }
        
        setOrder({
          ...insertData,
          merchant_uid: merchantUid
        })
      } catch (err) {
        console.error("Failed to save order in Supabase:", err)
        if (isCart) {
          clearCart();
        }
        setOrder({
          product_name: product_name,
          amount: amount,
          merchant_uid: merchantUid,
          customer_name: name
        })
      } finally {
        setLoading(false)
      }
    }

    saveOrder()
  }, [searchParams])

  const isManual = searchParams.get('payment_method') === 'bank_transfer_manual'

  if (loading) {
    if (isManual) {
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
            <div className="min-h-[60vh] flex items-center justify-center px-4">
              <p className="text-[#6E2334] animate-pulse tracking-wider text-[17px] font-medium text-center">
                주문 정보를 확인하고 입금 안내를 준비하는 중입니다...
              </p>
            </div>
            <Footer />
          </div>
        </main>
      )
    }
    return (
      <main className="relative min-h-screen bg-[#0a0514]">
        <GlobalBackground src="/image/main4.png">
          <Navigation />
          <div className="min-h-[60vh] flex items-center justify-center">
            <p className="text-[var(--accent-gold)] animate-pulse tracking-widest text-lg font-serif">
              주문 정보를 확인하고 결제 내역을 저장하는 중입니다...
            </p>
          </div>
          <Footer />
        </GlobalBackground>
      </main>
    )
  }

  const isCart = searchParams.get('is_cart') === 'true'

  // 상품 이미지 및 분기 처리 결정
  const isPhysical = searchParams.get('product_type') === 'physical' || 
                     searchParams.get('productId') === 'pink-lady' || 
                     searchParams.get('productId') === 'premium-bookmark' ||
                     (isCart && order?.shipping_memo?.includes('[실물 상품 배송 정보]'));

  const productImageSrc = searchParams.get('productId') === 'pink-lady' 
    ? '/image/pinklady/p7.webp' 
    : (searchParams.get('productId') === 'premium-bookmark' ? '/image/pre/p7.webp' : '/image/product-love-report.png');

  const amount = parseInt(searchParams.get('amount') || '0')
  const name = searchParams.get('name') || ''

  if (isManual) {
    return (
      <main className="relative min-h-screen bg-[#F7F3EB] text-[#2B211E] overflow-x-clip">
        {/* 페이지 배경 전용 은은한 한지 섬유결 (카드 뒤에는 비치지 않음) */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 opacity-[0.14]"
          style={{ backgroundImage: hanjiFiberSvg }}
        />

        <div className="relative z-10">
          <Navigation />
          <div className="h-[68px] md:h-[72px] w-full bg-[#24131E] border-b border-[#C7A97A]/35" />

          <div className="w-full max-w-[840px] mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20">
            {/* 상단 헤더 */}
            <header className="text-center mb-8 sm:mb-10">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-[#FCFBF8] border-2 border-[#C7A97A] shadow-[0_4px_16px_rgba(43,33,30,0.06)] flex items-center justify-center mx-auto mb-6">
                <Landmark className="w-8 h-8 sm:w-9 sm:h-9 text-[#6E2334]" />
              </div>

              <p className="text-[12px] font-bold tracking-[0.25em] uppercase text-[#C7A97A] mb-2">
                BANK TRANSFER GUIDE
              </p>

              <h1 className="text-[30px] sm:text-[36px] font-elegant font-bold text-[#2B211E] leading-tight mb-3">
                무통장입금 <span className="text-[#6E2334]">안내</span>
              </h1>

              <p className="text-[18px] sm:text-[20px] font-bold text-[#2B211E] mb-2">
                주문이 접수되었습니다.
              </p>
              <p className="text-[15px] sm:text-[16px] text-[#6F6259] leading-relaxed break-keep max-w-xl mx-auto">
                아래 계좌로 입금해 주시면 입금 확인 후 상품 준비 또는 리포트 제작이 진행됩니다.
              </p>
            </header>

            <div className="space-y-6 sm:space-y-8">
              {/* 입금 계좌 카드 */}
              <section className="bg-[#FCFBF8] border-2 border-[#C7A97A]/85 rounded-2xl p-6 sm:p-8 lg:p-10 shadow-[0_4px_20px_rgba(43,33,30,0.05)]">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-6 border-b border-[#DED5C5]">
                  <h2 className="text-[20px] sm:text-[22px] font-bold text-[#2B211E]">
                    입금 계좌 정보
                  </h2>
                  {order?.merchant_uid && (
                    <span className="text-[13px] font-mono text-[#6F6259] bg-[#F7F3EB] border border-[#DED5C5] px-3 py-1 rounded-lg">
                      주문번호 {order.merchant_uid}
                    </span>
                  )}
                </div>

                <div className="space-y-6">
                  {/* 은행명 & 예금주 */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                    <div className="p-4 sm:p-5 rounded-xl bg-[#F7F3EB]/70 border border-[#DED5C5]">
                      <p className="text-[13px] font-semibold text-[#6F6259] mb-1">은행명</p>
                      <p className="text-[20px] sm:text-[22px] font-bold text-[#2B211E]">
                        {bankInfo.bankName}
                      </p>
                    </div>
                    <div className="p-4 sm:p-5 rounded-xl bg-[#F7F3EB]/70 border border-[#DED5C5]">
                      <p className="text-[13px] font-semibold text-[#6F6259] mb-1">예금주</p>
                      <p className="text-[20px] sm:text-[22px] font-bold text-[#2B211E]">
                        {bankInfo.accountHolder}
                      </p>
                    </div>
                  </div>

                  {/* 계좌번호 + 복사 버튼 */}
                  <div>
                    <p className="text-[14px] font-semibold text-[#6F6259] mb-2">계좌번호</p>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FFFFFF] border-2 border-[#DED5C5] rounded-xl px-5 py-4">
                      <span className="text-[22px] sm:text-[26px] font-mono font-bold text-[#2B211E] tracking-wide break-all">
                        {bankInfo.accountNumber}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopy}
                        className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl text-[14px] font-bold transition-all shrink-0 cursor-pointer ${
                          copied
                            ? 'bg-[#2E6F40] text-[#FFFFFF] border border-[#2E6F40]'
                            : 'bg-[#6E2334] text-[#FAF8F3] border border-[#C7A97A] hover:bg-[#5A1B29] active:scale-[0.98]'
                        }`}
                      >
                        {copied ? (
                          <>
                            <CheckCircle className="w-4 h-4" />
                            <span>복사 완료</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4" />
                            <span>계좌번호 복사</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* 최종 입금 금액 */}
                  <div className="pt-5 border-t border-[#DED5C5] flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                    <div>
                      <p className="text-[15px] font-bold text-[#2B211E]">최종 입금 금액</p>
                      {(order?.product_name || searchParams.get('product_name')) && (
                        <p className="text-[14px] text-[#6F6259] mt-0.5">
                          주문 상품: {order?.product_name || searchParams.get('product_name')}
                        </p>
                      )}
                    </div>
                    <p className="text-[28px] sm:text-[34px] font-bold text-[#6E2334] tracking-tight">
                      {(order?.amount || amount).toLocaleString()}원
                    </p>
                  </div>
                </div>
              </section>

              {/* 하단 입금 유의사항 및 안내 카드 */}
              <section className="bg-[#FCFBF8] border border-[#DED5C5] rounded-2xl p-6 sm:p-8 shadow-[0_2px_12px_rgba(43,33,30,0.04)]">
                <h2 className="text-[19px] sm:text-[20px] font-bold text-[#6E2334] flex items-center gap-2.5 pb-4 mb-5 border-b border-[#DED5C5]">
                  <ShieldCheck className="w-5 h-5 text-[#6E2334] shrink-0" />
                  <span>입금 유의사항 및 안내</span>
                </h2>

                <ul className="space-y-3.5 text-[15px] sm:text-[16px] text-[#2B211E] leading-[1.65] break-keep">
                  <li className="flex items-start gap-3">
                    <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-[#C7A97A] shrink-0" />
                    <span>
                      입금자명은 주문자명(<strong className="font-bold text-[#6E2334]">{order?.customer_name || name || '주문자'}</strong>)과 동일하게 입금해 주세요.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-[#C7A97A] shrink-0" />
                    <span>
                      입금 확인은 <strong className="font-semibold text-[#2B211E]">영업일 기준 24시간 이내</strong>에 순차적으로 처리됩니다.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-[#C7A97A] shrink-0" />
                    <span>
                      입금 확인이 완료된 후 상품 준비 또는 1:1 맞춤 리포트 제작이 시작됩니다.
                    </span>
                  </li>
                  <li className="flex items-start gap-3 p-3.5 rounded-xl bg-[#F7F3EB] border border-[#C7A97A]/60 text-[14px] sm:text-[15px] text-[#6E2334] font-medium">
                    <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[#6E2334] shrink-0" />
                    <span>
                      입금 전에는 리포트 제작, 상품 출고 및 PDF 다운로드가 진행되지 않습니다.
                    </span>
                  </li>
                </ul>
              </section>

              {/* 하단 이동 버튼 */}
              <div className="flex flex-col sm:flex-row gap-3.5 justify-center pt-2">
                <Link
                  href="/"
                  className="inline-flex items-center justify-center gap-2 min-h-[54px] px-9 py-3.5 rounded-xl font-bold text-[16px] bg-[#6E2334] text-[#FAF8F3] border border-[#C7A97A] hover:bg-[#5A1B29] active:scale-[0.99] transition-all shadow-[0_6px_18px_rgba(110,35,52,0.2)]"
                >
                  <Home className="w-4 h-4" />
                  <span>홈으로 이동</span>
                </Link>
                <Link
                  href="/mypage"
                  className="inline-flex items-center justify-center gap-2 min-h-[54px] px-9 py-3.5 rounded-xl font-bold text-[16px] bg-[#FCFBF8] text-[#2B211E] border border-[#DED5C5] hover:border-[#6E2334] hover:text-[#6E2334] transition-all"
                >
                  <span>마이페이지 주문조회</span>
                </Link>
              </div>
            </div>
          </div>

          <Footer />
        </div>
      </main>
    )
  }

  return (
    <main className="relative min-h-screen bg-[#0a0514]">
      <GlobalBackground src="/image/main4.png">
        <Navigation />
        <div className="container-premium py-28 md:py-36">
      <div className="max-w-2xl mx-auto text-center">
        <Reveal>
          
          {/* 완벽 완료 배지 */}
          <div className="w-24 h-24 bg-gradient-to-tr from-[#2D0A1E] to-[#1A0514] rounded-full flex items-center justify-center mx-auto mb-10 border border-[#E6BE8A]/40 shadow-[0_0_40px_rgba(230,190,138,0.2)]">
            <Check className="w-10 h-10 text-[#E6BE8A]" />
          </div>

          <h1 className="text-4xl md:text-5xl font-elegant font-bold mb-6 text-white leading-tight tracking-wide">
            결제가 <span className="text-[#E6BE8A]">완료되었습니다</span>
          </h1>
          
          <p className="text-base md:text-lg text-[#EDE6DA] opacity-80 mb-12 max-w-lg mx-auto break-keep leading-relaxed font-light">
            백도화를 신뢰하고 이용해 주셔서 진심으로 감사드립니다.<br />
            소중한 주문 내역이 시스템에 안전하게 등록되었습니다.
          </p>

          {/* 결제 내역 영수증 디자인 */}
          <div className="gungjung-glass p-8 md:p-10 mb-12 text-left border border-white/5 relative overflow-hidden rounded-[24px] bg-gradient-to-br from-white/[0.02] to-[#2D0A1E]/10">
            {/* 자개 오로라 글로우 장식 */}
            <div className="absolute -bottom-16 -right-16 w-48 h-48 bg-[#E6BE8A]/5 blur-3xl rounded-full pointer-events-none" />
            
            <h3 className="text-xs tracking-[0.25em] text-[#E6BE8A] font-bold uppercase mb-6 pb-3 border-b border-white/10 flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-[#E6BE8A]" /> ORDER RECEIPT
            </h3>

            <div className="flex gap-6 items-center mb-6 pb-6 border-b border-white/5">
              <div className="relative w-16 h-20 rounded-lg overflow-hidden shrink-0 border border-white/10">
                <Image src={productImageSrc} alt="Product Thumbnail" fill className="object-cover" />
              </div>
              <div>
                <p className="text-xs text-white/40 mb-1">상품 정보</p>
                <h4 className="text-lg font-bold text-white leading-snug">{order?.product_name || '백도화 상품'}</h4>
                {searchParams.get('option') && (
                  <span className="inline-block mt-1 text-[10px] text-white/40 bg-white/5 px-2 py-0.5 rounded border border-white/10">
                    옵션: {searchParams.get('option')}
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-4 text-sm">
              <div className="flex justify-between items-center">
                <span className="text-white/40">주문 번호</span>
                <span className="text-white font-mono font-medium tracking-wide">{order?.merchant_uid || '-'}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-white/40">결제 금액</span>
                <span className="text-xl font-bold text-[#E6BE8A] font-serif">₩{order?.amount?.toLocaleString()}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-white/40">주문자 성함</span>
                <span className="text-[#EDE6DA]">{order?.customer_name || name || '-'}</span>
              </div>
            </div>
          </div>

          {/* 배송지/안내 사항 카드 */}
          <div className="gungjung-glass p-8 mb-12 text-left border border-white/5 rounded-[24px]">
            {isPhysical ? (
              <div className="space-y-4">
                <h4 className="text-[#E6BE8A] font-bold text-base flex items-center gap-2">
                  <Truck className="w-5 h-5" /> 실물 배송 상품 배송 안내
                </h4>
                <div className="text-xs md:text-sm text-[#EDE6DA]/70 leading-relaxed font-light space-y-2 break-keep">
                  <p>본 상품은 우체국택배 또는 CJ대한통운 등을 통해 안전하게 발송되는 실물 배송 제품입니다.</p>
                  <p className="text-white font-medium pl-1 border-l-2 border-[#E6BE8A] py-0.5">
                    평일 오후 2시 이전 주문 시 당일 출고되며, 배송은 결제 완료일 기준으로 영업일 2~5일 정도 소요됩니다.
                  </p>
                  <p className="opacity-80 pt-1">
                    운송장 번호는 출고 완료 시 등록하신 연락처/이메일로 안내해 드리며, 마이페이지에서도 실시간 배송 조회가 가능합니다.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <h4 className="text-[#E6BE8A] font-bold text-base flex items-center gap-2">
                  <Mail className="w-5 h-5" /> 디지털 콘텐츠 제공 안내
                </h4>
                <div className="text-xs md:text-sm text-[#EDE6DA]/70 leading-relaxed font-light space-y-2 break-keep">
                  {searchParams.get('product_type') === 'digital_report' ? (
                    <>
                      <p>본 상품은 사주 정보 분석에 기반한 맞춤형 디지털 PDF 리포트입니다.</p>
                      <p className="text-white font-medium pl-1 border-l-2 border-[#E6BE8A] py-0.5">
                        입력하신 사주 정보를 토대로 마스터가 정밀 분석하여, 영업일 기준 2~5일 이내에 이메일로 완성본을 전송해 드립니다.
                      </p>
                      <p className="opacity-80 pt-1">
                        완료 시 알림톡이 전송되며, 이메일 수신함이 가득 차 있지 않은지 미리 확인해주시기 바랍니다. (마이페이지에서도 즉시 다운로드 가능)
                      </p>
                    </>
                  ) : (
                    <>
                      <p>본 상품은 바로 다운로드 가능한 전자책 콘텐츠입니다.</p>
                      <p className="text-white font-medium pl-1 border-l-2 border-[#E6BE8A] py-0.5">
                        결제가 성공적으로 처리되어 지금 즉시 읽으실 수 있습니다.
                      </p>
                      <p className="opacity-80 pt-1">
                        가입하신 이메일 수신함으로 다운로드 링크가 발송되었으며, [마이페이지 ➔ 주문 내역] 메뉴에서도 언제든지 전자책을 다운로드 받아 보실 수 있습니다.
                      </p>
                    </>
                  )}
                </div>
              </div>
            )}

            <div className="mt-6 pt-5 border-t border-white/5 flex items-center gap-2 text-white/30">
              <ShieldCheck className="w-4 h-4 shrink-0 text-[#E6BE8A]/60" />
              <span className="text-[11px] leading-normal break-keep">
                결제 정보는 SSL 보안 환경 아래에서 안전하게 처리되었습니다.
              </span>
            </div>
          </div>

          {/* 하단 이동 버튼 */}
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link 
              href="/" 
              className="inline-flex items-center justify-center gap-2 px-10 py-4.5 rounded-xl font-bold tracking-widest text-sm hover:scale-[1.03] transition-all duration-300"
              style={{
                background: 'linear-gradient(135deg, #E6BE8A 0%, #BA8D7E 100%)',
                color: '#2D0A1E'
              }}
            >
              <Home className="w-4 h-4" /> 홈으로 이동
            </Link>
            <Link 
              href="/mypage" 
              className="inline-flex items-center justify-center gap-2 px-10 py-4.5 rounded-xl border border-white/10 text-white/60 hover:text-white hover:bg-white/5 transition-all duration-300 text-sm"
            >
              마이페이지 주문조회
            </Link>
          </div>
        </Reveal>
      </div>
        </div>
        <Footer />
      </GlobalBackground>
    </main>
  )
}

export default function OrderSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F7F3EB] flex items-center justify-center">
          <p className="text-[#6E2334] animate-pulse text-[17px] font-medium">로딩 중...</p>
        </div>
      }
    >
      <SuccessContent />
    </Suspense>
  )
}
