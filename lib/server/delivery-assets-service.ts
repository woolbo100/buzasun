import crypto from 'crypto'
import {
  AllowedAssetExtension,
  AssetValidationError,
  InspectedAssetResult,
  isAllowedAssetExtension,
  isPreviewableAssetExtension,
  MAX_DELIVERY_ASSET_BYTES,
  validateAssetUploadMetadata,
} from './asset-validation'
import { EBOOK_PRIVATE_BUCKET, EBOOK_UPLOAD_TICKET_TTL_MS } from './admin-ebook-bundle-service'
import { REPORT_PRIVATE_BUCKET, REPORT_PREVIEW_URL_TTL_SECONDS } from './admin-report-service'
import { isMultiFileEnabled } from './feature-flags'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/delivery-assets-service must only be used on the server')
}

export type DeliveryAssetOwnerType = 'ebook' | 'report'

export class DeliveryAssetError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface DeliveryAssetRecord {
  id: string
  owner_type: DeliveryAssetOwnerType
  ebook_id: string | null
  order_id: string | null
  display_name: string
  sort_order: number
  is_active: boolean
  current_version_no: number
  storage_bucket: string
  storage_path: string | null
  file_ext: string | null
  mime_type: string | null
  file_size_bytes: number | null
  file_sha256: string | null
  uploaded_by: string | null
  uploaded_at: string | null
  created_at: string
  updated_at: string
}

export interface DeliveryAssetVersionRecord {
  id: string
  asset_id: string
  version_no: number
  storage_bucket: string
  storage_path: string
  file_ext: string
  mime_type: string
  file_size_bytes: number
  file_sha256: string
  uploaded_by: string | null
  uploaded_at: string
  note: string | null
}

export interface DeliveryAssetOwnerContext {
  ownerType: DeliveryAssetOwnerType
  ownerId: string // ebook_id or order_id
  storagePrefixRoot: string // product_id (for ebook) or order_id (for report)
  bucket: string
}

export interface DeliveryAssetRepository {
  resolveEbookOwnerByProductId(productId: string): Promise<DeliveryAssetOwnerContext | null>
  resolveEligibleReportOwner(orderId: string, serverIsTest: boolean): Promise<DeliveryAssetOwnerContext | null>
  findAssetById(assetId: string): Promise<DeliveryAssetRecord | null>
  listAssetsByOwner(ownerType: DeliveryAssetOwnerType, ownerId: string): Promise<DeliveryAssetRecord[]>
  listAssetVersions(assetIds: string[]): Promise<DeliveryAssetVersionRecord[]>
  findAssetVersionById(assetId: string, versionId: string): Promise<DeliveryAssetVersionRecord | null>
  isStoragePathReferencedInDb(storagePath: string): Promise<boolean>
  createSignedUploadUrl(bucket: string, path: string): Promise<{ signedUrl: string; token: string; path: string }>
  inspectStorageAsset(
    bucket: string,
    path: string,
    expectedExt: AllowedAssetExtension,
    maxBytes: number
  ): Promise<InspectedAssetResult>
  removeStorageFile(bucket: string, path: string): Promise<void>
  createSignedReadUrl(bucket: string, path: string, expiresInSeconds: number): Promise<string>
  saveDeliveryAssetVersion(params: {
    ownerType: DeliveryAssetOwnerType
    ownerId: string
    assetId: string
    adminUserId: string
    displayName: string
    sortOrder: number
    isActive: boolean
    expectedVersionNo: number
    storagePath: string
    fileExt: AllowedAssetExtension
    mimeType: string
    fileSizeBytes: number
    fileSha256: string
    note: string | null
    serverIsTest: boolean | null
  }): Promise<any>
  updateAssetMeta(params: {
    assetId: string
    displayName?: string
    sortOrder?: number
    isActive?: boolean
  }): Promise<DeliveryAssetRecord>
  insertAuditLog(params: {
    adminUserId: string
    action: string
    targetTable: string
    targetId: string
    afterSummary: Record<string, unknown>
    note: string
  }): Promise<void>
}

function getTicketSecret(): string {
  const secret =
    process.env.SUPABASE_SECRET_KEY ||
    process.env.GUEST_OTP_HMAC_SECRET ||
    (process.env.NODE_ENV === 'test' ? 'test-only-ebook-ticket-secret' : '')
  if (!secret) {
    throw new Error('Server ticket secret is not configured')
  }
  return secret
}

