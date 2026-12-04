'use client'

import { useState, useEffect, useRef, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import { supabase } from '@/lib/supabase'
import Image from 'next/image'
import Script from 'next/script'
import { getCartItems } from '@/hooks/useCart'
import { hanjiFiberSvg } from '@/components/RecommendedForCards'
import PaymentMethodModal from '@/components/checkout/PaymentMethodModal'
import { ChevronDown, ShieldCheck, Lock, Minus, Plus, Info } from 'lucide-react'

// TypeScript를 위한 전역 객체 선언
declare global {
  interface Window {
    IMP: any;
  }
}

function CheckoutContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const productId = searchParams.get('productId')
  const selectedOption = searchParams.get('option')
  const [product, setProduct] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState<any>(null)
  const [profile, setProfile] = useState<any>(null)
  const [buyerType, setBuyerType] = useState<'member' | 'guest'>('guest')
  const [sameAsMember, setSameAsMember] = useState(false)
  const [sameAsOrderer, setSameAsOrderer] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState<'card' | 'bank_transfer_manual'>('card')
  const [cartItems, setCartItems] = useState<any[]>([])
  const [isCart, setIsCart] = useState(false)
  const [shippingFee, setShippingFee] = useState(0)

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    // 리포트 전용 (본인)
    birthDate: '',
    birthTime: '',
    gender: 'female',
    // 리포트 전용 (상대방 - 궁합용)
    partnerName: '',
    partnerBirthDate: '',
    partnerBirthTime: '',
    partnerGender: 'male',
    // 배송 전용
    receiverName: '',
    zipcode: '',
    address: '',
    detailAddress: '',
    deliveryNote: '',
    orderNote: '',
  })

  // DB에 없을 경우를 위한 Fallback 상품 정보
  const productMap: { [key: string]: any } = {
    "pink-lady": {
      name: "핑크레이디",
      display_title: "Pink Lady Secret Ritual",
      type: "physical",
      price: 89000,
      category: "women-balance-care",
      image: "/image/pinklady/p7.webp"
    },
    "miss-highlander": {
      name: "미스하이랜더 플러스",
      type: "physical",
      price: 69000,
      category: "ENERGY CARE",
      image: "/image/miss/m1.webp"
    },
    "wangbitna-cream": {
      name: "어디서나 왕빛나 크림",
      type: "physical",
      price: 59000,
      category: "ENERGY CARE",
      image: "/image/wangbitna/w7.webp"
    },
    "golden-forever-lady": {
      name: "Golden Forever Lady",
      type: "physical",
      price: 89000,
      category: "ENERGY CARE",
      image: "/image/golden/m7.webp"
    },
    "dubom": {
      name: "두봄 | DUBOM",
      type: "physical",
      price: 89000,
      category: "ENERGY CARE",
      image: "/image/dubom/m7.webp"
    },
    "baekdohwa-report": {
      name: "선천코드 연애 리포트",
      type: "digital_report",
      price: 39000,
      category: "PREMIUM REPORT",
      image: "/image/love-code-bg.png"
    },
    "premium-compatibility-report": {
      name: "선천코드 프리미엄 궁합 리포트",
      type: "digital_report",
      price: 59000,
      category: "PREMIUM REPORT",
      image: "/image/premium_compatibility_bg.png"
    },
    "abundance-report": {
      name: "선천코드 풍요 리포트",
      type: "digital_report",
      price: 39000,
      category: "PREMIUM REPORT",
      image: "/image/abundance/a3.webp"
    },
    "love-secret-ebook": {
      name: "연애비급",
      type: "digital_ebook",
      price: 19000,
      category: "SECRET METHOD",
      image: "/image/love-secret-thumb.png"
    },
    "abundance-secret-guide": {
      name: "풍요비책",
      type: "digital_ebook",
      price: 19000,
      category: "SECRET METHOD",
      image: "/image/abundance-secret-thumb.png"
    },
    "reunion-secret-method": {
      name: "재회비방",
      type: "digital_ebook",
      price: 19000,
      category: "SECRET METHOD",
      image: "/image/reunion-secret-thumb.png"
    },
    "seoncheon-code-bigi": {
      name: "선천코드 비기",
      display_title: "선천코드 비기 3종 올인원 세트",
      type: "digital_ebook",
      price: 29000,
      category: "SECRET METHOD",
      image: "/image/seoncheon-code-bigi/book-main-mockup.webp"
    },
    "premium-bookmark": {
      name: "프리미엄 플라워 북마크 세트",
      display_title: "프리미엄 플라워 북마크 세트",
      type: "physical",
      price: 1900,
      category: "PRIVATE OBJECT",
      image: "/image/pre/p7.webp",
      options: [
        {
          name: "색상",
          values: ["Pink Edition", "Purple Edition"]
        }
      ]
    }
  }

  useEffect(() => {
    async function checkUserAndFetchProduct() {
      try {
        setLoading(true)
        
        // 1. 유저 정보 확인
        const { data: { user } } = await supabase.auth.getUser()
        if (user) {
          setUser(user)
          setBuyerType('member')
          
          const { data: profileData } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', user.id)
            .single()
            
          if (profileData) {
            setProfile(profileData)
            // 회원인 경우 초기값 세팅
            setFormData(prev => ({
              ...prev,
              name: profileData.name || '',
              email: user.email || '',
              phone: profileData.phone || ''
            }))
          }
        }

        // 2. 상품 정보 확인
        if (!productId) {
          const cart = getCartItems()
          if (cart.length === 0) {
            alert("장바구니가 비어 있습니다.")
            router.push('/shop')
            return
          }
          setCartItems(cart)
          setIsCart(true)

          const hasPhysical = cart.some((i: any) => i.type === 'physical')
          const totalCartPrice = cart.reduce((sum: number, item: any) => sum + item.price * item.quantity, 0)
          const fee = (hasPhysical && totalCartPrice < 50000) ? 3000 : 0
          setShippingFee(fee)

          setProduct({
            name: cart.length === 1 ? cart[0].name : `${cart[0].name} 외 ${cart.length - 1}건`,
            display_title: cart.length === 1 ? cart[0].name : `${cart[0].name} 외 ${cart.length - 1}건`,
            type: hasPhysical ? 'physical' : 'digital_report',
            price: totalCartPrice + fee,
            category: 'SECRET SHOP ORDER',
            image: cart[0].image || '/image/product-love-report.png'
          })
          setLoading(false)
          return
        }

        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(productId)
        let query = supabase.from('products').select('*')
        if (isUuid) {
          query = query.or(`slug.eq."${productId}",id.eq."${productId}",product_id.eq."${productId}"`)
        } else {
          query = query.or(`slug.eq."${productId}",product_id.eq."${productId}"`)
        }
        const { data, error } = await query.maybeSingle()

        if (!error && data) {
          let resolvedProduct = { ...data };
          const isDubom = productId === 'dubom' || data.slug === 'dubom' || data.product_id === 'dubom';
          if (isDubom) {
            resolvedProduct = {
              ...resolvedProduct,
              name: '두봄',
              display_title: '두봄 | DUBOM',
              english_name: 'DUBOM',
              type: 'physical',
              category: data.category || 'ENERGY CARE',
              price: data.price || 89000,
              image: data.thumbnail_image || data.main_image || '/image/dubom/m7.webp',
              requires_shipping: true
            };
          } else if (productId === 'pink-lady' || data.slug === 'pink-lady' || data.product_id === 'pink-lady') {
            resolvedProduct = {
              ...resolvedProduct,
              name: '핑크레이디',
              display_title: 'Pink Lady Secret Ritual',
              type: 'physical',
              price: 89000,
              category: 'women-balance-care',
              image: '/image/pinklady/p7.webp'
            };
          } else {
            resolvedProduct = {
              ...resolvedProduct,
              image: resolvedProduct.thumbnail_image || resolvedProduct.main_image || productMap[productId]?.image || '/image/product-love-report.png'
            };
          }
          setProduct({ ...resolvedProduct, slug: productId, selectedOption: selectedOption })
        } else if (productId && productMap[productId]) {
          setProduct({ ...productMap[productId], slug: productId, selectedOption: selectedOption })
        }
      } catch (err) {
        console.error("Checkout: Failed to fetch data", err)
      } finally {
        setLoading(false)
      }
    }
    checkUserAndFetchProduct()
  }, [productId])

  // "회원정보와 동일" 체크 로직
  useEffect(() => {
    if (sameAsMember && profile) {
      setFormData(prev => ({
        ...prev,
        name: profile.name || '',
        email: user?.email || '',
        phone: profile.phone || ''
      }))
    }
  }, [sameAsMember, profile, user])

  // "주문자 정보와 배송지 동일" 체크 로직
  useEffect(() => {
    if (sameAsOrderer) {
      setFormData(prev => ({
        ...prev,
        receiverName: formData.name,
        zipcode: profile?.zipcode || '',
        address: profile?.address || '',
        detailAddress: profile?.detail_address || '',
      }))
    }
  }, [sameAsOrderer, formData.name, profile])

  const [checkoutOption, setCheckoutOption] = useState<string>(selectedOption || "")
  const [agreements, setAgreements] = useState({ terms: false, refund: false })
  const [showOptionError, setShowOptionError] = useState(false)
  const [quantity, setQuantity] = useState<number>(1)
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false)
  const isSubmittingRef = useRef(false)

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target
    setFormData(prev => ({ ...prev, [name]: value }))
  }

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <p className="text-[#6E2334] text-[17px] font-medium animate-pulse tracking-wider">결제 정보를 불러오는 중입니다...</p>
      </div>
    )
  }

  if (!product) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center space-y-5 px-4 text-center">
        <p className="text-[18px] text-[#2B211E] font-medium">상품 정보를 찾을 수 없습니다.</p>
        <button
          type="button"
          onClick={() => router.back()}
          className="px-6 py-3 rounded-xl bg-[#6E2334] text-[#FAF8F3] border border-[#C7A97A] text-[15px] font-semibold hover:bg-[#5A1B29] transition-colors"
        >
          이전 페이지로 돌아가기
        </button>
      </div>
    )
  }

  // 상품 타입 판별 (DB의 category나 type 필드 기준, 없으면 slug 등으로 추론)
  const productType = (productId === 'dubom' || product.slug === 'dubom') ? 'physical' : (
    product.type || 
    (product.category?.includes('REPORT') ? 'digital_report' : 
     product.category?.includes('METHOD') ? 'digital_ebook' : 'physical')
  )

  // 단가 및 수량 기반 금액 계산
  const unitPrice = Number(product.price || 0)
  const totalCartPrice = isCart ? cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0) : 0
  const productSubtotal = isCart ? totalCartPrice : (unitPrice * quantity)
  
  const isPhysicalProduct = productType === 'physical' || (isCart && cartItems.some((i: any) => i.type === 'physical'))
  const currentShippingFee = (isPhysicalProduct && productSubtotal < 50000) ? 3000 : 0
  const finalTotalAmount = productSubtotal + currentShippingFee

  // 포트원 결제를 위한 주문번호 생성
  const generateMerchantUid = () => {
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    const randomStr = Math.random().toString(36).slice(2, 8).toUpperCase();
    return `BDH-${dateStr}-${randomStr}`;
  };

