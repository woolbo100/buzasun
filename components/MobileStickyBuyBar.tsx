'use client'

import React from 'react'

interface MobileStickyBuyBarProps {
  price?: string | number
  onPurchase: (e: React.MouseEvent) => void
  buttonText?: string
  disabled?: boolean
}

/**
 * 모바일 화면 하단에 고정되는 구매 바 컴포넌트
 * - 모바일(md 미만)에서만 표시되며 PC에서는 숨겨집니다.
 * - 아이폰 하단 홈 바(안전 여백)를 자동으로 고려합니다.
 */
export default function MobileStickyBuyBar({
  price,
  onPurchase,
  buttonText = '구매하기 →',
  disabled = false,
}: MobileStickyBuyBarProps) {
  const displayPrice =
    typeof price === 'number'
      ? `${price.toLocaleString()}원`
      : typeof price === 'string' && price.trim()
      ? price
      : ''

  return (
    <>
      {/* 모바일 화면에서 마지막 콘텐츠가 스티키 바에 가려지지 않도록 공간 확보 */}
      <div 
        className="md:hidden w-full pointer-events-none" 
        style={{ height: 'calc(76px + env(safe-area-inset-bottom, 0px))' }} 
        aria-hidden="true" 
      />
      <div
        id="mobile-sticky-buy-bar"
        data-sticky-buy-bar="true"
        className="fixed bottom-0 left-0 right-0 z-50 md:hidden bg-[#241525] border-t border-[#D4B2A7]/30 shadow-[0_-8px_24px_rgba(0,0,0,0.5)] px-5 pt-3"
        style={{
          paddingBottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
        }}
      >
        <div className="flex items-center justify-between gap-4 max-w-md mx-auto">
          {/* 왼쪽: 가격 표시 */}
          <div className="flex items-center">
            <span className="text-xl font-bold font-elegant text-[#FAF6EE] tracking-tight">
              {displayPrice}
            </span>
          </div>

          {/* 오른쪽: 구매 버튼 */}
          <button
            type="button"
            disabled={disabled}
            onClick={disabled ? undefined : onPurchase}
            className={`h-[46px] min-h-[44px] px-6 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-1.5 shadow-md shrink-0 ${
              disabled
                ? 'bg-white/10 text-white/40 cursor-not-allowed'
                : 'bg-[#C49A58] text-[#291B16] hover:bg-[#B38A49] active:scale-[0.98] cursor-pointer'
            }`}
          >
            <span>{disabled ? '판매 중지된 상품' : buttonText}</span>
          </button>
        </div>
      </div>
    </>
  )
}

