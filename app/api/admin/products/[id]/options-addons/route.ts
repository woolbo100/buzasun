import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { resolveEffectiveProductPricing } from '@/lib/pricing'
import {
  listProductAddonsByBaseIds,
  listProductOptionsByProductIds,
  ProductOptionAddonError,
  validateAdminProductAddons,
  validateAdminProductOptions,
} from '@/lib/server/product-options-addons-service'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function GET(request: Request, { params }: { params: { id: string } }) {
  try {
    await requireAdminUser(request)
    const admin = createSupabaseAdminClient()
    const productId = String(params.id || '').trim()

    const [{ data: product, error: prodErr }, { data: allProducts, error: allErr }, optionsMap, addonsMap] =
      await Promise.all([
        admin.from('products').select('id, name, slug, type, price, sale_price, is_sale_active, sale_start_at, sale_end_at, is_active').eq('id', productId).maybeSingle(),
        admin
          .from('products')
          .select('id, name, slug, type, price, sale_price, is_sale_active, sale_start_at, sale_end_at, is_active, main_image')
          .neq('id', productId)
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
        listProductOptionsByProductIds([productId]),
        listProductAddonsByBaseIds([productId]),
      ])

    if (prodErr) throw new Error(prodErr.message)
    if (allErr) throw new Error(allErr.message)
    if (!product) {
      return NextResponse.json(
        { ok: false, code: 'PRODUCT_NOT_FOUND', message: '상품을 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    const availableProducts = (allProducts || []).map((p: any) => {
      const pricing = resolveEffectiveProductPricing(p)
      return {
        id: p.id,
        name: p.name,
        slug: p.slug,
        type: p.type,
        is_active: Boolean(p.is_active),
        main_image: p.main_image || null,
        base_price: pricing.basePrice,
        effective_price: pricing.effectivePrice,
      }
    })

    return NextResponse.json(
      {
        ok: true,
        product,
        options: optionsMap.get(productId) || [],
        addons: addonsMap.get(productId) || [],
        availableProducts,
      },
      { headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    console.error('[GET /api/admin/products/[id]/options-addons] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '상품 옵션 및 추가 구매 설정을 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}

export async function PUT(request: Request, { params }: { params: { id: string } }) {
  try {
    const adminUser = await requireAdminUser(request)
    const productId = String(params.id || '').trim()
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 본문이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE_HEADERS }
      )
    }

    const input = body as Record<string, unknown>
    const validatedOptions =
      input.options !== undefined ? validateAdminProductOptions(input.options as any) : null
    const validatedAddons =
      input.addons !== undefined ? validateAdminProductAddons(productId, input.addons as any) : null

    const admin = createSupabaseAdminClient()
    const { data: product, error: prodErr } = await admin
      .from('products')
      .select('id, name')
      .eq('id', productId)
      .maybeSingle()

    if (prodErr) throw new Error(prodErr.message)
    if (!product) {
      return NextResponse.json(
        { ok: false, code: 'PRODUCT_NOT_FOUND', message: '상품을 찾을 수 없습니다.' },
        { status: 404, headers: NO_CACHE_HEADERS }
      )
    }

    // 1) 상품 옵션 저장 (기존 ID 유지 업데이트 + 신규 삽입 + 제거된 항목 삭제)
    if (validatedOptions !== null) {
      const { data: existingOpts, error: exOptErr } = await admin
        .from('product_options')
        .select('id')
        .eq('product_id', productId)
      if (exOptErr) throw new Error(exOptErr.message)

      const existingIds = new Set((existingOpts || []).map((r: any) => String(r.id)))
      const keptIds = new Set<string>()
      const nowIso = new Date().toISOString()

      for (const opt of validatedOptions) {
        if (opt.id && existingIds.has(opt.id)) {
          keptIds.add(opt.id)
          const { error: updErr } = await admin
            .from('product_options')
            .update({
              group_name: opt.group_name,
              option_name: opt.option_name,
              additional_price: opt.additional_price,
              is_required: opt.is_required,
              is_active: opt.is_active,
              sort_order: opt.sort_order,
              stock_quantity: opt.stock_quantity,
              updated_at: nowIso,
            })
            .eq('id', opt.id)
            .eq('product_id', productId)
          if (updErr) throw new Error(updErr.message)
        } else {
          const { error: insErr } = await admin.from('product_options').insert({
            product_id: productId,
            group_name: opt.group_name,
            option_name: opt.option_name,
            additional_price: opt.additional_price,
            is_required: opt.is_required,
            is_active: opt.is_active,
            sort_order: opt.sort_order,
            stock_quantity: opt.stock_quantity,
          })
          if (insErr) throw new Error(insErr.message)
        }
      }

      const toDelete = Array.from(existingIds).filter((id) => !keptIds.has(id))
      if (toDelete.length > 0) {
        const { error: delErr } = await admin
          .from('product_options')
          .delete()
          .eq('product_id', productId)
          .in('id', toDelete)
        if (delErr) throw new Error(delErr.message)
      }
    }

    // 2) 추가 구매 상품 연결 저장 (연결 해제해도 원본 상품·파일은 유지)
    if (validatedAddons !== null) {
      if (validatedAddons.length > 0) {
        const targetIds = validatedAddons.map((a) => a.addon_product_id)
        const { data: existingTargets, error: tErr } = await admin
          .from('products')
          .select('id')
          .in('id', targetIds)
        if (tErr) throw new Error(tErr.message)
        const foundTargetIds = new Set((existingTargets || []).map((t: any) => String(t.id)))
        for (const tid of targetIds) {
          if (!foundTargetIds.has(tid)) {
            throw new ProductOptionAddonError(
              'ADDON_TARGET_NOT_FOUND',
              404,
              '선택한 추가 구매 대상 상품이 존재하지 않습니다.'
            )
          }
        }
      }

      const { data: existingAddons, error: exAddErr } = await admin
        .from('product_addons')
        .select('id, addon_product_id')
        .eq('base_product_id', productId)
      if (exAddErr) throw new Error(exAddErr.message)

      const existingByTarget = new Map<string, string>()
      for (const row of existingAddons || []) {
        existingByTarget.set(String((row as any).addon_product_id), String((row as any).id))
      }

      const keptAddonIds = new Set<string>()
      const nowIso = new Date().toISOString()

      for (const addon of validatedAddons) {
        const existingId = existingByTarget.get(addon.addon_product_id)
        if (existingId) {
          keptAddonIds.add(existingId)
          const { error: updErr } = await admin
            .from('product_addons')
            .update({
              addon_price: addon.addon_price,
              is_active: addon.is_active,
              sort_order: addon.sort_order,
              notice: addon.notice,
              max_quantity: addon.max_quantity,
              updated_at: nowIso,
            })
            .eq('id', existingId)
            .eq('base_product_id', productId)
          if (updErr) throw new Error(updErr.message)
        } else {
          const { data: inserted, error: insErr } = await admin
            .from('product_addons')
            .insert({
              base_product_id: productId,
              addon_product_id: addon.addon_product_id,
              addon_price: addon.addon_price,
              is_active: addon.is_active,
              sort_order: addon.sort_order,
              notice: addon.notice,
              max_quantity: addon.max_quantity,
            })
            .select('id')
            .single()
          if (insErr) throw new Error(insErr.message)
          if (inserted?.id) keptAddonIds.add(String(inserted.id))
        }
      }

      const toDeleteAddons = (existingAddons || [])
        .map((r: any) => String(r.id))
        .filter((id) => !keptAddonIds.has(id))
      if (toDeleteAddons.length > 0) {
        const { error: delErr } = await admin
          .from('product_addons')
          .delete()
          .eq('base_product_id', productId)
          .in('id', toDeleteAddons)
        if (delErr) throw new Error(delErr.message)
      }
    }

    await admin.from('admin_audit_logs').insert({
      admin_user_id: adminUser.id,
      action: 'product_options_addons_updated',
      target_table: 'products',
      target_id: productId,
      after_summary: {
        options_count: validatedOptions?.length ?? null,
        addons_count: validatedAddons?.length ?? null,
      },
      note: `${product.name} 상품 옵션/추가 구매 설정 저장`,
    })

    const [freshOptionsMap, freshAddonsMap] = await Promise.all([
      listProductOptionsByProductIds([productId]),
      listProductAddonsByBaseIds([productId]),
    ])

    return NextResponse.json(
      {
        ok: true,
        options: freshOptionsMap.get(productId) || [],
        addons: freshAddonsMap.get(productId) || [],
      },
      { headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    if (err instanceof ProductOptionAddonError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    console.error('[PUT /api/admin/products/[id]/options-addons] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '상품 옵션 및 추가 구매 설정 저장 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
