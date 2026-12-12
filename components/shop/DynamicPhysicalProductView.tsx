'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, ShoppingBag } from 'lucide-react'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import RecommendedProductsSection from '@/components/shop/RecommendedProductsSection'
import GlobalBackground from '@/components/GlobalBackground'
import InactiveProductBanner from '@/components/InactiveProductBanner'
import ProductOptionDropdown, { type UnifiedProductOption } from '@/components/ProductOptionDropdown'
import PhysicalPriceShippingText from '@/components/PhysicalPriceShippingText'
import {
  PHYSICAL_CARD_CLASS,
  PHYSICAL_CARD_STYLE,
  PHYSICAL_BADGE_CLASS,
  PHYSICAL_CART_BTN_CLASS,
  PHYSICAL_BUY_BTN_CLASS,
  PHYSICAL_BUY_BTN_STYLE,
  PHYSICAL_DROPDOWN_THEME,
  PhysicalPriceDisplay,
} from '@/components/PhysicalPurchaseTheme'
import { useLiveProductPrice } from '@/hooks/useLiveProductPrice'
import { useProductActiveStatus } from '@/hooks/useProductActiveStatus'
import { addToCart } from '@/hooks/useCart'
import { useProductPurchaseConfig } from '@/hooks/useProductPurchaseConfig'
import ProductOptionsAddonsPanel from '@/components/ProductOptionsAddonsPanel'

export interface DynamicPhysicalProductRecord {
  id: string
  slug: string
  product_id: string | null
  name: string
  type: string
  category: string | null
  price: number
  sale_price?: number | null
  is_sale_active?: boolean | null
  sale_start_at?: string | null
  sale_end_at?: string | null
  short_description: string | null
  description: string | null
  main_image: string | null
  gallery_images: string[] | null
  is_active: boolean
  in_stock: boolean | null
  options: Array<{ name?: string; values?: string[] }> | null
  requires_shipping: boolean | null
}

