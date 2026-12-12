// 클라이언트·서버 공용 후기 개인정보 마스킹 및 타입 유틸리티

export type ReviewType = 'verified_purchase' | 'experience_group'

export interface PublicMainReviewItem {
  id: string
  display_name: string
  product_name: string | null
  rating: number
  content: string
  review_type: ReviewType
  created_at: string
}

/**
 * 고객명 개인정보 보호 마스킹
 * - 완전 익명 옵션(isAnonymous = true) -> '익명 고객'
 * - 2글자 이상 순수 한글 이름 -> 첫 글자 + '**' (예: 김민정 -> 김**, 이수진 -> 이**, 박지현 -> 박**)
 * - 1글자 이름, 영문/외국인 이름, 숫자·이메일·특수문자 포함 이름, 빈 값 -> '익명 고객'
 */
export function maskReviewerName(
  rawName: string | null | undefined,
  isAnonymous: boolean = false
): string {
  if (isAnonymous) return '익명 고객'
  const trimmed = typeof rawName === 'string' ? rawName.trim() : ''
  if (!trimmed) return '익명 고객'

  // 공백 제거 후 2글자 이상 순수 한글 이름인지 판별 (한 글자 이름·외국인 이름·이메일 등 제외)
  const compact = trimmed.replace(/\s+/g, '')
  if (/^[가-힣]{2,}$/.test(compact)) {
    return `${compact[0]}**`
  }

  return '익명 고객'
}

export function translateReviewTypeLabel(reviewType: ReviewType | string | null | undefined): string {
  if (reviewType === 'experience_group') return '체험단 후기'
  return '구매 후기'
}
