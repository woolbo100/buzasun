'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import GlobalBackground from '@/components/GlobalBackground'
import Reveal from '@/components/Reveal'
import { useCart, CartItem } from '@/hooks/useCart'
import { supabase } from '@/lib/supabase'
import { calculateShippingFee, DEFAULT_SHIPPING_POLICY, type ShippingPolicy } from '@/lib/pricing'
import { Plus, Minus, Trash2, ShoppingBag, ArrowRight, AlertCircle } from 'lucide-react'

export default function CartPage() {
  const router = useRouter()
  const { cartItems, removeFromCart, updateCartQuantity, totalPrice } = useCart()
  const [mounted, setMounted] = useState(false)
  const [inactiveSlugs, setInactiveSlugs] = useState<string[]>([])
  const [availabilityWarning, setAvailabilityWarning] = useState<string | null>(null)
  const [priceChangedNotice, setPriceChangedNotice] = useState<string | null>(null)
  const [serverVerifiedSubtotal, setServerVerifiedSubtotal] = useState<number | null>(null)
  const [serverPhysicalSubtotal, setServerPhysicalSubtotal] = useState<number | null>(null)
  const [shippingPolicy, setShippingPolicy] = useState<ShippingPolicy>(DEFAULT_SHIPPING_POLICY)

  // SSR 환경에서 클라이언트가 마운트될 때까지 대기하여 hydration 오류를 방지합니다
  useEffect(() => {
    setMounted(true)
  }, [])

  // 장바구니 상품의 판매 가능 여부 및 최신 서버 가격 재검증
  useEffect(() => {
    if (!mounted || cartItems.length === 0) {
      setInactiveSlugs([])
      setAvailabilityWarning(null)
      setPriceChangedNotice(null)
      setServerVerifiedSubtotal(null)
      return
    }
    let cancelled = false
    async function checkCartAvailabilityAndPrices() {
      try {
        const res = await fetch('/api/products/availability', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productIds: cartItems.map((item) => item.id || item.slug || '') }),
          cache: 'no-store',
        })
        const json = await res.json().catch(() => null)
        if (cancelled || !res.ok || !json?.ok) return

        const checkedItems = Array.isArray(json.items) ? json.items : []
        const blocked: string[] = []
        let calcSubtotal = 0
        let calcPhysicalSubtotal = 0
        let anyPriceChanged = false

        cartItems.forEach((item, idx) => {
          const check = checkedItems[idx]
          if (!check || !check.available) {
            blocked.push(item.slug || item.id)
          }
          const srvPrice = Number(check?.product?.price ?? item.price)
          const srvType = check?.product?.type || item.type
          if (check?.product && Number.isInteger(srvPrice) && srvPrice !== item.price) {
            anyPriceChanged = true
          }
          const lineTotal = srvPrice * item.quantity
          calcSubtotal += lineTotal
          if (srvType === 'physical') {
            calcPhysicalSubtotal += lineTotal
          }
        })

        if (json.shippingPolicy) {
          setShippingPolicy(json.shippingPolicy)
        }
        setInactiveSlugs(blocked)
        setAvailabilityWarning(json.available ? null : (json.reasonMessage || '현재 구매할 수 없는 상품이 포함되어 있습니다.'))
        setPriceChangedNotice(
          anyPriceChanged
            ? '장바구니에 담은 이후 상품 가격이 변경되어 최신 서버 판매가로 자동 반영되었습니다.'
            : null
        )
        setServerVerifiedSubtotal(calcSubtotal)
        setServerPhysicalSubtotal(calcPhysicalSubtotal)
      } catch (err) {
        console.error('Failed to verify cart availability:', err)
      }
    }
    checkCartAvailabilityAndPrices()
    return () => {
      cancelled = true
    }
  }, [mounted, cartItems])

  const hasInactiveItems = inactiveSlugs.length > 0

  if (!mounted) {
    return (
      <main className="relative min-h-screen bg-[#0a0514]">
        <GlobalBackground src="/image/shop-hero.png" brightCenter={false}>
          <Navigation />
          <div className="min-h-[60vh] flex items-center justify-center">
            <p className="text-[var(--accent-gold)] animate-pulse tracking-widest">장바구니 불러오는 중...</p>
          </div>
          <Footer />
        </GlobalBackground>
      </main>
    )
  }

  // 실물 상품이 포함되어 있는지 여부 체크
  const hasPhysicalProduct = cartItems.some(item => item.type === 'physical')

  // 배송비 계산: 실물 상품 소계(할인 반영 후)만을 기준으로 서버 배송 정책에 따라 계산
  const effectiveSubtotal = serverVerifiedSubtotal ?? totalPrice
  const localPhysicalSubtotal = cartItems
    .filter(item => item.type === 'physical')
    .reduce((sum, item) => sum + item.price * item.quantity, 0)
  const effectivePhysicalSubtotal = serverPhysicalSubtotal ?? localPhysicalSubtotal
  const shippingFee = hasPhysicalProduct ? calculateShippingFee(effectivePhysicalSubtotal, shippingPolicy) : 0
  const finalPrice = effectiveSubtotal + shippingFee

  return (
    <main className="relative min-h-screen bg-[#0a0514] text-white selection:bg-[var(--accent-gold)] selection:text-black">
      <GlobalBackground src="/image/shop-hero.png" brightCenter={false}>
        <Navigation />

        <div className="relative z-10 pt-40 pb-20">
          <div className="container-premium max-w-5xl mx-auto px-6">
            <Reveal>
              <h1 className="text-3xl md:text-5xl font-elegant font-bold text-center mb-12 text-white">
                비밀 <span className="text-[var(--accent-gold)]">장바구니</span>
              </h1>
            </Reveal>

            {cartItems.length === 0 ? (
              /* 장바구니가 비어있을 때의 고급스러운 안내 화면 */
              <Reveal delayMs={100}>
                <div className="gungjung-glass p-12 md:p-20 text-center border-white/5 max-w-2xl mx-auto rounded-[32px] bg-gradient-to-b from-white/[0.02] to-transparent">
                  <div className="w-20 h-20 bg-[#2D0A1E] border border-[var(--accent-gold)]/20 rounded-full flex items-center justify-center mx-auto mb-8 shadow-[0_0_30px_rgba(230,190,138,0.1)]">
                    <ShoppingBag className="w-8 h-8 text-[var(--accent-gold)]" />
                  </div>
                  <h2 className="text-xl md:text-2xl font-bold mb-4 text-white">장바구니가 비어 있습니다.</h2>
                  <p className="text-[#EDE6DA] opacity-60 text-sm md:text-base mb-8 max-w-md mx-auto break-keep leading-relaxed">
                    비밀상점에서 백도화의 비법서와 특별한 상품을 만나보세요.
                  </p>
                  <button
                    onClick={() => router.push('/shop')}
                    className="btn-primary inline-flex items-center gap-2 px-10 py-4.5 rounded-xl font-bold text-sm tracking-widest hover:scale-[1.03] transition-all duration-300"
                    style={{
                      background: 'linear-gradient(135deg, #E6BE8A 0%, #BA8D7E 100%)',
                      color: '#2D0A1E',
                      boxShadow: '0 0 30px rgba(230, 190, 138, 0.2)'
                    }}
                  >
                    비밀상점으로 이동하기
                    <ArrowRight className="w-4 h-4 text-[#2D0A1E]" />
                  </button>
                </div>
              </Reveal>
            ) : (
              /* 장바구니 목록이 있을 때의 화면 */
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* 왼쪽: 상품 리스트 */}
                <div className="lg:col-span-2 space-y-4">
                  {cartItems.map((item, idx) => (
                    <Reveal key={`${item.slug}-${item.option || 'none'}`} delayMs={idx * 50}>
                      <div className="gungjung-glass p-5 flex gap-4 md:gap-6 items-center border-white/5 rounded-2xl bg-white/[0.02] relative group">
                        {/* 상품 이미지 */}
                        <div className="relative w-20 h-24 rounded-lg overflow-hidden shrink-0 border border-white/10 bg-[#0a0514]">
                          <Image
                            src={item.image || '/image/product-love-report.png'}
                            alt={item.name}
                            fill
                            className="object-cover"
                          />
                        </div>

                        {/* 상품 정보 및 조절부 */}
                        <div className="flex-grow min-w-0">
                          <span className="text-[9px] tracking-widest text-[var(--accent-gold)] opacity-60 uppercase font-bold mb-0.5 block">
                            {item.category || (item.type === 'physical' ? 'PHYSICAL CARE' : 'DIGITAL CONTENT')}
                          </span>
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <h3 className="text-base md:text-lg font-bold text-white truncate">{item.name}</h3>
                            {inactiveSlugs.includes(item.slug) && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded bg-red-500/20 border border-red-500/40 text-red-300">
                                <AlertCircle className="w-3 h-3" /> 현재 판매 중지
                              </span>
                            )}
                          </div>
                          
                          {/* 옵션 표시 */}
                          {item.option && (
                            <p className="text-xs text-white/40 mb-3 block">
                              옵션: <span className="text-white/60">{item.option}</span>
                            </p>
                          )}

                          <div className="flex items-center justify-between mt-2 flex-wrap gap-3">
                            {/* 수량 변경기 */}
                            <div className="flex items-center bg-white/5 border border-white/10 rounded-lg py-1 px-2.5 space-x-3.5">
                              <button
                                onClick={() => updateCartQuantity(item.slug, item.option, item.quantity - 1)}
                                disabled={item.quantity <= 1}
                                className={`text-white/40 hover:text-white transition-colors ${item.quantity <= 1 ? 'opacity-30 cursor-not-allowed' : ''}`}
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="text-xs font-mono font-bold w-4 text-center">{item.quantity}</span>
                              <button
                                onClick={() => updateCartQuantity(item.slug, item.option, item.quantity + 1)}
                                className="text-white/40 hover:text-white transition-colors"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {/* 가격 */}
                            <p className="text-sm font-bold text-[var(--accent-gold)]">
                              ₩{(item.price * item.quantity).toLocaleString()}
                              {item.quantity > 1 && (
                                <span className="text-[10px] text-white/30 font-normal ml-1.5 block md:inline">
                                  (개당 ₩{item.price.toLocaleString()})
                                </span>
                              )}
                            </p>
                          </div>
                        </div>

                        {/* 개별 제거 버튼 */}
                        <button
                          onClick={() => removeFromCart(item.slug, item.option)}
                          className="text-white/30 hover:text-red-400 p-2 transition-colors duration-300 self-start md:self-center"
                          title="삭제하기"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </Reveal>
                  ))}
                </div>

                {/* 오른쪽: 결제 요약 및 주문 버튼 */}
                <div className="space-y-6">
                  <Reveal delayMs={150}>
                    <div className="gungjung-glass p-6 md:p-8 border-white/5 rounded-2xl bg-gradient-to-br from-white/[0.03] to-[#2D0A1E]/10 sticky top-24">
                      <h2 className="text-lg font-bold text-white mb-6 border-b border-white/10 pb-4">결제 내역</h2>
                      
                      <div className="space-y-4 mb-6">
                        <div className="flex justify-between text-sm">
                          <span className="text-white/40">상품 합계</span>
                          <span className="text-white font-medium">₩{totalPrice.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between text-sm">
                          <span className="text-white/40">배송비</span>
                          <span className="text-white font-medium">
                            {shippingFee > 0 ? `₩${shippingFee.toLocaleString()}` : '무료 배송'}
                          </span>
                        </div>
                        {hasPhysicalProduct && shippingPolicy.freeShippingEnabled && shippingFee > 0 && (
                          <p className="text-[10px] text-[var(--accent-gold)] opacity-70 text-right leading-none">
                            ※ 실물 상품 {shippingPolicy.freeShippingThreshold.toLocaleString()}원 이상 구매 시 배송비 무료
                          </p>
                        )}
                        <div className="pt-4 border-t border-white/10 flex justify-between items-center">
                          <span className="text-white font-bold">총 결제금액</span>
                          <span className="text-xl font-bold text-[var(--accent-gold)]">₩{finalPrice.toLocaleString()}</span>
                        </div>
                      </div>

                      <div className="space-y-3">
                        {priceChangedNotice && (
                          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs text-amber-200 leading-relaxed flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                            <span>{priceChangedNotice}</span>
                          </div>
                        )}
                        {(hasInactiveItems || availabilityWarning) && (
                          <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-200 leading-relaxed flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                            <span>{availabilityWarning || '현재 판매하지 않는 상품이 포함되어 있습니다. 해당 상품을 삭제하신 후 주문해 주세요.'}</span>
                          </div>
                        )}
                        <button
                          disabled={hasInactiveItems}
                          onClick={() => {
                            if (hasInactiveItems) {
                              alert('판매 중지된 상품을 장바구니에서 삭제한 후 주문해 주세요.')
                              return
                            }
                            router.push('/checkout')
                          }}
                          className={`w-full py-4 font-bold rounded-xl tracking-widest transition-all flex items-center justify-center gap-2 ${
                            hasInactiveItems
                              ? 'bg-white/10 text-white/30 cursor-not-allowed'
                              : 'bg-gradient-to-r from-[#E6BE8A] to-[#BA8D7E] text-[#2D0A1E] hover:scale-[1.02] active:scale-95 shadow-[0_10px_20px_rgba(212,178,167,0.15)]'
                          }`}
                        >
                          {hasInactiveItems ? '판매 중지 상품 포함 (주문 불가)' : '주문하기'}
                          {!hasInactiveItems && <ArrowRight className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => router.push('/shop')}
                          className="w-full py-3.5 bg-white/5 border border-white/10 text-white/80 hover:text-white hover:bg-white/[0.08] font-bold rounded-xl tracking-widest transition-all text-sm"
                        >
                          계속 쇼핑하기
                        </button>
                      </div>
                    </div>
                  </Reveal>
                </div>
              </div>
            )}
          </div>
        </div>

        <Footer />
      </GlobalBackground>
    </main>
  )
}
