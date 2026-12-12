'use client'

import { useState, useEffect, useRef, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import { supabase } from '@/lib/supabase'
import Image from 'next/image'
import Script from 'next/script'
import {
  getSelectedCartItems,
  getDirectCheckoutItems,
  recordPendingCartCheckout,
} from '@/hooks/useCart'
import { hanjiFiberSvg } from '@/components/RecommendedForCards'
import PaymentMethodModal from '@/components/checkout/PaymentMethodModal'
import { ChevronDown, ShieldCheck, Lock, Minus, Plus, Info, Search, Ticket, X } from 'lucide-react'
import { calculateShippingFee, DEFAULT_SHIPPING_POLICY, type ShippingPolicy } from '@/lib/pricing'
import { formatCouponBenefit, type MyCouponViewItem } from '@/lib/coupon'

// TypeScript를 위한 전역 객체 선언
declare global {
  interface Window {
    IMP: any;
    daum?: {
      Postcode: new (options: {
        oncomplete: (data: { zonecode: string; roadAddress?: string; jibunAddress?: string; userSelectedType?: string }) => void;
      }) => { open: () => void };
    };
  }
}

function CheckoutContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const productId = searchParams.get('productId')
  const selectedOption = searchParams.get('option')
  const checkoutMode = searchParams.get('mode')
  const isDirectMode = checkoutMode === 'direct'
  const [product, setProduct] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false)
  const [availabilityError, setAvailabilityError] = useState<string | null>(null)
  const [priceChangedNotice, setPriceChangedNotice] = useState<string | null>(null)
  const [user, setUser] = useState<any>(null)
  const [profile, setProfile] = useState<any>(null)
  const [buyerType, setBuyerType] = useState<'member' | 'guest'>('guest')
  const [paymentMethod, setPaymentMethod] = useState<'card' | 'bank_transfer_manual'>('card')
  const [cartItems, setCartItems] = useState<any[]>([])
  const [isCart, setIsCart] = useState(false)
  const [shippingFee, setShippingFee] = useState(0)
  const [shippingPolicy, setShippingPolicy] = useState<ShippingPolicy>(DEFAULT_SHIPPING_POLICY)

  // 쿠폰 상태 (회원 보유 쿠폰 선택 + 코드 입력 / 비회원 공용 코드 입력)
  const [myAvailableCoupons, setMyAvailableCoupons] = useState<MyCouponViewItem[]>([])
  const [couponLoadError, setCouponLoadError] = useState<string | null>(null)
  const [couponLoadingList, setCouponLoadingList] = useState(false)
  const [selectedUserCouponId, setSelectedUserCouponId] = useState('')
  const [couponCodeInput, setCouponCodeInput] = useState('')
  const [couponApplying, setCouponApplying] = useState(false)
  const [couponError, setCouponError] = useState<string | null>(null)
  const [appliedCoupon, setAppliedCoupon] = useState<{
    couponId: string
    userCouponId: string | null
    couponName: string
    couponCode: string | null
    discountAmount: number
    originalSubtotal: number
    productSaleDiscount: number
    itemAllocations: Array<{ productId: string; productName: string; allocatedDiscount: number }>
  } | null>(null)

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    // 리포트 전용 (본인)
    birthDate: '',
    birthTime: '',
    gender: 'female',
    calendarType: 'solar' as 'solar' | 'lunar',
    isLeapMonth: false,
    // 리포트 전용 (상대방 - 궁합용)
    partnerName: '',
    partnerBirthDate: '',
    partnerBirthTime: '',
    partnerGender: 'male',
    partnerCalendarType: 'solar' as 'solar' | 'lunar',
    partnerIsLeapMonth: false,
    // 배송 전용
    receiverName: '',
    receiverPhone: '',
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
            // 회원인 경우 초기값 세팅 (이미 입력된 값이 있으면 절대 덮어쓰지 않음)
            setFormData(prev => ({
              ...prev,
              name: prev.name || profileData.name || '',
              email: prev.email || user.email || '',
              phone: prev.phone || profileData.phone || '',
              receiverName: prev.receiverName || profileData.default_receiver_name || profileData.name || '',
              receiverPhone: prev.receiverPhone || profileData.default_receiver_phone || profileData.phone || '',
              zipcode: prev.zipcode || profileData.zipcode || '',
              address: prev.address || profileData.address || '',
              detailAddress: prev.detailAddress || profileData.detail_address || '',
              deliveryNote: prev.deliveryNote || profileData.default_delivery_note || '',
            }))
          }
        }

        // 2. 서버 기반 상품 판매 가능 여부 및 가격 조회 (하드코딩 우회 차단)
        if (!productId) {
          const cart = isDirectMode ? getDirectCheckoutItems() : getSelectedCartItems()
          if (cart.length === 0) {
            alert(isDirectMode ? '직접 구매할 상품 정보를 찾을 수 없습니다. 상세페이지에서 다시 시도해 주세요.' : '결제할 선택 상품이 없습니다. 장바구니에서 상품을 선택해 주세요.')
            router.push(isDirectMode ? '/shop' : '/cart')
            return
          }
          setCartItems(cart)
          setIsCart(true)

          const availRes = await fetch('/api/products/availability', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              productIds: cart.map((i: any) => i.id || i.slug || ''),
              cartItems: cart.map((i: any) => ({
                productId: i.id || i.slug || '',
                quantity: Number(i.quantity || 1),
                optionId: i.optionId ?? null,
                optionName: i.option ?? null,
                isAddon: Boolean(i.isAddon),
                parentProductId: i.parentProductId ?? null,
                addonId: i.addonId ?? null,
              })),
            }),
            cache: 'no-store',
          })
          const availJson = await availRes.json().catch(() => null)
          if (!availRes.ok || !availJson?.ok) {
            setAvailabilityError(availJson?.reasonMessage || '장바구니 상품 판매 가능 여부를 확인할 수 없습니다.')
          } else if (!availJson.available) {
            setAvailabilityError(availJson.reasonMessage || '현재 구매할 수 없는 상품이 포함되어 있습니다.')
          }

          if (availJson?.shippingPolicy) {
            setShippingPolicy(availJson.shippingPolicy)
          }

          const verifiedItems = Array.isArray(availJson?.items) ? availJson.items : []
          let anyCartPriceChanged = false
          const normalizedCart = cart.map((item: any, idx: number) => {
            const verifiedPrice = Number(
              verifiedItems[idx]?.resolvedUnitPrice ?? verifiedItems[idx]?.product?.price ?? item.price ?? 0
            )
            if (Number.isInteger(verifiedPrice) && verifiedPrice !== Number(item.price ?? 0)) {
              anyCartPriceChanged = true
            }
            return {
              ...item,
              price: verifiedPrice,
              type: verifiedItems[idx]?.product?.type || item.type || 'digital_report',
              requires_partner_info: Boolean(verifiedItems[idx]?.product?.requires_partner_info),
            }
          })
          if (anyCartPriceChanged) {
            setPriceChangedNotice('장바구니에 담은 이후 상품·옵션·추가 구매 가격이 변경되어 최신 서버 가격으로 자동 반영되었습니다.')
          }
          setCartItems(normalizedCart)

          const serverCartTotal = normalizedCart.reduce(
            (sum: number, item: any) => sum + Number(item.price || 0) * Number(item.quantity || 1),
            0
          )
          const physicalCartSubtotal = normalizedCart
            .filter((item: any) => item.type === 'physical')
            .reduce((sum: number, item: any) => sum + Number(item.price || 0) * Number(item.quantity || 1), 0)

          const activePolicy: ShippingPolicy = availJson?.shippingPolicy || DEFAULT_SHIPPING_POLICY
          const hasPhysical = normalizedCart.some((i: any) => i.type === 'physical')
          const fee = hasPhysical ? calculateShippingFee(physicalCartSubtotal, activePolicy) : 0
          setShippingFee(fee)

          setProduct({
            name: normalizedCart.length === 1 ? (verifiedItems[0]?.product?.name || normalizedCart[0].name) : `${verifiedItems[0]?.product?.name || normalizedCart[0].name} 외 ${normalizedCart.length - 1}건`,
            display_title: normalizedCart.length === 1 ? normalizedCart[0].name : `${normalizedCart[0].name} 외 ${normalizedCart.length - 1}건`,
            type: hasPhysical ? 'physical' : (verifiedItems[0]?.product?.type || normalizedCart[0].type || 'digital_report'),
            price: serverCartTotal + fee,
            category: 'SECRET SHOP ORDER',
            image: normalizedCart[0].image || '/image/product-love-report.png'
          })
          setLoading(false)
          return
        }

        const availRes = await fetch(`/api/products/availability?productId=${encodeURIComponent(productId)}`, {
          cache: 'no-store',
        })
        const availJson = await availRes.json().catch(() => null)
        if (availJson?.shippingPolicy) {
          setShippingPolicy(availJson.shippingPolicy)
        }

        if (availJson?.product) {
          const srv = availJson.product
          const fallbackThumb = productMap[srv.slug || productId]?.image || '/image/product-love-report.png'
          setProduct({
            ...srv,
            slug: srv.slug || productId,
            display_title: srv.name,
            image: srv.main_image || fallbackThumb,
            selectedOption,
          })
          if (!availJson.available) {
            setAvailabilityError(availJson.reasonMessage || '현재 구매할 수 없는 상품입니다.')
          }
        } else {
          setAvailabilityError(availJson?.reasonMessage || '판매 중인 상품을 찾을 수 없습니다.')
          setProduct(null)
        }
      } catch (err) {
        console.error("Checkout: Failed to fetch data", err)
      } finally {
        setLoading(false)
      }
    }
    checkUserAndFetchProduct()
  }, [productId])

  const [saveAsDefaultShipping, setSaveAsDefaultShipping] = useState(false)

  const [checkoutOption, setCheckoutOption] = useState<string>(selectedOption || "")
  const [agreements, setAgreements] = useState({ terms: false, refund: false })
  const [showOptionError, setShowOptionError] = useState(false)
  const [quantity, setQuantity] = useState<number>(1)
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false)
  const isSubmittingRef = useRef(false)
  const idempotencyKeyRef = useRef<string | null>(null)

  const getOrCreateOrderIdempotencyKey = () => {
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `idem_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`
    }
    return idempotencyKeyRef.current
  }

  const getOrCreateGuestProof = () => {
    if (typeof window === 'undefined') return 'guest_proof_fallback_token'
    const existing = window.sessionStorage.getItem('bdh_guest_proof')
    if (existing && existing.length >= 16) return existing
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `${crypto.randomUUID()}_${Date.now()}`
        : `gp_${Date.now()}_${Math.random().toString(36).slice(2, 14)}`
    window.sessionStorage.setItem('bdh_guest_proof', generated)
    return generated
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target
    setFormData(prev => ({ ...prev, [name]: value }))
  }

  const loadMyAvailableCoupons = async () => {
    if (buyerType !== 'member' || !user) {
      setMyAvailableCoupons([])
      setSelectedUserCouponId('')
      setCouponLoadError(null)
      return
    }
    setCouponLoadingList(true)
    setCouponLoadError(null)
    try {
      const { data: s } = await supabase.auth.getSession()
      const token = s.session?.access_token
      if (!token) {
        setMyAvailableCoupons([])
        return
      }
      const res = await fetch('/api/mypage/coupons', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok || !Array.isArray(json.coupons)) {
        throw new Error(json?.message || '보유 쿠폰 목록을 불러오지 못했습니다.')
      }
      const safeCoupons = (json.coupons as MyCouponViewItem[]).filter(
        (c) => Boolean(c && c.userCouponId && c.status === 'available')
      )
      setMyAvailableCoupons(safeCoupons)
    } catch (err: any) {
      setMyAvailableCoupons([])
      setCouponLoadError(err?.message || '보유 쿠폰 목록을 불러오지 못했습니다.')
    } finally {
      setCouponLoadingList(false)
    }
  }

  // React Hook 규칙 준수: 모든 useEffect는 반드시 early return(if (loading)) 위쪽에 배치
  useEffect(() => {
    let active = true
    if (buyerType !== 'member' || !user) {
      setMyAvailableCoupons([])
      setSelectedUserCouponId('')
      setCouponLoadError(null)
      return
    }
    ;(async () => {
      if (!active) return
      await loadMyAvailableCoupons()
    })()
    return () => {
      active = false
    }
  }, [buyerType, user])

  // 수량·구매방식·장바구니 구성이 바뀌면 적용된 쿠폰 초기화하여 오계산 방지
  useEffect(() => {
    setAppliedCoupon(null)
    setCouponError(null)
  }, [quantity, buyerType, isCart, cartItems.length])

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

  // 단가 및 수량 기반 금액 계산 (실물 상품 소계만 무료배송 기준에 포함)
  const unitPrice = Number(product.price || 0)
  const totalCartPrice = isCart ? cartItems.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 1), 0) : 0
  const productSubtotal = isCart ? totalCartPrice : (unitPrice * quantity)

  const hasReportProduct =
    productType === 'digital_report' ||
    (isCart && cartItems.some((i: any) => i.type === 'digital_report'))
  const isPhysicalProduct =
    productType === 'physical' ||
    (isCart && cartItems.some((i: any) => i.type === 'physical'))
  const physicalSubtotal = isCart
    ? cartItems
        .filter((i: any) => i.type === 'physical')
        .reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 1), 0)
    : productType === 'physical'
    ? unitPrice * quantity
    : 0
  const currentShippingFee = isPhysicalProduct
    ? calculateShippingFee(physicalSubtotal, shippingPolicy)
    : 0
  const couponDiscountAmount = appliedCoupon?.discountAmount ?? 0
  const finalTotalAmount = Math.max(0, productSubtotal + currentShippingFee - couponDiscountAmount)

  const buildValidateItemsPayload = () => {
    if (isCart) {
      return cartItems.map((item: any) => ({
        productId: item.id || item.slug || '',
        bundleProductId: item.bundleProductId || undefined,
        quantity: Number(item.quantity || 1),
        optionName: item.option || undefined,
        optionId: item.optionId || undefined,
        isAddon: Boolean(item.isAddon),
        parentProductId: item.parentProductId || undefined,
      }))
    }
    return [
      {
        productId: productId || product?.id || '',
        quantity,
        optionName: checkoutOption || undefined,
      },
    ]
  }

  const handleApplyCoupon = async (opts?: { userCouponId?: string; couponCode?: string }) => {
    const targetUserCouponId = opts?.userCouponId !== undefined ? opts.userCouponId : selectedUserCouponId
    const targetCode = opts?.couponCode !== undefined ? opts.couponCode : couponCodeInput.trim()

    if (!targetUserCouponId && !targetCode) {
      setCouponError('쿠폰을 선택하거나 쿠폰 코드를 입력해 주세요.')
      return
    }

    setCouponApplying(true)
    setCouponError(null)
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      }

      const res = await fetch('/api/coupons/validate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          buyerType: token && buyerType === 'member' ? 'member' : 'guest',
          userCouponId: targetUserCouponId || undefined,
          couponCode: targetUserCouponId ? undefined : targetCode || undefined,
          items: buildValidateItemsPayload(),
        }),
        cache: 'no-store',
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok || !json?.applied) {
        setAppliedCoupon(null)
        setCouponError(json?.message || '쿠폰을 적용할 수 없습니다.')
        return
      }
      setAppliedCoupon({
        couponId: json.applied.couponId,
        userCouponId: json.applied.userCouponId ?? null,
        couponName: json.applied.couponName,
        couponCode: json.applied.couponCode ?? null,
        discountAmount: Number(json.applied.discountAmount || 0),
        originalSubtotal: Number(json.applied.originalSubtotal || productSubtotal),
        productSaleDiscount: Number(json.applied.productSaleDiscount || 0),
        itemAllocations: Array.isArray(json.applied.itemAllocations) ? json.applied.itemAllocations : [],
      })
      setCouponError(null)
    } catch {
      setCouponError('쿠폰 확인 중 네트워크 오류가 발생했습니다.')
    } finally {
      setCouponApplying(false)
    }
  }

  const handleClearCoupon = () => {
    setAppliedCoupon(null)
    setSelectedUserCouponId('')
    setCouponCodeInput('')
    setCouponError(null)
  }

