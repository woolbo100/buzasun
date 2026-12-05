import { createSupabaseAdminClient } from './supabase-admin'
import { DEFAULT_SHIPPING_POLICY, type ShippingPolicy } from '@/lib/pricing'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/shipping-policy-repo must only be used on the server')
}

function normalizeShippingPolicyRow(row: Record<string, unknown> | null | undefined): ShippingPolicy {
  if (!row) {
    return { ...DEFAULT_SHIPPING_POLICY }
  }

  const rawBaseFee = Number(row.shipping_base_fee)
  const rawThreshold = Number(row.free_shipping_threshold)

  return {
    physicalSalesEnabled: row.physical_sales_enabled === true,
    shippingBaseFee:
      Number.isFinite(rawBaseFee) && rawBaseFee >= 0
        ? Math.trunc(rawBaseFee)
        : DEFAULT_SHIPPING_POLICY.shippingBaseFee,
    freeShippingThreshold:
      Number.isFinite(rawThreshold) && rawThreshold >= 0
        ? Math.trunc(rawThreshold)
        : DEFAULT_SHIPPING_POLICY.freeShippingThreshold,
    freeShippingEnabled:
      typeof row.free_shipping_enabled === 'boolean'
        ? row.free_shipping_enabled
        : DEFAULT_SHIPPING_POLICY.freeShippingEnabled,
    shippingNotice:
      typeof row.shipping_notice === 'string' && row.shipping_notice.trim()
        ? row.shipping_notice.trim()
        : null,
  }
}

/**
 * public.settings에서 최신 배송 정책을 조회한다.
 * 마이그레이션 적용 전 DB에서도 안전하게 기본값(실물 판매 비활성, 3,000원, 50,000원 무료배송)을 반환한다.
 */
export async function getShippingPolicy(): Promise<ShippingPolicy> {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('settings')
    .select(
      'physical_sales_enabled, shipping_base_fee, free_shipping_threshold, free_shipping_enabled, shipping_notice'
    )
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    const msg = error.message || ''
    if (msg.includes('column') && msg.includes('does not exist')) {
      return { ...DEFAULT_SHIPPING_POLICY }
    }
    throw new Error(`Failed to fetch shipping policy: ${msg}`)
  }

  return normalizeShippingPolicyRow(data as Record<string, unknown> | null)
}
