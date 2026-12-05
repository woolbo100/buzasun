import crypto from 'crypto'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/admin-ebook-bundle-service must only be used on the server')
}

export const EBOOK_PRIVATE_BUCKET = 'ebooks-private'
export const MAX_EBOOK_PDF_BYTES = 50 * 1024 * 1024 // 50MB (Supabase Free 플랜 단일 파일 상한 기준)
export const EBOOK_PREVIEW_URL_TTL_SECONDS = 60
export const EBOOK_UPLOAD_TICKET_TTL_MS = 2 * 60 * 60 * 1000 // Supabase Signed Upload URL 2시간 유효기간과 일치

export class AdminEbookBundleError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface AdminProductRecord {
  id: string
  slug: string
  product_id: string | null
  name: string
  type: string
  price: number
  is_active: boolean
  main_image?: string | null
  short_description?: string | null
  description?: string | null
  category?: string | null
  payment_name?: string | null
}

export interface AdminEbookRecord {
  id: string
  slug: string
  product_id: string | null
  title: string
  version: string
  storage_bucket: string
  storage_path: string | null
  file_size_bytes: number | null
  file_sha256: string | null
  uploaded_at: string | null
  uploaded_by: string | null
  is_active: boolean
}

export interface InspectedPdfResult {
  exists: boolean
  sizeBytes: number
  sha256: string
  hasPdfHeader: boolean
  hasPdfEof: boolean
  exceededMaxBytes: boolean
}

export interface AdminEbookBundleRepository {
  findProductById(productId: string): Promise<AdminProductRecord | null>
  findEbookByProductId(productId: string): Promise<AdminEbookRecord | null>
  countEbookVersions(ebookId: string): Promise<number>
  isStoragePathReferencedInDb(storagePath: string): Promise<boolean>
  createSignedUploadUrl(bucket: string, path: string): Promise<{ signedUrl: string; token: string; path: string }>
  inspectStoragePdf(bucket: string, path: string, maxBytes: number): Promise<InspectedPdfResult>
  removeStorageFile(bucket: string, path: string): Promise<void>
  createSignedReadUrl(bucket: string, path: string, expiresInSeconds: number): Promise<string>
  registerEbookPdfVersion(params: {
    productId: string
    adminUserId: string
    storagePath: string
    fileSizeBytes: number
    fileSha256: string
    expectedVersion: string | null
    note: string | null
  }): Promise<{
    deduplicated?: boolean
    ebook_id: string
    product_id: string
    version: string
    storage_path: string
    file_size_bytes: number
    file_sha256: string
  }>
  insertAuditLog(params: {
    adminUserId: string
    action: string
    targetTable: string
    targetId: string
    afterSummary: Record<string, unknown>
    note: string
  }): Promise<void>
  saveAdminBundleProduct(params: {
    adminUserId: string
    bundleProductId: string | null
    name: string
    slug: string
    price: number
    category: string
    shortDescription: string
    description: string
    mainImage: string
    paymentName: string
    isActive: boolean
    ebookIds: string[]
  }): Promise<{
    product: { id: string; slug: string; name: string; type: string; price: number; is_active: boolean }
    bundle: { bundle_product_id: string; ebook_count: number }
  }>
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

export function signUploadTicket(payload: {
  adminUserId: string
  productId: string
  storagePath: string
  nextVersionNumber: number
  expectedVersion: string | null
  serverIsTest?: boolean
  exp: number
}): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = crypto.createHmac('sha256', getTicketSecret()).update(encoded).digest('base64url')
  return `${encoded}.${sig}`
}