interface AssetUploadTicketPayload {
  kind: 'delivery_asset'
  adminUserId: string
  ownerType: DeliveryAssetOwnerType
  ownerId: string
  assetId: string
  storagePath: string
  fileExt: AllowedAssetExtension
  mimeType: string
  nextVersionNumber: number
  expectedVersionNo: number
  serverIsTest?: boolean
  exp: number
}

export function signDeliveryAssetTicket(payload: AssetUploadTicketPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = crypto.createHmac('sha256', getTicketSecret()).update(encoded).digest('base64url')
  return `${encoded}.${sig}`
}

export function verifyDeliveryAssetTicket(
  ticket: string,
  expected: Omit<AssetUploadTicketPayload, 'kind' | 'exp'>
) {
  const parts = (ticket || '').split('.')
  if (parts.length !== 2) {
    throw new DeliveryAssetError(400, 'INVALID_UPLOAD_TICKET', '유효하지 않은 업로드 승인 토큰입니다.')
  }
  const [encoded, providedSig] = parts
  const expectedSig = crypto.createHmac('sha256', getTicketSecret()).update(encoded).digest('base64url')
  const a = Buffer.from(providedSig)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new DeliveryAssetError(403, 'INVALID_UPLOAD_TICKET', '업로드 승인 토큰 서명이 일치하지 않습니다.')
  }

  let decoded: AssetUploadTicketPayload
  try {
    decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    throw new DeliveryAssetError(400, 'INVALID_UPLOAD_TICKET', '업로드 승인 토큰 형식이 올바르지 않습니다.')
  }

  if (!decoded || decoded.kind !== 'delivery_asset' || typeof decoded.exp !== 'number' || Date.now() > decoded.exp) {
    throw new DeliveryAssetError(400, 'UPLOAD_TICKET_EXPIRED', '업로드 승인 유효기간(2시간)이 만료되었습니다. 다시 시도해주세요.')
  }

  if (
    decoded.adminUserId !== expected.adminUserId ||
    decoded.ownerType !== expected.ownerType ||
    decoded.ownerId !== expected.ownerId ||
    decoded.assetId !== expected.assetId ||
    decoded.storagePath !== expected.storagePath ||
    decoded.fileExt !== expected.fileExt ||
    decoded.mimeType !== expected.mimeType ||
    decoded.nextVersionNumber !== expected.nextVersionNumber ||
    decoded.expectedVersionNo !== expected.expectedVersionNo ||
    (expected.serverIsTest !== undefined && decoded.serverIsTest !== expected.serverIsTest)
  ) {
    throw new DeliveryAssetError(403, 'UPLOAD_TICKET_MISMATCH', '승인된 업로드 요청 정보와 일치하지 않습니다.')
  }
}

export function validateDeliveryAssetStoragePath(
  storagePrefixRoot: string,
  assetId: string,
  nextVersionNumber: number,
  fileExt: AllowedAssetExtension,
  storagePath: string
): string {
  const clean = (storagePath || '').trim()
  const prefix = `${storagePrefixRoot}/assets/${assetId}/v${nextVersionNumber}/`
  if (
    !clean ||
    clean.includes('..') ||
    clean.startsWith('/') ||
    !clean.startsWith(prefix) ||
    !clean.toLowerCase().endsWith(`.${fileExt}`)
  ) {
    throw new DeliveryAssetError(400, 'INVALID_STORAGE_PATH', '허용되지 않은 추가 파일 저장 경로입니다.')
  }
  return clean
}

function normalizeDisplayName(raw: string): string {
  const clean = (raw || '').trim()
  if (clean.length < 1 || clean.length > 120) {
    throw new DeliveryAssetError(400, 'INVALID_DISPLAY_NAME', '표시 이름은 1자 이상 120자 이하로 입력해주세요.')
  }
  return clean
}

function normalizeSortOrder(raw: unknown, fallback = 100): number {
  if (raw === undefined || raw === null || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 0 || n > 100000) {
    throw new DeliveryAssetError(400, 'INVALID_SORT_ORDER', '노출 순서는 0 이상의 정수로 입력해주세요.')
  }
  return n
}

