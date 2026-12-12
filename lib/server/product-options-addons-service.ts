import { resolveEffectiveProductPricing } from '../pricing'
import { createSupabaseAdminClient } from './supabase-admin'
import { isMultiReportPurchaseActive } from './report-fulfillment-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/product-options-addons-service must only be used on the server')
}

export class ProductOptionAddonError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, status: number, message: string) {
    super(message)
    this.code = code
    this.status = status
  }
}

export interface ProductOptionRecord {
  id: string
  product_id: string
  group_name: string
  option_name: string
  additional_price: number
  is_required: boolean
  is_active: boolean
  sort_order: number
  stock_quantity: number | null
}

export interface ProductAddonRecord {
  id: string
  base_product_id: string
  addon_product_id: string
  addon_price: number
  is_active: boolean
  sort_order: number
  notice: string | null
  max_quantity: number
}

export interface AdminProductOptionInput {
  id?: string | null
  group_name: string
  option_name: string
  additional_price: number
  is_required?: boolean
  is_active?: boolean
  sort_order?: number
  stock_quantity?: number | null
}

export interface AdminProductAddonInput {
  id?: string | null
  addon_product_id: string
  addon_price: number
  is_active?: boolean
  sort_order?: number
  notice?: string | null
  max_quantity?: number
}

export interface ResolvedOptionSelection {
  optionId: string | null
  optionName: string | null
  optionPriceDelta: number
}

/**
 * 관리자 상품 옵션 저장 전 검증
 * - 추가 금액은 0원 이상 정수만 허용
 * - 1개 상품 내 단일 옵션 그룹 정책을 강제해 주문 저장(option_id 1건)과 불일치가 생기지 않도록 보호
 */
export function validateAdminProductOptions(
  inputs: AdminProductOptionInput[]
): Array<{
  id?: string
  group_name: string
  option_name: string
  additional_price: number
  is_required: boolean
  is_active: boolean
  sort_order: number
  stock_quantity: number | null
}> {
  if (!Array.isArray(inputs)) {
    throw new ProductOptionAddonError('INVALID_OPTIONS_ARRAY', 400, '옵션 목록 형식이 올바르지 않습니다.')
  }

  const groupNames = new Set<string>()
  const seenLabels = new Set<string>()
  const normalized: Array<{
    id?: string
    group_name: string
    option_name: string
    additional_price: number
    is_required: boolean
    is_active: boolean
    sort_order: number
    stock_quantity: number | null
  }> = []

  for (let i = 0; i < inputs.length; i++) {
    const raw = inputs[i]
    const groupName = typeof raw?.group_name === 'string' ? raw.group_name.trim() : ''
    const optionName = typeof raw?.option_name === 'string' ? raw.option_name.trim() : ''
    const additionalPrice = Number(raw?.additional_price ?? 0)
    const sortOrder = raw?.sort_order !== undefined ? Number(raw.sort_order) : (i + 1) * 10
    const stockQty =
      raw?.stock_quantity === undefined || raw?.stock_quantity === null || String(raw.stock_quantity) === ''
        ? null
        : Number(raw.stock_quantity)

    if (!groupName || groupName.length > 80) {
      throw new ProductOptionAddonError('INVALID_OPTION_GROUP', 400, '옵션 그룹명을 1~80자 이내로 입력해 주세요.')
    }
    if (!optionName || optionName.length > 120) {
      throw new ProductOptionAddonError('INVALID_OPTION_NAME', 400, '옵션 항목명을 1~120자 이내로 입력해 주세요.')
    }
    if (!Number.isInteger(additionalPrice) || additionalPrice < 0) {
      throw new ProductOptionAddonError(
        'INVALID_OPTION_PRICE',
        400,
        '옵션 추가 금액은 0원 이상의 정수만 허용됩니다.'
      )
    }
    if (!Number.isInteger(sortOrder) || sortOrder < 0) {
      throw new ProductOptionAddonError('INVALID_SORT_ORDER', 400, '노출 순서는 0 이상의 정수여야 합니다.')
    }
    if (stockQty !== null && (!Number.isInteger(stockQty) || stockQty < 0)) {
      throw new ProductOptionAddonError('INVALID_STOCK_QUANTITY', 400, '재고 수량은 비워두거나 0 이상의 정수여야 합니다.')
    }

    groupNames.add(groupName)
    if (groupNames.size > 1) {
      throw new ProductOptionAddonError(
        'MULTIPLE_OPTION_GROUPS_UNSUPPORTED',
        400,
        '현재 상품당 1개의 옵션 그룹만 지원합니다. 동일한 옵션 그룹명으로 항목을 구성해 주세요.'
      )
    }

    const dupKey = `${groupName.toLowerCase()}::${optionName.toLowerCase()}`
    if (seenLabels.has(dupKey)) {
      throw new ProductOptionAddonError('DUPLICATE_OPTION_NAME', 400, `중복된 옵션 항목명이 있습니다: ${optionName}`)
    }
    seenLabels.add(dupKey)

    normalized.push({
      ...(typeof raw?.id === 'string' && raw.id.trim() ? { id: raw.id.trim() } : {}),
      group_name: groupName,
      option_name: optionName,
      additional_price: additionalPrice,
      is_required: raw?.is_required !== false,
      is_active: raw?.is_active !== false,
      sort_order: sortOrder,
      stock_quantity: stockQty,
    })
  }

  return normalized
}

