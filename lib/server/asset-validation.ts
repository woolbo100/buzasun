import crypto from 'crypto'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/asset-validation must only be used on the server')
}

export const MAX_DELIVERY_ASSET_BYTES = 50 * 1024 * 1024 // 50MB (Supabase Free 플랜 단일 파일 상한)

export const ALLOWED_ASSET_EXTENSIONS = ['pdf', 'zip', 'png', 'jpg', 'jpeg', 'webp'] as const
export type AllowedAssetExtension = (typeof ALLOWED_ASSET_EXTENSIONS)[number]

export const PREVIEWABLE_ASSET_EXTENSIONS: ReadonlySet<string> = new Set([
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'webp',
])

const CANONICAL_MIME_BY_EXT: Record<AllowedAssetExtension, string> = {
  pdf: 'application/pdf',
  zip: 'application/zip',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

// Windows/브라우저별 ZIP·이미지 MIME 변형을 허용하되, 최종 판별은 실제 파일 바이너리 시그니처로 검증한다.
const ACCEPTED_MIMES_BY_EXT: Record<AllowedAssetExtension, ReadonlySet<string>> = {
  pdf: new Set(['application/pdf']),
  zip: new Set([
    'application/zip',
    'application/x-zip-compressed',
    'multipart/x-zip',
    'application/octet-stream',
    '',
  ]),
  png: new Set(['image/png']),
  jpg: new Set(['image/jpeg', 'image/jpg', 'image/pjpeg']),
  jpeg: new Set(['image/jpeg', 'image/jpg', 'image/pjpeg']),
  webp: new Set(['image/webp']),
}

export class AssetValidationError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function isAllowedAssetExtension(ext: string): ext is AllowedAssetExtension {
  return (ALLOWED_ASSET_EXTENSIONS as readonly string[]).includes(ext)
}

export function isPreviewableAssetExtension(ext: string | null | undefined): boolean {
  return PREVIEWABLE_ASSET_EXTENSIONS.has((ext || '').trim().toLowerCase())
}

export function extractFileExtension(fileName: string): string {
  const clean = (fileName || '').trim()
  const dotIdx = clean.lastIndexOf('.')
  if (dotIdx <= 0 || dotIdx === clean.length - 1) return ''
  return clean.slice(dotIdx + 1).toLowerCase()
}

export function validateAssetUploadMetadata(params: {
  fileName: string
  mimeType: string
  fileSizeBytes: number
}): { fileExt: AllowedAssetExtension; canonicalMimeType: string } {
  const cleanName = (params.fileName || '').trim()
  const ext = extractFileExtension(cleanName)
  if (!isAllowedAssetExtension(ext)) {
    throw new AssetValidationError(
      400,
      'INVALID_FILE_EXTENSION',
      '지원하지 않는 파일 형식입니다. PDF, ZIP, PNG, JPG, JPEG, WEBP 파일만 업로드할 수 있습니다.'
    )
  }

  const cleanMime = (params.mimeType || '').trim().toLowerCase()
  const allowedMimes = ACCEPTED_MIMES_BY_EXT[ext]
  if (!allowedMimes.has(cleanMime)) {
    throw new AssetValidationError(
      400,
      'INVALID_MIME_TYPE',
      `파일 확장자(.${ext})와 파일 형식(${cleanMime || '알 수 없음'})이 일치하지 않습니다.`
    )
  }

  if (!Number.isFinite(params.fileSizeBytes) || params.fileSizeBytes <= 0) {
    throw new AssetValidationError(400, 'INVALID_FILE_SIZE', '파일 크기가 올바르지 않습니다.')
  }
  if (params.fileSizeBytes > MAX_DELIVERY_ASSET_BYTES) {
    throw new AssetValidationError(
      400,
      'FILE_TOO_LARGE',
      `파일 크기는 최대 ${Math.floor(MAX_DELIVERY_ASSET_BYTES / (1024 * 1024))}MB까지 허용됩니다.`
    )
  }

  return {
    fileExt: ext,
    canonicalMimeType: CANONICAL_MIME_BY_EXT[ext],
  }
}

export interface InspectedAssetResult {
  exists: boolean
  sizeBytes: number
  sha256: string
  signatureValid: boolean
  exceededMaxBytes: boolean
  signatureReason?: string
}

export function verifyAssetMagicBytes(
  ext: AllowedAssetExtension,
  header: Buffer,
  tail: Buffer
): { valid: boolean; reason?: string } {
  switch (ext) {
    case 'pdf': {
      const hasHeader =
        header.length >= 5 &&
        header[0] === 0x25 && // %
        header[1] === 0x50 && // P
        header[2] === 0x44 && // D
        header[3] === 0x46 && // F
        header[4] === 0x2d    // -
      const hasEof = tail.toString('latin1').includes('%%EOF')
      if (!hasHeader || !hasEof) {
        return { valid: false, reason: `Invalid PDF structure (header=${hasHeader}, eof=${hasEof})` }
      }
      return { valid: true }
    }
    case 'zip': {
      // ZIP 로컬 파일 헤더(PK\x03\x04) 또는 빈 ZIP 끝 레코드(PK\x05\x06)만 확인 (서버에서 압축 해제 금지)
      const isStandardZip =
        header.length >= 4 &&
        header[0] === 0x50 &&
        header[1] === 0x4b &&
        ((header[2] === 0x03 && header[3] === 0x04) || (header[2] === 0x05 && header[3] === 0x06))
      if (!isStandardZip) {
        return { valid: false, reason: 'Invalid ZIP signature (expected PK header)' }
      }
      return { valid: true }
    }
    case 'png': {
      const isPng =
        header.length >= 8 &&
        header[0] === 0x89 &&
        header[1] === 0x50 &&
        header[2] === 0x4e &&
        header[3] === 0x47 &&
        header[4] === 0x0d &&
        header[5] === 0x0a &&
        header[6] === 0x1a &&
        header[7] === 0x0a
      if (!isPng) {
        return { valid: false, reason: 'Invalid PNG signature' }
      }
      return { valid: true }
    }
    case 'jpg':
    case 'jpeg': {
      const isJpeg =
        header.length >= 3 &&
        header[0] === 0xff &&
        header[1] === 0xd8 &&
        header[2] === 0xff
      if (!isJpeg) {
        return { valid: false, reason: 'Invalid JPEG signature' }
      }
      return { valid: true }
    }
    case 'webp': {
      const isWebp =
        header.length >= 12 &&
        header[0] === 0x52 && // R
        header[1] === 0x49 && // I
        header[2] === 0x46 && // F
        header[3] === 0x46 && // F
        header[8] === 0x57 && // W
        header[9] === 0x45 && // E
        header[10] === 0x42 && // B
        header[11] === 0x50    // P
      if (!isWebp) {
        return { valid: false, reason: 'Invalid WEBP signature' }
      }
      return { valid: true }
    }
  }
}

export async function inspectAssetStream(
  stream: ReadableStream<Uint8Array>,
  expectedExt: AllowedAssetExtension,
  maxBytes: number = MAX_DELIVERY_ASSET_BYTES
): Promise<InspectedAssetResult> {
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
    if (headerBytes.length < 16) {
      headerBytes = Buffer.concat([headerBytes, chunkBuf]).subarray(0, 16)
    }

    hash.update(chunkBuf)
    tailBuffer = Buffer.concat([tailBuffer, chunkBuf])
    if (tailBuffer.length > 2048) {
      tailBuffer = tailBuffer.subarray(tailBuffer.length - 2048)
    }
  }

  if (exceededMaxBytes || totalBytes <= 0) {
    return {
      exists: true,
      sizeBytes: totalBytes,
      sha256: '',
      signatureValid: false,
      exceededMaxBytes,
      signatureReason: exceededMaxBytes ? 'Exceeded max bytes' : 'Empty file',
    }
  }

  const check = verifyAssetMagicBytes(expectedExt, headerBytes, tailBuffer)
  return {
    exists: true,
    sizeBytes: totalBytes,
    sha256: hash.digest('hex'),
    signatureValid: check.valid,
    exceededMaxBytes: false,
    signatureReason: check.reason,
  }
}

export function sanitizeAssetDownloadFileName(
  displayName: string,
  fileExt: string
): string {
  const cleanExt = (fileExt || 'pdf').trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'pdf'
  const raw = (displayName || 'baekdohwa-file')
    .trim()
    .replace(new RegExp(`\\.${cleanExt}$`, 'i'), '')
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 80)
  return `${raw || 'baekdohwa-file'}.${cleanExt}`
}