async function resolveOwnerContext(
  repo: DeliveryAssetRepository,
  params: { ownerType: DeliveryAssetOwnerType; productId?: string; orderId?: string; serverIsTest?: boolean }
): Promise<DeliveryAssetOwnerContext> {
  if (params.ownerType === 'ebook') {
    const productId = (params.productId || '').trim()
    if (!productId) {
      throw new DeliveryAssetError(400, 'INVALID_PRODUCT_ID', '전자책 상품 ID가 필요합니다.')
    }
    const ctx = await repo.resolveEbookOwnerByProductId(productId)
    if (!ctx) {
      throw new DeliveryAssetError(
        422,
        'EBOOK_MAIN_PDF_REQUIRED',
        '본편 전자책 PDF가 먼저 등록된 상품에만 추가 파일을 등록할 수 있습니다.'
      )
    }
    return ctx
  } else {
    const orderId = (params.orderId || '').trim()
    if (!orderId) {
      throw new DeliveryAssetError(400, 'INVALID_ORDER_ID', '주문 ID가 필요합니다.')
    }
    const ctx = await repo.resolveEligibleReportOwner(orderId, Boolean(params.serverIsTest))
    if (!ctx) {
      throw new DeliveryAssetError(
        422,
        'ORDER_NOT_ELIGIBLE',
        '결제완료 상태의 정상 리포트 주문만 추가 파일을 관리할 수 있습니다.'
      )
    }
    return ctx
  }
}

export async function createDeliveryAssetSignedUpload(
  repo: DeliveryAssetRepository,
  params: {
    adminUserId: string
    ownerType: DeliveryAssetOwnerType
    productId?: string
    orderId?: string
    assetId?: string | null
    displayName: string
    fileName: string
    mimeType: string
    fileSizeBytes: number
    expectedVersionNo?: number
    serverIsTest?: boolean
  }
) {
  if (!isMultiFileEnabled()) {
    throw new DeliveryAssetError(403, 'FEATURE_DISABLED', '현재 복수 파일 기능(MULTI_FILE_ENABLED)이 비활성화 상태입니다.')
  }
  normalizeDisplayName(params.displayName)

  let fileExt: AllowedAssetExtension
  let canonicalMimeType: string
  try {
    const validated = validateAssetUploadMetadata({
      fileName: params.fileName,
      mimeType: params.mimeType,
      fileSizeBytes: params.fileSizeBytes,
    })
    fileExt = validated.fileExt
    canonicalMimeType = validated.canonicalMimeType
  } catch (err) {
    if (err instanceof AssetValidationError) {
      throw new DeliveryAssetError(err.status, err.code, err.message)
    }
    throw err
  }

  const owner = await resolveOwnerContext(repo, params)

  let targetAssetId = (params.assetId || '').trim()
  let expectedVersionNo = Number(params.expectedVersionNo ?? 0)
  let nextVersionNumber = 1

  if (targetAssetId) {
    const existing = await repo.findAssetById(targetAssetId)
    if (!existing) {
      throw new DeliveryAssetError(404, 'ASSET_NOT_FOUND', '교체 대상 추가 파일을 찾을 수 없습니다.')
    }
    const belongs =
      existing.owner_type === owner.ownerType &&
      (owner.ownerType === 'ebook' ? existing.ebook_id === owner.ownerId : existing.order_id === owner.ownerId)
    if (!belongs) {
      throw new DeliveryAssetError(403, 'ASSET_OWNER_MISMATCH', '해당 상품 또는 주문에 속한 추가 파일이 아닙니다.')
    }
    if (existing.current_version_no !== expectedVersionNo) {
      throw new DeliveryAssetError(
        409,
        'VERSION_CONFLICT',
        '다른 관리자가 먼저 파일을 교체했습니다. 새로고침 후 다시 시도해주세요.'
      )
    }
    nextVersionNumber = existing.current_version_no + 1
  } else {
    targetAssetId = crypto.randomUUID()
    expectedVersionNo = 0
    nextVersionNumber = 1
  }

  const storagePath = `${owner.storagePrefixRoot}/assets/${targetAssetId}/v${nextVersionNumber}/${Date.now()}-${crypto.randomUUID()}.${fileExt}`
  const signed = await repo.createSignedUploadUrl(owner.bucket, storagePath)

  const uploadTicket = signDeliveryAssetTicket({
    kind: 'delivery_asset',
    adminUserId: params.adminUserId,
    ownerType: owner.ownerType,
    ownerId: owner.ownerId,
    assetId: targetAssetId,
    storagePath: signed.path,
    fileExt,
    mimeType: canonicalMimeType,
    nextVersionNumber,
    expectedVersionNo,
    serverIsTest: owner.ownerType === 'report' ? Boolean(params.serverIsTest) : undefined,
    exp: Date.now() + EBOOK_UPLOAD_TICKET_TTL_MS,
  })

  return {
    bucket: owner.bucket,
    signedUrl: signed.signedUrl,
    token: signed.token,
    storagePath: signed.path,
    assetId: targetAssetId,
    fileExt,
    mimeType: canonicalMimeType,
    nextVersionNumber,
    expectedVersionNo,
    uploadTicket,
    expiresInSeconds: Math.floor(EBOOK_UPLOAD_TICKET_TTL_MS / 1000),
    maxFileSizeBytes: MAX_DELIVERY_ASSET_BYTES,
  }
}

