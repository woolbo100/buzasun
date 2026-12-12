'use client'

import { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import RecommendedProductsSection from '@/components/shop/RecommendedProductsSection'
import Reveal from '@/components/Reveal'
import GlobalBackground from '@/components/GlobalBackground'
import Link from 'next/link'
import Image from 'next/image'
import { useScrollAnimation } from '@/hooks/useScrollAnimation'
import { supabase } from '@/lib/supabase'
import { useRouter } from 'next/navigation'
import { addToCart } from '@/hooks/useCart'
import InactiveProductBanner from '@/components/InactiveProductBanner'
import ProductPurchaseSection from '@/components/ProductPurchaseSection'
import ProductOptionDropdown, { UnifiedProductOption } from '@/components/ProductOptionDropdown'
import { useLiveProductPrice } from '@/hooks/useLiveProductPrice'
import { useEbookPurchaseOptions } from '@/hooks/useEbookPurchaseOptions'
import { useProductPurchaseConfig } from '@/hooks/useProductPurchaseConfig'
import ProductOptionsAddonsPanel from '@/components/ProductOptionsAddonsPanel'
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

export default function DynamicReportPage() {
  const params = useParams()
  const slug = params.slug as string
  const router = useRouter()
  const [product, setProduct] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [selectedOption, setSelectedOption] = useState<string>("")
  const [showError, setShowError] = useState(false)
  const isActive = product ? product.is_active !== false : true
  const isDigitalEbook = product?.type === 'digital_ebook' || product?.type === 'digital_bundle' || slug.includes('secret')
  const livePrice = useLiveProductPrice(product?.product_id || slug, Number(product?.price || 49000))
  const ebookOptions = useEbookPurchaseOptions(
    product?.product_id || slug,
    product?.name || '선천코드 리포트',
    livePrice.effectivePrice
  )
  const activePurchaseSlug =
    (isDigitalEbook && ebookOptions.showDropdown ? ebookOptions.activeRaw.slug || ebookOptions.activeRaw.id : null) ||
    product?.product_id ||
    slug
  const purchase = useProductPurchaseConfig({
    slug: activePurchaseSlug,
    fallbackName:
      (isDigitalEbook && ebookOptions.showDropdown ? ebookOptions.activeRaw.name : null) ||
      product?.name ||
      '선천코드 리포트',
    fallbackPrice:
      isDigitalEbook && ebookOptions.showDropdown ? ebookOptions.activeOption.price : livePrice.effectivePrice,
    fallbackImage:
      (isDigitalEbook && ebookOptions.showDropdown ? ebookOptions.activeRaw.mainImage : null) ||
      product?.main_image ||
      product?.image ||
      ((slug === 'love-code' || slug === 'love-code-report') ? '/image/love-code-bg.png' : '/image/main.png'),
    fallbackType:
      (isDigitalEbook && ebookOptions.showDropdown ? ebookOptions.activeRaw.type : null) ||
      product?.type ||
      (slug.includes('secret') ? 'digital_ebook' : 'digital_report'),
    fallbackCategory: slug.includes('secret') ? 'SECRET METHOD' : 'PREMIUM REPORT',
    isActive: isActive && (!isDigitalEbook || !ebookOptions.showDropdown || ebookOptions.activeRaw.available),
  })

  useScrollAnimation()

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault()
    if (!isActive) {
      alert("현재 판매하지 않는 상품입니다.")
      return
    }
    if (isDigitalEbook && ebookOptions.showDropdown && !ebookOptions.activeRaw.available) {
      alert(ebookOptions.activeRaw.reasonMessage || "현재 장바구니에 담을 수 없는 상품입니다.")
      return
    }
    if (purchase.hasConfiguredOptions || purchase.visibleAddons.length > 0 || (isDigitalEbook && ebookOptions.showDropdown)) {
      const ok = purchase.handleAddToCart()
      if (ok) {
        alert('장바구니에 담았습니다.')
      } else {
        document.getElementById('purchase-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      return
    }

    if (displayData.options && displayData.options.length > 0 && !selectedOption) {
      setShowError(true)
      alert("옵션을 선택해주세요.")
      return
    }

    addToCart({
      id: displayData.slug || slug,
      slug: displayData.slug || slug,
      name: displayData.name,
      price: livePrice.effectivePrice,
      option: selectedOption || undefined,
      image: product?.main_image || ((slug === 'love-code' || slug === 'love-code-report') ? "/image/love-code-bg.png" : "/image/main.png"),
      type: product?.type || (slug.includes('secret') ? 'digital_ebook' : 'digital_report'),
      category: slug.includes('secret') ? 'SECRET METHOD' : 'PREMIUM REPORT'
    }, 1)

    alert("장바구니에 담았습니다.")
  }

  useEffect(() => {
    // [Hiding Logic] 시크릿 비법서/리포트 관련 슬러그 숨김 처리
    const hiddenSlugs = ['love-secret-ebook', 'abundance-secret-guide', 'reunion-secret-method', 'love-secret'];
    if (hiddenSlugs.includes(slug)) {
      router.replace('/');
      return;
    }

    if (slug === 'love-code-report') {
      router.replace('/reports/baekdohwa-report');
      return;
    }

    async function fetchProduct() {
      try {
        setLoading(true)
        const { data, error } = await supabase
          .from('products')
          .select('*')
          .or(`slug.eq."${slug}",product_id.eq."${slug}"`)
          .maybeSingle()

        if (!error && data) {
          // 데이터의 slug를 신규 ID로 유지 (checkout 매칭용)
          setProduct({ ...data, slug: slug })
        }
      } catch (err) {
        console.error("DynamicReportPage: Failed to fetch product", err)
      } finally {
        setLoading(false)
      }
    }
    fetchProduct()
  }, [slug])

  const reviews = [
    { id: 1, author: '민지님', content: '제가 왜 항상 비슷한 사람만 만나고 힘들어했는지 이제야 알 것 같아요. 제 연애 패턴을 객관적으로 보게 되니 마음이 한결 편안해졌습니다.', rating: 5 },
    { id: 2, author: '지훈님', content: '단순한 사주 풀이인 줄 알았는데, 심리학적인 관점에서 해석해주셔서 훨씬 이해가 잘 됐습니다. 앞으로 어떤 점을 주의해야 할지 명확해졌어요.', rating: 5 },
    { id: 3, author: '서연님', content: 'PDF로 정리되어 있어서 언제든 다시 꺼내 볼 수 있어 좋아요. 내용이 정말 알차고 고급스러운 느낌이라 선물받은 기분입니다.', rating: 5 },
  ]

  const faqs = [
    { 
      q: '사주인가요?', 
      a: '전통 명리 기반의 선천코드를 현대 심리적 언어로 해석한 리포트입니다. 단순한 운세 풀이가 아닌, 타고난 기질과 심리 구조를 분석합니다.' 
    },
    { 
      q: '상담인가요?', 
      a: '실시간 상담이 아니라 신청 시 작성해주신 정보를 바탕으로 분석하여 전달해드리는 PDF 분석 리포트입니다.' 
    },
    { 
      q: '언제 받을 수 있나요?', 
      a: '결제 및 정보 확인 후 영업일 기준 보통 2~3일 이내에 신청하신 이메일이나 카카오톡으로 전달됩니다.' 
    },
  ]

  if (loading) {
    return (
      <main className="relative min-h-screen bg-[#0a0514] flex items-center justify-center">
        <p className="text-accent-gold animate-pulse">리포트 정보를 불러오는 중...</p>
      </main>
    )
  }

  // 데이터가 없을 경우 (Fallback)
  const displayData = product || {
    name: "선천코드 리포트",
    description: "선천코드 분석을 통해 반복되는 연애 패턴, 관계 성향, 끌리는 인연의 흐름을 정리해드립니다.",
    price: 49000,
    slug: "love-code-report",
    options: []
  }

  const handlePurchase = (e: React.MouseEvent) => {
    e.preventDefault()
    if (!isActive) {
      alert("현재 판매하지 않는 상품입니다.")
      return
    }
    if (isDigitalEbook && ebookOptions.showDropdown && !ebookOptions.activeRaw.available) {
      alert(ebookOptions.activeRaw.reasonMessage || "현재 구매할 수 없는 상품입니다.")
      return
    }
    if (purchase.hasConfiguredOptions || purchase.visibleAddons.length > 0 || (isDigitalEbook && ebookOptions.showDropdown)) {
      const ok = purchase.handleBuyNow()
      if (!ok) {
        document.getElementById('purchase-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      return
    }
    if (displayData.options && displayData.options.length > 0 && !selectedOption) {
      setShowError(true)
      alert("옵션을 선택해주세요.")
      return
    }
    if (!selectedOption) {
      purchase.handleBuyNow()
      return
    }
    
    let url = `/checkout?productId=${displayData.slug}`
    if (selectedOption) {
      url += `&option=${encodeURIComponent(selectedOption)}`
    }
    router.push(url)
  }

  const activeOptions = displayData.options?.[0]
  const physicalOptionItems: UnifiedProductOption[] =
    activeOptions && activeOptions.values && activeOptions.values.length > 0
      ? activeOptions.values.map((val: string) => ({
          id: val,
          slug: displayData.slug || slug,
          name: val,
          kind: 'physical_option' as const,
          price: livePrice.effectivePrice,
          available: true,
          optionValue: val,
        }))
      : []
  const displayEffectivePrice =
    isDigitalEbook && ebookOptions.showDropdown ? ebookOptions.activeOption.price : livePrice.effectivePrice
  const productMainImage =
    product?.main_image ||
    product?.image ||
    ((slug === 'love-code' || slug === 'love-code-report') ? '/image/love-code-bg.png' : '/image/main.png')

  return (
    <main className="detail-page relative min-h-screen bg-[#0a0514]">
      <GlobalBackground src={(slug === 'love-code' || slug === 'love-code-report') ? "/image/love-code-bg.png" : "/image/main.png"}>
        <Navigation />
        {!isActive && <InactiveProductBanner />}

        <div className="relative z-10 pt-44 pb-20">
          <div className="container-premium">
            
            {/* 1. 히어로 섹션 */}
            <section className="text-center mb-20">
              <Reveal delayMs={100}>
                <span className="inline-block px-4 py-1 rounded-full text-xs font-medium mb-6"
                  style={{
                    background: 'rgba(59, 15, 27, 0.5)',
                    border: '1px solid rgba(216, 191, 163, 0.3)',
                    color: 'var(--accent-gold-light)',
                    letterSpacing: '0.1em'
                  }}>
                  BAEKDOHWA SPECIAL REPORT
                </span>
                <h1 className="text-4xl md:text-6xl font-elegant font-bold mb-8 text-white">
                  {displayData.name.split(' ')[0]} <span style={{ color: 'var(--accent-gold)' }}>{displayData.name.split(' ').slice(1).join(' ')}</span>
                </h1>
                <p className="text-lg md:text-xl text-bd-ivory leading-relaxed mb-10 max-w-2xl mx-auto break-keep">
                  {displayData.description}
                </p>
                <div className="mt-12 text-left">
                  <ProductPurchaseSection
                    cardClassName={
                      product?.type === 'physical'
                        ? PHYSICAL_CARD_CLASS
                        : 'rounded-3xl relative shadow-2xl p-6 sm:p-8 md:p-10 border border-[var(--accent-gold)]/30'
                    }
                    cardStyle={
                      product?.type === 'physical'
                        ? PHYSICAL_CARD_STYLE
                        : {
                            background: 'linear-gradient(135deg, rgba(45, 10, 30, 0.72) 0%, rgba(16, 8, 28, 0.94) 100%)',
                            boxShadow: '0 12px 40px rgba(0, 0, 0, 0.45)',
                          }
                    }
                    imageNode={
                      <div className="relative w-full max-w-[400px] mx-auto aspect-[3/4] rounded-2xl overflow-hidden border border-[#D4B2A7]/30 shadow-2xl bg-black/30">
                        <Image
                          src={productMainImage}
                          alt={displayData.name}
                          fill
                          sizes="(max-width: 1024px) 100vw, 400px"
                          className="object-contain"
                          priority
                        />
                      </div>
                    }
                    badgeNode={
                      product?.type === 'physical' ? (
                        <span className={PHYSICAL_BADGE_CLASS}>
                          BAEKDOHWA PHYSICAL SELECTION
                        </span>
                      ) : (
                        <span
                          className="inline-block px-4 py-1 rounded-full text-xs font-medium"
                          style={{
                            background: 'rgba(59, 15, 27, 0.65)',
                            border: '1px solid rgba(216, 191, 163, 0.35)',
                            color: 'var(--accent-gold-light)',
                            letterSpacing: '0.1em',
                          }}
                        >
                          BAEKDOHWA SPECIAL SELECTION
                        </span>
                      )
                    }
                    titleNode={
                      <h2 className="text-2xl sm:text-3xl font-elegant font-bold text-white leading-[1.4] break-keep">
                        {displayData.name}
                      </h2>
                    }
                    descriptionNode={
                      <p className="text-sm sm:text-base text-bd-ivory leading-relaxed break-keep">
                        {displayData.description}
                      </p>
                    }
                    priceNode={
                      product?.type === 'physical' ? (
                        <PhysicalPriceDisplay livePrice={livePrice} />
                      ) : (
                        <div className="flex items-baseline gap-3 pt-1 flex-wrap">
                          <span className="text-3xl font-elegant font-bold text-[var(--accent-gold)] tracking-tight">
                            {displayEffectivePrice.toLocaleString()}원
                          </span>
                          {(isDigitalEbook && ebookOptions.showDropdown
                            ? ebookOptions.activeOption.isSaleApplied && ebookOptions.activeOption.basePrice
                            : livePrice.isSaleApplied) && (
                            <>
                              <span className="text-sm text-white/40 line-through">
                                정가 {(isDigitalEbook && ebookOptions.showDropdown
                                  ? ebookOptions.activeOption.basePrice
                                  : livePrice.basePrice)?.toLocaleString()}원
                              </span>
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#3B0F1B] border border-[#D8BFA3]/40 text-[#E6BE8A]">
                                {isDigitalEbook && ebookOptions.showDropdown
                                  ? ebookOptions.activeOption.discountPercent
                                  : livePrice.discountPercent}% OFF
                              </span>
                            </>
                          )}
                        </div>
                      )
                    }
                    optionNode={
                      <div id="purchase-section" className="space-y-3">
                        {isDigitalEbook && ebookOptions.showDropdown ? (
                          <ProductOptionDropdown
                            label="상품 구성 선택"
                            loading={ebookOptions.loading}
                            options={ebookOptions.dropdownOptions}
                            selectedId={ebookOptions.selectedId}
                            onSelect={(opt) => ebookOptions.setSelectedId(opt.id)}
                            theme={{
                              triggerBg: 'rgba(255, 255, 255, 0.04)',
                              triggerBorder: 'rgba(216, 191, 163, 0.35)',
                              menuBg: '#160A1E',
                              selectedBg: 'rgba(230, 190, 138, 0.16)',
                              selectedBorder: 'rgba(230, 190, 138, 0.65)',
                              accentText: '#E6BE8A',
                              textPrimary: '#FAF7F2',
                              textMuted: 'rgba(237, 230, 218, 0.65)',
                              badgeBg: 'rgba(59, 15, 27, 0.8)',
                              badgeText: '#E6BE8A',
                              badgeBorder: 'rgba(216, 191, 163, 0.4)',
                              radioSelectedBg: '#E6BE8A',
                              radioBorder: 'rgba(216, 191, 163, 0.5)',
                            }}
                          />
                        ) : !purchase.hasConfiguredOptions && physicalOptionItems.length > 0 ? (
                          <ProductOptionDropdown
                            label={`${activeOptions.name} 선택`}
                            options={physicalOptionItems}
                            selectedId={selectedOption}
                            placeholder="옵션을 선택하세요"
                            errorMessage={showError && !selectedOption ? '필수 선택' : undefined}
                            onSelect={(opt) => {
                              setSelectedOption(opt.optionValue || opt.id)
                              setShowError(false)
                            }}
                            theme={
                              product?.type === 'physical'
                                ? PHYSICAL_DROPDOWN_THEME
                                : {
                                    triggerBg: 'rgba(255, 255, 255, 0.04)',
                                    triggerBorder: 'rgba(216, 191, 163, 0.35)',
                                    menuBg: '#160A1E',
                                    selectedBg: 'rgba(230, 190, 138, 0.16)',
                                    selectedBorder: 'rgba(230, 190, 138, 0.65)',
                                    accentText: '#E6BE8A',
                                    textPrimary: '#FAF7F2',
                                    textMuted: 'rgba(237, 230, 218, 0.65)',
                                    badgeBg: 'rgba(59, 15, 27, 0.8)',
                                    badgeText: '#E6BE8A',
                                    badgeBorder: 'rgba(216, 191, 163, 0.4)',
                                    radioSelectedBg: '#E6BE8A',
                                    radioBorder: 'rgba(216, 191, 163, 0.5)',
                                  }
                            }
                          />
                        ) : null}
                        <ProductOptionsAddonsPanel
                          purchase={purchase}
                          theme="dark"
                          showQuantity={product?.type === 'physical'}
                        />
                      </div>
                    }
                    bundleNoticeNode={
                      isDigitalEbook && ebookOptions.showDropdown ? (
                        <p className="text-[12px] text-[#EDE6DA]/80 bg-white/[0.04] rounded-xl px-3.5 py-2.5 border border-[#D8BFA3]/25 break-keep min-h-[42px] flex items-center">
                          {ebookOptions.activeOption.kind === 'digital_bundle'
                            ? '안내: 이미 보유 중인 전자책이 포함된 번들을 선택하신 경우, 중복 지급되지 않고 미보유 전자책만 추가됩니다.'
                            : '안내: 단품 또는 세트 구성을 선택해 바로 구매·장바구니에 담으실 수 있습니다.'}
                        </p>
                      ) : null
                    }
                    buttonsNode={
                      product?.type === 'physical' ? (
                        <div className="flex flex-col sm:flex-row gap-3 pt-1 items-stretch sm:items-center">
                          <button
                            type="button"
                            onClick={handleAddToCart}
                            disabled={!isActive}
                            className={PHYSICAL_CART_BTN_CLASS}
                          >
                            장바구니 담기
                          </button>
                          <button
                            type="button"
                            onClick={handlePurchase}
                            disabled={!isActive}
                            className={PHYSICAL_BUY_BTN_CLASS}
                            style={isActive ? PHYSICAL_BUY_BTN_STYLE : { background: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.4)' }}
                          >
                            {!isActive ? '현재 판매하지 않는 상품입니다' : '바로 구매하기'}
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-col sm:flex-row gap-3 pt-1 items-stretch sm:items-center">
                          <button
                            onClick={handleAddToCart}
                            className="flex-1 min-h-[48px] md:min-h-[52px] py-3 px-5 flex items-center justify-center rounded-lg font-bold text-base hover:scale-[1.02] active:scale-95 transition-all duration-300 border border-[var(--accent-gold)]/30 text-[var(--accent-gold)] hover:bg-[var(--accent-gold)]/10 bg-transparent"
                          >
                            장바구니 담기
                          </button>
                          <button
                            onClick={handlePurchase}
                            className="flex-grow-[1.5] min-h-[48px] md:min-h-[52px] py-3 px-5 flex items-center justify-center rounded-lg font-bold text-base hover:scale-[1.02] active:scale-95 transition-all duration-500 text-[#2D0A1E]"
                            style={{
                              background: 'linear-gradient(135deg, #E6BE8A 0%, #BA8D7E 100%)',
                              boxShadow: '0 0 30px rgba(212, 178, 167, 0.2)'
                            }}
                          >
                            바로 신청하기
                          </button>
                        </div>
                      )
                    }
                  />
                </div>
              </Reveal>
            </section>

            {/* 2. 상품 요약 카드 */}
            <Reveal delayMs={300}>
              <div className="gungjung-glass p-8 md:p-12 mb-20">
                <div className="grid md:grid-cols-2 gap-8 items-center">
                  <div>
                    <h2 className="text-2xl font-bold mb-6 text-white border-l-4 border-[var(--accent-gold)] pl-4">상품 정보</h2>
                    <ul className="space-y-4 text-bd-ivory">
                      <li className="flex justify-between border-b border-[var(--glass-border)] pb-2">
                        <span>가격</span>
                        <span className="text-[var(--accent-gold)] font-bold">{displayEffectivePrice.toLocaleString()}원</span>
                      </li>
                      <li className="flex justify-between border-b border-[var(--glass-border)] pb-2">
                        <span>제공 형식</span>
                        <span>PDF 리포트</span>
                      </li>
                      <li className="flex justify-between border-b border-[var(--glass-border)] pb-2">
                        <span>소요 기간</span>
                        <span>결제 후 2~3일 이내</span>
                      </li>
                    </ul>
                  </div>
                  <div className="detail-glass-card p-6 rounded-xl">
                    <h3 className="text-lg font-bold mb-4 text-[var(--accent-gold-light)]">추천 대상</h3>
                    <ul className="space-y-2 text-sm text-bd-gray">
                      <li className="flex items-start gap-2">
                        <span className="text-[var(--accent-gold)]">•</span>
                        <span>반복되는 연애 패턴이 궁금한 분</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="text-[var(--accent-gold)]">•</span>
                        <span>상대와의 관계 흐름을 알고 싶은 분</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="text-[var(--accent-gold)]">•</span>
                        <span>재회/궁합보다 먼저 나의 연애 구조를 알고 싶은 분</span>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </Reveal>

            {/* 3. 리포트에 포함되는 내용 */}
            <section className="mb-20">
              <Reveal>
                <h2 className="text-3xl font-elegant font-bold text-center mb-12 text-white">
                  리포트 <span style={{ color: 'var(--accent-gold)' }}>구성 안내</span>
                </h2>
                <div className="grid gap-6">
                  {[
                    { title: '타고난 연애 성향', desc: '내가 가진 근본적인 사랑의 에너지와 태도를 분석합니다.' },
                    { title: '반복되는 관계 패턴', desc: '왜 항상 비슷한 문제로 힘들어하는지 무의식의 흐름을 짚어냅니다.' },
                    { title: '내가 끌리는 사람의 유형', desc: '나의 결핍이나 에너지가 무의식적으로 찾는 인연의 특징을 설명합니다.' },
                    { title: '관계에서 무의식적으로 반복하는 선택', desc: '결정적인 순간에 내가 내리는 선택의 이유를 파악합니다.' },
                    { title: '더 나은 관계를 위한 조언', desc: '나의 선천코드를 긍정적으로 활용하여 행복한 연애를 하는 방법을 제안합니다.' },
                  ].map((item, idx) => (
                    <div key={idx} className="gungjung-glass p-6 flex items-start gap-5 group">
                      <div className="w-10 h-10 rounded-full bg-[var(--primary-burgundy)] border border-[var(--accent-gold-soft)] flex items-center justify-center text-[var(--accent-gold)] font-bold shrink-0 group-hover:scale-110 transition-transform">
                        {idx + 1}
                      </div>
                      <div>
                        <h3 className="text-xl font-bold mb-2 text-white">{item.title}</h3>
                        <p className="text-bd-gray leading-relaxed">{item.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </Reveal>
            </section>

            <div className="gold-divider mb-20" />

            {/* 4. 후기 섹션 */}
            <section className="mb-20">
              <Reveal>
                <h2 className="text-3xl font-elegant font-bold text-center mb-12 text-white">생생한 구매 후기</h2>
                <div className="grid md:grid-cols-3 gap-6">
                  {reviews.map((review) => (
                    <div key={review.id} className="gungjung-glass p-6 flex flex-col h-full">
                      <div className="flex gap-1 mb-4 text-[var(--accent-gold)]">
                        {[...Array(5)].map((_, i) => (
                          <i key={i} className="fas fa-star text-xs"></i>
                        ))}
                      </div>
                      <p className="text-bd-gray text-sm leading-relaxed mb-6 flex-grow">"{review.content}"</p>
                      <div className="text-right">
                        <span className="text-xs text-[var(--accent-gold-deep)] font-medium">{review.author}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </Reveal>
            </section>

            {/* 5. FAQ 섹션 */}
            <section className="mb-20">
              <Reveal>
                <h2 className="text-3xl font-elegant font-bold text-center mb-12 text-white">자주 묻는 질문</h2>
                <div className="space-y-4">
                  {faqs.map((faq, idx) => (
                    <details key={idx} className="gungjung-glass group overflow-hidden">
                      <summary className="p-6 cursor-pointer list-none flex justify-between items-center text-white font-medium focus:outline-none">
                        <span>Q. {faq.q}</span>
                        <i className="fas fa-chevron-down text-xs transition-transform group-open:rotate-180"></i>
                      </summary>
                      <div className="px-6 pb-6 text-bd-gray leading-relaxed">
                        A. {faq.a}
                      </div>
                    </details>
                  ))}
                </div>
              </Reveal>
            </section>

            {/* 6. 구매 전 확인사항 */}
            <section className="mb-20">
              <Reveal>
                <div className="gungjung-glass p-8 md:p-12 border-[rgba(212,175,55,0.2)]">
                  <h2 className="text-2xl font-elegant font-bold text-center mb-10 text-[var(--accent-gold)]">
                    구매 전 꼭 확인해주세요
                  </h2>
                  
                  <div className="space-y-10 text-sm md:text-base leading-relaxed">
                    <div className="text-center text-bd-ivory opacity-90 max-w-2xl mx-auto break-keep">
                      <p>백도화의 리포트는 개인 맞춤형으로 제작되는 디지털 콘텐츠입니다.</p>
                      <p className="mt-2">생년월일, 관계 정보, 상담 내용을 바탕으로 개별 해석 및 분석이 진행되므로 일반 상품과 달리 단순 교환 및 환불이 어렵습니다. 신중한 신청 부탁드립니다.</p>
                    </div>

                    <div className="grid md:grid-cols-2 gap-8 pt-8 border-t border-[rgba(212,175,55,0.1)]">
                      <div>
                        <h3 className="text-lg font-bold text-[var(--accent-gold)] mb-4 flex items-center gap-2">
                          <i className="fas fa-check-circle"></i> 환불 가능 안내
                        </h3>
                        <ul className="space-y-2 text-bd-gray text-sm">
                          <li>• 결제 후 작업이 시작되기 전</li>
                          <li>• 중복 결제가 발생한 경우</li>
                          <li>• 시스템 오류로 인해 정상적인 결제가 이루어지지 않은 경우</li>
                        </ul>
                        <p className="mt-4 text-xs text-[var(--accent-gold-soft)]">위 경우 확인 후 전액 환불이 가능합니다.</p>
                      </div>

                      <div>
                        <h3 className="text-lg font-bold text-[#BA8D7E] mb-4 flex items-center gap-2">
                          <i className="fas fa-times-circle"></i> 환불이 어려운 경우
                        </h3>
                        <ul className="space-y-2 text-bd-gray text-sm">
                          <li>• 리포트 제작이 이미 시작된 경우</li>
                          <li>• 리포트 발송이 완료된 경우</li>
                          <li>• 고객의 단순 변심</li>
                          <li>• 개인 맞춤형 제작이 완료된 경우</li>
                        </ul>
                        <p className="mt-4 text-xs text-[#BA8D7E]/60">디지털 콘텐츠 및 맞춤 제작 상품의 특성상 작업이 시작된 이후에는 환불이 제한됩니다.</p>
                      </div>
                    </div>

                    <div className="grid md:grid-cols-2 gap-8 pt-8 border-t border-[rgba(212,175,55,0.1)]">
                      <div>
                        <h3 className="text-lg font-bold text-[var(--accent-gold-light)] mb-4 flex items-center gap-2">
                          <i className="fas fa-clock"></i> 제작 기간 안내
                        </h3>
                        <p className="text-bd-gray text-sm break-keep">
                          리포트는 결제 완료 후 평균 2~3일 이내 순차적으로 제작됩니다. 상황에 따라 일정이 조금 달라질 수 있으며 별도 안내드릴 수 있습니다.
                        </p>
                      </div>

                      <div>
                        <h3 className="text-lg font-bold text-[var(--accent-gold-light)] mb-4 flex items-center gap-2">
                          <i className="fas fa-info-circle"></i> 문의 안내
                        </h3>
                        <p className="text-bd-gray text-sm break-keep">
                          궁금한 사항은 고객센터 또는 문의하기를 통해 편하게 연락 부탁드립니다. 당신의 이야기를 조심스럽고 깊이 있게 읽어드리겠습니다.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </Reveal>
            </section>

            {/* 7. 하단 CTA */}
            <section className="text-center py-20 bg-[rgba(59,15,27,0.2)] rounded-3xl border border-[var(--glass-border)]">
              <Reveal>
                <h2 className="text-2xl md:text-3xl font-elegant font-bold mb-8 text-white">
                  {displayData.name}, 지금 확인해보세요
                </h2>
                <div className="flex flex-col sm:flex-row gap-4 w-full max-w-md mx-auto relative z-10 justify-center">
                  <button 
                    onClick={handleAddToCart}
                    className="flex-1 min-h-[48px] md:min-h-[52px] py-3 px-5 flex items-center justify-center rounded-lg font-bold text-base hover:scale-[1.02] active:scale-95 transition-all duration-300 border border-[#E6BE8A]/30 text-[#E6BE8A] hover:bg-[#E6BE8A]/10 bg-transparent"
                  >
                    장바구니 담기
                  </button>
                  <button 
                    onClick={handlePurchase}
                    className="flex-grow-[1.5] min-h-[48px] md:min-h-[52px] py-3 px-5 flex items-center justify-center rounded-lg font-bold text-base hover:scale-[1.02] active:scale-95 transition-all duration-500 text-[#2D0A1E]"
                    style={{
                      background: 'linear-gradient(135deg, #E6BE8A 0%, #BA8D7E 100%)',
                      boxShadow: '0 0 30px rgba(212, 178, 167, 0.2)'
                    }}
                  >
                    바로 신청하기
                  </button>
                </div>
              </Reveal>
            </section>

            <RecommendedProductsSection productSlug={slug} />

          </div>
        </div>

        <Footer />
      </GlobalBackground>
    </main>
  )
}