/**
 * 관리자 추가 구매 상품 연결 저장 전 검증
 * - 자기 자신 연결 차단, 중복 상품 연결 차단, 전용가 1원 이상 정수 강제
 */
export function validateAdminProductAddons(
  baseProductId: string,
  inputs: AdminProductAddonInput[]
): Array<{
  id?: string
  base_product_id: string
  addon_product_id: string
  addon_price: number
  is_active: boolean
  sort_order: number
  notice: string | null
  max_quantity: number
}> {
  if (!Array.isArray(inputs)) {
    throw new ProductOptionAddonError('INVALID_ADDONS_ARRAY', 400, '추가 구매 목록 형식이 올바르지 않습니다.')
  }

  const seenTargets = new Set<string>()
  const normalized: Array<{
    id?: string
    base_product_id: string
    addon_product_id: string
    addon_price: number
    is_active: boolean
    sort_order: number
    notice: string | null
    max_quantity: number
  }> = []

  for (let i = 0; i < inputs.length; i++) {
    const raw = inputs[i]
    const targetId = typeof raw?.addon_product_id === 'string' ? raw.addon_product_id.trim() : ''
    const addonPrice = Number(raw?.addon_price)
    const sortOrder = raw?.sort_order !== undefined ? Number(raw.sort_order) : (i + 1) * 10
    const maxQty = raw?.max_quantity !== undefined ? Number(raw.max_quantity) : 1
    const notice =
      typeof raw?.notice === 'string' && raw.notice.trim() ? raw.notice.trim().slice(0, 300) : null

    if (!targetId) {
      throw new ProductOptionAddonError('MISSING_ADDON_PRODUCT_ID', 400, '추가 구매 대상 상품을 선택해 주세요.')
    }
    if (targetId === baseProductId) {
      throw new ProductOptionAddonError(
        'SELF_ADDON_FORBIDDEN',
        400,
        '자기 자신을 추가 구매 상품으로 연결할 수 없습니다.'
      )
    }
    if (seenTargets.has(targetId)) {
      throw new ProductOptionAddonError(
        'DUPLICATE_ADDON_PRODUCT',
        400,
        '동일한 상품이 추가 구매 목록에 중복 등록되었습니다.'
      )
    }
    seenTargets.add(targetId)

    if (!Number.isInteger(addonPrice) || addonPrice <= 0) {
      throw new ProductOptionAddonError(
        'INVALID_ADDON_PRICE',
        400,
        '추가 구매 전용 가격은 1원 이상의 정수여야 합니다.'
      )
    }
    if (!Number.isInteger(sortOrder) || sortOrder < 0) {
      throw new ProductOptionAddonError('INVALID_SORT_ORDER', 400, '노출 순서는 0 이상의 정수여야 합니다.')
    }
    if (!Number.isInteger(maxQty) || maxQty < 1 || maxQty > 99) {
      throw new ProductOptionAddonError('INVALID_MAX_QUANTITY', 400, '최대 구매 수량은 1~99 사이의 정수여야 합니다.')
    }

    normalized.push({
      ...(typeof raw?.id === 'string' && raw.id.trim() ? { id: raw.id.trim() } : {}),
      base_product_id: baseProductId,
      addon_product_id: targetId,
      addon_price: addonPrice,
      is_active: raw?.is_active !== false,
      sort_order: sortOrder,
      notice,
      max_quantity: maxQty,
    })
  }

  return normalized
}

