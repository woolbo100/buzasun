import crypto from 'crypto'
import {
  AllowedAssetExtension,
  InspectedAssetResult,
  isAllowedAssetExtension,
} from './asset-validation'
import {
  EBOOK_UPLOAD_TICKET_TTL_MS,
  InspectedPdfResult,
  MAX_EBOOK_PDF_BYTES,
  signUploadTicket,
  validatePdfUploadMetadata,
  verifyUploadTicket,
} from './admin-ebook-bundle-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/admin-report-service must only be used on the server')
}

export const REPORT_PRIVATE_BUCKET = 'report-files'
export const REPORT_PREVIEW_URL_TTL_SECONDS = 60

export class AdminReportError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface AdminReportOrderRecord {
  id: string
  merchant_uid: string
  payment_status: string
  order_status: string
  refund_status: string
  is_test: boolean | null
  is_legacy: boolean
  report_status: string | null
  report_review_status: string | null
  report_file_version: number
  report_file_path: string | null
  report_rejected_reason: string | null
  report_delivered_at: string | null
}

export interface AdminReportRepository {
  findOrderById(orderId: string): Promise<AdminReportOrderRecord | null>
  findReportVersion(
    orderId: string,
    versionNo: number
  ): Promise<{
    storage_path: string
    file_sha256: string | null
    file_size_bytes: number | null
    review_status: string
  } | null>
  countReportItems(orderId: string): Promise<number>
  hasVerifiedPaidPayment(orderId: string, isTest: boolean): Promise<boolean>
  hasActiveReportEntitlement(orderId: string): Promise<boolean>
  hasActiveClaim?(orderId: string): Promise<boolean>
  isStoragePathReferencedInDb(orderId: string, storagePath: string): Promise<boolean>
  listActiveReportAssetsForApproval?(orderId: string): Promise<
    Array<{
      id: string
      display_name: string
      storage_bucket: string
      storage_path: string | null
      file_ext: string | null
      file_size_bytes: number | null
      file_sha256: string | null
    }>
  >
  inspectStorageAsset?(
    bucket: string,
    path: string,
    expectedExt: AllowedAssetExtension,
    maxBytes: number
  ): Promise<InspectedAssetResult>
  createSignedUploadUrl(bucket: string, path: string): Promise<{ signedUrl: string; token: string; path: string }>
  inspectStoragePdf(bucket: string, path: string, maxBytes: number): Promise<InspectedPdfResult>
  removeStorageFile(bucket: string, path: string): Promise<void>
  createSignedReadUrl(bucket: string, path: string, expiresInSeconds: number): Promise<string>
  startReportWriting(params: {
    orderId: string
    adminUserId: string
    serverIsTest: boolean
    fulfillmentId?: string | null
  }): Promise<any>
  recordReportPdfUpload(params: {
    orderId: string
    adminUserId: string
    storagePath: string
    serverIsTest: boolean
    fileSha256: string
    fileSizeBytes: number
    fulfillmentId?: string | null
  }): Promise<any>
  reviewAndApproveReport(params: {
    orderId: string
    adminUserId: string
    decision: 'approve' | 'reject'
    expectedVersion: number
    serverIsTest: boolean
    rejectedReason: string | null
    fulfillmentId?: string | null
  }): Promise<any>
  insertAuditLog(params: {
    adminUserId: string
    action: string
    targetTable: string
    targetId: string
    afterSummary: Record<string, unknown>
    note: string
  }): Promise<void>
}

export function validateReportStoragePath(orderId: string, expectedVersionNo: number, storagePath: string): string {
  const cleanPath = (storagePath || '').trim()
  const prefix = `${orderId}/v${expectedVersionNo}/`
  if (!cleanPath || cleanPath.includes('..') || !cleanPath.startsWith(prefix) || !cleanPath.toLowerCase().endsWith('.pdf')) {
    throw new AdminReportError(400, 'INVALID_REPORT_STORAGE_PATH', '허용되지 않은 리포트 파일 경로입니다.')
  }
  return cleanPath
}

