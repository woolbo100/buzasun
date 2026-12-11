if (typeof window !== 'undefined') {
  throw new Error('lib/server/notices-service must only be used on the server')
}

export interface NoticeRecord {
  id: string
  title: string
  content: string
  image_url: string | null
  is_pinned: boolean
  is_published: boolean
  publish_at: string | null
  expire_at: string | null
  created_by?: string | null
  created_at: string
  updated_at: string
}

export type NoticeDisplayStatus = 'published' | 'scheduled' | 'expired' | 'hidden'

export function resolveNoticeDisplayStatus(
  notice: Pick<NoticeRecord, 'is_published' | 'publish_at' | 'expire_at'>,
  nowMs: number = Date.now()
): NoticeDisplayStatus {
  if (!notice.is_published) return 'hidden'
  if (notice.publish_at) {
    const pubMs = Date.parse(notice.publish_at)
    if (Number.isFinite(pubMs) && pubMs > nowMs) return 'scheduled'
  }
  if (notice.expire_at) {
    const expMs = Date.parse(notice.expire_at)
    if (Number.isFinite(expMs) && expMs <= nowMs) return 'expired'
  }
  return 'published'
}

export function isNoticeVisibleNow(
  notice: Pick<NoticeRecord, 'is_published' | 'publish_at' | 'expire_at'>,
  nowMs: number = Date.now()
): boolean {
  return resolveNoticeDisplayStatus(notice, nowMs) === 'published'
}

/**
 * 공지사항 정렬: 중요 공지(is_pinned=true) 최상단 고정 → 최신 작성일 내림차순
 */
export function sortNoticesForDisplay<T extends Pick<NoticeRecord, 'is_pinned' | 'created_at'>>(
  notices: T[]
): T[] {
  return [...notices].sort((a, b) => {
    if (a.is_pinned !== b.is_pinned) {
      return a.is_pinned ? -1 : 1
    }
    const ta = Date.parse(a.created_at) || 0
    const tb = Date.parse(b.created_at) || 0
    return tb - ta
  })
}

export interface PaginatedNoticesResult<T> {
  items: Array<T & { displayNo: number }>
  page: number
  pageSize: number
  totalCount: number
  totalPages: number
}

export function paginateNotices<T extends Pick<NoticeRecord, 'is_pinned' | 'created_at'>>(
  notices: T[],
  rawPage: number,
  rawPageSize: number = 10
): PaginatedNoticesResult<T> {
  const pageSize = Math.min(50, Math.max(1, Math.trunc(rawPageSize || 10)))
  const sorted = sortNoticesForDisplay(notices)
  const totalCount = sorted.length
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
  const page = Math.min(totalPages, Math.max(1, Math.trunc(rawPage || 1)))

  const startIdx = (page - 1) * pageSize
  const slice = sorted.slice(startIdx, startIdx + pageSize)
  const items = slice.map((item, idx) => ({
    ...item,
    displayNo: totalCount - (startIdx + idx),
  }))

  return { items, page, pageSize, totalCount, totalPages }
}

export interface ValidatedNoticePayload {
  title: string
  content: string
  image_url: string | null
  is_pinned: boolean
  is_published: boolean
  publish_at: string | null
  expire_at: string | null
}

function parseOptionalIsoDate(raw: unknown, fieldLabel: string): string | null {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw !== 'string') {
    throw new Error(`${fieldLabel} 형식이 올바르지 않습니다.`)
  }
  const trimmed = raw.trim()
  if (!trimmed) return null
  const ms = Date.parse(trimmed)
  if (!Number.isFinite(ms)) {
    throw new Error(`${fieldLabel} 날짜 형식이 올바르지 않습니다.`)
  }
  return new Date(ms).toISOString()
}

export function validateNoticeInput(body: unknown): ValidatedNoticePayload {
  if (!body || typeof body !== 'object') {
    throw new Error('요청 데이터가 올바르지 않습니다.')
  }
  const input = body as Record<string, unknown>

  const title = typeof input.title === 'string' ? input.title.trim() : ''
  if (!title || title.length > 200) {
    throw new Error('공지사항 제목은 1자 이상 200자 이하로 입력해 주세요.')
  }

  const content = typeof input.content === 'string' ? input.content.trim() : ''
  if (!content) {
    throw new Error('공지사항 본문 내용을 입력해 주세요.')
  }

  let imageUrl: string | null = null
  if (typeof input.image_url === 'string' && input.image_url.trim()) {
    const trimmedUrl = input.image_url.trim()
    const isSafeUrl =
      trimmedUrl.startsWith('https://') ||
      trimmedUrl.startsWith('/image/')
    if (!isSafeUrl) {
      throw new Error('첨부 이미지 URL은 https:// 또는 내부 이미지 경로만 허용됩니다.')
    }
    imageUrl = trimmedUrl
  }

  const isPinned = Boolean(input.is_pinned)
  const isPublished = input.is_published === undefined ? true : Boolean(input.is_published)
  const publishAt = parseOptionalIsoDate(input.publish_at, '예약 게시일')
  const expireAt = parseOptionalIsoDate(input.expire_at, '게시 종료일')

  if (publishAt && expireAt && Date.parse(expireAt) <= Date.parse(publishAt)) {
    throw new Error('게시 종료일은 예약 게시일보다 이후여야 합니다.')
  }

  return {
    title,
    content,
    image_url: imageUrl,
    is_pinned: isPinned,
    is_published: isPublished,
    publish_at: publishAt,
    expire_at: expireAt,
  }
}
