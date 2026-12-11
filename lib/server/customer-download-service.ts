import { isAllowedAssetExtension, sanitizeAssetDownloadFileName } from './asset-validation'
import { isMultiFileEnabled } from './feature-flags'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/customer-download-service must only be used on the server')
}

export const EBOOK_PRIVATE_BUCKET = 'ebooks-private'
export const REPORT_PRIVATE_BUCKET = 'report-files'
export const DEFAULT_DOWNLOAD_URL_TTL_SECONDS = 60

export class CustomerDownloadError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface DownloadOrderRecord {
  id: string
  merchant_uid: string
  user_id: string | null
  buyer_type: string | null
  payment_status: string
  order_status: string
  refund_status: string
  is_test: boolean | null
  is_legacy: boolean
  report_status: string | null
  report_review_status: string | null
  report_file_version: number
  report_file_path: string | null
  product_name: string | null
}

export interface DownloadEntitlementRecord {
  id: string
  order_id: string
  order_item_id: string
  ebook_id: string | null
  entitlement_type: 'ebook' | 'report'
  status: string
}

export interface DownloadEbookRecord {
  id: string
  title: string
  version: string
  storage_bucket: string
  storage_path: string | null
  is_active: boolean
}

export interface DownloadReportVersionRecord {
  version_no: number
  storage_bucket: string
  storage_path: string
  review_status: string
}

export interface DownloadDeliveryAssetRecord {
  id: string
  owner_type: 'ebook' | 'report'
  ebook_id: string | null
  order_id: string | null
  display_name: string
  is_active: boolean
  current_version_no: number
  storage_bucket: string
  storage_path: string | null
  file_ext: string | null
}

export interface CustomerDownloadRepository {
  findOrderById(orderId: string): Promise<DownloadOrderRecord | null>
  findGuestOrderIdByTokenHash(params: { merchantUid: string; accessTokenHash: string }): Promise<string | null>
  hasVerifiedPaidPayment(orderId: string, isTest: boolean): Promise<boolean>
  findActiveEbookEntitlement(orderId: string, ebookId: string): Promise<DownloadEntitlementRecord | null>
  verifyOrderItemSnapshotForEbook(params: { orderId: string; orderItemId: string; ebookId: string }): Promise<boolean>
  findActiveReportEntitlement(orderId: string): Promise<DownloadEntitlementRecord | null>
  findEbookById(ebookId: string): Promise<DownloadEbookRecord | null>
  findReportVersion(orderId: string, versionNo: number): Promise<DownloadReportVersionRecord | null>
  findDeliveryAssetById?(assetId: string): Promise<DownloadDeliveryAssetRecord | null>
  storageObjectExists(bucket: string, path: string): Promise<boolean>
  createSignedDownloadUrl(params: {
    bucket: string
    path: string
    expiresInSeconds: number
    downloadFileName: string
  }): Promise<string>
  insertDownloadLinkLog(params: {
    orderId: string
    orderItemId?: string | null
    entitlementId?: string | null
    assetType: 'ebook' | 'report'
    ebookId?: string | null
    fileVersion?: string | null
    actorType: 'member' | 'guest'
    status: 'issued' | 'failed'
    errorCode?: string | null
  }): Promise<void>
}

export function sanitizePdfDownloadFileName(rawTitle: string, versionLabel?: string | null): string {
  const base = (rawTitle || 'baekdohwa-document')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 60)
  const ver = versionLabel ? `_${versionLabel.replace(/[^a-zA-Z0-9._-]/g, '')}` : ''
  return `${base || 'baekdohwa-document'}${ver}.pdf`
}

export function resolveCustomerReportDownloadFileName(productName?: string | null): string {
  const raw = (productName || '').trim()
  if (raw.includes('궁합')) return '백도화_선천코드_궁합리포트.pdf'
  if (raw.includes('풍요')) return '백도화_선천코드_풍요리포트.pdf'
  if (raw.includes('연애')) return '백도화_선천코드_연애리포트.pdf'
  return sanitizePdfDownloadFileName(raw || '백도화_선천코드_리포트')
}

