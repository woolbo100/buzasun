import { supabase } from '@/lib/supabase'

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
}

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024 // 10MB (기존 공지사항·상품 이미지 업로드 제한 재사용)

/**
 * 기존 product-images 버킷의 전용 폴더(banners / popups)로 안전하게 이미지를 업로드한다.
 */
export async function uploadPromotionImage(
  file: File,
  folder: 'banners' | 'popups'
): Promise<string> {
  const fileExt = (file.name.split('.').pop() || '').toLowerCase()
  const resolvedMime =
    EXT_TO_MIME[fileExt] || (file.type && file.type.startsWith('image/') ? file.type : '')

  if (!ALLOWED_MIMES.has(resolvedMime)) {
    throw new Error('JPG, PNG, WebP 이미지 파일만 업로드할 수 있습니다.')
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    throw new Error('이미지 파일 용량은 10MB 이하만 업로드할 수 있습니다.')
  }

  const safeExt = fileExt && EXT_TO_MIME[fileExt] ? fileExt : 'png'
  const filePath = `${folder}/${Math.random().toString(36).substring(2)}-${Date.now()}.${safeExt}`

  const { error: uploadError } = await supabase.storage
    .from('product-images')
    .upload(filePath, file, { contentType: resolvedMime, upsert: false })

  if (uploadError) {
    throw new Error(`이미지 업로드 실패: ${uploadError.message}`)
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from('product-images').getPublicUrl(filePath)

  if (!publicUrl || !publicUrl.startsWith('https://')) {
    throw new Error('업로드된 이미지의 공개 URL을 생성하지 못했습니다.')
  }

  return publicUrl
}