/**
 * 상품 옵션 선택 검증 (신규 product_options 우선, 미존재 시에만 기존 products.options JSONB 호환)
 * - 신규 product_options가 1건 이상 등록된 상품은 모두 비활성이더라도 기존 JSONB 옵션으로 임의 폴백하지 않는다.
 */
export function resolveProductOptionChoice(params: {
  productName: string
  productId: string
  productOptions: ProductOptionRecord[]
  legacyJsonbOptions?: unknown
  selectedOptionId?: string | null
  selectedOptionName?: string | null
  quantity: number
}): ResolvedOptionSelection {
  const { productName, productId, productOptions, legacyJsonbOptions, selectedOptionId, selectedOptionName, quantity } =
    params
  const cleanOptId = typeof selectedOptionId === 'string' && selectedOptionId.trim() ? selectedOptionId.trim() : null
  const cleanOptName =
    typeof selectedOptionName === 'string' && selectedOptionName.trim()
      ? selectedOptionName.trim().slice(0, 120)
      : null

  // 1) 신규 product_options가 설정된 상품
  if (productOptions.length > 0) {
    const hasRequired = productOptions.some((o) => o.is_required)
    const activeOptions = productOptions.filter((o) => o.is_active)

    if (!cleanOptId) {
      if (hasRequired) {
        if (activeOptions.length === 0) {
          throw new ProductOptionAddonError(
            'ALL_OPTIONS_SOLD_OUT',
            422,
            `${productName} 상품은 현재 선택 가능한 옵션이 모두 품절/비활성 상태입니다.`
          )
        }
        throw new ProductOptionAddonError(
          'REQUIRED_OPTION_MISSING',
          400,
          `${productName} 상품의 필수 옵션을 선택해 주세요.`
        )
      }
      return { optionId: null, optionName: null, optionPriceDelta: 0 }
    }

    const matched = productOptions.find((o) => o.id === cleanOptId && o.product_id === productId)
    if (!matched) {
      throw new ProductOptionAddonError(
        'INVALID_OPTION_ID',
        400,
        `${productName} 상품에 존재하지 않는 옵션입니다.`
      )
    }
    if (!matched.is_active) {
      throw new ProductOptionAddonError(
        'INACTIVE_OPTION',
        422,
        `${productName} 상품의 선택한 옵션(${matched.option_name})은 현재 품절 또는 비활성 상태입니다.`
      )
    }
    if (matched.stock_quantity !== null && matched.stock_quantity < quantity) {
      throw new ProductOptionAddonError(
        'OPTION_OUT_OF_STOCK',
        422,
        `${productName} 상품의 선택한 옵션(${matched.option_name}) 재고가 부족합니다.`
      )
    }

    const formattedName = `${matched.group_name}: ${matched.option_name}`.slice(0, 120)
    return {
      optionId: matched.id,
      optionName: formattedName,
      optionPriceDelta: matched.additional_price,
    }
  }

  // 2) 신규 product_options가 없는 경우 기존 products.options JSONB 호환
  if (cleanOptId) {
    throw new ProductOptionAddonError(
      'UNEXPECTED_OPTION_ID',
      400,
      `${productName} 상품에는 등록된 옵션 ID가 없습니다.`
    )
  }

  if (Array.isArray(legacyJsonbOptions) && legacyJsonbOptions.length > 0) {
    const allowedValues: string[] = []
    for (const optGroup of legacyJsonbOptions) {
      if (!optGroup || typeof optGroup !== 'object') continue
      const groupName =
        typeof (optGroup as { name?: unknown }).name === 'string'
          ? (optGroup as { name: string }).name.trim()
          : ''
      const vals = (optGroup as { values?: unknown }).values
      if (Array.isArray(vals)) {
        for (const v of vals) {
          if (typeof v === 'string' && v.trim()) {
            allowedValues.push(v.trim())
            if (groupName) allowedValues.push(`${groupName}: ${v.trim()}`)
          }
        }
      }
    }
    if (allowedValues.length > 0 && (!cleanOptName || !allowedValues.includes(cleanOptName))) {
      throw new ProductOptionAddonError(
        'INVALID_PRODUCT_OPTION',
        400,
        `${productName} 상품의 옵션을 올바르게 선택해 주세요.`
      )
    }
  }

  return {
    optionId: null,
    optionName: cleanOptName,
    optionPriceDelta: 0,
  }
}