function assertSafeStoragePath(path: string | null | undefined): string {
  const clean = (path || '').trim()
  if (!clean || clean.includes('..') || clean.startsWith('/') || !clean.toLowerCase().endsWith('.pdf')) {
    throw new CustomerDownloadError(422, 'INVALID_FILE_PATH', '다운로드 가능한 파일 경로가 올바르지 않습니다.')
  }
  return clean
}

function assertSafeAssetStoragePath(path: string | null | undefined, fileExt: string | null | undefined): string {
  const clean = (path || '').trim()
  const ext = (fileExt || '').trim().toLowerCase()
  if (
    !clean ||
    clean.includes('..') ||
    clean.startsWith('/') ||
    !isAllowedAssetExtension(ext) ||
    !clean.toLowerCase().endsWith(`.${ext}`)
  ) {
    throw new CustomerDownloadError(422, 'INVALID_FILE_PATH', '다운로드 가능한 추가 파일 경로가 올바르지 않습니다.')
  }
  return clean
}

async function resolveAndVerifyOrderActor(
  repo: CustomerDownloadRepository,
  params: {
    orderId: string
    actorType: 'member' | 'guest'
    memberUserId?: string | null
    guestMerchantUid?: string | null
    guestAccessTokenHash?: string | null
    serverIsTest: boolean
  }
): Promise<DownloadOrderRecord> {
  if (params.actorType === 'member') {
    if (!params.memberUserId) {
      throw new CustomerDownloadError(401, 'UNAUTHORIZED', '로그인이 필요합니다.')
    }
  } else {
    if (!params.guestMerchantUid || !params.guestAccessTokenHash) {
      throw new CustomerDownloadError(401, 'GUEST_AUTH_REQUIRED', '비회원 주문 인증이 필요합니다.')
    }
    const verifiedOrderId = await repo.findGuestOrderIdByTokenHash({
      merchantUid: params.guestMerchantUid,
      accessTokenHash: params.guestAccessTokenHash,
    })
    if (!verifiedOrderId || verifiedOrderId !== params.orderId) {
      throw new CustomerDownloadError(403, 'GUEST_FORBIDDEN', '유효하지 않거나 만료된 비회원 주문 접근 권한입니다.')
    }
  }

  const order = await repo.findOrderById(params.orderId)
  if (!order) {
    throw new CustomerDownloadError(404, 'ORDER_NOT_FOUND', '주문을 찾을 수 없습니다.')
  }
  if (params.actorType === 'member' && order.user_id !== params.memberUserId) {
    throw new CustomerDownloadError(403, 'FORBIDDEN_ORDER_OWNER', '본인의 주문만 다운로드할 수 있습니다.')
  }
  if (order.is_legacy) {
    throw new CustomerDownloadError(403, 'LEGACY_ORDER_UNVERIFIED', '결제 검증이 완료되지 않은 기존 주문은 다운로드할 수 없습니다.')
  }
  if (order.is_test === null || order.is_test !== params.serverIsTest) {
    throw new CustomerDownloadError(403, 'TEST_LIVE_MODE_MISMATCH', '현재 운영 환경과 일치하지 않는 주문입니다.')
  }
  if (order.refund_status !== 'none') {
    throw new CustomerDownloadError(403, 'ORDER_REFUNDED_OR_RESTRICTED', '취소 또는 환불 처리 중인 주문은 다운로드할 수 없습니다.')
  }
  if (
    order.payment_status !== '결제완료' ||
    !['paid', 'preparing', 'shipped', 'delivered'].includes(order.order_status)
  ) {
    throw new CustomerDownloadError(403, 'PAYMENT_NOT_COMPLETED', '결제 및 입금 확인이 완료된 주문만 다운로드할 수 있습니다.')
  }

  const hasPaid = await repo.hasVerifiedPaidPayment(order.id, params.serverIsTest)
  if (!hasPaid) {
    throw new CustomerDownloadError(403, 'VERIFIED_PAYMENT_MISSING', '유효한 결제 검증 기록이 확인되지 않았습니다.')
  }

  return order
}

