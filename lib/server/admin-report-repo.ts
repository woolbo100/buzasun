import { NextResponse } from 'next/server'
import { AdminAuthError } from './admin-auth'
import { createSupabaseAdminClient } from './supabase-admin'
import { findActiveClaimForOrder } from './order-claim-service'
import { AllowedAssetExtension, inspectAssetStream, InspectedAssetResult } from './asset-validation'
import { InspectedPdfResult, inspectPdfStream } from './admin-ebook-bundle-service'
import { AdminReportError, AdminReportOrderRecord, AdminReportRepository } from './admin-report-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/admin-report-repo must only be used on the server')
}

export function createSupabaseAdminReportRepo(): AdminReportRepository {
  const admin = createSupabaseAdminClient()

  return {
    async findOrderById(orderId: string): Promise<AdminReportOrderRecord | null> {
      const { data, error } = await admin
        .from('orders')
        .select(
          'id, merchant_uid, payment_status, order_status, refund_status, is_test, is_legacy, report_status, report_review_status, report_file_version, report_file_path, report_rejected_reason, report_delivered_at'
        )
        .eq('id', orderId)
        .maybeSingle()
      if (error) throw new Error(`Failed to fetch order: ${error.message}`)
      return (data as AdminReportOrderRecord) || null
    },

    async findReportVersion(orderId: string, versionNo: number) {
      const { data, error } = await admin
        .from('report_file_versions')
        .select('storage_path, file_sha256, file_size_bytes, review_status')
        .eq('order_id', orderId)
        .eq('version_no', versionNo)
        .maybeSingle()
      if (error) throw new Error(`Failed to fetch report version: ${error.message}`)
      return data || null
    },

    async countReportItems(orderId: string): Promise<number> {
      const { count, error } = await admin
        .from('order_items')
        .select('*', { count: 'exact', head: true })
        .eq('order_id', orderId)
        .eq('product_type', 'digital_report')
      if (error) throw new Error(`Failed to count report items: ${error.message}`)
      return count ?? 0
    },

    async hasVerifiedPaidPayment(orderId: string, isTest: boolean): Promise<boolean> {
      const { count, error } = await admin
        .from('payments')
        .select('*', { count: 'exact', head: true })
        .eq('order_id', orderId)
        .eq('status', 'paid')
        .eq('is_test', isTest)
      if (error) throw new Error(`Failed to check paid payment: ${error.message}`)
      return (count ?? 0) > 0
    },

    async hasActiveReportEntitlement(orderId: string): Promise<boolean> {
      const { count, error } = await admin
        .from('user_entitlements')
        .select('*', { count: 'exact', head: true })
        .eq('order_id', orderId)
        .eq('entitlement_type', 'report')
        .eq('status', 'active')
      if (error) throw new Error(`Failed to check report entitlement: ${error.message}`)
      return (count ?? 0) > 0
    },

    async hasActiveClaim(orderId: string): Promise<boolean> {
      const active = await findActiveClaimForOrder(orderId)
      return Boolean(active)
    },

    async isStoragePathReferencedInDb(orderId: string, storagePath: string): Promise<boolean> {
      const [
        { count: orderRef, error: oErr },
        { count: verRef, error: vErr },
        { count: assetRef, error: aErr },
        { count: assetVerRef, error: avErr },
      ] = await Promise.all([
        admin.from('orders').select('*', { count: 'exact', head: true }).eq('id', orderId).eq('report_file_path', storagePath),
        admin.from('report_file_versions').select('*', { count: 'exact', head: true }).eq('order_id', orderId).eq('storage_path', storagePath),
        admin.from('delivery_assets').select('*', { count: 'exact', head: true }).eq('order_id', orderId).eq('storage_path', storagePath),
        admin.from('delivery_asset_versions').select('*', { count: 'exact', head: true }).eq('storage_path', storagePath),
      ])
      if (oErr || vErr) return true
      const assetReferenced =
        (!aErr && (assetRef ?? 0) > 0) || (!avErr && (assetVerRef ?? 0) > 0)
      return (orderRef ?? 0) > 0 || (verRef ?? 0) > 0 || assetReferenced
    },

    async listActiveReportAssetsForApproval(orderId: string) {
      const { data, error } = await admin
        .from('delivery_assets')
        .select('id, display_name, storage_bucket, storage_path, file_ext, file_size_bytes, file_sha256')
        .eq('owner_type', 'report')
        .eq('order_id', orderId)
        .eq('is_active', true)
      if (error) {
        if (error.message.includes('does not exist')) return []
        throw new Error(`Failed to fetch report assets: ${error.message}`)
      }
      return (data || []) as Array<{
        id: string
        display_name: string
        storage_bucket: string
        storage_path: string | null
        file_ext: string | null
        file_size_bytes: number | null
        file_sha256: string | null
      }>
    },

    async inspectStorageAsset(
      bucket: string,
      path: string,
      expectedExt: AllowedAssetExtension,
      maxBytes: number
    ): Promise<InspectedAssetResult> {
      const { data, error } = await admin.storage.from(bucket).download(path)
      if (error || !data) {
        return { exists: false, sizeBytes: 0, sha256: '', signatureValid: false, exceededMaxBytes: false }
      }
      return inspectAssetStream(data.stream() as ReadableStream<Uint8Array>, expectedExt, maxBytes)
    },

    async createSignedUploadUrl(bucket: string, path: string) {
      const { data, error } = await admin.storage.from(bucket).createSignedUploadUrl(path, { upsert: false })
      if (error || !data) {
        throw new Error(`Failed to create signed upload URL: ${error?.message || 'unknown error'}`)
      }
      return { signedUrl: data.signedUrl, token: data.token, path: data.path }
    },

    async inspectStoragePdf(bucket: string, path: string, maxBytes: number): Promise<InspectedPdfResult> {
      const { data, error } = await admin.storage.from(bucket).download(path)
      if (error || !data) {
        return { exists: false, sizeBytes: 0, sha256: '', hasPdfHeader: false, hasPdfEof: false, exceededMaxBytes: false }
      }
      return inspectPdfStream(data.stream() as ReadableStream<Uint8Array>, maxBytes)
    },

    async removeStorageFile(bucket: string, path: string) {
      const { error } = await admin.storage.from(bucket).remove([path])
      if (error) throw new Error(`Failed to remove storage file: ${error.message}`)
    },

    async createSignedReadUrl(bucket: string, path: string, expiresInSeconds: number) {
      const { data, error } = await admin.storage.from(bucket).createSignedUrl(path, expiresInSeconds)
      if (error || !data?.signedUrl) {
        throw new Error(`Failed to create signed read URL: ${error?.message || 'unknown error'}`)
      }
      return data.signedUrl
    },

    async startReportWriting(params) {
      const rpcArgs: Record<string, unknown> = {
        p_order_id: params.orderId,
        p_admin_user_id: params.adminUserId,
        p_server_is_test: params.serverIsTest,
      }
      if (params.fulfillmentId) rpcArgs.p_fulfillment_id = params.fulfillmentId
      const { data, error } = await admin.rpc('start_report_writing', rpcArgs)
      if (error) throw new Error(error.message)
      return data
    },

    async recordReportPdfUpload(params) {
      const rpcArgs: Record<string, unknown> = {
        p_order_id: params.orderId,
        p_admin_user_id: params.adminUserId,
        p_storage_path: params.storagePath,
        p_server_is_test: params.serverIsTest,
        p_file_sha256: params.fileSha256,
        p_file_size_bytes: params.fileSizeBytes,
      }
      if (params.fulfillmentId) rpcArgs.p_fulfillment_id = params.fulfillmentId
      const { data, error } = await admin.rpc('record_report_pdf_upload', rpcArgs)
      if (error) throw new Error(error.message)
      return data
    },

    async reviewAndApproveReport(params) {
      const rpcArgs: Record<string, unknown> = {
        p_order_id: params.orderId,
        p_admin_user_id: params.adminUserId,
        p_decision: params.decision,
        p_expected_version: params.expectedVersion,
        p_server_is_test: params.serverIsTest,
        p_rejected_reason: params.rejectedReason,
      }
      if (params.fulfillmentId) rpcArgs.p_fulfillment_id = params.fulfillmentId
      const { data, error } = await admin.rpc('review_and_approve_report', rpcArgs)
      if (error) throw new Error(error.message)
      return data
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

export function getServerPaymentTestMode(): boolean {
  return process.env.PORTONE_TEST_MODE === 'true' || process.env.NEXT_PUBLIC_PAYMENT_TEST_MODE === 'true'
}

export function handleAdminReportError(err: unknown) {
  if (err instanceof AdminAuthError) {
    return NextResponse.json({ ok: false, code: err.code, error: err.message, message: err.message }, { status: err.status })
  }
  if (err instanceof AdminReportError) {
    return NextResponse.json({ ok: false, code: err.code, error: err.message, message: err.message }, { status: err.status })
  }
  const message = err instanceof Error ? err.message : '리포트 처리 중 오류가 발생했습니다.'
  return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', error: message, message }, { status: 500 })
}
