'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, ChevronRight, ShoppingBag, Sparkles, AlertCircle } from 'lucide-react'
import { addToCart } from '@/hooks/useCart'

export interface ClientPurchaseOption {
  id: string
  slug: string
  name: string
  type: 'digital_ebook' | 'digital_bundle'
  basePrice?: number
  price: number
  salePrice?: number | null
  isSaleApplied?: boolean
  discountPercent?: number
  isActive: boolean
  available: boolean
  reasonMessage: string | null
  mainImage: string | null
  includedEbooks: Array<{
    ebookId: string
    slug: string
    title: string
    singlePrice: number
  }>
  sumOfIndividualPrices: number
  savingsAmount: number
  savingsPercent?: number
}

interface EbookPurchaseSelectorProps {
  baseProductId: string
  fallbackName: string
  fallbackPrice: number
  fallbackImage: string
}

export default function EbookPurchaseSelector({
  baseProductId,
  fallbackName,
  fallbackPrice,
  fallbackImage,
}: EbookPurchaseSelectorProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(true)
  const [options, setOptions] = useState<ClientPurchaseOption[]>([])
  const [selectedId, setSelectedId] = useState<string>('')

  useEffect(() => {
    let cancelled = false
    async function loadOptions() {
      try {
        setLoading(true)
        const res = await fetch(
          `/api/products/ebook-options?productId=${encodeURIComponent(baseProductId)}`,
          { cache: 'no-store' }
        )
        const json = await res.json().catch(() => null)
        if (!cancelled && res.ok && json?.ok && Array.isArray(json.options) && json.options.length > 0) {
          setOptions(json.options)
          const firstAvailable = json.options.find((o: ClientPurchaseOption) => o.available)
          setSelectedId((firstAvailable || json.options[0]).id)
        }
      } catch {
        // 네트워크 일시 오류 시 기본 단품 정보로 안전 표시
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadOptions()
    return () => {
      cancelled = true
    }
  }, [baseProductId])

  const activeOption: ClientPurchaseOption =
    options.find((o) => o.id === selectedId) ||
    options[0] || {
      id: baseProductId,
      slug: baseProductId,
      name: fallbackName,
      type: 'digital_ebook',
      price: fallbackPrice,
      isActive: true,
      available: false,
      reasonMessage: loading ? null : '상품 판매 정보를 확인하는 중입니다.',
      mainImage: fallbackImage,
      includedEbooks: [],
      sumOfIndividualPrices: fallbackPrice,
      savingsAmount: 0,
    }

  const handleBuyNow = () => {
    if (!activeOption.available) {
      alert(activeOption.reasonMessage || '현재 구매할 수 없는 상품입니다.')
      return
    }
    router.push(`/checkout?productId=${encodeURIComponent(activeOption.slug || activeOption.id)}`)
  }

  const handleAddToCart = () => {
    if (!activeOption.available) {
      alert(activeOption.reasonMessage || '현재 장바구니에 담을 수 없는 상품입니다.')
      return
    }
    addToCart({
      id: activeOption.id,
      slug: activeOption.slug,
      name: activeOption.name,
      price: activeOption.price,
      image: activeOption.mainImage || fallbackImage,
      type: activeOption.type,
    })
    alert(`[${activeOption.name}] 상품이 장바구니에 담겼습니다.`)
  }

  return (
    <div className="mt-4 rounded-2xl bg-[#FFFDF8] border border-[#D8C7AE] p-4 sm:p-5 text-[#2B211E] shadow-sm space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold tracking-wider text-[#9B7847] uppercase flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#6E2334]" />
          상품 구성 선택
        </span>
        {options.length > 1 && (
          <span className="text-[11px] font-semibold text-[#6E2334]">
            세트 구성 {options.length - 1}종 이용 가능
          </span>
        )}
      </div>

      {loading ? (
        <p className="text-[13px] text-[#6F6259] animate-pulse py-2">
          실시간 상품 구성과 가격을 불러오는 중입니다...
        </p>
      ) : (
        <div className="space-y-2">
          {options.map((opt) => {
            const isSelected = opt.id === activeOption.id
            const isBundle = opt.type === 'digital_bundle'
            return (
              <button
                key={opt.id}
                type="button"
                disabled={!opt.available}
                onClick={() => setSelectedId(opt.id)}
                className={`w-full text-left rounded-xl border p-3.5 transition-all ${
                  !opt.available
                    ? 'bg-[#F5EFE6]/60 border-[#DED5C5] opacity-65 cursor-not-allowed'
                    : isSelected
                    ? 'bg-[#FAF5EC] border-[#6E2334] ring-1 ring-[#6E2334]'
                    : 'bg-[#FFFFFF] border-[#DED5C5] hover:border-[#C7A97A]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          isSelected && opt.available
                            ? 'bg-[#6E2334] border-[#6E2334] text-white'
                            : 'border-[#C7A97A] bg-white'
                        }`}
                      >
                        {isSelected && opt.available && <Check className="w-2.5 h-2.5" />}
                      </span>
                      <span className="font-bold text-[14px] text-[#2B211E]">{opt.name}</span>
                      {isBundle && opt.savingsAmount > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#6E2334]/10 text-[#6E2334] border border-[#6E2334]/25">
                          {opt.savingsAmount.toLocaleString()}원 절약
                          {opt.savingsPercent ? ` (${opt.savingsPercent}%↓)` : ''}
                        </span>
                      )}
                      {!opt.available && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#2B211E]/10 text-[#5C4D45]">
                          {opt.reasonMessage || '구매 불가'}
                        </span>
                      )}
                    </div>
                    {opt.includedEbooks.length > 0 && (
                      <p className="text-[12px] text-[#6F6259] pl-6">
                        구성: {opt.includedEbooks.map((e) => e.title).join(' + ')}
                      </p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    {opt.isSaleApplied && opt.basePrice && opt.basePrice > opt.price ? (
                      <>
                        <p className="text-[11px] text-[#9A8D84] line-through">
                          {opt.basePrice.toLocaleString()}원
                        </p>
                        <p className="text-[16px] font-bold text-[#6E2334]">
                          {opt.price.toLocaleString()}원
                          {opt.discountPercent ? (
                            <span className="ml-1 text-[11px] text-emerald-700">({opt.discountPercent}%↓)</span>
                          ) : null}
                        </p>
                      </>
                    ) : (
                      <>
                        {isBundle && opt.sumOfIndividualPrices > opt.price && (
                          <p className="text-[11px] text-[#9A8D84] line-through">
                            {opt.sumOfIndividualPrices.toLocaleString()}원
                          </p>
                        )}
                        <p className="text-[16px] font-bold text-[#6E2334]">
                          {opt.price.toLocaleString()}원
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      )}

      {activeOption.type === 'digital_bundle' && (
        <p className="text-[12px] text-[#6F6259] bg-[#F7F3EB] rounded-lg px-3 py-2 border border-[#E5D8C5]">
          안내: 이미 보유 중인 전자책이 포함된 번들을 선택하신 경우, 중복 지급되지 않고 미보유 전자책만 추가됩니다.
        </p>
      )}

      {!loading && !activeOption.available && activeOption.reasonMessage && (
        <div className="flex items-start gap-2 text-[12px] text-[#6E2334] bg-[#6E2334]/5 border border-[#6E2334]/20 rounded-lg px-3 py-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{activeOption.reasonMessage}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
        <button
          type="button"
          onClick={handleAddToCart}
          disabled={loading || !activeOption.available}
          className="py-3 px-4 rounded-xl border border-[#C7A97A] bg-[#FAF5EC] text-[#6E2334] font-bold text-[13px] hover:bg-[#F2E9DA] transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
        >
          <ShoppingBag className="w-4 h-4" />
          <span>장바구니 담기</span>
        </button>
        <button
          type="button"
          onClick={handleBuyNow}
          disabled={loading || !activeOption.available}
          className="flex-1 py-3 px-5 rounded-xl bg-[#6E2334] text-[#FAF8F3] font-bold text-[14px] border border-[#C7A97A] hover:bg-[#5A1B29] transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
        >
          <span>
            {activeOption.name} · {activeOption.price.toLocaleString()}원 구매하기
          </span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}