export async function issueCustomerEbookDownloadUrl(
  repo: CustomerDownloadRepository,
  params: {
    orderId: string
    ebookId: string
    assetId?: string | null
    actorType: 'member' | 'guest'
    memberUserId?: string | null
    guestMerchantUid?: string | null
    guestAccessTokenHash?: string | null
    serverIsTest: boolean
    ttlSeconds?: number
  }
) {
  const order = await resolveAndVerifyOrderActor(repo, params)

  const entitlement = await repo.findActiveEbookEntitlement(order.id, params.ebookId)
  if (!entitlement || entitlement.status !== 'active') {
    await repo.insertDownloadLinkLog({
      orderId: order.id,
      assetType: 'ebook',
      ebookId: params.ebookId,
      actorType: params.actorType,
      status: 'failed',
      errorCode: 'ENTITLEMENT_INACTIVE',
    }).catch((e) => console.error('[download_link_logs] insert failed:', e instanceof Error ? e.message : 'unknown'))
    throw new CustomerDownloadError(403, 'ENTITLEMENT_INACTIVE', '해당 전자책에 대한 유효한 구매 권한이 없습니다.')
  }

  const snapshotMatches = await repo.verifyOrderItemSnapshotForEbook({
    orderId: order.id,
    orderItemId: entitlement.order_item_id,
    ebookId: params.ebookId,
  })
  if (!snapshotMatches) {
    await repo.insertDownloadLinkLog({
      orderId: order.id,
      orderItemId: entitlement.order_item_id,
      entitlementId: entitlement.id,
      assetType: 'ebook',
      ebookId: params.ebookId,
      actorType: params.actorType,
      status: 'failed',
      errorCode: 'SNAPSHOT_MISMATCH',
    }).catch((e) => console.error('[download_link_logs] insert failed:', e instanceof Error ? e.message : 'unknown'))
    throw new CustomerDownloadError(403, 'SNAPSHOT_MISMATCH', '주문 상품 구성과 구매 권한이 일치하지 않습니다.')
  }

  const ebook = await repo.findEbookById(params.ebookId)
  if (!ebook || !ebook.is_active) {
    await repo.insertDownloadLinkLog({
      orderId: order.id,
      orderItemId: entitlement.order_item_id,
      entitlementId: entitlement.id,
      assetType: 'ebook',
      ebookId: params.ebookId,
      fileVersion: ebook?.version || null,
      actorType: params.actorType,
      status: 'failed',
      errorCode: 'EBOOK_FILE_UNREGISTERED',
    }).catch(() => undefined)
    throw new CustomerDownloadError(404, 'EBOOK_FILE_UNREGISTERED', '등록된 전자책 파일을 찾을 수 없습니다.')
  }

  let bucket = ebook.storage_bucket || EBOOK_PRIVATE_BUCKET
  let storagePath: string
  let downloadFileName: string
  let versionLabel: string

  if (params.assetId) {
    if (!isMultiFileEnabled()) {
      throw new CustomerDownloadError(403, 'FEATURE_DISABLED', '현재 추가 파일 다운로드 기능이 비활성화되어 있습니다.')
    }
    const asset = repo.findDeliveryAssetById ? await repo.findDeliveryAssetById(params.assetId) : null
    if (
      !asset ||
      asset.owner_type !== 'ebook' ||
      asset.ebook_id !== ebook.id ||
      !asset.is_active ||
      !asset.storage_path ||
      !asset.file_ext
    ) {
      await repo.insertDownloadLinkLog({
        orderId: order.id,
        orderItemId: entitlement.order_item_id,
        entitlementId: entitlement.id,
        assetType: 'ebook',
        ebookId: ebook.id,
        fileVersion: `asset:${params.assetId.slice(0, 8)}`,
        actorType: params.actorType,
        status: 'failed',
        errorCode: 'ASSET_NOT_FOUND',
      }).catch(() => undefined)
      throw new CustomerDownloadError(404, 'ASSET_NOT_FOUND', '다운로드 가능한 추가 파일을 찾을 수 없습니다.')
    }
    bucket = asset.storage_bucket || EBOOK_PRIVATE_BUCKET
    storagePath = assertSafeAssetStoragePath(asset.storage_path, asset.file_ext)
    downloadFileName = sanitizeAssetDownloadFileName(asset.display_name, asset.file_ext)
    versionLabel = `asset:${asset.id.slice(0, 8)}:v${asset.current_version_no}`
  } else {
    if (!ebook.storage_path) {
      await repo.insertDownloadLinkLog({
        orderId: order.id,
        orderItemId: entitlement.order_item_id,
        entitlementId: entitlement.id,
        assetType: 'ebook',
        ebookId: params.ebookId,
        fileVersion: ebook.version || null,
        actorType: params.actorType,
        status: 'failed',
        errorCode: 'EBOOK_FILE_UNREGISTERED',
      }).catch(() => undefined)
      throw new CustomerDownloadError(404, 'EBOOK_FILE_UNREGISTERED', '등록된 전자책 PDF 파일을 찾을 수 없습니다.')
    }
    storagePath = assertSafeStoragePath(ebook.storage_path)
    downloadFileName = sanitizePdfDownloadFileName(ebook.title)
    versionLabel = ebook.version
  }

  const exists = await repo.storageObjectExists(bucket, storagePath)
  if (!exists) {
    await repo.insertDownloadLinkLog({
      orderId: order.id,
      orderItemId: entitlement.order_item_id,
      entitlementId: entitlement.id,
      assetType: 'ebook',
      ebookId: ebook.id,
      fileVersion: versionLabel,
      actorType: params.actorType,
      status: 'failed',
      errorCode: 'STORAGE_OBJECT_MISSING',
    }).catch(() => undefined)
    throw new CustomerDownloadError(404, 'STORAGE_OBJECT_MISSING', '파일 저장소에서 파일을 찾을 수 없습니다. 잠시 후 다시 시도하거나 고객지원으로 문의해 주세요.')
  }

  // 환불·취소 동시성 완화: signed URL 발급 직전 주문 상태 및 권한 재확인
  await resolveAndVerifyOrderActor(repo, params)
  const recheckedEnt = await repo.findActiveEbookEntitlement(order.id, params.ebookId)
  if (!recheckedEnt || recheckedEnt.status !== 'active') {
    throw new CustomerDownloadError(403, 'ENTITLEMENT_INACTIVE', '구매 권한이 변경되어 다운로드할 수 없습니다.')
  }

  const expiresInSeconds = Math.max(10, Math.min(300, params.ttlSeconds ?? DEFAULT_DOWNLOAD_URL_TTL_SECONDS))

  try {
    const signedUrl = await repo.createSignedDownloadUrl({
      bucket,
      path: storagePath,
      expiresInSeconds,
      downloadFileName,
    })

    await repo.insertDownloadLinkLog({
      orderId: order.id,
      orderItemId: entitlement.order_item_id,
      entitlementId: entitlement.id,
      assetType: 'ebook',
      ebookId: ebook.id,
      fileVersion: versionLabel,
      actorType: params.actorType,
      status: 'issued',
    }).catch((e) => console.error('[download_link_logs] insert failed:', e instanceof Error ? e.message : 'unknown'))

    return {
      signedUrl,
      expiresInSeconds,
      fileName: downloadFileName,
      version: versionLabel,
    }
  } catch (err) {
    await repo.insertDownloadLinkLog({
      orderId: order.id,
      orderItemId: entitlement.order_item_id,
      entitlementId: entitlement.id,
      assetType: 'ebook',
      ebookId: ebook.id,
      fileVersion: versionLabel,
      actorType: params.actorType,
      status: 'failed',
      errorCode: 'SIGNED_URL_ISSUE_FAILED',
    }).catch(() => undefined)
    throw new CustomerDownloadError(500, 'SIGNED_URL_ISSUE_FAILED', '다운로드 보안 링크 생성에 실패했습니다. 다시 시도해 주세요.')
  }
}

