'use client'

import { useEffect, useState } from 'react'
import { DEFAULT_SHIPPING_POLICY, type ShippingPolicy } from '@/lib/pricing'

export interface LiveProductPriceInfo {
  loading: boolean
  basePrice: number
  effectivePrice: number
  isSaleApplied: boolean
  discountPercent: number
  shippingPolicy: ShippingPolicy
}

export function useLiveProductPrice(
  productId: string,
  fallbackPrice: number
): LiveProductPriceInfo {
  const [info, setInfo] = useState<LiveProductPriceInfo>({
    loading: true,
    basePrice: fallbackPrice,
    effectivePrice: fallbackPrice,
    isSaleApplied: false,
    discountPercent: 0,
    shippingPolicy: DEFAULT_SHIPPING_POLICY,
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
          const shippingPolicy: ShippingPolicy = json.shippingPolicy ?? DEFAULT_SHIPPING_POLICY
          setInfo({
            loading: false,
            basePrice,
            effectivePrice,
            isSaleApplied,
            discountPercent,
            shippingPolicy,
          })
        } else if (!cancelled) {
          setInfo((prev) => ({ ...prev, loading: false }))
        }
      } catch {
        if (!cancelled) {
          setInfo((prev) => ({ ...prev, loading: false }))
        }
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [productId, fallbackPrice])

  return info
}
