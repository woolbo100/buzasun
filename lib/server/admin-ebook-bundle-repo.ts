import { NextResponse } from 'next/server'
import { AdminAuthError } from './admin-auth'
import { createSupabaseAdminClient } from './supabase-admin'
import {
  AdminEbookBundleError,
  AdminEbookBundleRepository,
  AdminEbookRecord,
  AdminProductRecord,
  InspectedPdfResult,
  inspectPdfStream,
} from './admin-ebook-bundle-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/admin-ebook-bundle-repo must only be used on the server')
}

export function createSupabaseAdminEbookBundleRepo(): AdminEbookBundleRepository {
  const admin = createSupabaseAdminClient()

  return {
    async findProductById(productId: string): Promise<AdminProductRecord | null> {
      const { data, error } = await admin
        .from('products')
        .select('id, slug, product_id, name, type, price, is_active, main_image, short_description, description, category, payment_name')
        .eq('id', productId)
        .maybeSingle()
      if (error) throw new Error(`Failed to fetch product: ${error.message}`)
      return (data as AdminProductRecord) || null
    },

    async findEbookByProductId(productId: string): Promise<AdminEbookRecord | null> {
      const { data, error } = await admin
        .from('ebooks')
        .select('id, slug, product_id, title, version, storage_bucket, storage_path, file_size_bytes, file_sha256, uploaded_at, uploaded_by, is_active')
        .eq('product_id', productId)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle()
      if (error) throw new Error(`Failed to fetch ebook: ${error.message}`)
      return (data as AdminEbookRecord) || null
    },

    async countEbookVersions(ebookId: string): Promise<number> {
      const { count, error } = await admin
        .from('ebook_file_versions')
        .select('*', { count: 'exact', head: true })
        .eq('ebook_id', ebookId)
      if (error) throw new Error(`Failed to count ebook versions: ${error.message}`)
      return count ?? 0
    },

    async isStoragePathReferencedInDb(storagePath: string): Promise<boolean> {
      const [
        { count: ebookRefCount, error: eErr },
        { count: verRefCount, error: vErr },
        { count: assetRefCount, error: aErr },
        { count: assetVerRefCount, error: avErr },
      ] = await Promise.all([
        admin.from('ebooks').select('*', { count: 'exact', head: true }).eq('storage_path', storagePath),
        admin.from('ebook_file_versions').select('*', { count: 'exact', head: true }).eq('storage_path', storagePath),
        admin.from('delivery_assets').select('*', { count: 'exact', head: true }).eq('storage_path', storagePath),
        admin.from('delivery_asset_versions').select('*', { count: 'exact', head: true }).eq('storage_path', storagePath),
      ])
      if (eErr || vErr) {
        return true
      }
      const assetReferenced =
        (!aErr && (assetRefCount ?? 0) > 0) || (!avErr && (assetVerRefCount ?? 0) > 0)
      return (ebookRefCount ?? 0) > 0 || (verRefCount ?? 0) > 0 || assetReferenced
    },

    async createSignedUploadUrl(bucket: string, path: string) {
      const { data, error } = await admin.storage
        .from(bucket)
        .createSignedUploadUrl(path, { upsert: false })
      if (error || !data) {
        throw new Error(`Failed to create signed upload URL: ${error?.message || 'unknown error'}`)
      }
      return {
        signedUrl: data.signedUrl,
        token: data.token,
        path: data.path,
      }
    },

    async inspectStoragePdf(bucket: string, path: string, maxBytes: number): Promise<InspectedPdfResult> {
      const { data, error } = await admin.storage.from(bucket).download(path)
      if (error || !data) {
        return {
          exists: false,
          sizeBytes: 0,
          sha256: '',
          hasPdfHeader: false,
          hasPdfEof: false,
          exceededMaxBytes: false,
        }
      }
      return inspectPdfStream(data.stream() as ReadableStream<Uint8Array>, maxBytes)
    },

    async removeStorageFile(bucket: string, path: string): Promise<void> {
      const { error } = await admin.storage.from(bucket).remove([path])
      if (error) {
        throw new Error(`Failed to remove storage file: ${error.message}`)
      }
    },

    async createSignedReadUrl(bucket: string, path: string, expiresInSeconds: number): Promise<string> {
      const { data, error } = await admin.storage.from(bucket).createSignedUrl(path, expiresInSeconds)
      if (error || !data?.signedUrl) {
        throw new Error(`Failed to create signed read URL: ${error?.message || 'unknown error'}`)
      }
      return data.signedUrl
    },

    async registerEbookPdfVersion(params) {
      const { data, error } = await admin.rpc('register_ebook_pdf_version', {
        p_product_id: params.productId,
        p_admin_user_id: params.adminUserId,
        p_storage_path: params.storagePath,
        p_file_size_bytes: params.fileSizeBytes,
        p_file_sha256: params.fileSha256,
        p_expected_version: params.expectedVersion,
        p_note: params.note,
      })
      if (error) {
        throw new Error(error.message)
      }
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

    async saveAdminBundleProduct(params) {
      const { data, error } = await admin.rpc('save_admin_bundle_product', {
        p_admin_user_id: params.adminUserId,
        p_bundle_product_id: params.bundleProductId,
        p_name: params.name,
        p_slug: params.slug,
        p_price: params.price,
        p_category: params.category,
        p_short_description: params.shortDescription,
        p_description: params.description,
        p_main_image: params.mainImage,
        p_payment_name: params.paymentName,
        p_is_active: params.isActive,
        p_ebook_ids: params.ebookIds,
      })
      if (error || !data) {
        throw new Error(error?.message || '번들 상품 저장에 실패했습니다.')
      }
      return data
    },
  }
}

export function handleAdminEbookBundleError(err: unknown) {
  if (err instanceof AdminAuthError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
  }
  if (err instanceof AdminEbookBundleError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
  }
  const message = err instanceof Error ? err.message : '요청 처리 중 오류가 발생했습니다.'
  return NextResponse.json({ error: message, code: 'INTERNAL_ERROR' }, { status: 500 })
}