async function cleanupFailedAssetUploadSafely(
  repo: DeliveryAssetRepository,
  params: {
    adminUserId: string
    bucket: string
    targetId: string
    storagePath: string
    reason: string
    allowDeleteIfUnreferenced: boolean
  }
) {
  const isReferenced = await repo.isStoragePathReferencedInDb(params.storagePath).catch(() => true)
  if (isReferenced) return

  if (!params.allowDeleteIfUnreferenced) {
    await repo
      .insertAuditLog({
        adminUserId: params.adminUserId,
        action: 'delivery_asset_orphan_cleanup_needed',
        targetTable: 'delivery_assets',
        targetId: params.targetId,
        afterSummary: { bucket: params.bucket, storage_path: params.storagePath, reason: params.reason },
        note: 'Uncertain DB commit result; deferred orphan asset cleanup check required',
      })
      .catch(() => undefined)
    return
  }

  try {
    await repo.removeStorageFile(params.bucket, params.storagePath)
  } catch (cleanupErr) {
    await repo
      .insertAuditLog({
        adminUserId: params.adminUserId,
        action: 'delivery_asset_orphan_cleanup_needed',
        targetTable: 'delivery_assets',
        targetId: params.targetId,
        afterSummary: {
          bucket: params.bucket,
          storage_path: params.storagePath,
          reason: params.reason,
          cleanup_error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
        },
        note: 'Failed to delete unreferenced failed asset upload',
      })
      .catch(() => undefined)
  }
}

