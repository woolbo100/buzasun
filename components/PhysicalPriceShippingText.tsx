'use client'

import { formatPhysicalShippingLabel } from '@/lib/pricing'
import type { LiveProductPriceInfo } from '@/hooks/useLiveProductPrice'

export default function PhysicalPriceShippingText({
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

  if (livePrice.isSaleApplied && finalPrice < finalBasePrice) {
    return (
      <span className="text-xs text-[#EDE6DA]/70 inline-flex items-center gap-1.5 flex-wrap justify-center">
        <span className="line-through text-[#EDE6DA]/40">{finalBasePrice.toLocaleString()}원</span>
        <span className="font-bold text-[#E6BE8A]">{finalPrice.toLocaleString()}원</span>
        <span className="px-1.5 py-0.5 rounded bg-[#6E2334] text-[#FAF8F3] text-[10px] font-bold">
          {livePrice.discountPercent}% OFF
        </span>
        <span className="text-[#EDE6DA]/45">| {shippingLabel}</span>
      </span>
    )
  }

  return (
    <span className="text-xs text-[#EDE6DA]/50">
      {finalPrice.toLocaleString()}원 | {shippingLabel}
    </span>
  )
}
