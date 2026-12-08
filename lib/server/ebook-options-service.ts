if (typeof window !== 'undefined') {
  throw new Error('lib/server/ebook-options-service must only be used on the server')
}

import { resolveEffectiveProductPricing, type SaleStatus } from '../pricing'

export interface EbookOptionProductRecord {
  id: string
  slug: string | null
  product_id: string | null
  name: string
  type: string
  price: number
  sale_price?: number | null
  is_sale_active?: boolean | null
  sale_start_at?: string | null
  sale_end_at?: string | null
  is_active: boolean
  main_image: string | null
}

export interface EbookFileMappingRecord {
  id: string
  slug: string
  product_id: string | null
  title: string
  is_active: boolean
}

export interface BundleMappingRecord {
  bundle_product_id: string
  ebook_id: string
}

export interface CustomerPurchaseOption {
  id: string
  slug: string
  name: string
  type: 'digital_ebook' | 'digital_bundle'
  basePrice: number
  price: number
  salePrice: number | null
  isSaleApplied: boolean
  saleStatus: SaleStatus
  discountPercent: number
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
  savingsPercent: number
}

export interface EbookOptionsResult {
  ok: boolean
  baseProduct: CustomerPurchaseOption | null
  options: CustomerPurchaseOption[]
}

export interface EbookOptionsRepo {
  findProductByIdentifier(identifier: string): Promise<EbookOptionProductRecord | null>
  listAllEbookAndBundleProducts(): Promise<EbookOptionProductRecord[]>
  listAllEbooks(): Promise<EbookFileMappingRecord[]>
  listAllBundleMappings(): Promise<BundleMappingRecord[]>
}

export async function getEbookPurchaseOptions(
  repo: EbookOptionsRepo,
  identifier: string
): Promise<EbookOptionsResult> {
  const cleanId = identifier.trim()
  if (!cleanId) {
    return { ok: false, baseProduct: null, options: [] }
  }

  const base = await repo.findProductByIdentifier(cleanId)
  if (!base) {
    return { ok: false, baseProduct: null, options: [] }
  }

  const [allProducts, allEbooks, allMappings] = await Promise.all([
    repo.listAllEbookAndBundleProducts(),
    repo.listAllEbooks(),
    repo.listAllBundleMappings(),
  ])

  const productById = new Map<string, EbookOptionProductRecord>()
  for (const p of allProducts) {
    productById.set(p.id, p)
  }

  const ebookById = new Map<string, EbookFileMappingRecord>()
  const ebookByProductId = new Map<string, EbookFileMappingRecord>()
  for (const e of allEbooks) {
    ebookById.set(e.id, e)
    if (e.product_id) {
      ebookByProductId.set(e.product_id, e)
    }
  }

  const baseEbook = ebookByProductId.get(base.id) ?? null
  const basePricing = resolveEffectiveProductPricing(base)
  const baseSinglePrice = basePricing.effectivePrice
  const baseAvailable =
    Boolean(base.is_active) &&
    Number.isInteger(baseSinglePrice) &&
    baseSinglePrice > 0 &&
    Boolean(baseEbook && baseEbook.is_active)

  let baseReason: string | null = null
  if (!base.is_active) {
    baseReason = '현재 판매 중지된 상품입니다.'
  } else if (!baseEbook || !baseEbook.is_active) {
    baseReason = '전자책 PDF 등록 준비 중인 상품입니다.'
  }

  const singleOption: CustomerPurchaseOption = {
    id: base.id,
    slug: base.slug || base.product_id?.trim() || base.id,
    name: base.name.trim(),
    type: 'digital_ebook',
    basePrice: basePricing.basePrice,
    price: baseSinglePrice,
    salePrice: basePricing.salePrice,
    isSaleApplied: basePricing.isSaleApplied,
    saleStatus: basePricing.saleStatus,
    discountPercent: basePricing.discountPercent,
    isActive: Boolean(base.is_active),
    available: baseAvailable,
    reasonMessage: baseReason,
    mainImage: base.main_image,
    includedEbooks: baseEbook
      ? [
          {
            ebookId: baseEbook.id,
            slug: baseEbook.slug,
            title: baseEbook.title,
            singlePrice: baseSinglePrice,
          },
        ]
      : [],
    sumOfIndividualPrices: baseSinglePrice,
    savingsAmount: 0,
    savingsPercent: 0,
  }

  const options: CustomerPurchaseOption[] = [singleOption]

  if (baseEbook) {
    const mappingsByBundle = new Map<string, string[]>()
    for (const m of allMappings) {
      const list = mappingsByBundle.get(m.bundle_product_id) ?? []
      list.push(m.ebook_id)
      mappingsByBundle.set(m.bundle_product_id, list)
    }

    for (const prod of allProducts) {
      if (prod.type !== 'bundle' && prod.type !== 'digital_bundle') continue
      const ebookIds = mappingsByBundle.get(prod.id) ?? []
      if (!ebookIds.includes(baseEbook.id)) continue

      const includedEbooks: CustomerPurchaseOption['includedEbooks'] = []
      let hasInactiveOrMissingEbook = false
      for (const eid of ebookIds) {
        const eb = ebookById.get(eid)
        if (!eb || !eb.is_active) {
          hasInactiveOrMissingEbook = true
          continue
        }
        const singleProd = eb.product_id ? productById.get(eb.product_id) : undefined
        const singlePrice = singleProd ? resolveEffectiveProductPricing(singleProd).effectivePrice : 0
        includedEbooks.push({
          ebookId: eb.id,
          slug: eb.slug,
          title: eb.title,
          singlePrice,
        })
      }

      const bundlePricing = resolveEffectiveProductPricing(prod)
      const bundlePrice = bundlePricing.effectivePrice
      const sumIndividual = includedEbooks.reduce((s, item) => s + item.singlePrice, 0)
      const savingsAmount = sumIndividual > bundlePrice ? sumIndividual - bundlePrice : 0
      const savingsPercent =
        savingsAmount > 0 && sumIndividual > 0
          ? Math.max(1, Math.round((savingsAmount / sumIndividual) * 100))
          : 0

      let bundleReason: string | null = null
      if (!prod.is_active) {
        bundleReason = '현재 판매 중지된 번들입니다.'
      } else if (includedEbooks.length === 0 || hasInactiveOrMissingEbook) {
        bundleReason = '포함된 전자책 파일 준비 중으로 현재 구매할 수 없습니다.'
      }

      options.push({
        id: prod.id,
        slug: prod.slug || prod.product_id?.trim() || prod.id,
        name: prod.name.trim(),
        type: 'digital_bundle',
        basePrice: bundlePricing.basePrice,
        price: bundlePrice,
        salePrice: bundlePricing.salePrice,
        isSaleApplied: bundlePricing.isSaleApplied,
        saleStatus: bundlePricing.saleStatus,
        discountPercent: bundlePricing.discountPercent,
        isActive: Boolean(prod.is_active),
        available: Boolean(prod.is_active) && bundlePrice > 0 && includedEbooks.length > 0 && !hasInactiveOrMissingEbook,
        reasonMessage: bundleReason,
        mainImage: prod.main_image,
        includedEbooks,
        sumOfIndividualPrices: sumIndividual,
        savingsAmount,
        savingsPercent,
      })
    }
  }

  return {
    ok: true,
    baseProduct: singleOption,
    options,
  }
}