export default function DynamicPhysicalProductView({
  product,
}: {
  product: DynamicPhysicalProductRecord
}) {
  const router = useRouter()
  const identifier = (product.slug || product.product_id || product.id).trim()
  const { isActive: liveActive } = useProductActiveStatus(identifier)
  const isActive = product.is_active !== false && liveActive
  const livePrice = useLiveProductPrice(identifier, Number(product.price || 0))
  const purchase = useProductPurchaseConfig({
    slug: identifier,
    fallbackName: product.name.trim(),
    fallbackPrice: livePrice.effectivePrice,
    fallbackImage: product.main_image || '/image/product-love-report.png',
    fallbackType: product.type || 'physical',
  })

  const rawOptions = Array.isArray(product.options) ? product.options : []
  const optionGroup = rawOptions[0]
  const optionValues = Array.isArray(optionGroup?.values)
    ? optionGroup.values.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    : []
  const dropdownOptions: UnifiedProductOption[] = optionValues.map((val) => ({
    id: val,
    slug: identifier,
    name: val,
    kind: 'physical_option',
    price: livePrice.effectivePrice,
    available: isActive,
  }))

  const [selectedOption, setSelectedOption] = useState<string>(optionValues[0] || '')
  const [showOptionError, setShowOptionError] = useState(false)

  const mainImage = product.main_image || '/image/product-love-report.png'
  const galleryImages = Array.isArray(product.gallery_images)
    ? product.gallery_images.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    : []

  const validateBeforeAction = () => {
    if (!isActive) {
      alert('현재 판매하지 않는 상품입니다.')
      return false
    }
    if (optionValues.length > 0 && !selectedOption) {
      setShowOptionError(true)
      alert('옵션을 선택해 주세요.')
      return false
    }
    return true
  }

  const handleAddToCart = () => {
    if (purchase.hasConfiguredOptions || purchase.visibleAddons.length > 0) {
      if (purchase.handleAddToCart()) {
        alert('장바구니에 담았습니다.')
      }
      return
    }
    if (!validateBeforeAction()) return
    addToCart(
      {
        id: identifier,
        slug: identifier,
        name: product.name.trim(),
        price: livePrice.effectivePrice,
        option: selectedOption || undefined,
        image: mainImage,
        type: (product.type as any) || 'physical',
        category: product.category || 'ENERGY CARE',
      },
      1
    )
    alert('장바구니에 담았습니다.')
  }

  const handlePurchase = () => {
    if (purchase.hasConfiguredOptions || purchase.visibleAddons.length > 0) {
      purchase.handleBuyNow()
      return
    }
    if (!validateBeforeAction()) return
    let url = `/checkout?productId=${encodeURIComponent(identifier)}`
    if (selectedOption) {
      url += `&option=${encodeURIComponent(selectedOption)}`
    }
    router.push(url)
  }

  return (
    <main className="relative min-h-screen bg-[#0a0514] text-[#EDE6DA] overflow-x-clip">
      <GlobalBackground src="/image/baekdohwa-hero-garden-pc.webp" mobileSrc="/image/baekdohwa-hero-garden-mobile.webp">
        <Navigation />

        <div className="relative z-10 pt-28 pb-24 px-4 sm:px-6 lg:px-8 max-w-[1160px] mx-auto space-y-12">
          <Link
            href="/shop"
            className="inline-flex items-center gap-2 text-xs text-[#E6BE8A]/80 hover:text-[#E6BE8A] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            비밀상점 목록으로 돌아가기
          </Link>

          {!isActive && <InactiveProductBanner />}

          <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            {/* 상품 이미지 */}
            <div className="lg:col-span-6 space-y-4">
              <div className="relative aspect-[3/4] w-full rounded-[28px] overflow-hidden border border-[#E6BE8A]/25 bg-black/40 shadow-2xl">
                <Image
                  src={mainImage}
                  alt={product.name}
                  fill
                  className="object-cover"
                  priority
                />
              </div>

              {galleryImages.length > 0 && (
                <div className="grid grid-cols-3 gap-3">
                  {galleryImages.map((imgUrl, idx) => (
                    <div
                      key={`${imgUrl}-${idx}`}
                      className="relative aspect-square rounded-2xl overflow-hidden border border-white/10 bg-black/30"
                    >
                      <Image
                        src={imgUrl}
                        alt={`${product.name} 상세 이미지 ${idx + 1}`}
                        fill
                        className="object-cover"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 상품 정보 및 구매 카드 */}
            <div className="lg:col-span-6 space-y-6">
              <div className={PHYSICAL_CARD_CLASS} style={PHYSICAL_CARD_STYLE}>
                <div className="space-y-4">
                  <span className={PHYSICAL_BADGE_CLASS}>
                    {product.category || 'PRIVATE OBJECT'}
                  </span>

                  <h1 className="text-2xl sm:text-3xl font-elegant font-bold text-white leading-snug break-keep">
                    {product.name.trim()}
                  </h1>

                  {product.short_description && (
                    <p className="text-sm sm:text-base text-[#EDE6DA]/80 leading-relaxed break-keep">
                      {product.short_description}
                    </p>
                  )}

                  <div className="pt-3 border-t border-white/10 space-y-2">
                    <PhysicalPriceDisplay livePrice={livePrice} />
                    <PhysicalPriceShippingText livePrice={livePrice} />
                  </div>

                  {!purchase.hasConfiguredOptions && dropdownOptions.length > 0 && (
                    <div className="pt-3 space-y-2">
                      <label className="block text-xs font-bold text-[#E6BE8A]">
                        {optionGroup?.name || '옵션 선택'}
                      </label>
                      <ProductOptionDropdown
                        options={dropdownOptions}
                        selectedId={selectedOption}
                        onSelect={(opt) => {
                          setSelectedOption(opt.id)
                          setShowOptionError(false)
                        }}
                        theme={PHYSICAL_DROPDOWN_THEME}
                      />
                      {showOptionError && (
                        <p className="text-xs text-rose-300">옵션을 선택해 주세요.</p>
                      )}
                    </div>
                  )}

                  <ProductOptionsAddonsPanel purchase={purchase} theme="dark" showQuantity />

                  <div className="pt-4 flex flex-col sm:flex-row gap-3">
                    <button
                      type="button"
                      onClick={handleAddToCart}
                      disabled={!isActive}
                      className={`${PHYSICAL_CART_BTN_CLASS} ${!isActive ? 'opacity-40 cursor-not-allowed' : ''}`}
                    >
                      <ShoppingBag className="w-4 h-4 mr-1.5 inline" />
                      장바구니 담기
                    </button>
                    <button
                      type="button"
                      onClick={handlePurchase}
                      disabled={!isActive}
                      className={`${PHYSICAL_BUY_BTN_CLASS} ${!isActive ? 'opacity-40 cursor-not-allowed' : ''}`}
                      style={isActive ? PHYSICAL_BUY_BTN_STYLE : undefined}
                    >
                      {isActive ? '바로 구매하기' : '현재 판매하지 않는 상품입니다'}
                      {isActive && <ArrowRight className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {product.description && (
                <div className="gungjung-glass p-6 sm:p-8 rounded-[24px] border border-white/10 space-y-3">
                  <h2 className="text-base font-bold text-[#E6BE8A]">상품 상세 안내</h2>
                  <p className="text-sm text-[#EDE6DA]/85 leading-relaxed whitespace-pre-wrap break-keep">
                    {product.description}
                  </p>
                </div>
              )}

              <div className="gungjung-glass p-6 rounded-[24px] border border-white/10 space-y-2.5 text-xs text-[#EDE6DA]/70">
                <p className="font-bold text-white">구매 및 배송 안내</p>
                <ul className="space-y-1.5 list-disc pl-4">
                  <li>결제 완료 후 영업일 기준 2~5일 이내 출고됩니다.</li>
                  <li>배송지 정보를 정확히 입력해 주세요.</li>
                  <li>개봉 후 단순 변심에 의한 교환·반품은 제한될 수 있습니다.</li>
                </ul>
              </div>

              <RecommendedProductsSection productSlug={product.slug || product.product_id || product.id} />
            </div>
          </section>
        </div>

        <Footer />
      </GlobalBackground>
    </main>
  )
}
