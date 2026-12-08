'use client'

import React from 'react'
import { formatPhysicalShippingLabel } from '@/lib/pricing'
import type { LiveProductPriceInfo } from '@/hooks/useLiveProductPrice'
import type { OptionDropdownTheme } from '@/components/ProductOptionDropdown'

/**
 * 백도화 실물 상품 전용 공통 구매 카드 스타일 (연애비급 로즈 플럼 · 피치 핑크 · 샴페인 골드 기반)
 */
export const PHYSICAL_CARD_CLASS =
  'w-full rounded-[32px] md:rounded-[40px] p-6 sm:p-8 lg:p-10 border border-[#D4B2A7]/40 text-left relative shadow-2xl'

export const PHYSICAL_CARD_STYLE: React.CSSProperties = {
  background:
    'radial-gradient(ellipse at 50% 0%, rgba(139, 38, 62, 0.35) 0%, rgba(74, 35, 43, 0.3) 50%, rgba(10, 5, 20, 0.95) 100%)',
  boxShadow: '0 0 60px rgba(186, 141, 126, 0.22)',
}

export const PHYSICAL_BADGE_CLASS =
  'inline-flex items-center justify-center py-[5px] px-[12px] rounded-[6px] bg-[#87465B]/85 border border-[#D5AFAD]/70 text-[#FFF1E9] text-xs font-bold tracking-wider whitespace-nowrap'

export const PHYSICAL_CART_BTN_CLASS =
  'flex-1 min-h-[48px] md:min-h-[52px] py-3 px-5 rounded-xl font-elegant font-medium text-sm md:text-base border border-[#E6BE8A]/55 text-[#E6BE8A] hover:bg-[#E6BE8A]/10 hover:border-[#E6BE8A]/85 transition-all duration-300 shrink-0 whitespace-nowrap flex items-center justify-center order-2 sm:order-1 disabled:opacity-50 disabled:cursor-not-allowed'

export const PHYSICAL_BUY_BTN_CLASS =
  'flex-grow-[1.4] min-h-[48px] md:min-h-[52px] py-3 px-6 rounded-xl font-elegant font-bold text-sm md:text-base hover:scale-[1.01] active:scale-95 transition-all duration-300 flex items-center justify-center gap-2 text-[#FAF6EE] shadow-[0_4px_20px_rgba(125,73,84,0.35)] hover:shadow-[0_0_30px_rgba(181,121,135,0.45)] hover:brightness-110 order-1 sm:order-2 disabled:opacity-50 disabled:cursor-not-allowed'

export const PHYSICAL_BUY_BTN_STYLE: React.CSSProperties = {
  background: 'linear-gradient(135deg, #B57987 0%, #7D4954 100%)',
  border: '1px solid rgba(229, 196, 187, 0.5)',
}

export const PHYSICAL_DROPDOWN_THEME: OptionDropdownTheme = {
  triggerBg: 'rgba(255, 255, 255, 0.05)',
  triggerBorder: 'rgba(212, 178, 167, 0.4)',
  menuBg: '#1B0B1E',
  selectedBg: 'rgba(135, 70, 91, 0.28)',
  selectedBorder: 'rgba(229, 196, 187, 0.65)',
  accentText: '#E5C4BB',
  textPrimary: '#FAF7F2',
  textMuted: 'rgba(237, 230, 218, 0.65)',
  badgeBg: '#87465B',
  badgeText: '#FFF1E9',
  badgeBorder: '#D5AFAD',
  radioSelectedBg: '#B57987',
  radioBorder: 'rgba(229, 196, 187, 0.55)',
}

/**
 * 실물 상품 공통 가격 + 할인 + 배송비 표시 블록 (샴페인 골드 강조)
 */
export function PhysicalPriceDisplay({
  livePrice,
  extraPriceDiff = 0,
}: {
  livePrice: LiveProductPriceInfo
  extraPriceDiff?: number
}) {
  const safeDiff = Number.isFinite(extraPriceDiff) ? Math.trunc(extraPriceDiff) : 0
  const finalPrice = Math.max(0, livePrice.effectivePrice + safeDiff)
  const finalBasePrice = Math.max(0, livePrice.basePrice + safeDiff)
  const shippingLabel = formatPhysicalShippingLabel(finalPrice, livePrice.shippingPolicy)

  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-baseline gap-3 flex-wrap">
        <span className="text-3xl md:text-4xl font-elegant font-bold text-[#E6BE8A] tracking-tight">
          {finalPrice.toLocaleString()}원
        </span>
        {livePrice.isSaleApplied && finalPrice < finalBasePrice && (
          <>
            <span className="text-sm md:text-base text-[#EDE6DA]/40 line-through">
              정가 {finalBasePrice.toLocaleString()}원
            </span>
            <span className="inline-flex items-center justify-center py-[4px] px-[10px] rounded-[6px] bg-[#87465B] border border-[#D5AFAD] text-[#FFF1E9] text-xs font-bold whitespace-nowrap">
              {livePrice.discountPercent}% OFF
            </span>
          </>
        )}
      </div>
      <p className="text-xs sm:text-sm text-[#E5C4BB]/80 font-medium">
        배송 안내: {shippingLabel}
      </p>
    </div>
  )
}
