'use client'

import { useEffect, useState } from 'react'

export interface LiveProductPriceInfo {
  basePrice: number
  effectivePrice: number
  isSaleApplied: boolean
  discountPercent: number
}

export function useLiveProductPrice(
  productId: string,
  fallbackPrice: number
): LiveProductPriceInfo {
  const [info, setInfo] = useState<LiveProductPriceInfo>({
    basePrice: fallbackPrice,
    effectivePrice: fallbackPrice,
    isSaleApplied: false,
    discountPercent: 0,
  })

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const res = await fetch(
          `/api/products/availability?productId=${encodeURIComponent(productId)}`,
          { cache: 'no-store' }
        )
        const json = await res.json().catch(() => null)
        if (!cancelled && res.ok && json?.product) {
          const p = json.product
          const basePrice = Number(p.base_price ?? p.price ?? fallbackPrice)
          const effectivePrice = Number(p.price ?? fallbackPrice)
          const isSaleApplied = Boolean(p.is_sale_active) && effectivePrice < basePrice
          const discountPercent = Number(p.discount_percent ?? 0)
          setInfo({ basePrice, effectivePrice, isSaleApplied, discountPercent })
        }
      } catch {
        // 네트워크 오류 시 기본 가격 유지
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [productId, fallbackPrice])

  return info
}
