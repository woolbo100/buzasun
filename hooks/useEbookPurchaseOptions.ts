'use client'

import { useEffect, useMemo, useState } from 'react'
import type { ClientPurchaseOption } from '@/components/EbookPurchaseSelector'
import type { UnifiedProductOption } from '@/components/ProductOptionDropdown'

export function useEbookPurchaseOptions(
  baseProductId: string,
  fallbackName: string,
  fallbackPrice: number
) {
  const [loading, setLoading] = useState(true)
  const [rawOptions, setRawOptions] = useState<ClientPurchaseOption[]>([])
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
          setRawOptions(json.options)
          const firstAvailable = json.options.find((o: ClientPurchaseOption) => o.available)
          setSelectedId((firstAvailable || json.options[0]).id)
        }
      } catch {
        // 네트워크 일시 오류 시 기본 단품 정보 유지
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadOptions()
    return () => {
      cancelled = true
    }
  }, [baseProductId])

  const dropdownOptions: UnifiedProductOption[] = useMemo(
    () =>
      rawOptions.map((o) => ({
        id: o.id,
        slug: o.slug,
        name: o.name,
        kind: o.type,
        price: o.price,
        basePrice: o.basePrice,
        isSaleApplied: o.isSaleApplied,
        discountPercent: o.discountPercent,
        available: o.available,
        reasonMessage: o.reasonMessage,
        subtitle:
          o.includedEbooks.length > 0
            ? `구성: ${o.includedEbooks.map((e) => e.title).join(' + ')}`
            : null,
        savingsAmount: o.savingsAmount,
        savingsPercent: o.savingsPercent,
      })),
    [rawOptions]
  )

  const activeRaw: ClientPurchaseOption =
    rawOptions.find((o) => o.id === selectedId) ||
    rawOptions[0] || {
      id: baseProductId,
      slug: baseProductId,
      name: fallbackName,
      type: 'digital_ebook',
      price: fallbackPrice,
      isActive: true,
      available: true,
      reasonMessage: null,
      mainImage: null,
      includedEbooks: [],
      sumOfIndividualPrices: fallbackPrice,
      savingsAmount: 0,
    }

  const activeDropdownOption: UnifiedProductOption =
    dropdownOptions.find((o) => o.id === selectedId) || {
      id: activeRaw.id,
      slug: activeRaw.slug,
      name: activeRaw.name,
      kind: activeRaw.type,
      price: activeRaw.price,
      basePrice: activeRaw.basePrice,
      isSaleApplied: activeRaw.isSaleApplied,
      discountPercent: activeRaw.discountPercent,
      available: activeRaw.available,
      reasonMessage: activeRaw.reasonMessage,
      savingsAmount: activeRaw.savingsAmount,
      savingsPercent: activeRaw.savingsPercent,
    }

  return {
    loading,
    rawOptions,
    dropdownOptions,
    showDropdown: dropdownOptions.length > 1,
    selectedId: activeDropdownOption.id,
    setSelectedId,
    activeRaw,
    activeOption: activeDropdownOption,
  }
}