export async function listProductOptionsByProductIds(
  productIds: string[]
): Promise<Map<string, ProductOptionRecord[]>> {
  const map = new Map<string, ProductOptionRecord[]>()
  if (!productIds.length) return map

  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('product_options')
    .select('id, product_id, group_name, option_name, additional_price, is_required, is_active, sort_order, stock_quantity')
    .in('product_id', productIds)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })

  if (error) {
    const msg = error.message || ''
    if (msg.includes('does not exist') || msg.includes('schema cache')) {
      return map
    }
    throw new Error(msg)
  }

  for (const row of (data || []) as ProductOptionRecord[]) {
    const list = map.get(row.product_id) || []
    list.push(row)
    map.set(row.product_id, list)
  }
  return map
}

export async function listProductAddonsByBaseIds(
  baseProductIds: string[]
): Promise<Map<string, ProductAddonRecord[]>> {
  const map = new Map<string, ProductAddonRecord[]>()
  if (!baseProductIds.length) return map

  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('product_addons')
    .select('id, base_product_id, addon_product_id, addon_price, is_active, sort_order, notice, max_quantity')
    .in('base_product_id', baseProductIds)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })

  if (error) {
    const msg = error.message || ''
    if (msg.includes('does not exist') || msg.includes('schema cache')) {
      return map
    }
    throw new Error(msg)
  }

  for (const row of (data || []) as ProductAddonRecord[]) {
    const list = map.get(row.base_product_id) || []
    list.push(row)
    map.set(row.base_product_id, list)
  }
  return map
}

/**
 * STEP 03 상세페이지 및 고객 화면 공용 구매 설정 조회
 * - 기본 상품 유효 판매가, 활성 옵션 목록, 활성 추가 구매 목록(각 추가 구매 상품 자체의 활성 옵션 포함)
 * - 연쇄 추가 구매는 절대 조회/노출하지 않는다.
 */