async function assertEligibleReportOrder(
  repo: AdminReportRepository,
  orderId: string,
  expectedIsTest: boolean
): Promise<AdminReportOrderRecord> {
  const order = await repo.findOrderById(orderId)
  if (!order) {
    throw new AdminReportError(404, 'ORDER_NOT_FOUND', '주문을 찾을 수 없습니다.')
  }
  if (order.is_legacy) {
    throw new AdminReportError(400, 'LEGACY_ORDER_BLOCKED', '기존 legacy 주문은 대상이 아닙니다.')
  }
  if (order.is_test === null || order.is_test !== expectedIsTest) {
    throw new AdminReportError(403, 'TEST_LIVE_MODE_MISMATCH', '테스트 주문과 실제 주문 모드가 일치하지 않습니다.')
  }
  if (
    order.payment_status !== '결제완료' ||
    !['paid', 'preparing', 'shipped', 'delivered'].includes(order.order_status) ||
    order.refund_status !== 'none'
  ) {
    throw new AdminReportError(422, 'ORDER_NOT_ELIGIBLE', '결제완료 상태의 정상 리포트 주문만 처리할 수 있습니다.')
  }

  const reportItemCount = await repo.countReportItems(orderId)
  if (reportItemCount !== 1) {
    throw new AdminReportError(422, 'INVALID_REPORT_ORDER_ITEMS', '단건 디지털 리포트 주문만 업로드·검수할 수 있습니다.')
  }

  const [hasPaid, hasEnt] = await Promise.all([
    repo.hasVerifiedPaidPayment(orderId, expectedIsTest),
    repo.hasActiveReportEntitlement(orderId),
  ])
  if (!hasPaid || !hasEnt) {
    throw new AdminReportError(422, 'MISSING_PAYMENT_OR_ENTITLEMENT', '검증된 결제 기록 또는 활성 리포트 구매 권한이 없습니다.')
  }

  return order
}

export async function createReportSignedUpload(
  repo: AdminReportRepository,
  params: {
    adminUserId: string
    orderId: string
    fileName: string
    mimeType: string
    fileSizeBytes: number
    expectedVersionNo: number
    serverIsTest: boolean
  }
) {
  try {
    validatePdfUploadMetadata({
      fileName: params.fileName,
      mimeType: params.mimeType,
      fileSizeBytes: params.fileSizeBytes,
    })
  } catch (err: any) {
    throw new AdminReportError(err?.status || 400, err?.code || 'INVALID_PDF_METADATA', err?.message || '잘못된 PDF 메타데이터입니다.')
  }

  const order = await assertEligibleReportOrder(repo, params.orderId, params.serverIsTest)
  if ((order.report_file_version || 0) !== params.expectedVersionNo) {
    throw new AdminReportError(409, 'VERSION_CONFLICT', '다른 관리자가 먼저 리포트를 수정했습니다. 새로고침 후 다시 시도해주세요.')
  }

  const nextVersionNumber = (order.report_file_version || 0) + 1
  const storagePath = `${params.orderId}/v${nextVersionNumber}/${Date.now()}-${crypto.randomUUID()}.pdf`

  const signed = await repo.createSignedUploadUrl(REPORT_PRIVATE_BUCKET, storagePath)
  const uploadTicket = signUploadTicket({
    adminUserId: params.adminUserId,
    productId: params.orderId,
    storagePath: signed.path,
    nextVersionNumber,
    expectedVersion: String(params.expectedVersionNo),
    serverIsTest: params.serverIsTest,
    exp: Date.now() + EBOOK_UPLOAD_TICKET_TTL_MS,
  })

  return {
    bucket: REPORT_PRIVATE_BUCKET,
    signedUrl: signed.signedUrl,
    token: signed.token,
    storagePath: signed.path,
    nextVersionNumber,
    expectedVersionNo: params.expectedVersionNo,
    uploadTicket,
    expiresInSeconds: Math.floor(EBOOK_UPLOAD_TICKET_TTL_MS / 1000),
    maxFileSizeBytes: MAX_EBOOK_PDF_BYTES,
  }
}

async function cleanupFailedReportUploadSafely(
  repo: AdminReportRepository,
  params: {
    adminUserId: string
    orderId: string
    storagePath: string
    reason: string
    allowDeleteIfUnreferenced: boolean
  }
) {
  const isReferenced = await repo.isStoragePathReferencedInDb(params.orderId, params.storagePath).catch(() => true)
  if (isReferenced) {
    return
  }

  if (!params.allowDeleteIfUnreferenced) {
    await repo.insertAuditLog({
      adminUserId: params.adminUserId,
      action: 'report_orphan_file_cleanup_needed',
      targetTable: 'orders',
      targetId: params.orderId,
      afterSummary: { bucket: REPORT_PRIVATE_BUCKET, storage_path: params.storagePath, reason: params.reason },
      note: 'Uncertain DB commit result; deferred orphan report PDF cleanup check required',
    }).catch(() => undefined)
    return
  }

  try {
    await repo.removeStorageFile(REPORT_PRIVATE_BUCKET, params.storagePath)
  } catch (cleanupErr) {
    await repo.insertAuditLog({
      adminUserId: params.adminUserId,
      action: 'report_orphan_file_cleanup_needed',
      targetTable: 'orders',
      targetId: params.orderId,
      afterSummary: {
        bucket: REPORT_PRIVATE_BUCKET,
        storage_path: params.storagePath,
        reason: params.reason,
        cleanup_error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
      },
      note: 'Failed to delete unreferenced failed report PDF; manual cleanup required',
    }).catch(() => undefined)
  }
}

