'use client'

import type { CSSProperties, ReactNode } from 'react'

interface ProductPurchaseSectionProps {
  imageNode: ReactNode
  badgeNode?: ReactNode
  titleNode: ReactNode
  descriptionNode?: ReactNode
  priceNode: ReactNode
  optionNode?: ReactNode
  bundleNoticeNode?: ReactNode
  buttonsNode: ReactNode
  cardClassName?: string
  cardStyle?: CSSProperties
  glowNode?: ReactNode
  wrapperClassName?: string
}

export default function ProductPurchaseSection({
  imageNode,
  badgeNode,
  titleNode,
  descriptionNode,
  priceNode,
  optionNode,
  bundleNoticeNode,
  buttonsNode,
  cardClassName = 'rounded-[32px] md:rounded-[40px] p-6 sm:p-8 lg:p-10 border relative overflow-hidden shadow-2xl text-left',
  cardStyle,
  glowNode,
  wrapperClassName = 'w-full max-w-[1280px] mx-auto',
}: ProductPurchaseSectionProps) {
  return (
    <div className={wrapperClassName}>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
        {/* 좌측: 카드 외부 독립 상품 이미지 영역 (권장 세로 3:4 비율 프레임) */}
        <div className="lg:col-span-5 w-full flex justify-center">
          <div className="w-full max-w-[400px] mx-auto">
            {imageNode}
          </div>
        </div>

        {/* 우측: 기존 상품별 카드 디자인을 유지한 구매 영역 */}
        <div className="lg:col-span-7 w-full">
          <div className={cardClassName} style={cardStyle}>
            {glowNode}
            <div className="relative z-10 space-y-5">
              {badgeNode && <div>{badgeNode}</div>}
              {titleNode}
              {descriptionNode}
              {priceNode}
              {optionNode}
              {bundleNoticeNode}
              {buttonsNode}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