// 긴급 보안 점검 기간 동안 신규 결제 실행을 일시 중단하는 안전 플래그
const PAYMENT_MAINTENANCE_MODE = true;

// 결제수단 선택 모달 열기 전 기존 필수 입력 및 동의 검증
  const handleOpenPaymentModal = () => {
    if (PAYMENT_MAINTENANCE_MODE) {
      alert("현재 결제 시스템 보안 점검 중으로 신규 결제가 일시 중단되었습니다. 잠시 후 다시 이용해 주세요.");
      return;
    }
    if (loading || isSubmittingRef.current) return;

    if (!formData.name || !formData.email || !formData.phone) {
      alert("주문자 정보를 모두 입력해주세요.");
      return;
    }

    if (productType === 'physical' && (!formData.receiverName || !formData.address)) {
      alert("배송지 정보를 모두 입력해주세요.");
      return;
    }

    if (product.options && product.options.length > 0 && !checkoutOption) {
      setShowOptionError(true);
      alert("색상을 선택해주세요.");
      return;
    }

    if (!agreements.terms || !agreements.refund) {
      alert("필수 약관 및 정책에 모두 동의해주세요.");
      return;
    }

    setIsPaymentModalOpen(true);
  };

  // 모달에서 결제수단 선택 시 상태 동기화 후 기존 handlePayment 실행 (중복 요청 방지)
  const handleSelectPaymentMethod = (method: 'card' | 'bank_transfer_manual') => {
    if (PAYMENT_MAINTENANCE_MODE) {
      setIsPaymentModalOpen(false);
      alert("현재 결제 시스템 보안 점검 중으로 신규 결제가 일시 중단되었습니다.");
      return;
    }
    if (loading || isSubmittingRef.current) return;
    setPaymentMethod(method);
    setIsPaymentModalOpen(false);
    handlePayment(method);
  };

  const handlePayment = async (selectedMethod?: 'card' | 'bank_transfer_manual') => {
    if (PAYMENT_MAINTENANCE_MODE) {
      alert("현재 결제 시스템 보안 점검 중으로 신규 결제가 일시 중단되었습니다.");
      return;
    }
    if (isSubmittingRef.current) return;
    const activeMethod = selectedMethod ?? paymentMethod;
    const isTestMode = process.env.NEXT_PUBLIC_PAYMENT_TEST_MODE === 'true';

    // 필수 정보 유효성 검사
    if (!formData.name || !formData.email || !formData.phone) {
      alert("주문자 정보를 모두 입력해주세요.");
      return;
    }

    if (productType === 'physical' && (!formData.receiverName || !formData.address)) {
      alert("배송지 정보를 모두 입력해주세요.");
      return;
    }

    if (product.options && product.options.length > 0 && !checkoutOption) {
      setShowOptionError(true);
      alert("색상을 선택해주세요.");
      return;
    }

    // 무통장입금 처리 분기
    if (activeMethod === 'bank_transfer_manual') {
      isSubmittingRef.current = true;
      setLoading(true);
      try {
        const merchantUid = generateMerchantUid();
        const paymentName = product.payment_name || product.display_title || product.name;
        
        const params = new URLSearchParams({
          productId: productId || '',
          product_name: product.name,
          product_type: productType,
          amount: finalTotalAmount.toString(),
          quantity: (isCart ? cartItems.length : quantity).toString(),
          unit_price: unitPrice.toString(),
          total_price: finalTotalAmount.toString(),
          shipping_fee: currentShippingFee.toString(),
          name: formData.name,
          email: formData.email,
          phone: formData.phone,
          option: checkoutOption || '',
          merchant_uid: merchantUid,
          payment_method: 'bank_transfer_manual',
          payment_status: 'pending_bank_transfer',
          order_status: '입금대기',
          receiverName: formData.receiverName,
          zipcode: formData.zipcode,
          address: formData.address,
          detailAddress: formData.detailAddress,
          deliveryNote: formData.deliveryNote,
          orderNote: formData.orderNote,
          product_title: product.display_title || product.name,
          payment_name: paymentName,
          buyer_type: buyerType,
          birth_date: formData.birthDate,
          birth_time: formData.birthTime,
          gender: formData.gender,
          partner_name: formData.partnerName,
          partner_birth_date: formData.partnerBirthDate,
          partner_birth_time: formData.partnerBirthTime,
          partner_gender: formData.partnerGender,
          shipping_memo: formData.deliveryNote,
        });

        if (isCart) {
          params.append('is_cart', 'true');
        }

        router.push(`/order-success?${params.toString()}`);
      } catch (err) {
        console.error("Manual payment routing error:", err);
        alert("주문 접수 중 오류가 발생했습니다.");
      } finally {
        isSubmittingRef.current = false;
        setLoading(false);
      }
      return;
    }

    if (!window.IMP) {
      alert("결제 모듈을 불러오는 중입니다. 잠시 후 다시 시도해주세요.");
      return;
    }

    isSubmittingRef.current = true;
    setLoading(true);

    try {
      // 1. 환경변수 로드 및 검증
      const storeCode = process.env.NEXT_PUBLIC_PORTONE_STORE_CODE;
      const envPgId = process.env.NEXT_PUBLIC_PORTONE_PG_ID;
      const isTestMode = process.env.NEXT_PUBLIC_PAYMENT_TEST_MODE === 'true';
      const paymentEnabled = process.env.NEXT_PUBLIC_PAYMENT_ENABLED === 'true';

      // 가맹점 식별코드(imp...) 체크
      if (!storeCode || storeCode === 'imp_your_store_id' || storeCode === 'imp00000000' || storeCode.includes('undefined')) {
        alert("결제 설정 오류: NEXT_PUBLIC_PORTONE_STORE_CODE(가맹점 식별코드)가 올바르지 않거나 테스트용 코드입니다. Vercel 환경변수를 확인해주세요.");
        isSubmittingRef.current = false;
        setLoading(false);
        return;
      }

      // PG사 식별코드 체크
      const pgProvider = envPgId;

      if (!pgProvider || pgProvider === 'kakaopay.TC0ONETIME' || pgProvider === 'html5_inicis.INIpayTest' || pgProvider.includes('undefined')) {
        alert("결제 설정 오류: NEXT_PUBLIC_PORTONE_PG_ID(PG사 식별코드)가 설정되지 않았거나 테스트용 코드입니다. 실제 운영 PG 코드를 Vercel 환경변수에 설정해주세요.");
        isSubmittingRef.current = false;
        setLoading(false);
        return;
      }

      // 2. 가맹점 식별코드 초기화
      window.IMP.init(storeCode);

      // 3. 주문번호 및 결제명 설정
      const merchantUid = generateMerchantUid();
      const paymentName = product.payment_name || product.display_title || product.name;

      // [백도화 결제 디버깅 로그]
      console.log("IMP STORE CODE:", process.env.NEXT_PUBLIC_PORTONE_STORE_CODE);
      console.log("PG ID:", process.env.NEXT_PUBLIC_PORTONE_PG_ID);
      console.log("--- [백도화 PortOne V1 점검] ---");
      console.log("가맹점 식별코드(storeCode):", storeCode);
      console.log("PG사 식별코드(pg):", pgProvider);
      console.log("테스트 모드(testMode):", isTestMode);
      console.log("활성화 상태(enabled):", paymentEnabled);
      console.log("최종 결제금액(amount):", finalTotalAmount);
      console.log("주문 번호(merchant_uid):", merchantUid);
      console.log("-------------------------------");

      // 4. 포트원 전달 데이터 구성 (V1 방식)
      const paymentData: any = {
        pg: pgProvider,
        pay_method: "card",
        merchant_uid: merchantUid,
        name: paymentName,
        amount: finalTotalAmount,
        buyer_email: formData.email,
        buyer_name: formData.name,
        buyer_tel: formData.phone,
        buyer_addr: formData.address,
        buyer_postcode: formData.zipcode,
        m_redirect_url: `${window.location.origin}/order-success${isCart ? '?is_cart=true' : ''}`,
        custom_data: {
          productId: productId,
          productType: productType,
          option: checkoutOption,
          quantity: isCart ? undefined : quantity,
          unitPrice: unitPrice,
          totalPrice: finalTotalAmount,
          shippingFee: currentShippingFee,
          orderNote: formData.orderNote,
          deliveryNote: formData.deliveryNote,
          productTitle: product.display_title || product.name,
          paymentName: paymentName,
          isTest: isTestMode,
          buyerType: buyerType,
          userId: user?.id,
          birthDate: formData.birthDate,
          birthTime: formData.birthTime,
          gender: formData.gender,
          partnerName: formData.partnerName,
          partnerBirthDate: formData.partnerBirthDate,
          partnerBirthTime: formData.partnerBirthTime,
          partnerGender: formData.partnerGender,
          isCart: isCart
        }
      };

      // 5. 결제창 호출
      window.IMP.request_pay(paymentData, async (rsp: any) => {
        if (rsp.success) {
          // 결제 성공 시
          const params = new URLSearchParams({
            productId: productId || '',
            product_name: product.name,
            product_type: productType,
            amount: finalTotalAmount.toString(),
            quantity: (isCart ? cartItems.length : quantity).toString(),
            unit_price: unitPrice.toString(),
            total_price: finalTotalAmount.toString(),
            shipping_fee: currentShippingFee.toString(),
            name: formData.name,
            email: formData.email,
            phone: formData.phone,
            option: checkoutOption || '',
            merchant_uid: merchantUid,
            payment_id: rsp.imp_uid,
            payment_status: isTestMode ? 'test_paid' : 'paid',
            receiverName: formData.receiverName,
            zipcode: formData.zipcode,
            address: formData.address,
            detailAddress: formData.detailAddress,
            deliveryNote: formData.deliveryNote,
            orderNote: formData.orderNote,
            product_title: product.display_title || product.name,
            payment_name: paymentName,
            buyer_type: buyerType,
            birth_date: formData.birthDate,
            birth_time: formData.birthTime,
            gender: formData.gender,
            partner_name: formData.partnerName,
            partner_birth_date: formData.partnerBirthDate,
            partner_birth_time: formData.partnerBirthTime,
            partner_gender: formData.partnerGender,
            shipping_memo: formData.deliveryNote,
          });
          
          if (isCart) {
            params.append('is_cart', 'true');
          }
          
          router.push(`/order-success?${params.toString()}`);
        } else {
          // 결제 실패 시
          router.push(`/checkout/fail?error_msg=${encodeURIComponent(rsp.error_msg)}&error_code=${rsp.error_code}`);
        }
        isSubmittingRef.current = false;
        setLoading(false);
      });

    } catch (err) {
      console.error("Payment Process Error:", err);
      alert("결제 처리 중 오류가 발생했습니다.");
      isSubmittingRef.current = false;
      setLoading(false);
    }
  };

  const productTypeLabel =
    productType === 'physical'
      ? '실물 배송 상품'
      : productType === 'digital_report'
      ? '1:1 맞춤 PDF 리포트'
      : '디지털 전자책'

  const inputClass =
    'w-full min-h-[50px] px-4 py-3 rounded-xl bg-[#FFFFFF] border border-[#DED5C5] text-[16px] text-[#2B211E] placeholder:text-[#9A8D84] focus:border-[#6E2334] focus:ring-2 focus:ring-[#6E2334]/15 outline-none transition-all'
  const textareaClass =
    'w-full px-4 py-3 rounded-xl bg-[#FFFFFF] border border-[#DED5C5] text-[16px] text-[#2B211E] placeholder:text-[#9A8D84] focus:border-[#6E2334] focus:ring-2 focus:ring-[#6E2334]/15 outline-none transition-all resize-none leading-relaxed'
  const labelClass = 'block text-[14px] sm:text-[15px] font-semibold text-[#2B211E]'
  const cardClass =
    'bg-[#FCFBF8] border border-[#DED5C5] rounded-2xl p-6 sm:p-8 lg:p-9 shadow-[0_2px_12px_rgba(43,33,30,0.04)]'

  const isSubmitDisabled =
    PAYMENT_MAINTENANCE_MODE ||
    loading ||
    !agreements.terms ||
    !agreements.refund ||
    Boolean(product.options && product.options.length > 0 && !checkoutOption)

  return (
    <div className="w-full max-w-[1280px] mx-auto px-4 sm:px-5 lg:px-8 py-10 sm:py-14 lg:py-16">
      {/* 포트원 SDK 스크립트 */}
      <Script src="https://cdn.iamport.kr/v1/iamport.js" strategy="afterInteractive" />

      {/* 상단 헤더 & 회원/비회원 선택 */}
      <header className="mb-8 lg:mb-10 text-center">
        <p className="text-[12px] font-bold tracking-[0.25em] uppercase text-[#C7A97A] mb-2">
          BAEKDOHWA CHECKOUT
        </p>
        <h1 className="text-[30px] sm:text-[36px] font-elegant font-bold text-[#2B211E] leading-tight">
          주문 / <span className="text-[#6E2334]">결제</span>
        </h1>
        <p className="text-[15px] sm:text-[16px] text-[#6F6259] mt-2.5 leading-relaxed">
          주문 정보를 정확히 입력하신 뒤, 아래 결제하기 버튼을 눌러 결제수단을 선택해 주세요.
        </p>

        {/* [구매 방식 선택] */}
        <div className="max-w-md mx-auto mt-7">
          <div className="flex p-1.5 bg-[#EFE9DC] rounded-xl border border-[#DED5C5]">
            <button
              type="button"
              onClick={() => setBuyerType('member')}
              className={`flex-1 min-h-[44px] py-2.5 text-[15px] font-bold rounded-lg transition-all ${
                buyerType === 'member'
                  ? 'bg-[#6E2334] text-[#FAF8F3] shadow-sm'
                  : 'text-[#6F6259] hover:text-[#2B211E]'
              }`}
            >
              회원 구매
            </button>
            <button
              type="button"
              onClick={() => setBuyerType('guest')}
              className={`flex-1 min-h-[44px] py-2.5 text-[15px] font-bold rounded-lg transition-all ${
                buyerType === 'guest'
                  ? 'bg-[#6E2334] text-[#FAF8F3] shadow-sm'
                  : 'text-[#6F6259] hover:text-[#2B211E]'
              }`}
            >
              비회원 구매
            </button>
          </div>

          {buyerType === 'member' && !user && (
            <div className="mt-4 p-4 sm:p-5 rounded-xl bg-[#FCFBF8] border border-[#C7A97A] text-center">
              <p className="text-[14px] text-[#2B211E] mb-3 leading-relaxed">
                로그인하시면 마이페이지에서 주문 내역과 리포트를 편리하게 확인하실 수 있습니다.
              </p>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => router.push('/login')}
                  className="flex-1 min-h-[44px] py-2.5 text-[14px] font-bold bg-[#6E2334] text-[#FAF8F3] rounded-lg hover:bg-[#5A1B29] transition-colors"
                >
                  로그인하기
                </button>
                <button
                  type="button"
                  onClick={() => router.push('/signup')}
                  className="flex-1 min-h-[44px] py-2.5 text-[14px] font-bold bg-[#FFFFFF] text-[#2B211E] border border-[#DED5C5] rounded-lg hover:border-[#C7A97A] transition-colors"
                >
                  회원가입
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 개발 환경 전용 테스트 버튼 */}
        {process.env.NODE_ENV === 'development' && (
          <div className="mt-6 p-4 bg-[#FFFFFF] border border-[#C7A97A]/60 rounded-xl flex flex-wrap gap-3 items-center justify-center">
            <span className="text-[12px] text-[#6E2334] font-bold uppercase tracking-widest">Dev Only Test:</span>
            <button
              type="button"
              onClick={() => {
                setFormData({
                  name: '홍길동(테스트)',
                  email: 'test@example.com',
                  phone: '010-1234-5678',
                  birthDate: '19900101',
                  birthTime: '오후 2시',
                  gender: 'female',
                  partnerName: '상대방(테스트)',
                  partnerBirthDate: '19920202',
                  partnerBirthTime: '오전 11시',
                  partnerGender: 'male',
                  receiverName: '홍길동',
                  zipcode: '12345',
                  address: '서울시 강남구 테헤란로 123',
                  detailAddress: '4층',
                  deliveryNote: '부재 시 문 앞에 두세요',
                  orderNote: '테스트 주문입니다.',
                })
                setAgreements({ terms: true, refund: true })
                if (product.options && product.options.length > 0) {
                  setCheckoutOption(product.options[0].values[0])
                }
              }}
              className="px-4 py-2 bg-[#F7F3EB] text-[#2B211E] border border-[#DED5C5] rounded-lg text-[13px] font-semibold hover:border-[#6E2334] transition-colors"
            >
              데이터 자동 채우기
            </button>
            <button
              type="button"
              onClick={() => {
                const testFormData = {
                  name: '홍길동(테스트)',
                  email: 'test@example.com',
                  phone: '010-1234-5678',
                  birthDate: '19900101',
                  birthTime: '오전 10시',
                  gender: 'female',
                  partnerName: '상대방(테스트)',
                  partnerBirthDate: '19920202',
                  partnerBirthTime: '오전 11시',
                  partnerGender: 'male',
                  receiverName: '홍길동',
                  zipcode: '12345',
                  address: '서울시 강남구 테헤란로 123',
                  detailAddress: '4층',
                  deliveryNote: '부재 시 문 앞에 두세요',
                  orderNote: '테스트 주문입니다.',
                }

                const params = new URLSearchParams({
                  productId: productId || '',
                  product_name: product.name,
                  product_type: productType,
                  amount: product.price.toString(),
                  name: testFormData.name,
                  email: testFormData.email,
                  phone: testFormData.phone,
                  option: checkoutOption || '기본',
                  receiverName: testFormData.receiverName,
                  zipcode: testFormData.zipcode,
                  address: testFormData.address,
                  detailAddress: testFormData.detailAddress,
                  deliveryNote: testFormData.deliveryNote,
                  orderNote: testFormData.orderNote,
                  payment_status: 'test_paid',
                  payment_id: `test_${Date.now()}`,
                  product_title: product.display_title || product.name,
                  payment_name: product.payment_name || product.display_title || product.name,
                  buyer_type: buyerType,
                  birth_date: testFormData.birthDate,
                  birth_time: testFormData.birthTime,
                  gender: testFormData.gender,
                  partner_name: testFormData.partnerName,
                  partner_birth_date: testFormData.partnerBirthDate,
                  partner_birth_time: testFormData.partnerBirthTime,
                  partner_gender: testFormData.partnerGender,
                })

                setLoading(true)
                router.push(`/order-success?${params.toString()}`)
              }}
              className="px-4 py-2 bg-[#6E2334] text-[#FAF8F3] rounded-lg text-[13px] font-semibold hover:bg-[#5A1B29] transition-colors"
            >
              테스트 주문 생성 (즉시 결제완료 처리)
            </button>
          </div>
        )}
      </header>

      {/* 본문 2단 레이아웃 (PC: 좌측 ~69% / 우측 ~31%, 간격 28~36px) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,69fr)_minmax(0,31fr)] gap-7 xl:gap-9 items-start">
        {/* Left: 주문 입력 영역 */}
        <div className="space-y-6 lg:space-y-8 min-w-0">
          {/* 01. 주문 상품 */}
          <section className={cardClass}>
            <div className="flex items-center gap-3 pb-4 mb-6 border-b border-[#DED5C5]">
              <span className="text-[14px] font-bold tracking-widest text-[#C7A97A]">01</span>
              <h2 className="text-[22px] lg:text-[24px] font-bold text-[#2B211E]">주문 상품</h2>
            </div>

            {isCart ? (
              <div className="space-y-4">
                <p className="text-[14px] font-semibold text-[#6F6259]">
                  장바구니 주문 상품 (총 {cartItems.length}건)
                </p>
                <div className="divide-y divide-[#DED5C5]/70">
                  {cartItems.map((item) => (
                    <div
                      key={`${item.slug}-${item.option || 'none'}`}
                      className="flex items-center gap-4 sm:gap-5 py-4 first:pt-1 last:pb-0"
                    >
                      <div className="relative w-16 h-20 sm:w-20 sm:h-24 rounded-xl overflow-hidden shrink-0 border border-[#DED5C5] bg-[#F7F3EB]">
                        <Image
                          src={item.image || '/image/product-love-report.png'}
                          alt={item.name}
                          fill
                          className="object-cover"
                        />
                      </div>
                      <div className="flex-1 min-w-0 space-y-1">
                        <h3 className="text-[16px] sm:text-[18px] font-bold text-[#2B211E] break-keep">
                          {item.name}
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 text-[14px] text-[#6F6259]">
                          <span>수량 {item.quantity}개</span>
                          {item.option && (
                            <>
                              <span className="text-[#DED5C5]">|</span>
                              <span>옵션: {item.option}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <p className="text-[17px] sm:text-[18px] font-bold text-[#6E2334] shrink-0">
                        {(item.price * item.quantity).toLocaleString()}원
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                  <div className="flex items-center gap-4 sm:gap-6 min-w-0">
                    <div className="relative w-20 h-24 sm:w-24 sm:h-28 rounded-xl overflow-hidden shrink-0 border border-[#DED5C5] bg-[#F7F3EB]">
                      <Image
                        src={product.image || '/image/product-love-report.png'}
                        alt={product.name}
                        fill
                        className="object-cover"
                      />
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-block px-2.5 py-0.5 rounded-md text-[12px] font-bold bg-[#F7F3EB] border border-[#C7A97A]/70 text-[#6E2334]">
                          {productTypeLabel}
                        </span>
                        <span className="text-[12px] font-semibold tracking-wider uppercase text-[#6F6259]">
                          {product.category || 'BAEKDOHWA'}
                        </span>
                      </div>
                      <h3 className="text-[19px] sm:text-[21px] font-bold text-[#2B211E] break-keep leading-snug">
                        {product.name?.trim()}
                      </h3>
                      <div className="flex flex-wrap items-center gap-3 pt-0.5">
                        <p className="text-[19px] font-bold text-[#6E2334]">
                          {unitPrice.toLocaleString()}원
                        </p>
                        {(checkoutOption || (product.options && product.options.length > 0)) && (
                          <span className="text-[14px] text-[#6F6259]">
                            {checkoutOption ? (
                              <span className="px-2.5 py-0.5 rounded-md bg-[#F7F3EB] border border-[#DED5C5] text-[#2B211E] font-medium">
                                옵션: {checkoutOption}
                              </span>
                            ) : (
                              <span className="text-[#B42318] font-semibold">옵션 선택 필요</span>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 단일 실물상품 수량 조절 버튼 */}
                  {productType === 'physical' && (
                    <div className="flex items-center justify-between sm:justify-start gap-3 bg-[#F7F3EB] border border-[#DED5C5] px-4 py-2.5 rounded-xl shrink-0">
                      <span className="text-[14px] font-semibold text-[#6F6259] mr-1">수량</span>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setQuantity(prev => Math.max(1, prev - 1))}
                          disabled={quantity <= 1}
                          aria-label="수량 감소"
                          className="w-9 h-9 rounded-lg bg-[#FFFFFF] border border-[#DED5C5] hover:border-[#6E2334] text-[#2B211E] flex items-center justify-center transition-colors disabled:opacity-40"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="text-[16px] font-bold text-[#2B211E] w-7 text-center">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQuantity(prev => prev + 1)}
                          aria-label="수량 증가"
                          className="w-9 h-9 rounded-lg bg-[#FFFFFF] border border-[#DED5C5] hover:border-[#6E2334] text-[#2B211E] flex items-center justify-center transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* 옵션 선택 (해당 상품인 경우) */}
                {product.options && product.options.length > 0 && (
                  <div
                    className={`pt-5 border-t border-[#DED5C5] space-y-2.5 ${
                      showOptionError ? 'rounded-xl p-4 bg-[#FFF5F5] border border-[#B42318]/40' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <label className={labelClass}>옵션 선택 (필수)</label>
                      {showOptionError && (
                        <span className="text-[14px] font-semibold text-[#B42318]">
                          색상을 선택해주세요.
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <select
                        value={checkoutOption}
                        onChange={(e) => {
                          setCheckoutOption(e.target.value)
                          setShowOptionError(false)
                        }}
                        className={`${inputClass} appearance-none pr-11 cursor-pointer`}
                      >
                        <option value="">색상을 선택해주세요</option>
                        {product.options[0].values.map((val: string) => (
                          <option key={val} value={val}>
                            {val}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-5 h-5 text-[#6F6259] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 02. 주문자 정보 */}
          <section className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-6 border-b border-[#DED5C5]">
              <div className="flex items-center gap-3">
                <span className="text-[14px] font-bold tracking-widest text-[#C7A97A]">02</span>
                <h2 className="text-[22px] lg:text-[24px] font-bold text-[#2B211E]">주문자 정보</h2>
              </div>
              {buyerType === 'member' && user && (
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={sameAsMember}
                    onChange={(e) => setSameAsMember(e.target.checked)}
                    className="w-4 h-4 accent-[#6E2334] rounded cursor-pointer"
                  />
                  <span className="text-[14px] font-medium text-[#6F6259]">회원정보와 동일</span>
                </label>
              )}
            </div>

            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <label htmlFor="checkout-name" className={labelClass}>
                    이름 <span className="text-[#6E2334]">*</span>
                  </label>
                  <input
                    id="checkout-name"
                    type="text"
                    name="name"
                    value={formData.name}
                    onChange={handleInputChange}
                    placeholder="성함을 입력해 주세요"
                    className={inputClass}
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor="checkout-phone" className={labelClass}>
                    연락처 <span className="text-[#6E2334]">*</span>
                  </label>
                  <input
                    id="checkout-phone"
                    type="tel"
                    name="phone"
                    value={formData.phone}
                    onChange={handleInputChange}
                    placeholder="010-0000-0000"
                    className={inputClass}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <label htmlFor="checkout-email" className={labelClass}>
                  이메일 <span className="text-[#6E2334]">*</span>
                </label>
                <input
                  id="checkout-email"
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  placeholder="example@email.com"
                  className={inputClass}
                />
                <p className="text-[14px] text-[#6F6259]">
                  주문 내역 및 디지털 콘텐츠 안내가 입력하신 이메일로 발송됩니다.
                </p>
              </div>
            </div>
          </section>

          {/* 03. 상품별 추가 정보 */}
          <section className={cardClass}>
            {productType === 'digital_report' ? (
              <div className="space-y-6">
                <div className="pb-4 border-b border-[#DED5C5]">
                  <div className="flex items-center gap-3">
                    <span className="text-[14px] font-bold tracking-widest text-[#C7A97A]">03</span>
                    <h2 className="text-[22px] lg:text-[24px] font-bold text-[#2B211E]">
                      맞춤 리포트 신청 정보
                    </h2>
                  </div>
                  <p className="text-[14px] text-[#6F6259] mt-1.5 leading-relaxed">
                    정확한 1:1 선천코드 분석을 위해 본인 정보를 입력해 주세요. (디지털 상품으로 배송지는 입력하지 않습니다.)
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div className="space-y-2">
                    <label htmlFor="checkout-birthDate" className={labelClass}>본인 생년월일</label>
                    <input
                      id="checkout-birthDate"
                      type="text"
                      name="birthDate"
                      value={formData.birthDate}
                      onChange={handleInputChange}
                      placeholder="예: 19900101 (양력 8자리)"
                      className={inputClass}
                    />
                  </div>
                  <div className="space-y-2">
                    <label htmlFor="checkout-birthTime" className={labelClass}>본인 태어난 시간</label>
                    <input
                      id="checkout-birthTime"
                      type="text"
                      name="birthTime"
                      value={formData.birthTime}
                      onChange={handleInputChange}
                      placeholder="예: 오후 2시 30분 (모르면 미입력)"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <span className={labelClass}>본인 성별</span>
                  <div className="grid grid-cols-2 gap-3.5">
                    {['female', 'male'].map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setFormData({ ...formData, gender: g })}
                        className={`min-h-[50px] py-3 rounded-xl border text-[16px] font-bold transition-all ${
                          formData.gender === g
                            ? 'bg-[#6E2334] border-[#6E2334] text-[#FAF8F3]'
                            : 'bg-[#FFFFFF] border-[#DED5C5] text-[#6F6259] hover:border-[#C7A97A] hover:text-[#2B211E]'
                        }`}
                      >
                        {g === 'female' ? '여성' : '남성'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 궁합 리포트일 경우 상대방 정보 추가 */}
                {productId === 'premium-compatibility-report' && (
                  <div className="mt-8 pt-7 border-t border-[#DED5C5] space-y-5">
                    <h3 className="text-[19px] font-bold text-[#6E2334]">상대방 정보 (궁합 분석용)</h3>
                    <div className="space-y-2">
                      <label htmlFor="checkout-partnerName" className={labelClass}>상대방 이름</label>
                      <input
                        id="checkout-partnerName"
                        type="text"
                        name="partnerName"
                        value={formData.partnerName}
                        onChange={handleInputChange}
                        placeholder="상대방의 성함을 입력해 주세요"
                        className={inputClass}
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      <div className="space-y-2">
                        <label htmlFor="checkout-partnerBirthDate" className={labelClass}>상대방 생년월일</label>
                        <input
                          id="checkout-partnerBirthDate"
                          type="text"
                          name="partnerBirthDate"
                          value={formData.partnerBirthDate}
                          onChange={handleInputChange}
                          placeholder="예: 19900101 (8자리)"
                          className={inputClass}
                        />
                      </div>
                      <div className="space-y-2">
                        <label htmlFor="checkout-partnerBirthTime" className={labelClass}>상대방 태어난 시간</label>
                        <input
                          id="checkout-partnerBirthTime"
                          type="text"
                          name="partnerBirthTime"
                          value={formData.partnerBirthTime}
                          onChange={handleInputChange}
                          placeholder="예: 오후 2시 (모르면 미입력)"
                          className={inputClass}
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <span className={labelClass}>상대방 성별</span>
                      <div className="grid grid-cols-2 gap-3.5">
                        {['female', 'male'].map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => setFormData({ ...formData, partnerGender: g })}
                            className={`min-h-[50px] py-3 rounded-xl border text-[16px] font-bold transition-all ${
                              formData.partnerGender === g
                                ? 'bg-[#6E2334] border-[#6E2334] text-[#FAF8F3]'
                                : 'bg-[#FFFFFF] border-[#DED5C5] text-[#6F6259] hover:border-[#C7A97A] hover:text-[#2B211E]'
                            }`}
                          >
                            {g === 'female' ? '여성' : '남성'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : productType === 'physical' ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#DED5C5]">
                  <div className="flex items-center gap-3">
                    <span className="text-[14px] font-bold tracking-widest text-[#C7A97A]">03</span>
                    <h2 className="text-[22px] lg:text-[24px] font-bold text-[#2B211E]">배송지 정보</h2>
                  </div>
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={sameAsOrderer}
                      onChange={(e) => setSameAsOrderer(e.target.checked)}
                      className="w-4 h-4 accent-[#6E2334] rounded cursor-pointer"
                    />
                    <span className="text-[14px] font-medium text-[#6F6259]">주문자 정보와 동일</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div className="space-y-2">
                    <label htmlFor="checkout-receiverName" className={labelClass}>
                      수령인 이름 <span className="text-[#6E2334]">*</span>
                    </label>
                    <input
                      id="checkout-receiverName"
                      type="text"
                      name="receiverName"
                      value={formData.receiverName}
                      onChange={handleInputChange}
                      placeholder="받으실 분 성함"
                      className={inputClass}
                    />
                  </div>
                  <div className="space-y-2">
                    <label htmlFor="checkout-zipcode" className={labelClass}>우편번호</label>
                    <input
                      id="checkout-zipcode"
                      type="text"
                      name="zipcode"
                      value={formData.zipcode}
                      onChange={handleInputChange}
                      placeholder="예: 06234"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label htmlFor="checkout-address" className={labelClass}>
                    주소 <span className="text-[#6E2334]">*</span>
                  </label>
                  <input
                    id="checkout-address"
                    type="text"
                    name="address"
                    value={formData.address}
                    onChange={handleInputChange}
                    placeholder="도로명 또는 지번 주소를 입력해 주세요"
                    className={inputClass}
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="checkout-detailAddress" className={labelClass}>상세주소</label>
                  <input
                    id="checkout-detailAddress"
                    type="text"
                    name="detailAddress"
                    value={formData.detailAddress}
                    onChange={handleInputChange}
                    placeholder="동·호수 등 상세 주소를 입력해 주세요"
                    className={inputClass}
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="checkout-deliveryNote" className={labelClass}>배송 요청사항</label>
                  <textarea
                    id="checkout-deliveryNote"
                    name="deliveryNote"
                    value={formData.deliveryNote}
                    onChange={handleInputChange}
                    rows={2}
                    placeholder="예: 부재 시 문 앞에 놓아주세요"
                    className={textareaClass}
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-3 pb-4 border-b border-[#DED5C5]">
                  <span className="text-[14px] font-bold tracking-widest text-[#C7A97A]">03</span>
                  <h2 className="text-[22px] lg:text-[24px] font-bold text-[#2B211E]">디지털 상품 안내</h2>
                </div>
                <div className="p-5 rounded-xl bg-[#F7F3EB] border border-[#C7A97A]/70 space-y-2.5">
                  <div className="flex items-start gap-2.5 text-[15px] text-[#2B211E] leading-relaxed">
                    <Info className="w-5 h-5 text-[#6E2334] shrink-0 mt-0.5" />
                    <div className="space-y-1.5">
                      <p>
                        전자책은 별도의 배송지나 사주 정보 입력 없이 결제 완료 후 이메일 및 마이페이지에서 이용하실 수 있습니다.
                      </p>
                      <p className="text-[14px] text-[#6F6259]">
                        본 상품은 디지털 콘텐츠 특성상 열람 또는 다운로드 이후에는 단순 변심에 의한 환불이 제한될 수 있습니다.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 기타 요청사항 (공통) */}
            <div className="space-y-2 mt-6 pt-6 border-t border-[#DED5C5]">
              <label htmlFor="checkout-orderNote" className={labelClass}>기타 요청사항 (선택)</label>
              <textarea
                id="checkout-orderNote"
                name="orderNote"
                value={formData.orderNote}
                onChange={handleInputChange}
                placeholder="전달하실 요청사항이 있다면 자유롭게 입력해 주세요."
                rows={3}
                className={textareaClass}
              />
            </div>
          </section>
        </div>

        {/* Right: 결제 요약 & 대표 결제 버튼 */}
        <aside className="lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto min-w-0">
          <div className={`${cardClass} border-[#C7A97A]/80`}>
            <h2 className="text-[22px] font-bold text-[#2B211E] pb-4 mb-6 border-b border-[#DED5C5]">
              결제 요약
            </h2>

            {/* 금액 상세 */}
            <div className="space-y-3.5 text-[15px] sm:text-[16px]">
              <div className="flex items-start justify-between gap-4">
                <span className="text-[#6F6259] shrink-0">주문 상품</span>
                <span className="text-[#2B211E] font-semibold text-right break-keep">
                  {isCart ? product.name : product.name?.trim()}
                </span>
              </div>

              {!isCart && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[#6F6259]">수량</span>
                  <span className="text-[#2B211E] font-medium">{quantity}개</span>
                </div>
              )}

              {!isCart && checkoutOption && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[#6F6259]">선택 옵션</span>
                  <span className="text-[#2B211E] font-medium">{checkoutOption}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-4">
                <span className="text-[#6F6259]">상품 금액</span>
                <span className="text-[#2B211E] font-medium">{productSubtotal.toLocaleString()}원</span>
              </div>

              {isPhysicalProduct && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[#6F6259]">배송비</span>
                  <span className="text-[#2B211E] font-medium">
                    {currentShippingFee === 0 ? '무료 배송' : `${currentShippingFee.toLocaleString()}원`}
                  </span>
                </div>
              )}
            </div>

            {/* 약관 동의 */}
            <div className="mt-6 pt-6 border-t border-[#DED5C5] space-y-3.5">
              <p className="text-[14px] font-bold text-[#2B211E]">약관 및 정책 동의</p>
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreements.terms}
                  onChange={(e) => setAgreements(prev => ({ ...prev, terms: e.target.checked }))}
                  className="mt-1 w-4 h-4 accent-[#6E2334] rounded shrink-0 cursor-pointer"
                />
                <span className="text-[14px] text-[#2B211E] leading-relaxed">
                  <a
                    href="/terms"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-4 font-semibold text-[#6E2334] hover:text-[#5A1B29]"
                  >
                    이용약관
                  </a>{' '}
                  및{' '}
                  <a
                    href="/privacy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-4 font-semibold text-[#6E2334] hover:text-[#5A1B29]"
                  >
                    개인정보처리방침
                  </a>{' '}
                  동의 <span className="text-[#6E2334] font-semibold">(필수)</span>
                </span>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreements.refund}
                  onChange={(e) => setAgreements(prev => ({ ...prev, refund: e.target.checked }))}
                  className="mt-1 w-4 h-4 accent-[#6E2334] rounded shrink-0 cursor-pointer"
                />
                <span className="text-[14px] text-[#2B211E] leading-relaxed">
                  <a
                    href="/refund"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-4 font-semibold text-[#6E2334] hover:text-[#5A1B29]"
                  >
                    {productType === 'physical' ? '배송 및 교환/환불 정책' : '디지털 콘텐츠 환불 정책'}
                  </a>{' '}
                  동의 <span className="text-[#6E2334] font-semibold">(필수)</span>
                </span>
              </label>
            </div>

            {/* 최종 결제금액 */}
            <div className="mt-6 pt-6 border-t border-[#DED5C5]">
              <div className="flex items-baseline justify-between gap-3 mb-5">
                <span className="text-[16px] font-bold text-[#2B211E]">최종 결제금액</span>
                <span className="text-[28px] sm:text-[32px] font-bold text-[#6E2334] tracking-tight">
                  {finalTotalAmount.toLocaleString()}원
                </span>
              </div>

              {/* 긴급 보안 점검 안내 배너 */}
              {PAYMENT_MAINTENANCE_MODE && (
                <div className="mb-4 p-4 rounded-xl bg-[#6E2334]/10 border border-[#6E2334]/30 text-[#6E2334] text-[14px] leading-relaxed">
                  <p className="font-bold mb-1">결제 시스템 보안 점검 안내</p>
                  <p className="text-[#2B211E]/80 text-[13px]">
                    보다 안전한 결제 환경을 위해 시스템 점검을 진행하고 있습니다. 점검 중에는 카드·간편결제 및 무통장입금 신규 접수가 일시 중단됩니다.
                  </p>
                </div>
              )}

              {/* 대표 결제 버튼 (클릭 시 결제수단 선택 모달 오픈) */}
              <button
                type="button"
                disabled={isSubmitDisabled}
                onClick={handleOpenPaymentModal}
                className={`w-full min-h-[56px] px-6 py-4 rounded-xl text-[17px] font-bold tracking-wide transition-all flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E2334] focus-visible:ring-offset-2 focus-visible:ring-offset-[#FCFBF8] ${
                  isSubmitDisabled
                    ? 'bg-[#D8CFC2] text-[#7D7066] border border-[#CFC5B5] cursor-not-allowed'
                    : 'bg-[#6E2334] text-[#FAF8F3] border border-[#C7A97A] hover:bg-[#5A1B29] active:scale-[0.99] shadow-[0_6px_18px_rgba(110,35,52,0.22)] cursor-pointer'
                }`}
              >
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  {PAYMENT_MAINTENANCE_MODE
                    ? '결제 시스템 점검 중'
                    : loading
                    ? '결제 처리 중...'
                    : `${finalTotalAmount.toLocaleString()}원 결제하기`}
                </span>
              </button>

              <p className="mt-4 flex items-center justify-center gap-1.5 text-[13px] text-[#6F6259] text-center leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-[#6E2334] shrink-0" />
                <span>결제하기 버튼을 누르면 결제수단 선택 창이 열립니다.</span>
              </p>
            </div>
          </div>
        </aside>
      </div>

      {/* 결제수단 선택 모달 */}
      <PaymentMethodModal
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        onSelectMethod={handleSelectPaymentMethod}
        amount={finalTotalAmount}
        isProcessing={loading}
      />
    </div>
  )
}

export default function CheckoutPage() {
  return (
    <main className="relative min-h-screen bg-[#F7F3EB] text-[#2B211E] overflow-x-clip">
      {/* 페이지 배경 전용 은은한 한지 섬유결 (입력창/카드 뒤에는 비치지 않음) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.14]"
        style={{ backgroundImage: hanjiFiberSvg }}
      />

      {/* 상단 고정 네비게이션 가독성 확보용 배경 스트립 */}
      <div className="relative z-10">
        <Navigation />
        <div className="h-[68px] md:h-[72px] w-full bg-[#24131E] border-b border-[#C7A97A]/35" />

        <Suspense
          fallback={
            <div className="min-h-[60vh] flex items-center justify-center">
              <p className="text-[#6E2334] text-[17px] font-medium animate-pulse">
                결제 페이지를 불러오는 중입니다...
              </p>
            </div>
          }
        >
          <CheckoutContent />
        </Suspense>

        <Footer />
      </div>
    </main>
  )
}
