import {
  maskReviewerName,
  type PublicMainReviewItem,
  type ReviewType,
} from '../review-privacy'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/reviews-service must only be used on the server')
}

export interface ReviewRecord {
  id: string
  customer_name: string
  product_id: string | null
  product_name: string | null
  rating: number
  content: string
  is_public: boolean
  show_on_main: boolean
  is_anonymous?: boolean | null
  consent_confirmed?: boolean | null
  review_type?: ReviewType | string | null
  sort_order?: number | null
  created_at: string
  updated_at?: string | null
}

export interface ValidatedReviewPayload {
  customer_name: string
  product_id: string | null
  product_name: string | null
  rating: number
  content: string
  is_public: boolean
  show_on_main: boolean
  is_anonymous: boolean
  consent_confirmed: boolean
  review_type: ReviewType
  sort_order: number
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class ReviewValidationError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function validateAdminReviewInput(body: unknown): ValidatedReviewPayload {
  if (!body || typeof body !== 'object') {
    throw new ReviewValidationError(400, 'INVALID_BODY', '요청 데이터가 올바르지 않습니다.')
  }
  const input = body as Record<string, unknown>

  const isAnonymous = Boolean(input.is_anonymous)
  const rawName = typeof input.customer_name === 'string' ? input.customer_name.trim() : ''
  const customerName = rawName || (isAnonymous ? '익명' : '')

  if (!customerName || customerName.length > 80) {
    throw new ReviewValidationError(
      400,
      'INVALID_CUSTOMER_NAME',
      '고객명을 입력해 주세요. (완전 익명 선택 시 비워두거나 내부 관리용 이름을 입력할 수 있습니다.)'
    )
  }

  const content = typeof input.content === 'string' ? input.content.trim() : ''
  if (!content || content.length > 2000) {
    throw new ReviewValidationError(
      400,
      'INVALID_CONTENT',
      '후기 내용은 1자 이상 2000자 이하로 입력해 주세요.'
    )
  }

  const rawRating = Number(input.rating)
  if (!Number.isInteger(rawRating) || rawRating < 1 || rawRating > 5) {
    throw new ReviewValidationError(400, 'INVALID_RATING', '별점은 1점 이상 5점 이하 정수로 선택해 주세요.')
  }

  const rawProductId = typeof input.product_id === 'string' ? input.product_id.trim() : ''
  const productId = rawProductId && UUID_REGEX.test(rawProductId) ? rawProductId : null

  const rawProductName = typeof input.product_name === 'string' ? input.product_name.trim() : ''
  const productName = rawProductName ? rawProductName.slice(0, 150) : null

  const consentConfirmed = Boolean(input.consent_confirmed)
  const isPublic = Boolean(input.is_public)

  // 공개 동의가 확인되지 않은 후기는 공개할 수 없음
  if (isPublic && !consentConfirmed) {
    throw new ReviewValidationError(
      400,
      'CONSENT_REQUIRED_FOR_PUBLIC',
      '고객 공개 동의 확인에 체크한 후에만 후기를 공개할 수 있습니다.'
    )
  }

  // 전체 공개가 OFF이면 메인 노출도 자동으로 OFF 처리
  const showOnMain = isPublic ? Boolean(input.show_on_main) : false

  const rawReviewType =
    typeof input.review_type === 'string' ? input.review_type.trim() : 'verified_purchase'
  const reviewType: ReviewType =
    rawReviewType === 'experience_group' ? 'experience_group' : 'verified_purchase'

  const rawSort = Number(input.sort_order ?? 100)
  const sortOrder =
    Number.isInteger(rawSort) && rawSort >= 0 && rawSort <= 100000 ? rawSort : 100

  return {
    customer_name: customerName,
    product_id: productId,
    product_name: productName,
    rating: rawRating,
    content,
    is_public: isPublic,
    show_on_main: showOnMain,
    is_anonymous: isAnonymous,
    consent_confirmed: consentConfirmed,
    review_type: reviewType,
    sort_order: sortOrder,
  }
}

/**
 * 고객 메인페이지에 실제 노출 가능한지 판별
 * - 전체 공개 ON + 메인 노출 ON + 고객 공개 동의 확인 완료 모두 충족해야 함
 */
export function isReviewVisibleOnMain(
  review: Pick<ReviewRecord, 'is_public' | 'show_on_main' | 'consent_confirmed'>
): boolean {
  return (
    review.is_public === true &&
    review.show_on_main === true &&
    review.consent_confirmed === true
  )
}

/**
 * 공개 API 응답용 안전 변환 (실제 customer_name 및 내부 필드 완전 제거, 서버 마스킹 적용)
 */
export function toPublicMainReview(review: ReviewRecord): PublicMainReviewItem {
  const reviewType: ReviewType =
    review.review_type === 'experience_group' ? 'experience_group' : 'verified_purchase'

  return {
    id: review.id,
    display_name: maskReviewerName(review.customer_name, Boolean(review.is_anonymous)),
    product_name: review.product_name ? review.product_name.trim() : null,
    rating: Math.min(5, Math.max(1, Math.trunc(Number(review.rating) || 5))),
    content: (review.content || '').trim(),
    review_type: reviewType,
    created_at: review.created_at,
  }
}

export function sortReviewsForDisplay<T extends Pick<ReviewRecord, 'sort_order' | 'created_at'>>(
  list: T[]
): T[] {
  return [...list].sort((a, b) => {
    const sa = typeof a.sort_order === 'number' ? a.sort_order : 100
    const sb = typeof b.sort_order === 'number' ? b.sort_order : 100
    if (sa !== sb) return sa - sb
    return (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)
  })
}