export function verifyUploadTicket(
  ticket: string,
  expected: {
    adminUserId: string
    productId: string
    storagePath: string
    nextVersionNumber: number
    expectedVersion: string | null
    serverIsTest?: boolean
  }
) {
  const parts = (ticket || '').split('.')
  if (parts.length !== 2) {
    throw new AdminEbookBundleError(400, 'INVALID_UPLOAD_TICKET', '유효하지 않은 업로드 승인 토큰입니다.')
  }
  const [encoded, providedSig] = parts
  const expectedSig = crypto.createHmac('sha256', getTicketSecret()).update(encoded).digest('base64url')
  const a = Buffer.from(providedSig)
  const b = Buffer.from(expectedSig)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AdminEbookBundleError(403, 'INVALID_UPLOAD_TICKET', '업로드 승인 토큰 서명이 일치하지 않습니다.')
  }

  const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  if (!decoded || typeof decoded.exp !== 'number' || Date.now() > decoded.exp) {
    throw new AdminEbookBundleError(400, 'UPLOAD_TICKET_EXPIRED', '업로드 승인 유효기간(2시간)이 만료되었습니다. 다시 시도해주세요.')
  }
  if (
    decoded.adminUserId !== expected.adminUserId ||
    decoded.productId !== expected.productId ||
    decoded.storagePath !== expected.storagePath ||
    decoded.nextVersionNumber !== expected.nextVersionNumber ||
    (decoded.expectedVersion ?? null) !== (expected.expectedVersion ?? null) ||
    (expected.serverIsTest !== undefined && decoded.serverIsTest !== expected.serverIsTest)
  ) {
    throw new AdminEbookBundleError(403, 'UPLOAD_TICKET_MISMATCH', '승인된 업로드 요청 정보(상품/경로/버전)와 일치하지 않습니다.')
  }
}

export async function inspectPdfStream(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<InspectedPdfResult> {
  const reader = stream.getReader()
  const hash = crypto.createHash('sha256')
  let totalBytes = 0
  let headerBytes = Buffer.alloc(0)
  let tailBuffer = Buffer.alloc(0)
  let exceededMaxBytes = false

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value || value.length === 0) continue

    totalBytes += value.length
    if (totalBytes > maxBytes) {
      exceededMaxBytes = true
      await reader.cancel().catch(() => undefined)
      break
    }

    const chunkBuf = Buffer.from(value)
    if (headerBytes.length < 8) {
      headerBytes = Buffer.concat([headerBytes, chunkBuf]).subarray(0, 8)
    }

    hash.update(chunkBuf)
    tailBuffer = Buffer.concat([tailBuffer, chunkBuf])
    if (tailBuffer.length > 2048) {
      tailBuffer = tailBuffer.subarray(tailBuffer.length - 2048)
    }
  }

  const hasPdfHeader =
    headerBytes.length >= 5 &&
    headerBytes[0] === 0x25 && // %
    headerBytes[1] === 0x50 && // P
    headerBytes[2] === 0x44 && // D
    headerBytes[3] === 0x46 && // F
    headerBytes[4] === 0x2d    // -

  const hasPdfEof = tailBuffer.toString('latin1').includes('%%EOF')

  return {
    exists: true,
    sizeBytes: totalBytes,
    sha256: exceededMaxBytes ? '' : hash.digest('hex'),
    hasPdfHeader,
    hasPdfEof,
    exceededMaxBytes,
  }
}

export function validatePdfUploadMetadata(params: {
  fileName: string
  mimeType: string
  fileSizeBytes: number
}) {
  const cleanName = (params.fileName || '').trim()
  if (!cleanName.toLowerCase().endsWith('.pdf')) {
    throw new AdminEbookBundleError(400, 'INVALID_FILE_EXTENSION', 'PDF 파일(.pdf)만 업로드할 수 있습니다.')
  }

  const cleanMime = (params.mimeType || '').trim().toLowerCase()
  if (cleanMime !== 'application/pdf') {
    throw new AdminEbookBundleError(400, 'INVALID_MIME_TYPE', '올바른 PDF 파일 형식(application/pdf)이 아닙니다.')
  }

  if (!Number.isFinite(params.fileSizeBytes) || params.fileSizeBytes <= 0) {
    throw new AdminEbookBundleError(400, 'INVALID_FILE_SIZE', '파일 크기가 올바르지 않습니다.')
  }
  if (params.fileSizeBytes > MAX_EBOOK_PDF_BYTES) {
    throw new AdminEbookBundleError(
      400,
      'FILE_TOO_LARGE',
      `PDF 파일 크기는 최대 ${Math.floor(MAX_EBOOK_PDF_BYTES / (1024 * 1024))}MB까지 허용됩니다.`
    )
  }
}