export async function issueCustomerReportDownloadUrl(
  repo: CustomerDownloadRepository,
  params: {
    orderId: string
    assetId?: string | null
    actorType: 'member' | 'guest'
    memberUserId?: string | null
    guestMerchantUid?: string | null
    guestAccessTokenHash?: string | null
    serverIsTest: boolean
    ttlSeconds?: number
  }
) {
  const order = await resolveAndVerifyOrderActor(repo, params)

  const entitlement = await repo.findActiveReportEntitlement(order.id)
  if (!entitlement || entitlement.status !== 'active') {
    await repo.insertDownloadLinkLog({
      orderId: order.id,
      assetType: 'report',
      actorType: params.actorType,
      status: 'failed',
      errorCode: 'REPORT_ENTITLEMENT_INACTIVE',
    }).catch(() => undefined)
    throw new CustomerDownloadError(403, 'REPORT_ENTITLEMENT_INACTIVE', '유효한 리포트 구매 권한이 없습니다.')
  }

  if (order.report_review_status !== 'approved' || !order.report_file_version || !order.report_file_path) {
    await repo.insertDownloadLinkLog({
      orderId: order.id,
      orderItemId: entitlement.order_item_id,
      entitlementId: entitlement.id,
      assetType: 'report',
      fileVersion: order.report_file_version ? `v${order.report_file_version}` : null,
      actorType: params.actorType,
      status: 'failed',
      errorCode: 'REPORT_NOT_APPROVED',
    }).catch(() => undefined)
    throw new CustomerDownloadError(403, 'REPORT_NOT_APPROVED', '아직 최종 승인이 완료되지 않은 리포트입니다. 검수 완료 후 다운로드할 수 있습니다.')
  }

  let bucket: string
  let storagePath: string
  let downloadFileName: string
  let versionLabel: string

  if (params.assetId) {
    if (!isMultiFileEnabled()) {
      throw new CustomerDownloadError(403, 'FEATURE_DISABLED', '현재 추가 파일 다운로드 기능이 비활성화되어 있습니다.')
    }
    const asset = repo.findDeliveryAssetById ? await repo.findDeliveryAssetById(params.assetId) : null
    if (
      !asset ||
      asset.owner_type !== 'report' ||
      asset.order_id !== order.id ||
      !asset.is_active ||
      !asset.storage_path ||
      !asset.file_ext
    ) {
      await repo.insertDownloadLinkLog({
        orderId: order.id,
        orderItemId: entitlement.order_item_id,
        entitlementId: entitlement.id,
        assetType: 'report',
        fileVersion: `asset:${params.assetId.slice(0, 8)}`,
        actorType: params.actorType,
        status: 'failed',
        errorCode: 'ASSET_NOT_FOUND',
      }).catch(() => undefined)
      throw new CustomerDownloadError(404, 'ASSET_NOT_FOUND', '다운로드 가능한 리포트 추가 파일을 찾을 수 없습니다.')
    }
    bucket = asset.storage_bucket || REPORT_PRIVATE_BUCKET
    storagePath = assertSafeAssetStoragePath(asset.storage_path, asset.file_ext)
    if (!storagePath.startsWith(`${order.id}/assets/`)) {
      throw new CustomerDownloadError(403, 'INVALID_REPORT_PATH', '허용되지 않은 리포트 파일 경로입니다.')
    }
    downloadFileName = sanitizeAssetDownloadFileName(asset.display_name, asset.file_ext)
    versionLabel = `asset:${asset.id.slice(0, 8)}:v${asset.current_version_no}`
  } else {
    const versionRow = await repo.findReportVersion(order.id, order.report_file_version)
    if (
      !versionRow ||
      versionRow.review_status !== 'approved' ||
      versionRow.storage_path !== order.report_file_path
    ) {
      await repo.insertDownloadLinkLog({
        orderId: order.id,
        orderItemId: entitlement.order_item_id,
        entitlementId: entitlement.id,
        assetType: 'report',
        fileVersion: `v${order.report_file_version}`,
        actorType: params.actorType,
        status: 'failed',
        errorCode: 'REPORT_VERSION_MISMATCH',
      }).catch(() => undefined)
      throw new CustomerDownloadError(403, 'REPORT_VERSION_MISMATCH', '승인된 리포트 버전 정보가 일치하지 않습니다.')
    }

    bucket = versionRow.storage_bucket || REPORT_PRIVATE_BUCKET
    storagePath = assertSafeStoragePath(versionRow.storage_path)
    if (!storagePath.startsWith(`${order.id}/`)) {
      throw new CustomerDownloadError(403, 'INVALID_REPORT_PATH', '허용되지 않은 리포트 파일 경로입니다.')
    }
    downloadFileName = resolveCustomerReportDownloadFileName(order.product_name)
    versionLabel = `v${order.report_file_version}`
  }

  const exists = await repo.storageObjectExists(bucket, storagePath)
  if (!exists) {
    await repo.insertDownloadLinkLog({
      orderId: order.id,
      orderItemId: entitlement.order_item_id,
      entitlementId: entitlement.id,
      assetType: 'report',
      fileVersion: versionLabel,
      actorType: params.actorType,
      status: 'failed',
      errorCode: 'STORAGE_OBJECT_MISSING',
    }).catch(() => undefined)
    throw new CustomerDownloadError(404, 'STORAGE_OBJECT_MISSING', '리포트 파일을 찾을 수 없습니다. 잠시 후 다시 시도하거나 고객지원으로 문의해 주세요.')
  }

  // 환불·리포트 재등록 동시성 완화: signed URL 발급 직전 주문·승인 버전·권한 재확인
  const recheckedOrder = await resolveAndVerifyOrderActor(repo, params)
  const recheckedEnt = await repo.findActiveReportEntitlement(order.id)
  if (
    !recheckedEnt ||
    recheckedEnt.status !== 'active' ||
    recheckedOrder.report_review_status !== 'approved' ||
    (!params.assetId &&
      (recheckedOrder.report_file_version !== order.report_file_version ||
        recheckedOrder.report_file_path !== order.report_file_path))
  ) {
    throw new CustomerDownloadError(403, 'REPORT_STATE_CHANGED', '리포트 승인 상태가 변경되어 다운로드할 수 없습니다.')
  }

  const expiresInSeconds = Math.max(10, Math.min(300, params.ttlSeconds ?? DEFAULT_DOWNLOAD_URL_TTL_SECONDS))

  try {
    const signedUrl = await repo.createSignedDownloadUrl({
      bucket,
      path: storagePath,
      expiresInSeconds,
      downloadFileName,
    })

    await repo.insertDownloadLinkLog({
      orderId: order.id,
      orderItemId: entitlement.order_item_id,
      entitlementId: entitlement.id,
      assetType: 'report',
      fileVersion: versionLabel,
      actorType: params.actorType,
      status: 'issued',
    }).catch((e) => console.error('[download_link_logs] insert failed:', e instanceof Error ? e.message : 'unknown'))

    return {
      signedUrl,
      expiresInSeconds,
      fileName: downloadFileName,
      version: versionLabel,
    }
  } catch {
    await repo.insertDownloadLinkLog({
      orderId: order.id,
      orderItemId: entitlement.order_item_id,
      entitlementId: entitlement.id,
      assetType: 'report',
      fileVersion: versionLabel,
      actorType: params.actorType,
      status: 'failed',
      errorCode: 'SIGNED_URL_ISSUE_FAILED',
    }).catch(() => undefined)
    throw new CustomerDownloadError(500, 'SIGNED_URL_ISSUE_FAILED', '다운로드 보안 링크 생성에 실패했습니다. 다시 시도해 주세요.')
  }
}