export async function getPublicProductPurchaseConfig(slugOrId: string) {
  const clean = slugOrId.trim()
  if (!clean) return null

  const admin = createSupabaseAdminClient()
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)

  let productQuery = admin
    .from('products')
    .select(
      'id, slug, product_id, name, type, price, sale_price, is_sale_active, sale_start_at, sale_end_at, is_active, main_image, options'
    )
    .limit(1)

  if (isUuid) {
    productQuery = productQuery.eq('id', clean)
  } else {
    productQuery = productQuery.or(`slug.eq.${clean},product_id.eq.${clean}`)
  }

  const { data: baseProduct, error: prodErr } = await productQuery.maybeSingle()
  if (prodErr) throw new Error(prodErr.message)
  if (!baseProduct) return null

  const basePricing = resolveEffectiveProductPricing(baseProduct)
  const multiReportEnabled = await isMultiReportPurchaseActive()

  // 원본 상품 자체가 비활성 상태이면 공개 API에서도 옵션·추가 구매 정보를 노출하지 않음
  if (!baseProduct.is_active) {
    return {
      product: {
        id: baseProduct.id,
        slug: (baseProduct.slug || baseProduct.product_id || baseProduct.id).trim(),
        name: baseProduct.name.trim(),
        type: baseProduct.type,
        isActive: false,
        mainImage: baseProduct.main_image || null,
        basePrice: basePricing.basePrice,
        effectivePrice: basePricing.effectivePrice,
        salePrice: basePricing.salePrice,
        isSaleApplied: basePricing.isSaleApplied,
        discountPercent: basePricing.discountPercent,
      },
      hasConfiguredOptions: false,
      hasRequiredOption: false,
      options: [],
      legacyOptions: [],
      addons: [],
      reportPurchasePolicy: {
        maxReportsPerOrder: 1,
        multiReportNote:
          '현재 시스템은 주문당 리포트 1건 제작 구조로 운영되며, 서로 다른 리포트 복수 주문은 별도 확장 후 활성화됩니다.',
      },
    }
  }

  const [optionsMap, addonsMap] = await Promise.all([
    listProductOptionsByProductIds([baseProduct.id]),
    listProductAddonsByBaseIds([baseProduct.id]),
  ])

  const allBaseOptions = optionsMap.get(baseProduct.id) || []
  const activeBaseOptions = allBaseOptions.filter((o) => o.is_active)

  const activeAddonsRaw = (addonsMap.get(baseProduct.id) || []).filter((a) => a.is_active)
  const addonTargetIds = activeAddonsRaw.map((a) => a.addon_product_id)

  let addonProductsById = new Map<string, any>()
  let addonOptionsMap = new Map<string, ProductOptionRecord[]>()
  if (addonTargetIds.length > 0) {
    const [targetProdsRes, targetOptsMap] = await Promise.all([
      admin
        .from('products')
        .select(
          'id, slug, product_id, name, type, price, sale_price, is_sale_active, sale_start_at, sale_end_at, is_active, main_image'
        )
        .in('id', addonTargetIds)
        .eq('is_active', true),
      listProductOptionsByProductIds(addonTargetIds),
    ])
    if (!targetProdsRes.error) {
      for (const p of targetProdsRes.data || []) {
        addonProductsById.set(p.id, p)
      }
    }
    addonOptionsMap = targetOptsMap
  }

  const addons = activeAddonsRaw
    .map((a) => {
      const target = addonProductsById.get(a.addon_product_id)
      if (!target) return null
      const targetPricing = resolveEffectiveProductPricing(target)
      const targetAllOpts = addonOptionsMap.get(target.id) || []
      const targetActiveOpts = targetAllOpts.filter((o) => o.is_active)
      const hasRequiredOpt = targetAllOpts.some((o) => o.is_required)
      const savingsAmount = Math.max(0, targetPricing.effectivePrice - a.addon_price)
      const savingsPercent =
        savingsAmount > 0 && targetPricing.effectivePrice > 0
          ? Math.round((savingsAmount / targetPricing.effectivePrice) * 100)
          : 0

      return {
        addonId: a.id,
        productId: target.id,
        slug: (target.slug || target.product_id || target.id).trim(),
        name: target.name.trim(),
        type: target.type,
        mainImage: target.main_image || null,
        normalPrice: targetPricing.effectivePrice,
        basePrice: targetPricing.basePrice,
        addonPrice: a.addon_price,
        savingsAmount,
        savingsPercent,
        maxQuantity: a.max_quantity,
        notice: a.notice,
        sortOrder: a.sort_order,
        hasRequiredOption: hasRequiredOpt,
        options: targetActiveOpts.map((o) => ({
          id: o.id,
          groupName: o.group_name,
          optionName: o.option_name,
          additionalPrice: o.additional_price,
          isRequired: o.is_required,
          inStock: o.stock_quantity === null || o.stock_quantity > 0,
          sortOrder: o.sort_order,
        })),
      }
    })
    .filter(Boolean)

  return {
    product: {
      id: baseProduct.id,
      slug: (baseProduct.slug || baseProduct.product_id || baseProduct.id).trim(),
      name: baseProduct.name.trim(),
      type: baseProduct.type,
      isActive: Boolean(baseProduct.is_active),
      mainImage: baseProduct.main_image || null,
      basePrice: basePricing.basePrice,
      effectivePrice: basePricing.effectivePrice,
      salePrice: basePricing.salePrice,
      isSaleApplied: basePricing.isSaleApplied,
      discountPercent: basePricing.discountPercent,
    },
    hasConfiguredOptions: allBaseOptions.length > 0,
    hasRequiredOption: allBaseOptions.some((o) => o.is_required),
    options: activeBaseOptions.map((o) => ({
      id: o.id,
      groupName: o.group_name,
      optionName: o.option_name,
      additionalPrice: o.additional_price,
      isRequired: o.is_required,
      inStock: o.stock_quantity === null || o.stock_quantity > 0,
      sortOrder: o.sort_order,
    })),
    legacyOptions: allBaseOptions.length === 0 && Array.isArray(baseProduct.options) ? baseProduct.options : [],
    addons,
    reportPurchasePolicy: {
      multiReportEnabled,
      maxReportsPerOrder: multiReportEnabled ? null : 1,
      multiReportNote: multiReportEnabled
        ? '한 주문에 포함된 개별 리포트는 동일한 분의 출생정보를 기준으로 제작됩니다. 다른 분의 리포트를 구매하실 경우 별도로 주문해 주세요.'
        : '현재 시스템은 주문당 리포트 1건 제작 구조로 운영되며, 서로 다른 리포트 복수 주문은 별도 승인 후 활성화됩니다.',
    },
  }
}