export function validateEbookStoragePath(productId: string, expectedVersionNumber: number, storagePath: string) {
  const cleanPath = (storagePath || '').trim()
  const prefix = `${productId}/v${expectedVersionNumber}/`
  if (!cleanPath || cleanPath.includes('..') || !cleanPath.startsWith(prefix) || !cleanPath.toLowerCase().endsWith('.pdf')) {
    throw new AdminEbookBundleError(400, 'INVALID_STORAGE_PATH', '허용되지 않은 전자책 파일 경로입니다.')
  }
  return cleanPath
}

export async function createEbookSignedUpload(
  repo: AdminEbookBundleRepository,
  params: {
    adminUserId: string
    productId: string
    fileName: string
    mimeType: string
    fileSizeBytes: number
    expectedVersion: string | null
  }
) {
  validatePdfUploadMetadata({
    fileName: params.fileName,
    mimeType: params.mimeType,
    fileSizeBytes: params.fileSizeBytes,
  })

  const product = await repo.findProductById(params.productId)
  if (!product) {
    throw new AdminEbookBundleError(404, 'PRODUCT_NOT_FOUND', '대상 전자책 상품을 찾을 수 없습니다.')
  }
  if (product.type !== 'digital_ebook') {
    throw new AdminEbookBundleError(400, 'INVALID_PRODUCT_TYPE', '전자책(digital_ebook) 상품만 PDF를 등록할 수 있습니다.')
  }

  const existingEbook = await repo.findEbookByProductId(params.productId)
  const currentHasFile = Boolean(existingEbook?.storage_path && existingEbook.storage_path.trim())
  const cleanExpected = params.expectedVersion?.trim() || null

  if (currentHasFile) {
    if (cleanExpected !== existingEbook?.version) {
      throw new AdminEbookBundleError(
        409,
        'VERSION_CONFLICT',
        `다른 관리자가 먼저 파일을 교체했습니다. 새로고침 후 다시 시도해주세요. (현재 버전: ${existingEbook?.version})`
      )
    }
  } else if (cleanExpected !== null) {
    throw new AdminEbookBundleError(409, 'VERSION_CONFLICT', '전자책 버전 정보가 일치하지 않습니다.')
  }

  const versionCount = existingEbook ? await repo.countEbookVersions(existingEbook.id) : 0
  const nextVersionNumber = versionCount + 1
  const storagePath = `${params.productId}/v${nextVersionNumber}/${Date.now()}-${crypto.randomUUID()}.pdf`

  const signed = await repo.createSignedUploadUrl(EBOOK_PRIVATE_BUCKET, storagePath)
  const expectedVersion = currentHasFile ? existingEbook!.version : null
  const uploadTicket = signUploadTicket({
    adminUserId: params.adminUserId,
    productId: params.productId,
    storagePath: signed.path,
    nextVersionNumber,
    expectedVersion,
    exp: Date.now() + EBOOK_UPLOAD_TICKET_TTL_MS,
  })

  return {
    bucket: EBOOK_PRIVATE_BUCKET,
    signedUrl: signed.signedUrl,
    token: signed.token,
    storagePath: signed.path,
    nextVersionNumber,
    expectedVersion,
    uploadTicket,
    expiresInSeconds: Math.floor(EBOOK_UPLOAD_TICKET_TTL_MS / 1000),
    maxFileSizeBytes: MAX_EBOOK_PDF_BYTES,
  }
}