export async function commitReportPdfUpload(
  repo: AdminReportRepository,
  params: {
    adminUserId: string
    orderId: string
    storagePath: string
    nextVersionNumber: number
    expectedVersionNo: number
    uploadTicket: string
    serverIsTest: boolean
  }
) {
  const cleanPath = validateReportStoragePath(params.orderId, params.nextVersionNumber, params.storagePath)
  try {
    verifyUploadTicket(params.uploadTicket, {
      adminUserId: params.adminUserId,
      productId: params.orderId,
      storagePath: cleanPath,
      nextVersionNumber: params.nextVersionNumber,
      expectedVersion: String(params.expectedVersionNo),
      serverIsTest: params.serverIsTest,
    })
  } catch (err: any) {
    throw new AdminReportError(err?.status || 403, err?.code || 'INVALID_UPLOAD_TICKET', err?.message || '업로드 승인 토큰 검증 실패')
  }

  await assertEligibleReportOrder(repo, params.orderId, params.serverIsTest)

  const inspected = await repo.inspectStoragePdf(REPORT_PRIVATE_BUCKET, cleanPath, MAX_EBOOK_PDF_BYTES)
  if (!inspected.exists) {
    throw new AdminReportError(400, 'STORAGE_FILE_NOT_FOUND', 'Storage에서 업로드된 리포트 PDF를 찾을 수 없습니다.')
  }

  if (inspected.exceededMaxBytes || inspected.sizeBytes <= 0) {
    await cleanupFailedReportUploadSafely(repo, {
      adminUserId: params.adminUserId,
      orderId: params.orderId,
      storagePath: cleanPath,
      reason: `Invalid file size: ${inspected.sizeBytes}`,
      allowDeleteIfUnreferenced: true,
    })
    throw new AdminReportError(400, 'FILE_TOO_LARGE', '업로드된 파일 크기가 허용 범위를 벗어났습니다.')
  }

  if (!inspected.hasPdfHeader || !inspected.hasPdfEof) {
    await cleanupFailedReportUploadSafely(repo, {
      adminUserId: params.adminUserId,
      orderId: params.orderId,
      storagePath: cleanPath,
      reason: `Invalid PDF structure (header=${inspected.hasPdfHeader}, eof=${inspected.hasPdfEof})`,
      allowDeleteIfUnreferenced: true,
    })
    throw new AdminReportError(400, 'INVALID_PDF_SIGNATURE', '유효한 PDF 파일 구조(%PDF- 헤더 및 %%EOF 트레일러)가 아닙니다.')
  }

  try {
    return await repo.recordReportPdfUpload({
      orderId: params.orderId,
      adminUserId: params.adminUserId,
      storagePath: cleanPath,
      serverIsTest: params.serverIsTest,
      fileSha256: inspected.sha256,
      fileSizeBytes: inspected.sizeBytes,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : '리포트 PDF 등록에 실패했습니다.'
    const isDeterministicRejection =
      msg.includes('Invalid versioned storage_path:') ||
      msg.includes('Unauthorized admin user:') ||
      msg.includes('is not eligible for report upload')

    await cleanupFailedReportUploadSafely(repo, {
      adminUserId: params.adminUserId,
      orderId: params.orderId,
      storagePath: cleanPath,
      reason: msg,
      allowDeleteIfUnreferenced: isDeterministicRejection,
    })
    throw new AdminReportError(422, 'REPORT_UPLOAD_COMMIT_FAILED', msg)
  }
}

export async function getAdminReportPreviewSignedUrl(
  repo: AdminReportRepository,
  params: { orderId: string; storagePath?: string | null; serverIsTest: boolean }
) {
  const order = await assertEligibleReportOrder(repo, params.orderId, params.serverIsTest)
  const targetPath = (params.storagePath || order.report_file_path || '').trim()
  if (!targetPath || targetPath.includes('..') || !targetPath.startsWith(`${params.orderId}/`)) {
    throw new AdminReportError(404, 'REPORT_PDF_NOT_FOUND', '미리볼 수 있는 리포트 PDF가 없습니다.')
  }
  const isReferenced = await repo.isStoragePathReferencedInDb(params.orderId, targetPath)
  if (!isReferenced) {
    throw new AdminReportError(403, 'UNREFERENCED_REPORT_PATH', '해당 주문에 등록된 PDF 파일만 미리볼 수 있습니다.')
  }

  const signedUrl = await repo.createSignedReadUrl(REPORT_PRIVATE_BUCKET, targetPath, REPORT_PREVIEW_URL_TTL_SECONDS)
  return {
    signedUrl,
    expiresInSeconds: REPORT_PREVIEW_URL_TTL_SECONDS,
  }
}

export async function reviewReportPdf(
  repo: AdminReportRepository,
  params: {
    adminUserId: string
    orderId: string
    decision: 'approve' | 'reject'
    expectedVersion: number
    rejectedReason?: string | null
    serverIsTest: boolean
  }
) {
  const order = await assertEligibleReportOrder(repo, params.orderId, params.serverIsTest)
  if ((order.report_file_version || 0) !== params.expectedVersion) {
    throw new AdminReportError(409, 'VERSION_CONFLICT', '검수 중인 리포트 버전이 최신과 다릅니다. 새로고침 후 다시 확인해주세요.')
  }
  if (!order.report_file_path) {
    throw new AdminReportError(422, 'REPORT_PDF_NOT_UPLOADED', '업로드된 리포트 PDF가 없어 승인/반려할 수 없습니다.')
  }

  // 승인 전 Storage 내 실제 PDF 파일 존재 및 검수 대상 SHA-256·크기 일치 여부 재확인
  if (params.decision === 'approve') {
    if (repo.hasActiveClaim) {
      const activeClaim = await repo.hasActiveClaim(params.orderId)
      if (activeClaim) {
        throw new AdminReportError(
          409,
          'REPORT_BLOCKED_BY_ACTIVE_CLAIM',
          '진행 중인 환불 신청이 있어 리포트 최종 승인 및 고객 전달이 차단되었습니다. 먼저 주문 상세에서 환불 신청을 처리해 주세요.'
        )
      }
    }
    const versionRow = await repo.findReportVersion(params.orderId, params.expectedVersion)
    if (!versionRow || versionRow.storage_path !== order.report_file_path) {
      throw new AdminReportError(422, 'VERSION_PATH_MISMATCH', '검수 버전 이력과 현재 리포트 파일 경로가 일치하지 않습니다.')
    }
    const inspected = await repo.inspectStoragePdf(REPORT_PRIVATE_BUCKET, order.report_file_path, MAX_EBOOK_PDF_BYTES)
    if (!inspected.exists || !inspected.hasPdfHeader || !inspected.hasPdfEof) {
      throw new AdminReportError(422, 'STORAGE_PDF_MISSING_OR_INVALID', 'Storage에서 유효한 리포트 PDF 파일을 확인할 수 없습니다.')
    }
    if (
      (versionRow.file_sha256 && inspected.sha256 !== versionRow.file_sha256) ||
      (versionRow.file_size_bytes && inspected.sizeBytes !== versionRow.file_size_bytes)
    ) {
      throw new AdminReportError(422, 'STORAGE_PDF_HASH_MISMATCH', 'Storage 파일이 검수 당시 등록된 원본 PDF와 일치하지 않습니다.')
    }

    // 등록된 활성 추가 파일이 있으면 승인 전 무결성도 함께 확인
    if (repo.listActiveReportAssetsForApproval && repo.inspectStorageAsset) {
      const activeAssets = await repo.listActiveReportAssetsForApproval(params.orderId)
      for (const asset of activeAssets) {
        const ext = (asset.file_ext || '').trim().toLowerCase()
        if (!asset.storage_path || !isAllowedAssetExtension(ext)) {
          throw new AdminReportError(
            422,
            'REPORT_ASSET_INVALID',
            `추가 파일(${asset.display_name})의 경로 또는 형식이 올바르지 않습니다.`
          )
        }
        const assetInspected = await repo.inspectStorageAsset(
          asset.storage_bucket || REPORT_PRIVATE_BUCKET,
          asset.storage_path,
          ext,
          MAX_EBOOK_PDF_BYTES
        )
        if (!assetInspected.exists || !assetInspected.signatureValid || assetInspected.exceededMaxBytes) {
          throw new AdminReportError(
            422,
            'REPORT_ASSET_STORAGE_INVALID',
            `추가 파일(${asset.display_name})을 Storage에서 정상 확인할 수 없습니다.`
          )
        }
        if (
          (asset.file_sha256 && assetInspected.sha256 !== asset.file_sha256) ||
          (asset.file_size_bytes && assetInspected.sizeBytes !== asset.file_size_bytes)
        ) {
          throw new AdminReportError(
            422,
            'REPORT_ASSET_HASH_MISMATCH',
            `추가 파일(${asset.display_name})이 업로드 당시 원본과 일치하지 않습니다.`
          )
        }
      }
    }
  }

  return repo.reviewAndApproveReport({
    orderId: params.orderId,
    adminUserId: params.adminUserId,
    decision: params.decision,
    expectedVersion: params.expectedVersion,
    serverIsTest: params.serverIsTest,
    rejectedReason: params.rejectedReason?.trim() || null,
  })
}
