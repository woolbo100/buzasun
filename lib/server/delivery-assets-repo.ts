import { NextResponse } from 'next/server'
import { AdminAuthError } from './admin-auth'
import { createSupabaseAdminClient } from './supabase-admin'
import { AllowedAssetExtension, inspectAssetStream, InspectedAssetResult } from './asset-validation'
import {
  DeliveryAssetError,
  DeliveryAssetOwnerContext,
  DeliveryAssetOwnerType,
  DeliveryAssetRecord,
  DeliveryAssetRepository,
  DeliveryAssetVersionRecord,
} from './delivery-assets-service'
import { EBOOK_PRIVATE_BUCKET } from './admin-ebook-bundle-service'
import { REPORT_PRIVATE_BUCKET } from './admin-report-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/delivery-assets-repo must only be used on the server')
}

export function createSupabaseDeliveryAssetRepo(): DeliveryAssetRepository {
  const admin = createSupabaseAdminClient()

  return {
    async resolveEbookOwnerByProductId(productId: string): Promise<DeliveryAssetOwnerContext | null> {
      const { data: product, error: prodErr } = await admin
        .from('products')
        .select('id, type')
        .eq('id', productId)
        .maybeSingle()
      if (prodErr) throw new Error(`Failed to fetch product: ${prodErr.message}`)
      if (!product || product.type !== 'digital_ebook') return null

      const { data: ebook, error: ebErr } = await admin
        .from('ebooks')
        .select('id, product_id, storage_path')
        .eq('product_id', productId)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle()
      if (ebErr) throw new Error(`Failed to fetch ebook: ${ebErr.message}`)
      if (!ebook || !ebook.storage_path || !String(ebook.storage_path).trim()) return null

      return {
        ownerType: 'ebook',
        ownerId: ebook.id,
        storagePrefixRoot: productId,
        bucket: EBOOK_PRIVATE_BUCKET,
      }
    },

    async resolveEligibleReportOwner(orderId: string, serverIsTest: boolean): Promise<DeliveryAssetOwnerContext | null> {
      const { data: order, error: orderErr } = await admin
        .from('orders')
        .select('id, payment_status, order_status, refund_status, is_test, is_legacy')
        .eq('id', orderId)
        .maybeSingle()
      if (orderErr) throw new Error(`Failed to fetch order: ${orderErr.message}`)
      if (!order || order.is_legacy) return null
      if (order.is_test === null || order.is_test !== serverIsTest) return null
      if (
        order.payment_status !== '결제완료' ||
        !['paid', 'preparing', 'shipped', 'delivered'].includes(order.order_status) ||
        order.refund_status !== 'none'
      ) {
        return null
      }

      const [{ count: itemCount }, { count: paidCount }, { count: entCount }] = await Promise.all([
        admin
          .from('order_items')
          .select('*', { count: 'exact', head: true })
          .eq('order_id', orderId)
          .eq('product_type', 'digital_report'),
        admin
          .from('payments')
          .select('*', { count: 'exact', head: true })
          .eq('order_id', orderId)
          .eq('status', 'paid')
          .eq('is_test', serverIsTest),
        admin
          .from('user_entitlements')
          .select('*', { count: 'exact', head: true })
          .eq('order_id', orderId)
          .eq('entitlement_type', 'report')
          .eq('status', 'active'),
      ])

      if ((itemCount ?? 0) !== 1 || (paidCount ?? 0) <= 0 || (entCount ?? 0) <= 0) {
        return null
      }

      return {
        ownerType: 'report',
        ownerId: orderId,
        storagePrefixRoot: orderId,
        bucket: REPORT_PRIVATE_BUCKET,
      }
    },

    async findAssetById(assetId: string): Promise<DeliveryAssetRecord | null> {
      const { data, error } = await admin
        .from('delivery_assets')
        .select('*')
        .eq('id', assetId)
        .maybeSingle()
      if (error) throw new Error(`Failed to fetch delivery asset: ${error.message}`)
      return (data as DeliveryAssetRecord) || null
    },

    async listAssetsByOwner(ownerType: DeliveryAssetOwnerType, ownerId: string): Promise<DeliveryAssetRecord[]> {
      const query = admin
        .from('delivery_assets')
        .select('*')
        .eq('owner_type', ownerType)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })

      const { data, error } =
        ownerType === 'ebook' ? await query.eq('ebook_id', ownerId) : await query.eq('order_id', ownerId)

      if (error) {
        if (error.message.includes('does not exist')) return []
        throw new Error(`Failed to list delivery assets: ${error.message}`)
      }
      return (data || []) as DeliveryAssetRecord[]
    },

    async listAssetVersions(assetIds: string[]): Promise<DeliveryAssetVersionRecord[]> {
      if (assetIds.length === 0) return []
      const { data, error } = await admin
        .from('delivery_asset_versions')
        .select('*')
        .in('asset_id', assetIds)
        .order('version_no', { ascending: false })
      if (error) {
        if (error.message.includes('does not exist')) return []
        throw new Error(`Failed to list delivery asset versions: ${error.message}`)
      }
      return (data || []) as DeliveryAssetVersionRecord[]
    },

    async findAssetVersionById(assetId: string, versionId: string): Promise<DeliveryAssetVersionRecord | null> {
      const { data, error } = await admin
        .from('delivery_asset_versions')
        .select('*')
        .eq('asset_id', assetId)
        .eq('id', versionId)
        .maybeSingle()
      if (error) throw new Error(`Failed to fetch asset version: ${error.message}`)
      return (data as DeliveryAssetVersionRecord) || null
    },

    async isStoragePathReferencedInDb(storagePath: string): Promise<boolean> {
      const [{ count: aCount }, { count: vCount }] = await Promise.all([
        admin.from('delivery_assets').select('*', { count: 'exact', head: true }).eq('storage_path', storagePath),
        admin
          .from('delivery_asset_versions')
          .select('*', { count: 'exact', head: true })
          .eq('storage_path', storagePath),
      ])
      return (aCount ?? 0) > 0 || (vCount ?? 0) > 0
    },

    async createSignedUploadUrl(bucket: string, path: string) {
      const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(path)
      if (error || !data?.signedUrl || !data?.token) {
        throw new Error(`Failed to create signed upload URL: ${error?.message || 'unknown'}`)
      }
      return {
        signedUrl: data.signedUrl,
        token: data.token,
        path: data.path || path,
      }
    },

    async inspectStorageAsset(
      bucket: string,
      path: string,
      expectedExt: AllowedAssetExtension,
      maxBytes: number
    ): Promise<InspectedAssetResult> {
      const { data, error } = await admin.storage.from(bucket).download(path)
      if (error || !data) {
        return {
          exists: false,
          sizeBytes: 0,
          sha256: '',
          signatureValid: false,
          exceededMaxBytes: false,
        }
      }
      const stream = data.stream() as ReadableStream<Uint8Array>
      return inspectAssetStream(stream, expectedExt, maxBytes)
    },

    async removeStorageFile(bucket: string, path: string): Promise<void> {
      const { error } = await admin.storage.from(bucket).remove([path])
      if (error) throw new Error(`Failed to remove storage file: ${error.message}`)
    },

    async createSignedReadUrl(bucket: string, path: string, expiresInSeconds: number): Promise<string> {
      const { data, error } = await admin.storage.from(bucket).createSignedUrl(path, expiresInSeconds)
      if (error || !data?.signedUrl) {
        throw new Error(`Failed to create signed preview URL: ${error?.message || 'unknown'}`)
      }
      return data.signedUrl
    },

    async saveDeliveryAssetVersion(params) {
      const { data, error } = await admin.rpc('save_delivery_asset_version', {
        p_owner_type: params.ownerType,
        p_owner_id: params.ownerId,
        p_asset_id: params.assetId,
        p_admin_user_id: params.adminUserId,
        p_display_name: params.displayName,
        p_sort_order: params.sortOrder,
        p_is_active: params.isActive,
        p_expected_version_no: params.expectedVersionNo,
        p_storage_path: params.storagePath,
        p_file_ext: params.fileExt,
        p_mime_type: params.mimeType,
        p_file_size_bytes: params.fileSizeBytes,
        p_file_sha256: params.fileSha256,
        p_note: params.note,
        p_server_is_test: params.serverIsTest,
      })
      if (error || !data) {
        throw new Error(error?.message || '추가 파일 저장에 실패했습니다.')
      }
      return data
    },

    async updateAssetMeta(params): Promise<DeliveryAssetRecord> {
      const updates: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      }
      if (params.displayName !== undefined) updates.display_name = params.displayName
      if (params.sortOrder !== undefined) updates.sort_order = params.sortOrder
      if (params.isActive !== undefined) updates.is_active = params.isActive

      const { data, error } = await admin
        .from('delivery_assets')
        .update(updates)
        .eq('id', params.assetId)
        .select('*')
        .single()
      if (error || !data) {
        throw new Error(`Failed to update delivery asset meta: ${error?.message || 'unknown'}`)
      }
      return data as DeliveryAssetRecord
    },

    async insertAuditLog(params) {
      const { error } = await admin.from('admin_audit_logs').insert({
        admin_user_id: params.adminUserId,
        action: params.action,
        target_table: params.targetTable,
        target_id: params.targetId,
        after_summary: params.afterSummary,
        note: params.note,
      })
      if (error) throw new Error(`Failed to write audit log: ${error.message}`)
    },
  }
}

export function handleDeliveryAssetError(err: unknown) {
  if (err instanceof AdminAuthError) {
    return NextResponse.json(
      { ok: false, code: err.code, error: err.message, message: err.message },
      { status: err.status }
    )
  }
  if (err instanceof DeliveryAssetError) {
    return NextResponse.json(
      { ok: false, code: err.code, error: err.message, message: err.message },
      { status: err.status }
    )
  }
  const message = err instanceof Error ? err.message : '추가 파일 처리 중 오류가 발생했습니다.'
  return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', error: message, message }, { status: 500 })
}