async function cleanupFailedUploadSafely(
  repo: AdminEbookBundleRepository,
  params: {
    adminUserId: string
    productId: string
    storagePath: string
    reason: string
    allowDeleteIfUnreferenced: boolean
  }
) {
  const isReferenced = await repo.isStoragePathReferencedInDb(params.storagePath).catch(() => true)
  if (isReferenced) {
    // 현재 ebooks 또는 ebook_file_versions에서 참조 중인 정상 파일은 절대 삭제하지 않음
    return
  }

  if (!params.allowDeleteIfUnreferenced) {
    // DB 등록 여부가 불확실한 네트워크/타임아웃 오류 시 즉시 삭제하지 않고 정리 대상으로 기록
    await repo.insertAuditLog({
      adminUserId: params.adminUserId,
      action: 'ebook_orphan_file_cleanup_needed',
      targetTable: 'ebooks',
      targetId: params.productId,
      afterSummary: {
        bucket: EBOOK_PRIVATE_BUCKET,
        storage_path: params.storagePath,
        reason: params.reason,
      },
      note: 'Uncertain DB commit result; deferred orphan PDF cleanup check required',
    }).catch(() => undefined)
    return
  }

  try {
    await repo.removeStorageFile(EBOOK_PRIVATE_BUCKET, params.storagePath)
  } catch (cleanupErr) {
    await repo.insertAuditLog({
      adminUserId: params.adminUserId,
      action: 'ebook_orphan_file_cleanup_needed',
      targetTable: 'ebooks',
      targetId: params.productId,
      afterSummary: {
        bucket: EBOOK_PRIVATE_BUCKET,
        storage_path: params.storagePath,
        reason: params.reason,
        cleanup_error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
      },
      note: 'Failed to delete unreferenced failed ebook PDF; manual cleanup required',
    }).catch(() => undefined)
  }
}

