import { createSupabaseAdminClient } from './supabase-admin'
import { isMultiReportEnabled } from './feature-flags'
import { ACTIVE_CLAIM_STATUSES } from './order-claim-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/report-fulfillment-service must only be used on the server')
}

export interface ReportFulfillmentRecord {
  id: string
  order_id: string
  order_item_id: string
  product_id: string
  product_slug: string
  product_name: string
  requires_partner_info: boolean
  birth_info_snapshot: Record<string, unknown> | null
  partner_info_snapshot: Record<string, unknown> | null
  report_status: string
  review_status: string
  file_version: number
  file_path: string | null
  uploaded_at: string | null
  uploaded_by: string | null
  approved_at: string | null
  approved_by: string | null
  rejected_reason: string | null
  delivered_at: string | null
  created_at: string
  updated_at: string
}

/**
 * 동일 인물 복수 리포트 판매 활성화 여부 (서버 환경변수 + DB settings 이중 제어)
 * - 둘 중 하나라도 false이거나 컬럼 미존재 시 안전하게 false(1주문 1리포트) 반환
 */
export async function isMultiReportPurchaseActive(): Promise<boolean> {
  if (!isMultiReportEnabled()) return false
  try {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin
      .from('settings')
      .select('multi_report_purchase_enabled')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) {
      return false
    }
    return Boolean((data as { multi_report_purchase_enabled?: boolean } | null)?.multi_report_purchase_enabled)
  } catch {
    return false
  }
}

export async function listReportFulfillmentsByOrderIds(
  orderIds: string[]
): Promise<Map<string, ReportFulfillmentRecord[]>> {
  const map = new Map<string, ReportFulfillmentRecord[]>()
  if (!orderIds.length) return map

  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('report_fulfillments')
    .select(
      'id, order_id, order_item_id, product_id, product_slug, product_name, requires_partner_info, birth_info_snapshot, partner_info_snapshot, report_status, review_status, file_version, file_path, uploaded_at, uploaded_by, approved_at, approved_by, rejected_reason, delivered_at, created_at, updated_at'
    )
    .in('order_id', orderIds)
    .order('created_at', { ascending: true })

  if (error) {
    const msg = error.message || ''
    if (msg.includes('does not exist') || msg.includes('schema cache')) {
      return map
    }
    throw new Error(`Failed to fetch report_fulfillments: ${msg}`)
  }

  for (const row of (data || []) as ReportFulfillmentRecord[]) {
    const list = map.get(row.order_id) || []
    list.push(row)
    map.set(row.order_id, list)
  }
  return map
}

export async function findReportFulfillmentForOrder(
  orderId: string,
  fulfillmentId?: string | null
): Promise<{ fulfillment: ReportFulfillmentRecord | null; totalCount: number }> {
  const listMap = await listReportFulfillmentsByOrderIds([orderId])
  const list = listMap.get(orderId) || []

  if (fulfillmentId) {
    const matched = list.find((f) => f.id === fulfillmentId) || null
    return { fulfillment: matched, totalCount: list.length }
  }

  if (list.length === 1) {
    return { fulfillment: list[0], totalCount: 1 }
  }

  return { fulfillment: null, totalCount: list.length }
}

/**
 * 특정 리포트(orderItemId) 또는 전체 주문에 활성 환불 신청이 있는지 fail-closed로 확인
 * - 전체 주문 신청(target_order_item_id IS NULL) -> 모든 리포트 차단
 * - 특정 상품 신청(target_order_item_id = orderItemId) -> 해당 리포트만 차단
 * - DB 오류/테이블 미존재 시 안전을 위해 예외 전파(호출부에서 실행 차단)
 */
export async function findActiveClaimBlockingReport(
  orderId: string,
  orderItemId?: string | null
): Promise<{ id: string; claim_number: string; status: string; target_order_item_id: string | null } | null> {
  const admin = createSupabaseAdminClient()

  let res = await admin
    .from('order_claim_requests')
    .select('id, claim_number, status, target_order_item_id')
    .eq('order_id', orderId)
    .in('status', ACTIVE_CLAIM_STATUSES)

  // 020 미적용 환경 하위 호환: target_order_item_id 컬럼이 없으면 주문 전체 기준으로 폴백
  if (res.error && res.error.message.includes('target_order_item_id')) {
    const fallback = await admin
      .from('order_claim_requests')
      .select('id, claim_number, status')
      .eq('order_id', orderId)
      .in('status', ACTIVE_CLAIM_STATUSES)
      .limit(1)
      .maybeSingle()
    if (fallback.error) {
      throw new Error(`Failed to verify active claim: ${fallback.error.message}`)
    }
    if (!fallback.data) return null
    return {
      id: fallback.data.id,
      claim_number: fallback.data.claim_number,
      status: fallback.data.status,
      target_order_item_id: null,
    }
  }

  if (res.error) {
    throw new Error(`Failed to verify active claim: ${res.error.message}`)
  }

  const rows = (res.data || []) as Array<{
    id: string
    claim_number: string
    status: string
    target_order_item_id: string | null
  }>

  // 1) 전체 주문 신청이 있으면 무조건 차단
  const wholeOrderClaim = rows.find((r) => !r.target_order_item_id)
  if (wholeOrderClaim) return wholeOrderClaim

  // 2) 특정 orderItemId 지정 시 해당 상품 신청만 차단
  if (orderItemId) {
    return rows.find((r) => r.target_order_item_id === orderItemId) || null
  }

  // 3) orderItemId 없이 호출된 경우 보수적으로 첫 활성 신청 반환
  return rows[0] || null
}

export function buildReportStoragePath(params: {
  orderId: string
  fulfillmentId?: string | null
  versionNo: number
  fileName: string
  isMultiReportOrder?: boolean
}): string {
  const safeName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')
  if (params.fulfillmentId && params.isMultiReportOrder !== false) {
    return `${params.orderId}/${params.fulfillmentId}/v${params.versionNo}/${safeName}`
  }
  return `${params.orderId}/v${params.versionNo}/${safeName}`
}

export function buildReportAssetStoragePath(params: {
  orderId: string
  fulfillmentId?: string | null
  assetId: string
  versionNo: number
  fileExt: string
  isMultiReportOrder?: boolean
}): string {
  if (params.fulfillmentId && params.isMultiReportOrder !== false) {
    return `${params.orderId}/${params.fulfillmentId}/assets/${params.assetId}/v${params.versionNo}/file.${params.fileExt}`
  }
  return `${params.orderId}/assets/${params.assetId}/v${params.versionNo}/file.${params.fileExt}`
}