export async function commitDeliveryAssetUpload(
  repo: DeliveryAssetRepository,
  params: {
    adminUserId: string
    ownerType: DeliveryAssetOwnerType
    productId?: string
    orderId?: string
    assetId: string
    displayName: string
    sortOrder?: number
    isActive?: boolean
    storagePath: string
    fileExt: string
    mimeType: string
    nextVersionNumber: number
    expectedVersionNo: number
    uploadTicket: string
    note?: string | null
    serverIsTest?: boolean
  }
) {
  if (!isMultiFileEnabled()) {
    throw new DeliveryAssetError(403, 'FEATURE_DISABLED', '현재 복수 파일 기능(MULTI_FILE_ENABLED)이 비활성화 상태입니다.')
  }
  const displayName = normalizeDisplayName(params.displayName)
  const sortOrder = normalizeSortOrder(params.sortOrder, 100)
  const isActive = params.isActive === undefined ? true : Boolean(params.isActive)
  const cleanExt = (params.fileExt || '').trim().toLowerCase()
  if (!isAllowedAssetExtension(cleanExt)) {
    throw new DeliveryAssetError(400, 'INVALID_FILE_EXTENSION', '지원하지 않는 파일 확장자입니다.')
  }

  const owner = await resolveOwnerContext(repo, params)
  const cleanPath = validateDeliveryAssetStoragePath(
    owner.storagePrefixRoot,
    params.assetId,
    params.nextVersionNumber,
    cleanExt,
    params.storagePath
  )

  verifyDeliveryAssetTicket(params.uploadTicket, {
    adminUserId: params.adminUserId,
    ownerType: owner.ownerType,
    ownerId: owner.ownerId,
    assetId: params.assetId,
    storagePath: cleanPath,
    fileExt: cleanExt,
    mimeType: (params.mimeType || '').trim().toLowerCase(),
    nextVersionNumber: params.nextVersionNumber,
    expectedVersionNo: params.expectedVersionNo,
    serverIsTest: owner.ownerType === 'report' ? Boolean(params.serverIsTest) : undefined,
  })

  const inspected = await repo.inspectStorageAsset(owner.bucket, cleanPath, cleanExt, MAX_DELIVERY_ASSET_BYTES)
  if (!inspected.exists) {
    throw new DeliveryAssetError(400, 'STORAGE_FILE_NOT_FOUND', 'Storage에서 업로드된 파일을 찾을 수 없습니다.')
  }

  if (inspected.exceededMaxBytes || inspected.sizeBytes <= 0) {
    await cleanupFailedAssetUploadSafely(repo, {
      adminUserId: params.adminUserId,
      bucket: owner.bucket,
      targetId: params.assetId,
      storagePath: cleanPath,
      reason: `Invalid file size: ${inspected.sizeBytes}`,
      allowDeleteIfUnreferenced: true,
    })
    throw new DeliveryAssetError(400, 'FILE_TOO_LARGE', '업로드된 파일 크기가 허용 범위(50MB 이하)를 벗어났습니다.')
  }

  if (!inspected.signatureValid) {
    await cleanupFailedAssetUploadSafely(repo, {
      adminUserId: params.adminUserId,
      bucket: owner.bucket,
      targetId: params.assetId,
      storagePath: cleanPath,
      reason: inspected.signatureReason || 'Invalid file signature',
      allowDeleteIfUnreferenced: true,
    })
    throw new DeliveryAssetError(
      400,
      'INVALID_FILE_SIGNATURE',
      `실제 파일 내용이 .${cleanExt.toUpperCase()} 형식과 일치하지 않거나 손상되었습니다.`
    )
  }

  try {
    return await repo.saveDeliveryAssetVersion({
      ownerType: owner.ownerType,
      ownerId: owner.ownerId,
      assetId: params.assetId,
      adminUserId: params.adminUserId,
      displayName,
      sortOrder,
      isActive,
      expectedVersionNo: params.expectedVersionNo,
      storagePath: cleanPath,
      fileExt: cleanExt,
      mimeType: (params.mimeType || '').trim().toLowerCase(),
      fileSizeBytes: inspected.sizeBytes,
      fileSha256: inspected.sha256,
      note: params.note?.trim() || null,
      serverIsTest: owner.ownerType === 'report' ? Boolean(params.serverIsTest) : null,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : '추가 파일 등록에 실패했습니다.'
    const isDeterministicRejection =
      msg.includes('Version conflict:') ||
      msg.includes('Invalid versioned storage_path:') ||
      msg.includes('Unauthorized admin user:') ||
      msg.includes('is not eligible')

    await cleanupFailedAssetUploadSafely(repo, {
      adminUserId: params.adminUserId,
      bucket: owner.bucket,
      targetId: params.assetId,
      storagePath: cleanPath,
      reason: msg,
      allowDeleteIfUnreferenced: isDeterministicRejection,
    })

    if (msg.includes('Version conflict:')) {
      throw new DeliveryAssetError(409, 'VERSION_CONFLICT', '동시 교체 요청으로 버전 충돌이 발생했습니다. 새로고침 후 다시 시도해주세요.')
    }
    throw new DeliveryAssetError(422, 'ASSET_COMMIT_FAILED', msg)
  }
}

export async function updateDeliveryAssetMeta(
  repo: DeliveryAssetRepository,
  params: {
    adminUserId: string
    ownerType: DeliveryAssetOwnerType
    productId?: string
    orderId?: string
    assetId: string
    displayName?: string
    sortOrder?: number
    isActive?: boolean
    serverIsTest?: boolean
  }
) {
  if (!isMultiFileEnabled()) {
    throw new DeliveryAssetError(403, 'FEATURE_DISABLED', '현재 복수 파일 기능(MULTI_FILE_ENABLED)이 비활성화 상태입니다.')
  }
  const owner = await resolveOwnerContext(repo, params)
  const asset = await repo.findAssetById(params.assetId)
  if (!asset) {
    throw new DeliveryAssetError(404, 'ASSET_NOT_FOUND', '대상 추가 파일을 찾을 수 없습니다.')
  }
  const belongs =
    asset.owner_type === owner.ownerType &&
    (owner.ownerType === 'ebook' ? asset.ebook_id === owner.ownerId : asset.order_id === owner.ownerId)
  if (!belongs) {
    throw new DeliveryAssetError(403, 'ASSET_OWNER_MISMATCH', '해당 상품 또는 주문에 속한 추가 파일이 아닙니다.')
  }

  const patch: { displayName?: string; sortOrder?: number; isActive?: boolean } = {}
  if (params.displayName !== undefined) {
    patch.displayName = normalizeDisplayName(params.displayName)
  }
  if (params.sortOrder !== undefined) {
    patch.sortOrder = normalizeSortOrder(params.sortOrder, asset.sort_order)
  }
  if (params.isActive !== undefined) {
    patch.isActive = Boolean(params.isActive)
  }

  const updated = await repo.updateAssetMeta({
    assetId: asset.id,
    ...patch,
  })

  await repo
    .insertAuditLog({
      adminUserId: params.adminUserId,
      action: 'delivery_asset_meta_updated',
      targetTable: 'delivery_assets',
      targetId: asset.id,
      afterSummary: {
        owner_type: owner.ownerType,
        owner_id: owner.ownerId,
        display_name: updated.display_name,
        sort_order: updated.sort_order,
        is_active: updated.is_active,
      },
      note: 'Updated additional delivery asset metadata',
    })
    .catch(() => undefined)

  return updated
}

export async function getAdminDeliveryAssetPreviewSignedUrl(
  repo: DeliveryAssetRepository,
  params: {
    ownerType: DeliveryAssetOwnerType
    productId?: string
    orderId?: string
    assetId: string
    versionId?: string | null
    serverIsTest?: boolean
  }
) {
  const owner = await resolveOwnerContext(repo, params)
  const asset = await repo.findAssetById(params.assetId)
  if (!asset) {
    throw new DeliveryAssetError(404, 'ASSET_NOT_FOUND', '미리볼 추가 파일을 찾을 수 없습니다.')
  }
  const belongs =
    asset.owner_type === owner.ownerType &&
    (owner.ownerType === 'ebook' ? asset.ebook_id === owner.ownerId : asset.order_id === owner.ownerId)
  if (!belongs) {
    throw new DeliveryAssetError(403, 'ASSET_OWNER_MISMATCH', '해당 상품 또는 주문에 속한 파일만 미리볼 수 있습니다.')
  }

  let targetPath = asset.storage_path
  let targetExt = asset.file_ext
  let targetBucket = asset.storage_bucket || (owner.ownerType === 'ebook' ? EBOOK_PRIVATE_BUCKET : REPORT_PRIVATE_BUCKET)

  if (params.versionId) {
    const ver = await repo.findAssetVersionById(asset.id, params.versionId)
    if (!ver) {
      throw new DeliveryAssetError(404, 'ASSET_VERSION_NOT_FOUND', '선택한 파일 버전을 찾을 수 없습니다.')
    }
    targetPath = ver.storage_path
    targetExt = ver.file_ext
    targetBucket = ver.storage_bucket
  }

  if (!targetPath || targetPath.includes('..')) {
    throw new DeliveryAssetError(404, 'ASSET_FILE_NOT_REGISTERED', '등록된 파일 경로가 없습니다.')
  }
  if (!isPreviewableAssetExtension(targetExt)) {
    throw new DeliveryAssetError(400, 'PREVIEW_NOT_SUPPORTED', 'ZIP 압축 파일은 미리보기를 지원하지 않습니다.')
  }

  const signedUrl = await repo.createSignedReadUrl(targetBucket, targetPath, REPORT_PREVIEW_URL_TTL_SECONDS)
  return {
    signedUrl,
    expiresInSeconds: REPORT_PREVIEW_URL_TTL_SECONDS,
    fileExt: targetExt,
    displayName: asset.display_name,
  }
}