export async function commitEbookPdfUpload(
  repo: AdminEbookBundleRepository,
  params: {
    adminUserId: string
    productId: string
    storagePath: string
    nextVersionNumber: number
    expectedVersion: string | null
    uploadTicket: string
    note?: string | null
  }
) {
  const cleanPath = validateEbookStoragePath(params.productId, params.nextVersionNumber, params.storagePath)
  verifyUploadTicket(params.uploadTicket, {
    adminUserId: params.adminUserId,
    productId: params.productId,
    storagePath: cleanPath,
    nextVersionNumber: params.nextVersionNumber,
    expectedVersion: params.expectedVersion?.trim() || null,
  })

  const product = await repo.findProductById(params.productId)
  if (!product) {
    throw new AdminEbookBundleError(404, 'PRODUCT_NOT_FOUND', '대상 전자책 상품을 찾을 수 없습니다.')
  }
  if (product.type !== 'digital_ebook') {
    throw new AdminEbookBundleError(400, 'INVALID_PRODUCT_TYPE', '전자책(digital_ebook) 상품만 PDF를 등록할 수 있습니다.')
  }

  const inspected = await repo.inspectStoragePdf(EBOOK_PRIVATE_BUCKET, cleanPath, MAX_EBOOK_PDF_BYTES)
  if (!inspected.exists) {
    throw new AdminEbookBundleError(400, 'STORAGE_FILE_NOT_FOUND', 'Storage에서 업로드된 PDF 파일을 찾을 수 없습니다.')
  }

  if (inspected.exceededMaxBytes || inspected.sizeBytes <= 0) {
    await cleanupFailedUploadSafely(repo, {
      adminUserId: params.adminUserId,
      productId: params.productId,
      storagePath: cleanPath,
      reason: `Invalid file size: ${inspected.sizeBytes}`,
      allowDeleteIfUnreferenced: true,
    })
    throw new AdminEbookBundleError(400, 'FILE_TOO_LARGE', '업로드된 파일 크기가 허용 범위를 벗어났습니다.')
  }

  if (!inspected.hasPdfHeader || !inspected.hasPdfEof) {
    await cleanupFailedUploadSafely(repo, {
      adminUserId: params.adminUserId,
      productId: params.productId,
      storagePath: cleanPath,
      reason: `Invalid PDF structure (header=${inspected.hasPdfHeader}, eof=${inspected.hasPdfEof})`,
      allowDeleteIfUnreferenced: true,
    })
    throw new AdminEbookBundleError(400, 'INVALID_PDF_SIGNATURE', '유효한 PDF 파일 구조(%PDF- 헤더 및 %%EOF 트레일러)가 아닙니다.')
  }

  try {
    return await repo.registerEbookPdfVersion({
      productId: params.productId,
      adminUserId: params.adminUserId,
      storagePath: cleanPath,
      fileSizeBytes: inspected.sizeBytes,
      fileSha256: inspected.sha256,
      expectedVersion: params.expectedVersion?.trim() || null,
      note: params.note?.trim() || null,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : '전자책 버전 등록에 실패했습니다.'
    const isDeterministicRejection =
      msg.includes('Version conflict:') ||
      msg.includes('Invalid storage_path:') ||
      msg.includes('Unauthorized admin user:') ||
      msg.includes('is not digital_ebook')

    await cleanupFailedUploadSafely(repo, {
      adminUserId: params.adminUserId,
      productId: params.productId,
      storagePath: cleanPath,
      reason: msg,
      allowDeleteIfUnreferenced: isDeterministicRejection,
    })

    if (msg.includes('Version conflict:')) {
      throw new AdminEbookBundleError(409, 'VERSION_CONFLICT', '동시 교체 요청으로 버전 충돌이 발생했습니다. 새로고침 후 다시 시도해주세요.')
    }
    throw err
  }
}

export async function getAdminEbookPreviewSignedUrl(
  repo: AdminEbookBundleRepository,
  productId: string
) {
  const product = await repo.findProductById(productId)
  if (!product || product.type !== 'digital_ebook') {
    throw new AdminEbookBundleError(404, 'EBOOK_PRODUCT_NOT_FOUND', '전자책 상품을 찾을 수 없습니다.')
  }

  const ebook = await repo.findEbookByProductId(productId)
  if (!ebook || !ebook.storage_path) {
    throw new AdminEbookBundleError(404, 'EBOOK_PDF_NOT_REGISTERED', '등록된 전자책 PDF가 없습니다.')
  }

  const signedUrl = await repo.createSignedReadUrl(
    ebook.storage_bucket || EBOOK_PRIVATE_BUCKET,
    ebook.storage_path,
    EBOOK_PREVIEW_URL_TTL_SECONDS
  )
  return {
    signedUrl,
    expiresInSeconds: EBOOK_PREVIEW_URL_TTL_SECONDS,
    version: ebook.version,
  }
}

export async function saveAdminBundleProduct(
  repo: AdminEbookBundleRepository,
  params: {
    adminUserId: string
    bundleProductId?: string | null
    name: string
    slug: string
    price: number
    category: string
    shortDescription: string
    description: string
    mainImage: string
    paymentName: string
    isActive: boolean
    ebookIds: string[]
  }
) {
  const cleanName = params.name.trim()
  const cleanSlug = params.slug.trim()
  if (!cleanName || !cleanSlug) {
    throw new AdminEbookBundleError(400, 'INVALID_BUNDLE_INPUT', '번들 상품명과 슬러그는 필수입니다.')
  }
  if (!Number.isInteger(params.price) || params.price <= 0) {
    throw new AdminEbookBundleError(400, 'INVALID_BUNDLE_PRICE', '번들 판매 가격은 0원보다 큰 정수여야 합니다.')
  }
  const uniqueEbookIds = Array.from(new Set((params.ebookIds || []).map((id) => id.trim()).filter(Boolean)))
  if (uniqueEbookIds.length === 0) {
    throw new AdminEbookBundleError(400, 'EMPTY_BUNDLE_EBOOKS', '번들에 포함할 전자책을 최소 1개 이상 선택해주세요.')
  }

  try {
    return await repo.saveAdminBundleProduct({
      adminUserId: params.adminUserId,
      bundleProductId: params.bundleProductId || null,
      name: cleanName,
      slug: cleanSlug,
      price: params.price,
      category: params.category.trim() || 'SECRET METHOD',
      shortDescription: params.shortDescription.trim(),
      description: params.description.trim(),
      mainImage: params.mainImage.trim(),
      paymentName: params.paymentName.trim() || cleanName,
      isActive: params.isActive,
      ebookIds: uniqueEbookIds,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : '번들 구성 저장에 실패했습니다.'
    throw new AdminEbookBundleError(422, 'BUNDLE_SAVE_FAILED', msg)
  }
}