// 긴급 보안 점검 기간 동안 신규 결제 실행을 일시 중단하는 안전 플래그
const PAYMENT_MAINTENANCE_MODE = false;

// 결제수단 선택 모달 열기 전 기존 필수 입력 및 동의 검증
  const handleOpenPaymentModal = () => {
    if (PAYMENT_MAINTENANCE_MODE) {
      alert("현재 결제 시스템 보안 점검 중으로 신규 결제가 일시 중단되었습니다. 잠시 후 다시 이용해 주세요.");
      return;
    }
    if (availabilityError) {
      alert(availabilityError);
      return;
    }
    if (loading || isPaymentSubmitting || isSubmittingRef.current) return;

    if (!formData.name || !formData.email || !formData.phone) {
      alert("주문자 정보를 모두 입력해주세요.");
      return;
    }

    const orderRequiresPartnerInfo =
      Boolean(product?.requires_partner_info) ||
      productId === 'premium-compatibility-report' ||
      (isCart &&
        cartItems.some(
          (i: any) =>
            Boolean(i.requires_partner_info) ||
            i.slug === 'premium-compatibility-report' ||
            i.id === 'premium-compatibility-report'
        ))

    if (productType === 'digital_report' || (isCart && cartItems.some((i: any) => i.type === 'digital_report'))) {
      if (!/^\d{4}-?\d{2}-?\d{2}$/.test(formData.birthDate.trim())) {
        alert("맞춤 리포트 분석을 위해 본인 생년월일 8자리를 정확히 입력해주세요.");
        return;
      }
      if (orderRequiresPartnerInfo) {
        if (!formData.partnerName.trim() || !/^\d{4}-?\d{2}-?\d{2}$/.test(formData.partnerBirthDate.trim())) {
          alert("궁합 리포트 분석을 위해 상대방 이름과 생년월일 8자리를 정확히 입력해주세요.");
          return;
        }
      }
    }

    if (isPhysicalProduct && (!formData.receiverName.trim() || !formData.zipcode.trim() || !formData.address.trim())) {
      alert("실물 상품 배송을 위해 수령인 이름, 우편번호, 주소를 모두 입력해주세요.");
      return;
    }
    if (
      isPhysicalProduct &&
      (/^(63\d{3}|402\d{2})$/.test(formData.zipcode.trim()) || /(제주|울릉|도서산간)/.test(formData.address.trim()))
    ) {
      alert("현재 제주·도서산간 지역 추가 배송비 정책이 확정되기 전까지 해당 지역 배송 주문은 제한됩니다. 고객센터로 문의해 주세요.");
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

  // 모달에서 결제수단 선택 시 상태 동기화 후 handlePayment 실행 (중복 요청 방지)
  const handleSelectPaymentMethod = (
    method: 'card' | 'bank_transfer_manual',
    depositorName?: string,
    selectedBankAccountId?: string
  ) => {
    if (PAYMENT_MAINTENANCE_MODE) {
      setIsPaymentModalOpen(false);
      alert("현재 결제 시스템 보안 점검 중으로 신규 결제가 일시 중단되었습니다.");
      return;
    }
    if (loading || isPaymentSubmitting || isSubmittingRef.current) return;
    if (method === 'bank_transfer_manual') {
      const cleanDepositor = (depositorName || '').trim();
      if (!cleanDepositor) {
        alert("무통장 입금자명을 입력해 주세요.");
        return;
      }
      setPaymentMethod(method);
      setIsPaymentModalOpen(false);
      handlePayment(method, cleanDepositor, selectedBankAccountId);
      return;
    }
    setPaymentMethod(method);
    setIsPaymentModalOpen(false);
    handlePayment(method);
  };

  const handlePayment = async (
    selectedMethod?: 'card' | 'bank_transfer_manual',
    depositorNameInput?: string,
    selectedBankAccountId?: string
  ) => {
    if (PAYMENT_MAINTENANCE_MODE) {
      alert("현재 결제 시스템 보안 점검 중으로 신규 결제가 일시 중단되었습니다.");
      return;
    }
    if (availabilityError) {
      alert(availabilityError);
      return;
    }
    if (isSubmittingRef.current) return;
    const activeMethod = selectedMethod ?? paymentMethod;

    // 필수 정보 유효성 검사
    if (!formData.name || !formData.email || !formData.phone) {
      alert("주문자 정보를 모두 입력해주세요.");
      return;
    }

    if (isPhysicalProduct && (!formData.receiverName.trim() || !formData.zipcode.trim() || !formData.address.trim())) {
      alert("실물 상품 배송을 위해 수령인 이름, 우편번호, 주소를 모두 입력해주세요.");
      return;
    }
    if (
      isPhysicalProduct &&
      (/^(63\d{3}|402\d{2})$/.test(formData.zipcode.trim()) || /(제주|울릉|도서산간)/.test(formData.address.trim()))
    ) {
      alert("현재 제주·도서산간 지역 추가 배송비 정책이 확정되기 전까지 해당 지역 배송 주문은 제한됩니다. 고객센터로 문의해 주세요.");
      return;
    }

    if (product.options && product.options.length > 0 && !checkoutOption) {
      setShowOptionError(true);
      alert("색상을 선택해주세요.");
      return;
    }

    const itemsPayload = isCart
      ? cartItems.map((item: any) => ({
          productId: item.id || item.slug,
          quantity: Number(item.quantity || 1),
          optionName: item.option || undefined,
          optionId: item.optionId || undefined,
          isAddon: Boolean(item.isAddon),
          parentProductId: item.parentProductId || undefined,
          addonId: item.addonId || undefined,
        }))
      : [
          {
            productId: product.id || productId,
            quantity,
            optionName: checkoutOption || undefined,
          },
        ];

    const reportCartItem = isCart ? cartItems.find((i: any) => i.type === 'digital_report') : null
    const reportProductSlug = reportCartItem?.slug || reportCartItem?.id || product.slug || productId

    const orderNeedsPartnerInfo =
      Boolean(product?.requires_partner_info) ||
      reportProductSlug === 'premium-compatibility-report' ||
      (isCart &&
        cartItems.some(
          (i: any) =>
            Boolean(i.requires_partner_info) ||
            i.slug === 'premium-compatibility-report' ||
            i.id === 'premium-compatibility-report'
        ))

    const partnerInfoPayload =
      hasReportProduct
        ? {
            calendar_type: formData.calendarType,
            is_leap_month: formData.calendarType === 'lunar' ? formData.isLeapMonth : false,
            ...(orderNeedsPartnerInfo
              ? {
                  name: formData.partnerName.trim(),
                  birthDate: formData.partnerBirthDate.trim(),
                  birth_date: formData.partnerBirthDate.trim(),
                  birth_time: formData.partnerBirthTime.trim() || null,
                  gender: formData.partnerGender,
                  partner_calendar_type: formData.partnerCalendarType,
                  partner_is_leap_month:
                    formData.partnerCalendarType === 'lunar' ? formData.partnerIsLeapMonth : false,
                }
              : {}),
          }
        : null;

    const { data: sessionData } = await supabase.auth.getSession();
    const memberAccessToken = sessionData.session?.access_token || null;
    const effectiveBuyerType: 'member' | 'guest' = memberAccessToken ? 'member' : 'guest';
    const guestProof = effectiveBuyerType === 'guest' ? getOrCreateGuestProof() : undefined;
    const idempotencyKey = getOrCreateOrderIdempotencyKey();

    const authHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(memberAccessToken ? { Authorization: `Bearer ${memberAccessToken}` } : {}),
    };

    const baseOrderBody = {
      buyerType: effectiveBuyerType,
      customerName: formData.name.trim(),
      customerEmail: formData.email.trim(),
      customerPhone: formData.phone.trim(),
      birthDate: hasReportProduct ? formData.birthDate.trim() : undefined,
      birthTime: hasReportProduct ? formData.birthTime.trim() || undefined : undefined,
      gender: hasReportProduct ? formData.gender : undefined,
      calendarType: hasReportProduct ? formData.calendarType : undefined,
      isLeapMonth:
        hasReportProduct
          ? formData.calendarType === 'lunar'
            ? formData.isLeapMonth
            : false
          : undefined,
      partnerInfo: partnerInfoPayload,
      shippingMemo: formData.orderNote.trim() || formData.deliveryNote.trim() || undefined,
      ...(isPhysicalProduct
        ? {
            shippingAddress: {
              receiverName: formData.receiverName.trim(),
              receiverPhone: formData.receiverPhone.trim() || formData.phone.trim(),
              zipcode: formData.zipcode.trim(),
              address: formData.address.trim(),
              detailAddress: formData.detailAddress.trim() || undefined,
              deliveryNote: formData.deliveryNote.trim() || undefined,
            },
          }
        : {}),
      idempotencyKey,
      guestProof,
      expectedTotalAmount: finalTotalAmount,
      ...(appliedCoupon
        ? {
            userCouponId: appliedCoupon.userCouponId || undefined,
            couponCode: appliedCoupon.userCouponId ? undefined : appliedCoupon.couponCode || couponCodeInput.trim() || undefined,
          }
        : {}),
      items: itemsPayload,
    };

    // 회원이 명시적으로 "기본 배송지로 저장"을 체크한 경우에만 저장 (비차단)
    if (buyerType === 'member' && user && isPhysicalProduct && saveAsDefaultShipping) {
      fetch('/api/mypage/profile', {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          section: 'shipping',
          shippingAddress: {
            receiverName: formData.receiverName.trim(),
            receiverPhone: formData.receiverPhone.trim() || formData.phone.trim(),
            zipcode: formData.zipcode.trim(),
            address: formData.address.trim(),
            detailAddress: formData.detailAddress.trim(),
            deliveryNote: formData.deliveryNote.trim(),
          },
        }),
      }).catch(() => null)
    }

    // 무통장입금 처리 분기 (POST /api/orders/bank-transfer)
    if (activeMethod === 'bank_transfer_manual') {
      const cleanDepositorName = (depositorNameInput ?? '').trim();
      if (!cleanDepositorName) {
        alert('무통장 입금자명을 입력해 주세요.');
        return;
      }
      isSubmittingRef.current = true;
      setIsPaymentSubmitting(true);
      try {
        const res = await fetch('/api/orders/bank-transfer', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            ...baseOrderBody,
            depositorName: cleanDepositorName,
            selectedBankAccountId: selectedBankAccountId || undefined,
          }),
          cache: 'no-store',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.ok || !json?.order?.merchantUid) {
          if (
            json?.code === 'BANK_ACCOUNT_INACTIVE' ||
            json?.code === 'BANK_ACCOUNT_NOT_FOUND' ||
            json?.code === 'BANK_ACCOUNT_SELECTION_REQUIRED'
          ) {
            alert(json?.message || '선택하신 입금 계좌가 변경되었거나 비활성화되었습니다. 입금 계좌를 다시 확인해 주세요.');
            setIsPaymentModalOpen(true);
            return;
          }
          if (res.status === 409 || json?.code === 'PRICE_CHANGED' || String(json?.message || '').includes('price or total mismatch')) {
            if (isCart && cartItems.length > 0) {
              const refreshRes = await fetch('/api/products/availability', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ productIds: cartItems.map((i: any) => i.id || i.slug || '') }),
                cache: 'no-store',
              });
              const refreshJson = await refreshRes.json().catch(() => null);
              if (refreshRes.ok && refreshJson?.ok && Array.isArray(refreshJson.items)) {
                const updatedCart = cartItems.map((item: any, idx: number) => ({
                  ...item,
                  price: Number(refreshJson.items[idx]?.product?.price ?? item.price ?? 0),
                  type: refreshJson.items[idx]?.product?.type || item.type || 'digital_report',
                }));
                setCartItems(updatedCart);
                const newSub = updatedCart.reduce((s: number, it: any) => s + Number(it.price || 0) * Number(it.quantity || 1), 0);
                const physSub = updatedCart.filter((it: any) => it.type === 'physical').reduce((s: number, it: any) => s + Number(it.price || 0) * Number(it.quantity || 1), 0);
                const activePol: ShippingPolicy = refreshJson.shippingPolicy || shippingPolicy;
                const fee = updatedCart.some((it: any) => it.type === 'physical') ? calculateShippingFee(physSub, activePol) : 0;
                setShippingPolicy(activePol);
                setShippingFee(fee);
                setProduct((prev: any) => ({ ...prev, price: newSub + fee }));
              }
            } else if (productId) {
              const refreshRes = await fetch(`/api/products/availability?productId=${encodeURIComponent(productId)}`, { cache: 'no-store' });
              const refreshJson = await refreshRes.json().catch(() => null);
              if (refreshJson?.product) {
                setProduct((prev: any) => ({ ...prev, ...refreshJson.product, display_title: refreshJson.product.name }));
              }
            }
          }
          throw new Error(json?.message || '무통장 입금 주문 접수에 실패했습니다.');
        }

        const serverUid = String(json.order.merchantUid);
        if (json.order.guestAccessToken && typeof window !== 'undefined') {
          window.sessionStorage.setItem(`bdh_guest_token_${serverUid}`, String(json.order.guestAccessToken));
        }

        if (isCart && !isDirectMode) {
          recordPendingCartCheckout(serverUid, cartItems);
        }
        router.push(`/order-success?merchant_uid=${encodeURIComponent(serverUid)}${isCart ? (isDirectMode ? '&direct_buy=1' : '&from_cart=1') : ''}`);
      } catch (err: any) {
        setIsPaymentSubmitting(false);
        alert(err?.message || '무통장 입금 주문 접수 중 오류가 발생했습니다.');
      } finally {
        isSubmittingRef.current = false;
        setIsPaymentSubmitting(false);
      }
      return;
    }

    if (!window.IMP) {
      alert("결제 모듈을 불러오는 중입니다. 잠시 후 다시 시도해주세요.");
      return;
    }

    isSubmittingRef.current = true;
    setIsPaymentSubmitting(true);

    try {
      const storeCode = process.env.NEXT_PUBLIC_PORTONE_STORE_CODE;
      const envPgId = process.env.NEXT_PUBLIC_PORTONE_PG_ID;

      if (!storeCode || storeCode === 'imp_your_store_id' || storeCode === 'imp00000000' || storeCode.includes('undefined')) {
        setIsPaymentSubmitting(false);
        alert("결제 설정 오류: 가맹점 식별코드(NEXT_PUBLIC_PORTONE_STORE_CODE)가 올바르지 않습니다.");
        isSubmittingRef.current = false;
        return;
      }

      const pgProvider = envPgId;
      if (!pgProvider || pgProvider === 'kakaopay.TC0ONETIME' || pgProvider === 'html5_inicis.INIpayTest' || pgProvider.includes('undefined')) {
        setIsPaymentSubmitting(false);
        alert("결제 설정 오류: PG사 식별코드(NEXT_PUBLIC_PORTONE_PG_ID)가 올바르게 설정되지 않았습니다.");
        isSubmittingRef.current = false;
        return;
      }

      // 1. 서버 주문 생성 및 금액·주문번호 확정 (POST /api/orders/prepare)
      const prepareRes = await fetch('/api/orders/prepare', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          ...baseOrderBody,
          paymentMethod: 'card',
        }),
        cache: 'no-store',
      });
      const prepareJson = await prepareRes.json().catch(() => null);
      if (!prepareRes.ok || !prepareJson?.ok || !prepareJson?.order?.merchantUid) {
        if (prepareRes.status === 409 || prepareJson?.code === 'PRICE_CHANGED' || String(prepareJson?.message || '').includes('price or total mismatch')) {
          if (isCart && cartItems.length > 0) {
            const refreshRes = await fetch('/api/products/availability', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ productIds: cartItems.map((i: any) => i.id || i.slug || '') }),
              cache: 'no-store',
            });
            const refreshJson = await refreshRes.json().catch(() => null);
            if (refreshRes.ok && refreshJson?.ok && Array.isArray(refreshJson.items)) {
              const updatedCart = cartItems.map((item: any, idx: number) => ({
                ...item,
                price: Number(refreshJson.items[idx]?.product?.price ?? item.price ?? 0),
                type: refreshJson.items[idx]?.product?.type || item.type || 'digital_report',
              }));
              setCartItems(updatedCart);
              const newSub = updatedCart.reduce((s: number, it: any) => s + Number(it.price || 0) * Number(it.quantity || 1), 0);
              const physSub = updatedCart.filter((it: any) => it.type === 'physical').reduce((s: number, it: any) => s + Number(it.price || 0) * Number(it.quantity || 1), 0);
              const activePol: ShippingPolicy = refreshJson.shippingPolicy || shippingPolicy;
              const fee = updatedCart.some((it: any) => it.type === 'physical') ? calculateShippingFee(physSub, activePol) : 0;
              setShippingPolicy(activePol);
              setShippingFee(fee);
              setProduct((prev: any) => ({ ...prev, price: newSub + fee }));
            }
          } else if (productId) {
            const refreshRes = await fetch(`/api/products/availability?productId=${encodeURIComponent(productId)}`, { cache: 'no-store' });
            const refreshJson = await refreshRes.json().catch(() => null);
            if (refreshJson?.product) {
              setProduct((prev: any) => ({ ...prev, ...refreshJson.product, display_title: refreshJson.product.name }));
            }
          }
        }
        throw new Error(prepareJson?.message || '주문 생성에 실패했습니다.');
      }

      const serverOrder = prepareJson.order;
      const serverMerchantUid = String(serverOrder.merchantUid);
      const serverTotalAmount = Number(serverOrder.totalAmount);
      const guestAccessToken = serverOrder.guestAccessToken ? String(serverOrder.guestAccessToken) : undefined;
      if (guestAccessToken && typeof window !== 'undefined') {
        window.sessionStorage.setItem(`bdh_guest_token_${serverMerchantUid}`, guestAccessToken);
      }

      // 2. 포트원 결제창 호출 (반드시 서버 확정 merchantUid·totalAmount 사용)
      window.IMP.init(storeCode);
      const paymentData: any = {
        pg: pgProvider,
        pay_method: 'card',
        merchant_uid: serverMerchantUid,
        name: product.name,
        amount: serverTotalAmount,
        buyer_email: formData.email.trim(),
        buyer_name: formData.name.trim(),
        buyer_tel: formData.phone.trim(),
        m_redirect_url: `${window.location.origin}/order-success?merchant_uid=${encodeURIComponent(serverMerchantUid)}${isCart ? (isDirectMode ? '&direct_buy=1' : '&from_cart=1') : ''}`,
      };

      if (isCart && !isDirectMode) {
        recordPendingCartCheckout(serverMerchantUid, cartItems);
      }

      window.IMP.request_pay(paymentData, async (rsp: any) => {
        try {
          if (!rsp?.success) {
            if (appliedCoupon) {
              await fetch('/api/orders/release-coupon', {
                method: 'POST',
                headers: authHeaders,
                body: JSON.stringify({
                  merchantUid: serverMerchantUid,
                  ...(guestAccessToken ? { guestAccessToken } : {}),
                  reason: rsp?.error_code || 'payment_cancelled',
                }),
              }).catch(() => null);
            }
            const msg = rsp?.error_msg || '결제가 취소되었거나 실패했습니다.';
            const code = rsp?.error_code || 'PAYMENT_CANCELLED';
            router.push(`/checkout/fail?error_msg=${encodeURIComponent(msg)}&error_code=${encodeURIComponent(code)}`);
            return;
          }

          // 3. 서버 최종 결제 검증 (POST /api/payments/complete) 완료 전에는 성공 처리 금지
          const completeRes = await fetch('/api/payments/complete', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              impUid: rsp.imp_uid,
              merchantUid: serverMerchantUid,
              ...(guestAccessToken ? { guestAccessToken } : {}),
            }),
            cache: 'no-store',
          });
          const completeJson = await completeRes.json().catch(() => null);

          if (!completeRes.ok || !completeJson?.ok) {
            alert(
              completeJson?.message ||
                '결제 승인 확인 중 오류가 발생했습니다. 잠시 후 마이페이지 또는 비회원 주문 조회에서 상태를 확인해 주세요.'
            );
            return;
          }

          router.push(`/order-success?merchant_uid=${encodeURIComponent(serverMerchantUid)}${isCart ? (isDirectMode ? '&direct_buy=1' : '&from_cart=1') : ''}`);
        } catch {
          alert('결제 검증 요청 중 네트워크 오류가 발생했습니다. 잠시 후 주문 조회 화면에서 확인해 주세요.');
        } finally {
          isSubmittingRef.current = false;
          setIsPaymentSubmitting(false);
        }
      });
    } catch (err: any) {
      setIsPaymentSubmitting(false);
      alert(err?.message || "결제 처리 중 오류가 발생했습니다.");
      isSubmittingRef.current = false;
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
    Boolean(availabilityError) ||
    loading ||
    isPaymentSubmitting ||
    !agreements.terms ||
    !agreements.refund ||
    Boolean(product.options && product.options.length > 0 && !checkoutOption)

  return (
    <div className="checkout-hanji-inputs w-full max-w-[1280px] mx-auto px-4 sm:px-5 lg:px-8 py-10 sm:py-14 lg:py-16">
      {/* 포트원 SDK & 다음 우편번호 스크립트 */}
      <Script src="https://cdn.iamport.kr/v1/iamport.js" strategy="afterInteractive" />
      {isPhysicalProduct && (
        <Script src="https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js" strategy="lazyOnload" />
      )}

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
                  calendarType: 'solar',
                  isLeapMonth: false,
                  partnerName: '상대방(테스트)',
                  partnerBirthDate: '19920202',
                  partnerBirthTime: '오전 11시',
                  partnerGender: 'male',
                  partnerCalendarType: 'solar',
                  partnerIsLeapMonth: false,
                  receiverName: '홍길동',
                  receiverPhone: '010-1234-5678',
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
                  calendarType: 'solar',
                  isLeapMonth: false,
                  partnerName: '상대방(테스트)',
                  partnerBirthDate: '19920202',
                  partnerBirthTime: '오전 11시',
                  partnerGender: 'male',
                  partnerCalendarType: 'solar',
                  partnerIsLeapMonth: false,
                  receiverName: '홍길동',
                  receiverPhone: '010-1234-5678',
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
            {hasReportProduct && (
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
                      placeholder="예: 19900101 (8자리)"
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
                  <span className={labelClass}>본인 생년월일 달력 기준 (필수)</span>
                  <div className="grid grid-cols-2 gap-3.5">
                    {([
                      { value: 'solar', label: '양력' },
                      { value: 'lunar', label: '음력' },
                    ] as const).map((cal) => (
                      <button
                        key={cal.value}
                        type="button"
                        onClick={() =>
                          setFormData({
                            ...formData,
                            calendarType: cal.value,
                            isLeapMonth: cal.value === 'lunar' ? formData.isLeapMonth : false,
                          })
                        }
                        className={`min-h-[48px] py-2.5 rounded-xl border text-[15px] font-bold transition-all ${
                          formData.calendarType === cal.value
                            ? 'bg-[#6E2334] border-[#6E2334] text-[#FAF8F3]'
                            : 'bg-[#FFFFFF] border-[#DED5C5] text-[#6F6259] hover:border-[#C7A97A] hover:text-[#2B211E]'
                        }`}
                      >
                        {cal.label}
                      </button>
                    ))}
                  </div>
                  {formData.calendarType === 'lunar' && (
                    <label className="mt-2 inline-flex items-center gap-2 text-[14px] text-[#5C4D45] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={formData.isLeapMonth}
                        onChange={(e) => setFormData({ ...formData, isLeapMonth: e.target.checked })}
                        className="w-4 h-4 accent-[#6E2334]"
                      />
                      <span>윤달 출생인 경우 체크해 주세요</span>
                    </label>
                  )}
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
                {(isCart && cartItems.filter((i: any) => i.type === 'digital_report').length > 1) && (
                  <div className="p-4 rounded-xl bg-[#FAF6EC] border border-[#C7A97A]/60 text-[#5C4426] text-[13px] leading-relaxed">
                    한 주문에 포함된 개별 리포트는 동일한 분의 출생정보를 기준으로 제작됩니다. 다른 분의 리포트를 구매하실 경우 별도로 주문해 주세요. 궁합 리포트는 상대방의 출생정보를 추가로 입력합니다.
                  </div>
                )}

                {(Boolean(product?.requires_partner_info) ||
                  productId === 'premium-compatibility-report' ||
                  (isCart &&
                    cartItems.some(
                      (i: any) =>
                        Boolean(i.requires_partner_info) ||
                        i.slug === 'premium-compatibility-report' ||
                        i.id === 'premium-compatibility-report'
                    ))) && (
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
                      <span className={labelClass}>상대방 생년월일 달력 기준 (필수)</span>
                      <div className="grid grid-cols-2 gap-3.5">
                        {([
                          { value: 'solar', label: '양력' },
                          { value: 'lunar', label: '음력' },
                        ] as const).map((cal) => (
                          <button
                            key={cal.value}
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                partnerCalendarType: cal.value,
                                partnerIsLeapMonth:
                                  cal.value === 'lunar' ? formData.partnerIsLeapMonth : false,
                              })
                            }
                            className={`min-h-[48px] py-2.5 rounded-xl border text-[15px] font-bold transition-all ${
                              formData.partnerCalendarType === cal.value
                                ? 'bg-[#6E2334] border-[#6E2334] text-[#FAF8F3]'
                                : 'bg-[#FFFFFF] border-[#DED5C5] text-[#6F6259] hover:border-[#C7A97A] hover:text-[#2B211E]'
                            }`}
                          >
                            {cal.label}
                          </button>
                        ))}
                      </div>
                      {formData.partnerCalendarType === 'lunar' && (
                        <label className="mt-2 inline-flex items-center gap-2 text-[14px] text-[#5C4D45] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={formData.partnerIsLeapMonth}
                            onChange={(e) =>
                              setFormData({ ...formData, partnerIsLeapMonth: e.target.checked })
                            }
                            className="w-4 h-4 accent-[#6E2334]"
                          />
                          <span>상대방이 윤달 출생인 경우 체크해 주세요</span>
                        </label>
                      )}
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
            )}
            {isPhysicalProduct && (
              <div className={hasReportProduct ? 'space-y-5 mt-8 pt-8 border-t border-[#DED5C5]' : 'space-y-5'}>
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#DED5C5]">
                    <div className="flex items-center gap-3">
                      <span className="text-[14px] font-bold tracking-widest text-[#C7A97A]">03</span>
                      <h2 className="text-[22px] lg:text-[24px] font-bold text-[#2B211E]">배송지 정보</h2>
                    </div>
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
                      <label htmlFor="checkout-receiverPhone" className={labelClass}>
                        수령인 연락처
                      </label>
                      <input
                        id="checkout-receiverPhone"
                        type="tel"
                        name="receiverPhone"
                        value={formData.receiverPhone}
                        onChange={handleInputChange}
                        placeholder="미입력 시 주문자 연락처 사용"
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label htmlFor="checkout-zipcode" className={labelClass}>
                      우편번호 <span className="text-[#6E2334]">*</span>
                    </label>
                    <div className="flex gap-2.5">
                      <input
                        id="checkout-zipcode"
                        type="text"
                        name="zipcode"
                        value={formData.zipcode}
                        onChange={handleInputChange}
                        placeholder="예: 06234"
                        className={inputClass}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof window !== 'undefined' && window.daum?.Postcode) {
                            new window.daum.Postcode({
                              oncomplete: (data) => {
                                const selectedAddr =
                                  data.userSelectedType === 'R'
                                    ? data.roadAddress || data.jibunAddress || ''
                                    : data.jibunAddress || data.roadAddress || ''
                                setFormData((prev) => ({
                                  ...prev,
                                  zipcode: data.zonecode || prev.zipcode,
                                  address: selectedAddr || prev.address,
                                }))
                              },
                            }).open()
                          } else {
                            alert('주소 검색 모듈이 로드되지 않았습니다. 우편번호와 주소를 직접 입력해 주세요.')
                          }
                        }}
                        className="shrink-0 min-h-[50px] px-4 rounded-xl bg-[#EFE9DC] border border-[#DED5C5] text-[14px] font-bold text-[#2B211E] hover:border-[#C7A97A] transition-colors inline-flex items-center gap-1.5"
                      >
                        <Search className="w-4 h-4 text-[#6E2334]" />
                        우편번호 찾기
                      </button>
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

                  {buyerType === 'member' && user && (
                    <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={saveAsDefaultShipping}
                        onChange={(e) => setSaveAsDefaultShipping(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#6E2334]"
                      />
                      <span className="text-[13px] text-[#4B3D36] font-medium">
                        이 배송지를 기본 배송지로 저장 (다음 실물 상품 주문 시 자동 입력)
                      </span>
                    </label>
                  )}

                  {shippingPolicy.shippingNotice && (
                    <div className="p-4 rounded-xl bg-[#F7F3EB] border border-[#C7A97A]/70 text-[13px] text-[#5C4D45] leading-relaxed">
                      {shippingPolicy.shippingNotice}
                    </div>
                  )}
                  <p className="text-[12px] text-[#6F6259] leading-relaxed">
                    ※ 현재 제주·도서산간 지역 추가 배송비 정책 확정 전으로, 해당 지역 배송 주문은 일시 제한됩니다.
                  </p>
                </div>
              )}
            {!hasReportProduct && !isPhysicalProduct && (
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
                <span className="text-[#6F6259]">상품 정상금액</span>
                <span className="text-[#2B211E] font-medium">
                  {(
                    appliedCoupon?.originalSubtotal ??
                    (product.is_sale_active && product.base_price && !isCart
                      ? product.base_price * quantity
                      : productSubtotal)
                  ).toLocaleString()}원
                </span>
              </div>

              {((appliedCoupon && appliedCoupon.productSaleDiscount > 0) ||
                (!appliedCoupon && product.is_sale_active && product.base_price && !isCart && product.base_price * quantity > productSubtotal)) && (
                <div className="flex items-center justify-between gap-4 text-[#6E2334]">
                  <span>기존 상품 할인</span>
                  <span className="font-semibold">
                    -{(
                      appliedCoupon
                        ? appliedCoupon.productSaleDiscount
                        : Math.max(0, product.base_price * quantity - productSubtotal)
                    ).toLocaleString()}원
                  </span>
                </div>
              )}

              {appliedCoupon && couponDiscountAmount > 0 && (
                <div className="flex items-center justify-between gap-4 text-[#6E2334]">
                  <span className="flex items-center gap-1.5">
                    <Ticket className="w-4 h-4 shrink-0" />
                    쿠폰 할인
                  </span>
                  <span className="font-bold">-{couponDiscountAmount.toLocaleString()}원</span>
                </div>
              )}

              {isPhysicalProduct && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[#6F6259]">배송비</span>
                    <span className="text-[#2B211E] font-medium">
                      {currentShippingFee === 0 ? '무료 배송' : `${currentShippingFee.toLocaleString()}원`}
                    </span>
                  </div>
                  {shippingPolicy.freeShippingEnabled && currentShippingFee > 0 && (
                    <p className="text-[12px] text-[#6F6259] text-right">
                      실물 상품 {shippingPolicy.freeShippingThreshold.toLocaleString()}원 이상 구매 시 무료배송
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* 쿠폰 적용 영역 */}
            <div className="mt-6 pt-6 border-t border-[#DED5C5] space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[14px] font-bold text-[#2B211E] flex items-center gap-1.5">
                  <Ticket className="w-4 h-4 text-[#6E2334]" />
                  쿠폰 할인
                </p>
                {appliedCoupon && (
                  <button
                    type="button"
                    onClick={handleClearCoupon}
                    className="text-[12px] text-[#6F6259] hover:text-[#6E2334] inline-flex items-center gap-1 underline underline-offset-2"
                  >
                    <X className="w-3.5 h-3.5" />
                    적용 해제
                  </button>
                )}
              </div>

              {buyerType === 'member' && user && couponLoadError && (
                <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#FFF5F5] border border-[#E5B4B4] text-[12px] text-[#8A2432]">
                  <span>{couponLoadError} (쿠폰 없이 결제를 계속하실 수 있습니다.)</span>
                  <button
                    type="button"
                    disabled={couponLoadingList}
                    onClick={loadMyAvailableCoupons}
                    className="px-2.5 py-1 rounded-lg bg-[#6E2334] text-[#FAF8F3] font-semibold shrink-0 disabled:opacity-50"
                  >
                    다시 시도
                  </button>
                </div>
              )}

              {buyerType === 'member' && user && myAvailableCoupons.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[12px] text-[#6F6259]">
                    발급받은 쿠폰을 선택하여 할인 혜택을 받으실 수 있습니다.
                  </p>
                  <select
                    value={selectedUserCouponId}
                    onChange={(e) => {
                      const val = e.target.value
                      setSelectedUserCouponId(val)
                      if (val) {
                        setCouponCodeInput('')
                        handleApplyCoupon({ userCouponId: val, couponCode: '' })
                      } else {
                        setAppliedCoupon(null)
                        setCouponError(null)
                      }
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#DED5C5] text-[14px] text-[#2B211E] focus:border-[#6E2334] outline-none"
                  >
                    <option value="">보유 쿠폰 선택 ({myAvailableCoupons.length}장 사용 가능)</option>
                    {myAvailableCoupons.map((c) => (
                      <option key={c.userCouponId} value={c.userCouponId}>
                        {c.name} ({formatCouponBenefit(c.discountType, c.discountValue, c.maxDiscountAmount)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <p className="text-[12px] text-[#6F6259]">
                  이벤트 등을 통해 받으신 쿠폰 코드가 있다면 입력해 주세요.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={couponCodeInput}
                    onChange={(e) => setCouponCodeInput(e.target.value.toUpperCase())}
                    placeholder={buyerType === 'member' && user ? '쿠폰 코드 직접 입력' : '공용 쿠폰 코드 입력'}
                    className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FFFFFF] border border-[#DED5C5] text-[14px] text-[#2B211E] placeholder:text-[#9A8D84] focus:border-[#6E2334] outline-none font-mono"
                  />
                  <button
                    type="button"
                    disabled={couponApplying}
                    onClick={() => {
                      setSelectedUserCouponId('')
                      handleApplyCoupon({ userCouponId: '', couponCode: couponCodeInput.trim() })
                    }}
                    className="px-4 min-h-[44px] rounded-xl bg-[#EFE9DC] hover:bg-[#E5DCCB] border border-[#C7A97A] text-[13px] font-bold text-[#3B151E] disabled:opacity-50 shrink-0 transition-colors"
                  >
                    {couponApplying ? '확인 중...' : '적용'}
                  </button>
                </div>
              </div>

              {couponError && (
                <p className="text-[12px] text-[#9E2A3B] bg-[#FCEAEA] border border-[#E7B7BE] rounded-lg px-3 py-2 leading-relaxed">
                  {couponError}
                </p>
              )}

              {appliedCoupon && (
                <div className="p-3 rounded-xl bg-[#F7F3EB] border border-[#C7A97A] text-[12px] text-[#3B151E] space-y-1">
                  <p className="font-bold">
                    적용됨: {appliedCoupon.couponName} (-{appliedCoupon.discountAmount.toLocaleString()}원)
                  </p>
                  {appliedCoupon.itemAllocations.length > 0 && (
                    <p className="text-[#6F6259]">
                      적용 상품: {appliedCoupon.itemAllocations.map((a) => `${a.productName}(-${a.allocatedDiscount.toLocaleString()}원)`).join(', ')}
                    </p>
                  )}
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
                <div className="text-right">
                  {product.is_sale_active && product.base_price && product.base_price > finalTotalAmount && (
                    <p className="text-[13px] text-[#9A8D84] line-through">
                      {(product.base_price * (isCart ? 1 : quantity)).toLocaleString()}원
                      {product.discount_percent ? ` (${product.discount_percent}% 할인)` : ''}
                    </p>
                  )}
                  <span className="text-[28px] sm:text-[32px] font-bold text-[#6E2334] tracking-tight">
                    {finalTotalAmount.toLocaleString()}원
                  </span>
                </div>
              </div>

              {priceChangedNotice && (
                <div className="mb-4 p-4 rounded-xl bg-[#FAF6EC] border border-[#C7A97A]/60 text-[#5C4426] text-[14px] leading-relaxed">
                  <p className="font-bold mb-1">최신 가격 자동 반영 안내</p>
                  <p className="text-[#2B211E]/80 text-[13px]">{priceChangedNotice}</p>
                </div>
              )}

              {availabilityError && (
                <div className="mb-4 p-4 rounded-xl bg-amber-950/10 border border-amber-700/30 text-[#6E2334] text-[14px] leading-relaxed">
                  <p className="font-bold mb-1">현재 구매 불가 상품 안내</p>
                  <p className="text-[#2B211E]/80 text-[13px]">{availabilityError}</p>
                </div>
              )}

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
                    : isPaymentSubmitting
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
        isProcessing={isPaymentSubmitting}
        defaultDepositorName={(() => {
          if (buyerType !== 'member') return '';
          const candidate = String(
            profile?.name ||
            user?.user_metadata?.name ||
            user?.user_metadata?.full_name ||
            ''
          ).trim();
          if (!candidate) return '';
          const normalized = candidate.toLowerCase();
          const email = String(user?.email || '').trim().toLowerCase();
          const emailLocalPart = email.split('@')[0]?.trim() || '';
          if (
            normalized.includes('@') ||
            (email && normalized === email) ||
            (emailLocalPart && normalized === emailLocalPart)
          ) {
            return '';
          }
          return candidate;
        })()}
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
