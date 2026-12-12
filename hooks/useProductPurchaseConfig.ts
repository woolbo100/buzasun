'use client'

import { useEffect, useMemo, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import {
  addToCart,
  buildCartLineKey,
  setDirectCheckoutItems,
  type CartItem,
} from '@/hooks/useCart'
import { usePreloadedPurchaseConfig } from '@/components/PurchaseConfigPreloadProvider'

export interface PurchaseConfigOption {
  id: string
  groupName: string
  optionName: string
  additionalPrice: number
  isRequired: boolean
  inStock: boolean
  sortOrder: number
}

export interface PurchaseConfigAddon {
  addonId: string
  productId: string
  slug: string
  name: string
  type: string
  mainImage: string | null
  normalPrice: number
  basePrice: number
  addonPrice: number
  savingsAmount: number
  savingsPercent: number
  maxQuantity: number
  notice: string | null
  sortOrder: number
  hasRequiredOption: boolean
  options: PurchaseConfigOption[]
}

export interface PublicPurchaseConfig {
  product: {
    id: string
    slug: string
    name: string
    type: string
    isActive: boolean
    mainImage: string | null
    basePrice: number
    effectivePrice: number
    salePrice: number | null
    isSaleApplied: boolean
    discountPercent: number
  }
  hasConfiguredOptions: boolean
  hasRequiredOption: boolean
  options: PurchaseConfigOption[]
  legacyOptions: Array<{ name?: string; values?: string[] }>
  addons: PurchaseConfigAddon[]
  reportPurchasePolicy: {
    multiReportEnabled?: boolean
    maxReportsPerOrder: number | null
    multiReportNote: string
  }
}

export interface SelectedAddonState {
  addonId: string
  quantity: number
  optionId: string | null
}

export function filterVisibleAddonsPure(
  baseProductType: string,
  addons: PurchaseConfigAddon[],
  multiReportEnabled: boolean
): PurchaseConfigAddon[] {
  if (baseProductType === 'digital_report' && !multiReportEnabled) {
    return addons.filter((a) => a.type !== 'digital_report')
  }
  return addons
}

export function calculatePurchaseSelectionTotalPure(params: {
  baseEffectivePrice: number
  baseOptionDelta: number
  baseQuantity: number
  visibleAddons: PurchaseConfigAddon[]
  selectedAddons: Record<string, SelectedAddonState>
}): number {
  let total = (params.baseEffectivePrice + params.baseOptionDelta) * params.baseQuantity
  for (const addon of params.visibleAddons) {
    const sel = params.selectedAddons[addon.addonId]
    if (!sel) continue
    const opt = sel.optionId ? addon.options.find((o) => o.id === sel.optionId) : null
    const unit = addon.addonPrice + (opt?.additionalPrice || 0)
    total += unit * Math.max(1, sel.quantity)
  }
  return total
}

export function useProductPurchaseConfig(params: {
  slug: string
  fallbackName: string
  fallbackPrice: number
  fallbackImage?: string
  fallbackType?: string
  fallbackCategory?: string
  isActive?: boolean
}) {
  const router = useRouter()
  const preloadedConfig = usePreloadedPurchaseConfig(params.slug)
  const [config, setConfig] = useState<PublicPurchaseConfig | null>(() => preloadedConfig)
  const [loading, setLoading] = useState(() => !preloadedConfig)
  const [fetchError, setFetchError] = useState<string | null>(null)

  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null)
  const [quantity, setQuantity] = useState(1)
  const [selectedAddons, setSelectedAddons] = useState<Record<string, SelectedAddonState>>({})
  const [validationError, setValidationError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    let cancelled = false
    if (preloadedConfig) {
      setConfig(preloadedConfig)
      setLoading(false)
      setFetchError(null)
    }
    async function load() {
      if (!params.slug) {
        setLoading(false)
        return
      }
      try {
        if (!preloadedConfig) {
          setLoading(true)
        }
        setFetchError(null)
        const res = await fetch(`/api/products/${encodeURIComponent(params.slug)}/purchase-config`, {
          cache: 'no-store',
        })
        const json = await res.json().catch(() => null)
        if (cancelled) return
        if (!res.ok || !json?.ok) {
          if (!preloadedConfig) {
            setFetchError(json?.message || '상품 구매 구성을 불러오지 못했습니다.')
          }
          return
        }
        setConfig(json as PublicPurchaseConfig)
      } catch {
        if (!cancelled && !preloadedConfig) {
          setFetchError('네트워크 오류로 상품 구매 구성을 불러오지 못했습니다.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [params.slug, preloadedConfig])

  const multiReportEnabled = Boolean(config?.reportPurchasePolicy?.multiReportEnabled)
  const baseType = config?.product?.type || params.fallbackType || 'digital_report'
  const isPhysical = baseType === 'physical'

  const visibleAddons = useMemo(() => {
    if (!config?.addons) return []
    return filterVisibleAddonsPure(baseType, config.addons, multiReportEnabled)
  }, [config?.addons, baseType, multiReportEnabled])

  const selectedBaseOption = useMemo(() => {
    if (!selectedOptionId || !config?.options) return null
    return config.options.find((o) => o.id === selectedOptionId) || null
  }, [selectedOptionId, config?.options])

  const baseEffectivePrice = config?.product?.effectivePrice ?? params.fallbackPrice
  const baseOptionDelta = selectedBaseOption?.additionalPrice ?? 0
  const effectiveQuantity = isPhysical ? Math.max(1, quantity) : 1

  const totalPrice = useMemo(
    () =>
      calculatePurchaseSelectionTotalPure({
        baseEffectivePrice,
        baseOptionDelta,
        baseQuantity: effectiveQuantity,
        visibleAddons,
        selectedAddons,
      }),
    [baseEffectivePrice, baseOptionDelta, effectiveQuantity, visibleAddons, selectedAddons]
  )

  const selectedAddonCount = useMemo(
    () => visibleAddons.filter((a) => Boolean(selectedAddons[a.addonId])).length,
    [visibleAddons, selectedAddons]
  )

  const selectedReportCount = useMemo(() => {
    let count = baseType === 'digital_report' ? 1 : 0
    for (const a of visibleAddons) {
      if (selectedAddons[a.addonId] && a.type === 'digital_report') {
        count += 1
      }
    }
    return count
  }, [baseType, visibleAddons, selectedAddons])

  const toggleAddon = useCallback((addon: PurchaseConfigAddon) => {
    setValidationError(null)
    setSelectedAddons((prev) => {
      if (prev[addon.addonId]) {
        const next = { ...prev }
        delete next[addon.addonId]
        return next
      }
      if (!multiReportEnabled && addon.type === 'digital_report') {
        const currentReports =
          (baseType === 'digital_report' ? 1 : 0) +
          visibleAddons.filter((a) => Boolean(prev[a.addonId]) && a.type === 'digital_report').length
        if (currentReports >= 1) {
          setValidationError('맞춤형 리포트는 주문당 1종만 구매하실 수 있습니다.')
          return prev
        }
      }
      const firstInStockOpt = addon.options.find((o) => o.inStock) || null
      return {
        ...prev,
        [addon.addonId]: {
          addonId: addon.addonId,
          quantity: 1,
          optionId: addon.options.length === 1 && firstInStockOpt ? firstInStockOpt.id : null,
        },
      }
    })
  }, [multiReportEnabled, baseType, visibleAddons])

  const setAddonOption = useCallback((addonId: string, optionId: string | null) => {
    setValidationError(null)
    setSelectedAddons((prev) => {
      const cur = prev[addonId]
      if (!cur) return prev
      return { ...prev, [addonId]: { ...cur, optionId } }
    })
  }, [])

  const setAddonQuantity = useCallback((addonId: string, nextQty: number, maxQty: number) => {
    setValidationError(null)
    const clamped = Math.max(1, Math.min(maxQty, nextQty))
    setSelectedAddons((prev) => {
      const cur = prev[addonId]
      if (!cur) return prev
      return { ...prev, [addonId]: { ...cur, quantity: clamped } }
    })
  }, [])

  const validateSelection = useCallback((): string | null => {
    if (fetchError) {
      return '상품 정보를 불러오지 못해 구매할 수 없습니다. 페이지를 새로고침해 주세요.'
    }
    if (config && !config.product.isActive) {
      return '현재 판매 중지된 상품입니다.'
    }
    if (config?.hasConfiguredOptions) {
      if (config.hasRequiredOption && !selectedOptionId) {
        return '필수 옵션을 먼저 선택해 주세요.'
      }
      if (selectedBaseOption && !selectedBaseOption.inStock) {
        return '선택하신 옵션은 현재 품절되었습니다.'
      }
    }
    if (selectedReportCount > 1 && !multiReportEnabled) {
      return '맞춤형 리포트는 주문당 1종만 구매하실 수 있습니다.'
    }
    for (const addon of visibleAddons) {
      const sel = selectedAddons[addon.addonId]
      if (!sel) continue
      if (addon.hasRequiredOption && !sel.optionId) {
        return `추가 구매 상품(${addon.name})의 필수 옵션을 선택해 주세요.`
      }
      if (sel.optionId) {
        const opt = addon.options.find((o) => o.id === sel.optionId)
        if (!opt || !opt.inStock) {
          return `추가 구매 상품(${addon.name})의 선택한 옵션은 현재 품절되었습니다.`
        }
      }
    }
    return null
  }, [
    fetchError,
    config,
    selectedOptionId,
    selectedBaseOption,
    selectedReportCount,
    multiReportEnabled,
    visibleAddons,
    selectedAddons,
  ])

  const buildCartItems = useCallback((): CartItem[] => {
    const prod = config?.product
    const baseId = prod?.id || params.slug
    const baseSlug = prod?.slug || params.slug
    const baseName = prod?.name || params.fallbackName
    const baseImage = prod?.mainImage || params.fallbackImage || '/image/product-love-report.png'
    const baseOptionLabel = selectedBaseOption
      ? `${selectedBaseOption.groupName}: ${selectedBaseOption.optionName}`
      : undefined
    const baseUnitPrice = baseEffectivePrice + baseOptionDelta

    const baseLineKey = buildCartLineKey({
      slug: baseSlug,
      option: baseOptionLabel,
      optionId: selectedBaseOption?.id,
      isAddon: false,
    })

    const result: CartItem[] = [
      {
        id: baseId,
        slug: baseSlug,
        name: baseName,
        price: baseUnitPrice,
        quantity: effectiveQuantity,
        option: baseOptionLabel,
        optionId: selectedBaseOption?.id,
        optionPriceDelta: baseOptionDelta,
        isAddon: false,
        originalPrice: baseEffectivePrice,
        cartLineKey: baseLineKey,
        selected: true,
        image: baseImage,
        type: baseType,
        category: params.fallbackCategory,
      },
    ]

    for (const addon of visibleAddons) {
      const sel = selectedAddons[addon.addonId]
      if (!sel) continue
      const addonOpt = sel.optionId ? addon.options.find((o) => o.id === sel.optionId) : null
      const addonOptLabel = addonOpt ? `${addonOpt.groupName}: ${addonOpt.optionName}` : undefined
      const addonOptDelta = addonOpt?.additionalPrice || 0
      const addonUnitPrice = addon.addonPrice + addonOptDelta
      const addonLineKey = buildCartLineKey({
        slug: addon.slug,
        option: addonOptLabel,
        optionId: addonOpt?.id,
        isAddon: true,
        parentProductId: baseId,
        parentCartLineKey: baseLineKey,
      })

      result.push({
        id: addon.productId,
        slug: addon.slug,
        name: addon.name,
        price: addonUnitPrice,
        quantity: addon.type === 'digital_report' ? 1 : Math.max(1, sel.quantity),
        option: addonOptLabel,
        optionId: addonOpt?.id,
        optionPriceDelta: addonOptDelta,
        isAddon: true,
        parentProductId: baseId,
        parentCartLineKey: baseLineKey,
        addonId: addon.addonId,
        originalPrice: addon.normalPrice,
        cartLineKey: addonLineKey,
        selected: true,
        image: addon.mainImage || '/image/product-love-report.png',
        type: addon.type,
      })
    }

    return result
  }, [
    config?.product,
    params.slug,
    params.fallbackName,
    params.fallbackImage,
    params.fallbackCategory,
    selectedBaseOption,
    baseEffectivePrice,
    baseOptionDelta,
    effectiveQuantity,
    baseType,
    visibleAddons,
    selectedAddons,
  ])

  const hasCustomSelection =
    Boolean(selectedBaseOption) || selectedAddonCount > 0 || effectiveQuantity > 1

  const handleAddToCart = useCallback((): boolean => {
    if (isSubmitting) return false
    const err = validateSelection()
    if (err) {
      setValidationError(err)
      return false
    }
    setIsSubmitting(true)
    try {
      const items = buildCartItems()
      for (const item of items) {
        const { quantity: qty, ...rest } = item
        addToCart(rest, qty)
      }
      setValidationError(null)
      return true
    } finally {
      setIsSubmitting(false)
    }
  }, [isSubmitting, validateSelection, buildCartItems])

  const handleBuyNow = useCallback((): boolean => {
    if (isSubmitting) return false
    const err = validateSelection()
    if (err) {
      setValidationError(err)
      return false
    }
    setIsSubmitting(true)
    try {
      setValidationError(null)
      if (!hasCustomSelection && !config?.hasConfiguredOptions) {
        router.push(`/checkout?productId=${encodeURIComponent(config?.product?.slug || params.slug)}`)
        return true
      }
      // 안 A: 기존 장바구니 상품 및 선택 상태를 전혀 건드리지 않고 선택한 구성만 직접 결제
      const items = buildCartItems()
      setDirectCheckoutItems(items)
      router.push('/checkout?mode=direct')
      return true
    } finally {
      setIsSubmitting(false)
    }
  }, [
    isSubmitting,
    validateSelection,
    hasCustomSelection,
    config?.hasConfiguredOptions,
    config?.product?.slug,
    params.slug,
    buildCartItems,
    router,
  ])

  return {
    config,
    loading,
    fetchError,
    isActive: params.isActive === false ? false : config ? config.product.isActive : true,
    hasConfiguredOptions: Boolean(config?.hasConfiguredOptions && (config?.options?.length || 0) > 0),
    visibleAddons,
    selectedOptionId,
    setSelectedOptionId: (id: string | null) => {
      setValidationError(null)
      setSelectedOptionId(id)
    },
    selectedBaseOption,
    quantity: effectiveQuantity,
    setQuantity: (q: number) => setQuantity(Math.max(1, Math.min(99, q))),
    isPhysical,
    selectedAddons,
    selectedAddonCount,
    selectedReportCount,
    multiReportEnabled,
    toggleAddon,
    setAddonOption,
    setAddonQuantity,
    totalPrice,
    hasCustomSelection,
    validationError,
    isSubmitting,
    validateSelection,
    handleAddToCart,
    handleBuyNow,
  }
}
