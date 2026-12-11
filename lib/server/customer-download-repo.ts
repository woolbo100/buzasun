import { NextResponse } from 'next/server'
import { createSupabaseAdminClient } from './supabase-admin'
import {
  CustomerDownloadError,
  CustomerDownloadRepository,
  DownloadDeliveryAssetRecord,
  DownloadEbookRecord,
  DownloadEntitlementRecord,
  DownloadOrderRecord,
  DownloadReportVersionRecord,
} from './customer-download-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/customer-download-repo must only be used on the server')
}

export const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export function createSupabaseCustomerDownloadRepo(): CustomerDownloadRepository {
  const admin = createSupabaseAdminClient()

  return {
    async findOrderById(orderId: string): Promise<DownloadOrderRecord | null> {
      const { data, error } = await admin
        .from('orders')
        .select(
          'id, merchant_uid, user_id, buyer_type, payment_status, order_status, refund_status, is_test, is_legacy, report_status, report_review_status, report_file_version, report_file_path, product_name'
        )
        .eq('id', orderId)
        .maybeSingle()
      if (error) throw new Error(`Failed to fetch order: ${error.message}`)
      return (data as DownloadOrderRecord) || null
    },

    async findGuestOrderIdByTokenHash({ merchantUid, accessTokenHash }) {
      const nowIso = new Date().toISOString()
      const { data: verif, error: verifErr } = await admin
        .from('guest_order_verifications')
        .select('order_id, orders!inner ( id, merchant_uid, user_id )')
        .eq('access_token_hash', accessTokenHash)
        .not('verified_at', 'is', null)
        .is('used_at', null)
        .gt('access_token_expires_at', nowIso)
        .eq('orders.merchant_uid', merchantUid)
        .is('orders.user_id', null)
        .maybeSingle()
      if (verifErr || !verif) return null
      return (verif as any).order_id as string
    },

    async hasVerifiedPaidPayment(orderId: string, isTest: boolean): Promise<boolean> {
      const { count, error } = await admin
        .from('payments')
        .select('*', { count: 'exact', head: true })
        .eq('order_id', orderId)
        .eq('status', 'paid')
        .eq('is_test', isTest)
      if (error) throw new Error(`Failed to check payment: ${error.message}`)
      return (count ?? 0) > 0
    },

    async findActiveEbookEntitlement(orderId: string, ebookId: string): Promise<DownloadEntitlementRecord | null> {
      const { data, error } = await admin
        .from('user_entitlements')
        .select('id, order_id, order_item_id, ebook_id, entitlement_type, status')
        .eq('order_id', orderId)
        .eq('entitlement_type', 'ebook')
        .eq('ebook_id', ebookId)
        .eq('status', 'active')
        .maybeSingle()
      if (error) throw new Error(`Failed to check ebook entitlement: ${error.message}`)
      return (data as DownloadEntitlementRecord) || null
    },

    async verifyOrderItemSnapshotForEbook({ orderId, orderItemId, ebookId }): Promise<boolean> {
      const { data, error } = await admin
        .from('order_items')
        .select('product_type, bundle_snapshot')
        .eq('id', orderItemId)
        .eq('order_id', orderId)
        .maybeSingle()
      if (error || !data) return false
      if (!['digital_ebook', 'bundle', 'digital_bundle'].includes(data.product_type)) return false
      const snap = Array.isArray(data.bundle_snapshot) ? data.bundle_snapshot : []
      return snap.some((entry: any) => entry?.ebook_id === ebookId)
    },

    async findActiveReportEntitlement(orderId: string): Promise<DownloadEntitlementRecord | null> {
      const { data, error } = await admin
        .from('user_entitlements')
        .select('id, order_id, order_item_id, ebook_id, entitlement_type, status')
        .eq('order_id', orderId)
        .eq('entitlement_type', 'report')
        .eq('status', 'active')
        .maybeSingle()
      if (error) throw new Error(`Failed to check report entitlement: ${error.message}`)
      return (data as DownloadEntitlementRecord) || null
    },

    async findEbookById(ebookId: string): Promise<DownloadEbookRecord | null> {
      const { data, error } = await admin
        .from('ebooks')
        .select('id, title, version, storage_bucket, storage_path, is_active')
        .eq('id', ebookId)
        .maybeSingle()
      if (error) throw new Error(`Failed to fetch ebook: ${error.message}`)
      return (data as DownloadEbookRecord) || null
    },

    async findReportVersion(orderId: string, versionNo: number): Promise<DownloadReportVersionRecord | null> {
      const { data, error } = await admin
        .from('report_file_versions')
        .select('version_no, storage_bucket, storage_path, review_status')
        .eq('order_id', orderId)
        .eq('version_no', versionNo)
        .maybeSingle()
      if (error) throw new Error(`Failed to fetch report version: ${error.message}`)
      return (data as DownloadReportVersionRecord) || null
    },

    async findDeliveryAssetById(assetId: string): Promise<DownloadDeliveryAssetRecord | null> {
      const { data, error } = await admin
        .from('delivery_assets')
        .select('id, owner_type, ebook_id, order_id, display_name, is_active, current_version_no, storage_bucket, storage_path, file_ext')
        .eq('id', assetId)
        .maybeSingle()
      if (error) {
        if (error.message.includes('does not exist')) return null
        throw new Error(`Failed to fetch delivery asset: ${error.message}`)
      }
      return (data as DownloadDeliveryAssetRecord) || null
    },

    async storageObjectExists(bucket: string, path: string): Promise<boolean> {
      const clean = path.trim()
      const lastSlash = clean.lastIndexOf('/')
      const folder = lastSlash >= 0 ? clean.slice(0, lastSlash) : ''
      const fileName = lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean
      const { data, error } = await admin.storage.from(bucket).list(folder, {
        limit: 10,
        search: fileName,
      })
      if (error || !data) return false
      return data.some((obj) => obj.name === fileName)
    },

    async createSignedDownloadUrl({ bucket, path, expiresInSeconds, downloadFileName }) {
      const { data, error } = await admin.storage
        .from(bucket)
        .createSignedUrl(path, expiresInSeconds, { download: downloadFileName })
      if (error || !data?.signedUrl) {
        throw new Error(`Failed to create signed download URL: ${error?.message || 'unknown'}`)
      }
      return data.signedUrl
    },

    async insertDownloadLinkLog(params) {
      await admin.from('download_link_logs').insert({
        order_id: params.orderId,
        order_item_id: params.orderItemId ?? null,
        entitlement_id: params.entitlementId ?? null,
        asset_type: params.assetType,
        ebook_id: params.ebookId ?? null,
        file_version: params.fileVersion ?? null,
        actor_type: params.actorType,
        status: params.status,
        error_code: params.errorCode ?? null,
      })
    },
  }
}

export function handleCustomerDownloadError(err: unknown) {
  if (err instanceof CustomerDownloadError) {
    return NextResponse.json(
      { ok: false, code: err.code, message: err.message },
      { status: err.status, headers: NO_CACHE_HEADERS }
    )
  }
  return NextResponse.json(
    { ok: false, code: 'INTERNAL_ERROR', message: '다운로드 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' },
    { status: 500, headers: NO_CACHE_HEADERS }
  )
}