/**
 * 상세페이지 최초 SSR 렌더링 시 레이아웃 시프트(추가 구매 영역 뒤늦은 출현)를 방지하기 위해
 * 활성 상품 전체의 공개 구매 설정(옵션·추가 구매·현재가)을 한 번에 조회해 식별자별 맵으로 반환한다.
 * 조회 실패 시 빈 객체를 반환하여 클라이언트 API 폴백으로 안전하게 동작한다.
 */
export async function getAllPublicProductPurchaseConfigsMap(): Promise<Record<string, any>> {
  try {
    const admin = createSupabaseAdminClient()
    const [{ data: activeProducts, error: prodErr }, multiReportEnabled] = await Promise.all([
      admin
        .from('products')
        .select(
          'id, slug, product_id, name, type, price, sale_price, is_sale_active, sale_start_at, sale_end_at, is_active, main_image, options'
        )
        .eq('is_active', true),
      isMultiReportPurchaseActive(),
    ])

    if (prodErr || !activeProducts || activeProducts.length === 0) {
      return {}
    }

    const allProductIds = activeProducts.map((p: any) => p.id)
    const productById = new Map<string, any>()
    for (const p of activeProducts) {
      productById.set(p.id, p)
    }

    const [optionsMap, addonsMap] = await Promise.all([
      listProductOptionsByProductIds(allProductIds),
      listProductAddonsByBaseIds(allProductIds),
    ])

    const resultMap: Record<string, any> = {}

    for (const baseProduct of activeProducts) {
      const basePricing = resolveEffectiveProductPricing(baseProduct)
      const allBaseOptions = optionsMap.get(baseProduct.id) || []
      const activeBaseOptions = allBaseOptions.filter((o) => o.is_active)
      const activeAddonsRaw = (addonsMap.get(baseProduct.id) || []).filter((a) => a.is_active)

      const addons = activeAddonsRaw
        .map((a) => {
          const target = productById.get(a.addon_product_id)
          if (!target) return null
          const targetPricing = resolveEffectiveProductPricing(target)
          const targetAllOpts = optionsMap.get(target.id) || []
          const targetActiveOpts = targetAllOpts.filter((o) => o.is_active)
          const hasRequiredOpt = targetAllOpts.some((o) => o.is_required)
          const savingsAmount = Math.max(0, targetPricing.effectivePrice - a.addon_price)
          const savingsPercent =
            savingsAmount > 0 && targetPricing.effectivePrice > 0
              ? Math.round((savingsAmount / targetPricing.effectivePrice) * 100)
              : 0

          return {
            addonId: a.id,
            productId: target.id,
            slug: (target.slug || target.product_id || target.id).trim(),
            name: target.name.trim(),
            type: target.type,
            mainImage: target.main_image || null,
            normalPrice: targetPricing.effectivePrice,
            basePrice: targetPricing.basePrice,
            addonPrice: a.addon_price,
            savingsAmount,
            savingsPercent,
            maxQuantity: a.max_quantity,
            notice: a.notice,
            sortOrder: a.sort_order,
            hasRequiredOption: hasRequiredOpt,
            options: targetActiveOpts.map((o) => ({
              id: o.id,
              groupName: o.group_name,
              optionName: o.option_name,
              additionalPrice: o.additional_price,
              isRequired: o.is_required,
              inStock: o.stock_quantity === null || o.stock_quantity > 0,
              sortOrder: o.sort_order,
            })),
          }
        })
        .filter(Boolean)

      const config = {
        product: {
          id: baseProduct.id,
          slug: (baseProduct.slug || baseProduct.product_id || baseProduct.id).trim(),
          name: baseProduct.name.trim(),
          type: baseProduct.type,
          isActive: Boolean(baseProduct.is_active),
          mainImage: baseProduct.main_image || null,
          basePrice: basePricing.basePrice,
          effectivePrice: basePricing.effectivePrice,
          salePrice: basePricing.salePrice,
          isSaleApplied: basePricing.isSaleApplied,
          discountPercent: basePricing.discountPercent,
        },
        hasConfiguredOptions: allBaseOptions.length > 0,
        hasRequiredOption: allBaseOptions.some((o) => o.is_required),
        options: activeBaseOptions.map((o) => ({
          id: o.id,
          groupName: o.group_name,
          optionName: o.option_name,
          additionalPrice: o.additional_price,
          isRequired: o.is_required,
          inStock: o.stock_quantity === null || o.stock_quantity > 0,
          sortOrder: o.sort_order,
        })),
        legacyOptions:
          allBaseOptions.length === 0 && Array.isArray(baseProduct.options) ? baseProduct.options : [],
        addons,
        reportPurchasePolicy: {
          multiReportEnabled,
          maxReportsPerOrder: multiReportEnabled ? null : 1,
          multiReportNote: multiReportEnabled
            ? '한 주문에 포함된 개별 리포트는 동일한 분의 출생정보를 기준으로 제작됩니다. 다른 분의 리포트를 구매하실 경우 별도로 주문해 주세요.'
            : '현재 시스템은 주문당 리포트 1건 제작 구조로 운영되며, 서로 다른 리포트 복수 주문은 별도 승인 후 활성화됩니다.',
        },
      }

      const keys = [baseProduct.slug, baseProduct.product_id, baseProduct.id]
      for (const rawKey of keys) {
        if (typeof rawKey === 'string' && rawKey.trim()) {
          const clean = rawKey.trim()
          resultMap[clean] = config
          resultMap[clean.toLowerCase()] = config
        }
      }
    }

    return resultMap
  } catch (err) {
    console.error(
      '[getAllPublicProductPurchaseConfigsMap] preload fallback:',
      err instanceof Error ? err.message : 'unknown'
    )
    return {}
  }
}
