'use client'

import React, { useState, useEffect } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import Reveal from '@/components/Reveal'
import { hanjiFiberSvg } from '@/components/RecommendedForCards'
import { useCart, isCartItemSelected, buildCartLineKey } from '@/hooks/useCart'
import { supabase } from '@/lib/supabase'
import { calculateShippingFee, DEFAULT_SHIPPING_POLICY, type ShippingPolicy } from '@/lib/pricing'
import { Plus, Minus, Trash2, ShoppingBag, ArrowRight, AlertCircle } from 'lucide-react'

export default function CartPage() {
  const router = useRouter()
  const {
    cartItems,
    selectedItems,
    allSelected,
    removeFromCart,
    updateCartQuantity,
    toggleCartItemSelection,
    setAllCartSelection,
    selectedTotalPrice,
  } = useCart()
  const [mounted, setMounted] = useState(false)
  const [inactiveSlugs, setInactiveSlugs] = useState<string[]>([])
  const [availabilityWarning, setAvailabilityWarning] = useState<string | null>(null)
  const [priceChangedNotice, setPriceChangedNotice] = useState<string | null>(null)
  const [addonRemovedNotice, setAddonRemovedNotice] = useState<string | null>(null)
  const [serverVerifiedSubtotal, setServerVerifiedSubtotal] = useState<number | null>(null)
  const [serverPhysicalSubtotal, setServerPhysicalSubtotal] = useState<number | null>(null)
  const [shippingPolicy, setShippingPolicy] = useState<ShippingPolicy>(DEFAULT_SHIPPING_POLICY)

  // SSR 환경에서 클라이언트가 마운트될 때까지 대기하여 hydration 오류를 방지합니다
  useEffect(() => {
    setMounted(true)
  }, [])

  // 선택된 장바구니 상품의 판매 가능 여부 및 최신 서버 가격 재검증
  // (미선택 상품의 품절/비활성 상태가 정상 선택 상품 결제를 막지 않도록 선택 상품만 검증)
  useEffect(() => {
    if (!mounted || selectedItems.length === 0) {
      setInactiveSlugs((prev) => (prev.length === 0 ? prev : []))
      setAvailabilityWarning(null)
      setPriceChangedNotice(null)
      setServerVerifiedSubtotal(0)
      setServerPhysicalSubtotal(0)
      return
    }
    let cancelled = false
    async function checkCartAvailabilityAndPrices() {
      try {
        const res = await fetch('/api/products/availability', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productIds: selectedItems.map((item) => item.id || item.slug || ''),
            cartItems: selectedItems.map((item) => ({
              productId: item.id || item.slug || '',
              quantity: item.quantity,
              optionId: item.optionId ?? null,
              optionName: item.option ?? null,
              isAddon: Boolean(item.isAddon),
              parentProductId: item.parentProductId ?? null,
              addonId: item.addonId ?? null,
            })),
          }),
          cache: 'no-store',
        })
        const json = await res.json().catch(() => null)
        if (cancelled || !res.ok || !json?.ok) return

        const checkedItems = Array.isArray(json.items) ? json.items : []
        const blocked: string[] = []
        let calcSubtotal = 0
        let calcPhysicalSubtotal = 0
        let anyPriceChanged = false

        selectedItems.forEach((item, idx) => {
          const check = checkedItems[idx]
          if (!check || !check.available) {
            blocked.push(item.slug || item.id)
          }
          const srvPrice = Number(check?.resolvedUnitPrice ?? check?.product?.price ?? item.price)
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
  }, [mounted, selectedItems])

  const hasInactiveItems = inactiveSlugs.length > 0

  if (!mounted) {
    return (
      <main className="relative min-h-screen bg-[#F7F3EB] text-[#2B211E] overflow-x-clip">
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 opacity-[0.14]"
          style={{ backgroundImage: hanjiFiberSvg }}
        />
        <Navigation />
        <div className="relative z-10">
          <div className="h-[68px] md:h-[72px] w-full bg-[#24131E] border-b border-[#C7A97A]/35" />
          <div className="min-h-[60vh] flex items-center justify-center px-4">
            <p className="text-[#6E2334] animate-pulse tracking-wider text-[18px] font-medium">
              장바구니 불러오는 중...
            </p>
          </div>
          <Footer />
        </div>
      </main>
    )
  }

  // 선택된 상품 기준으로 실물 여부·합계·배송비 계산
  const hasPhysicalProduct = selectedItems.some(item => item.type === 'physical')
  const noSelectedItems = selectedItems.length === 0

  const effectiveSubtotal = noSelectedItems ? 0 : (serverVerifiedSubtotal ?? selectedTotalPrice)
  const localPhysicalSubtotal = selectedItems
    .filter(item => item.type === 'physical')
    .reduce((sum, item) => sum + item.price * item.quantity, 0)
  const effectivePhysicalSubtotal = noSelectedItems ? 0 : (serverPhysicalSubtotal ?? localPhysicalSubtotal)
  const shippingFee = hasPhysicalProduct ? calculateShippingFee(effectivePhysicalSubtotal, shippingPolicy) : 0
  const finalPrice = effectiveSubtotal + shippingFee

  return (
    <main className="relative min-h-screen bg-[#F7F3EB] text-[#2B211E] text-[18px] overflow-x-clip selection:bg-[#6E2334] selection:text-[#FAF8F3]">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.14]"
        style={{ backgroundImage: hanjiFiberSvg }}
      />
      <Navigation />
      <div className="relative z-10">
        <div className="h-[68px] md:h-[72px] w-full bg-[#24131E] border-b border-[#C7A97A]/35" />

        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-12 md:py-16">
          <Reveal>
            <div className="text-center mb-10 md:mb-12">
              <p className="text-[12px] font-bold tracking-[0.22em] uppercase text-[#9B7847] mb-2">
                SECRET CART
              </p>
              <h1 className="text-3xl md:text-4xl font-bold text-[#2B211E] font-serif">
                비밀 <span className="text-[#6E2334]">장바구니</span>
              </h1>
            </div>
          </Reveal>

          {cartItems.length === 0 ? (
            /* 장바구니가 비어있을 때의 크림베이지·아이보리 안내 화면 */
            <Reveal delayMs={100}>
              <div className="bg-[#FCFBF8] border-2 border-[#C7A97A]/70 p-10 md:p-16 text-center max-w-2xl mx-auto rounded-3xl shadow-[0_6px_24px_rgba(43,33,30,0.06)]">
                <div className="w-20 h-20 bg-[#6E2334]/10 border-2 border-[#C7A97A] rounded-full flex items-center justify-center mx-auto mb-7">
                  <ShoppingBag className="w-8 h-8 text-[#6E2334]" />
                </div>
                <h2 className="text-2xl font-bold mb-3 text-[#2B211E] font-serif">
                  장바구니가 비어 있습니다.
                </h2>
                <p className="text-[#6F6259] text-[18px] mb-8 max-w-md mx-auto break-keep leading-relaxed">
                  비밀상점에서 백도화의 비법서와 특별한 상품을 만나보세요.
                </p>
                <button
                  onClick={() => router.push('/shop')}
                  className="inline-flex items-center justify-center gap-2 px-10 py-4 rounded-xl bg-[#6E2334] text-[#FAF8F3] border border-[#C7A97A] font-bold text-[17px] hover:bg-[#5A1B29] transition-all shadow-sm"
                >
                  비밀상점으로 이동하기
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </Reveal>
          ) : (
            /* 장바구니 목록 (좌측 약 65% / 우측 약 35%) */
            <div className="grid grid-cols-1 lg:grid-cols-[65fr_35fr] gap-8 items-start">
              {/* 왼쪽: 상품 리스트 (약 65%) */}
              <div className="space-y-4">
                {/* 전체 선택 / 해제 바 */}
                <div className="bg-[#FCFBF8] border border-[#C7A97A]/75 px-5 py-3.5 rounded-2xl flex items-center justify-between gap-3 shadow-[0_2px_8px_rgba(43,33,30,0.03)]">
                  <label className="inline-flex items-center gap-3 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={(e) => {
                        setAddonRemovedNotice(null)
                        setAllCartSelection(e.target.checked)
                      }}
                      className="w-5 h-5 rounded accent-[#6E2334] cursor-pointer"
                    />
                    <span className="text-[15px] font-bold text-[#2B211E]">
                      전체 선택 ({selectedItems.length}/{cartItems.length})
                    </span>
                  </label>
                  <span className="text-[13px] text-[#6F6259]">
                    선택한 상품만 결제되며, 미선택 상품은 장바구니에 유지됩니다.
                  </span>
                </div>

                {addonRemovedNotice && (
                  <div className="p-3.5 rounded-xl bg-[#FAF5EC] border border-[#C7A97A] text-xs text-[#6E2334] font-semibold">
                    {addonRemovedNotice}
                  </div>
                )}
                {cartItems.map((item, idx) => {
                  const lineKey = item.cartLineKey || buildCartLineKey(item)
                  const isChecked = isCartItemSelected(item)
                  return (
                  <Reveal key={lineKey} delayMs={idx * 50}>
                    <div className={`bg-[#FCFBF8] border p-5 sm:p-6 flex flex-col sm:flex-row gap-5 items-start sm:items-center rounded-2xl shadow-[0_2px_12px_rgba(43,33,30,0.04)] transition-opacity ${
                      isChecked ? 'border-[#C7A97A]/75 opacity-100' : 'border-[#DED5C5] opacity-65'
                    }`}>
                      {/* 개별 선택 체크박스 */}
                      <div className="flex items-center self-start sm:self-center shrink-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          aria-label={`${item.name} 선택`}
                          onChange={(e) => {
                            const res = toggleCartItemSelection(lineKey, e.target.checked)
                            if (res.blockedReason) {
                              setAddonRemovedNotice(res.blockedReason)
                            } else if (res.autoDeselectedAddonCount > 0) {
                              setAddonRemovedNotice(
                                `기본 상품(${item.name}) 선택 해제로 연결된 추가 구매 상품 ${res.autoDeselectedAddonCount}건도 결제 대상에서 제외되었습니다.`
                              )
                            } else {
                              setAddonRemovedNotice(null)
                            }
                          }}
                          className="w-5 h-5 rounded accent-[#6E2334] cursor-pointer"
                        />
                      </div>

                      {/* 확대된 상품 이미지 */}
                      <div className="relative w-28 h-32 sm:w-32 sm:h-36 rounded-xl overflow-hidden shrink-0 border border-[#DED5C5] bg-[#F7F3EB]">
                        <Image
                          src={item.image || '/image/product-love-report.png'}
                          alt={item.name}
                          fill
                          className="object-cover"
                        />
                      </div>

                      {/* 상품 정보 및 수량·가격 */}
                      <div className="flex-grow min-w-0 w-full">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <span className="text-[12px] tracking-[0.14em] text-[#9B7847] uppercase font-bold mb-1 block">
                              {item.category || (item.type === 'physical' ? 'PHYSICAL CARE' : 'DIGITAL CONTENT')}
                            </span>
                            <div className="flex items-center gap-2 flex-wrap mb-1.5">
                              <h3 className="text-xl font-bold text-[#2B211E] leading-snug break-keep font-serif">
                                {item.name}
                              </h3>
                              {item.isAddon && (
                                <span className="inline-flex items-center text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#F7F1E5] border border-[#C7A97A] text-[#6E2334]">
                                  추가 구매 특가
                                </span>
                              )}
                              {inactiveSlugs.includes(item.slug) && (
                                <span className="inline-flex items-center gap-1 text-[12px] font-bold px-2.5 py-0.5 rounded-md bg-red-50 border border-red-200 text-[#6E2334]">
                                  <AlertCircle className="w-3.5 h-3.5" /> 현재 판매 중지
                                </span>
                              )}
                            </div>
                          </div>

                          {/* 개별 제거 버튼 */}
                          <button
                            type="button"
                            onClick={() => {
                              const removedAddons = removeFromCart(item.slug, item.option, item.cartLineKey)
                              if (removedAddons > 0) {
                                setAddonRemovedNotice(
                                  `기본 상품(${item.name}) 삭제로 연결된 추가 구매 상품 ${removedAddons}건도 함께 제거되었습니다.`
                                )
                              }
                            }}
                            className="text-[#9A8D84] hover:text-[#6E2334] p-2 rounded-lg hover:bg-[#F7F3EB] transition-colors shrink-0"
                            title="삭제하기"
                            aria-label={`${item.name} 삭제하기`}
                          >
                            <Trash2 className="w-5 h-5" />
                          </button>
                        </div>

                        {item.option && (
                          <p className="text-[15px] text-[#6F6259] mb-3">
                            옵션: <span className="font-medium text-[#2B211E]">{item.option}</span>
                          </p>
                        )}

                        <div className="flex items-center justify-between mt-4 pt-3 border-t border-[#DED5C5]/70 flex-wrap gap-3">
                          {/* 수량 변경기 */}
                          <div className="inline-flex items-center bg-[#FFFFFF] border border-[#DED5C5] rounded-xl py-1.5 px-3 space-x-4">
                            <button
                              type="button"
                              onClick={() => updateCartQuantity(item.slug, item.option, item.quantity - 1, item.cartLineKey)}
                              disabled={item.quantity <= 1}
                              aria-label="수량 감소"
                              className={`text-[#6F6259] hover:text-[#6E2334] transition-colors p-0.5 ${
                                item.quantity <= 1 ? 'opacity-30 cursor-not-allowed' : ''
                              }`}
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span className="text-[16px] font-bold w-6 text-center text-[#2B211E]">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQuantity(item.slug, item.option, item.quantity + 1, item.cartLineKey)}
                              aria-label="수량 증가"
                              className="text-[#6F6259] hover:text-[#6E2334] transition-colors p-0.5"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>

                          {/* 가격 */}
                          <div className="text-right">
                            <p className="text-[20px] font-bold text-[#6E2334]">
                              {(item.price * item.quantity).toLocaleString()}원
                            </p>
                            {item.quantity > 1 && (
                              <span className="text-[13px] text-[#6F6259] block">
                                (개당 {item.price.toLocaleString()}원)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </Reveal>
                  )
                })}
              </div>

              {/* 오른쪽: 결제 요약 및 주문 버튼 (약 35%) */}
              <div className="space-y-6">
                <Reveal delayMs={150}>
                  <div className="bg-[#FCFBF8] border-2 border-[#C7A97A] p-6 md:p-8 rounded-2xl shadow-[0_4px_18px_rgba(43,33,30,0.06)] lg:sticky lg:top-24">
                    <h2 className="text-xl font-bold text-[#2B211E] mb-6 border-b border-[#DED5C5] pb-4 font-serif">
                      결제 내역
                    </h2>

                    <div className="space-y-4 mb-6 text-[17px]">
                      <div className="flex justify-between items-center">
                        <span className="text-[#6F6259]">상품 합계</span>
                        <span className="text-[#2B211E] font-semibold">
                          {effectiveSubtotal.toLocaleString()}원
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-[#6F6259]">배송비</span>
                        <span className="text-[#2B211E] font-semibold">
                          {shippingFee > 0 ? `${shippingFee.toLocaleString()}원` : '무료 배송'}
                        </span>
                      </div>
                      {hasPhysicalProduct && shippingPolicy.freeShippingEnabled && shippingFee > 0 && (
                        <p className="text-[13px] text-[#9B7847] text-right leading-snug">
                          ※ 실물 상품 {shippingPolicy.freeShippingThreshold.toLocaleString()}원 이상 구매 시 배송비 무료
                        </p>
                      )}
                      <div className="pt-4 border-t border-[#DED5C5] flex justify-between items-center">
                        <span className="text-[#2B211E] font-bold text-[18px]">총 결제금액</span>
                        <span className="text-[24px] font-bold text-[#6E2334]">
                          {finalPrice.toLocaleString()}원
                        </span>
                      </div>
                    </div>

                    <div className="space-y-3">
                      {priceChangedNotice && (
                        <div className="p-3.5 rounded-xl bg-[#FAF5EC] border border-[#C7A97A] text-[14px] text-[#5C4D45] leading-relaxed flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 text-[#9B7847] shrink-0 mt-0.5" />
                          <span>{priceChangedNotice}</span>
                        </div>
                      )}
                      {(hasInactiveItems || availabilityWarning) && (
                        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-[14px] text-[#6E2334] leading-relaxed flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 text-[#6E2334] shrink-0 mt-0.5" />
                          <span>
                            {availabilityWarning ||
                              '현재 판매하지 않는 상품이 포함되어 있습니다. 해당 상품을 삭제하신 후 주문해 주세요.'}
                          </span>
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={noSelectedItems || hasInactiveItems || Boolean(availabilityWarning)}
                        onClick={() => {
                          if (noSelectedItems) {
                            alert('결제할 상품을 1개 이상 선택해 주세요.')
                            return
                          }
                          if (hasInactiveItems || availabilityWarning) {
                            alert(availabilityWarning || '판매 중지된 상품을 선택 해제하거나 삭제한 후 주문해 주세요.')
                            return
                          }
                          router.push('/checkout')
                        }}
                        className={`w-full min-h-[54px] py-4 font-bold rounded-xl text-[17px] transition-all flex items-center justify-center gap-2 ${
                          noSelectedItems || hasInactiveItems || Boolean(availabilityWarning)
                            ? 'bg-[#DED5C5] text-[#9A8D84] cursor-not-allowed'
                            : 'bg-[#6E2334] text-[#FAF8F3] border border-[#C7A97A] hover:bg-[#5A1B29] shadow-sm'
                        }`}
                      >
                        {noSelectedItems
                          ? '선택된 상품이 없습니다'
                          : hasInactiveItems || availabilityWarning
                          ? '구매 불가 상품 포함 (주문 불가)'
                          : `선택 상품 주문하기 (${selectedItems.length}건)`}
                        {!noSelectedItems && !hasInactiveItems && !availabilityWarning && <ArrowRight className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => router.push('/shop')}
                        className="w-full min-h-[48px] py-3.5 bg-[#FFFFFF] border border-[#DED5C5] text-[#2B211E] hover:border-[#C7A97A] hover:bg-[#FAF5EC] font-semibold rounded-xl transition-all text-[16px]"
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

        <Footer />
      </div>
    </main>
  )
}
