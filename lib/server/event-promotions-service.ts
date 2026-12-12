import type {
  EventDisplayStatus,
  EventPopupTargetPage,
} from '../event-promotion'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/event-promotions-service must only be used on the server')
}

export interface EventBannerRecord {
  id: string
  name: string
  pc_image_url: string
  mobile_image_url: string | null
  alt_text: string
  link_url: string | null
  is_active: boolean
  start_at: string | null
  end_at: string | null
  created_by?: string | null
  created_at: string
  updated_at: string
}

export interface EventPopupRecord {
  id: string
  name: string
  pc_image_url: string
  mobile_image_url: string | null
  alt_text: string
  link_url: string | null
  target_pages: EventPopupTargetPage
  hide_today_enabled: boolean
  is_active: boolean
  start_at: string | null
  end_at: string | null
  created_by?: string | null
  created_at: string
  updated_at: string
}

export interface ValidatedEventBannerPayload {
  name: string
  pc_image_url: string
  mobile_image_url: string | null
  alt_text: string
  link_url: string | null
  is_active: boolean
  start_at: string | null
  end_at: string | null
}

export interface ValidatedEventPopupPayload {
  name: string
  pc_image_url: string
  mobile_image_url: string | null
  alt_text: string
  link_url: string | null
  target_pages: EventPopupTargetPage
  hide_today_enabled: boolean
  is_active: boolean
  start_at: string | null
  end_at: string | null
}

export function resolveEventDisplayStatus(
  item: { is_active: boolean; start_at: string | null; end_at: string | null },
  nowMs: number = Date.now()
): EventDisplayStatus {
  if (!item.is_active) return 'inactive'
  if (item.start_at) {
    const startMs = Date.parse(item.start_at)
    if (Number.isFinite(startMs) && startMs > nowMs) return 'scheduled'
  }
  if (item.end_at) {
    const endMs = Date.parse(item.end_at)
    if (Number.isFinite(endMs) && endMs <= nowMs) return 'expired'
  }
  return 'active'
}

export function isEventVisibleNow(
  item: { is_active: boolean; start_at: string | null; end_at: string | null },
  nowMs: number = Date.now()
): boolean {
  return resolveEventDisplayStatus(item, nowMs) === 'active'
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

export function validateSafeImageUrl(raw: unknown, fieldLabel: string, required: boolean): string | null {
  if (raw === null || raw === undefined || raw === '') {
    if (required) {
      throw new Error(`${fieldLabel}를 등록해 주세요.`)
    }
    return null
  }
  if (typeof raw !== 'string') {
    throw new Error(`${fieldLabel} 형식이 올바르지 않습니다.`)
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    if (required) {
      throw new Error(`${fieldLabel}를 등록해 주세요.`)
    }
    return null
  }
  if (trimmed.length > 2048) {
    throw new Error(`${fieldLabel} URL이 너무 깁니다.`)
  }
  const isSafe = trimmed.startsWith('https://') || trimmed.startsWith('/image/')
  if (!isSafe) {
    throw new Error(`${fieldLabel}는 https:// 또는 내부 이미지 경로(/image/)만 허용됩니다.`)
  }
  return trimmed
}

/**
 * 안전한 연결 링크 검증
 * - 빈 값: null
 * - 내부 경로: '/'로 시작하되 '//' 프로토콜 상대 URL이나 제어문자 차단
 * - 외부 링크: 'https://' 또는 'http://'만 허용 (javascript:, data:, vbscript: 등 차단)
 */
export function validateSafeLinkUrl(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw !== 'string') {
    throw new Error('연결 링크 형식이 올바르지 않습니다.')
  }
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (trimmed.length > 2048) {
    throw new Error('연결 링크가 너무 깁니다.')
  }
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    throw new Error('연결 링크에 허용되지 않는 문자가 포함되어 있습니다.')
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) {
      throw new Error('연결 링크는 올바른 내부 경로(/...) 또는 https:// 주소로 입력해 주세요.')
    }
    return trimmed
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('연결 링크는 내부 경로(/...) 또는 https:// 주소로 입력해 주세요.')
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('보안상 https://, http:// 또는 내부 경로(/...) 링크만 허용됩니다.')
  }
  return parsed.toString()
}

export function validateEventBannerInput(body: unknown): ValidatedEventBannerPayload {
  if (!body || typeof body !== 'object') {
    throw new Error('요청 데이터가 올바르지 않습니다.')
  }
  const input = body as Record<string, unknown>

  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 150) {
    throw new Error('배너 이름은 1자 이상 150자 이하로 입력해 주세요.')
  }

  const pcImageUrl = validateSafeImageUrl(input.pc_image_url, 'PC용 이미지', true)!
  const mobileImageUrl = validateSafeImageUrl(input.mobile_image_url, '모바일용 이미지', false)

  const rawAltText = typeof input.alt_text === 'string' ? input.alt_text.trim() : ''
  const altText = rawAltText || name
  if (altText.length > 200) {
    throw new Error('이미지 대체 텍스트는 200자 이하로 입력해 주세요.')
  }

  const linkUrl = validateSafeLinkUrl(input.link_url)
  const isActive = input.is_active === undefined ? true : Boolean(input.is_active)
  const startAt = parseOptionalIsoDate(input.start_at, '게시 시작일')
  const endAt = parseOptionalIsoDate(input.end_at, '게시 종료일')

  if (startAt && endAt && Date.parse(endAt) <= Date.parse(startAt)) {
    throw new Error('게시 종료일은 게시 시작일보다 이후여야 합니다.')
  }

  return {
    name,
    pc_image_url: pcImageUrl,
    mobile_image_url: mobileImageUrl,
    alt_text: altText,
    link_url: linkUrl,
    is_active: isActive,
    start_at: startAt,
    end_at: endAt,
  }
}

export function validateEventPopupInput(body: unknown): ValidatedEventPopupPayload {
  if (!body || typeof body !== 'object') {
    throw new Error('요청 데이터가 올바르지 않습니다.')
  }
  const input = body as Record<string, unknown>

  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 150) {
    throw new Error('팝업 이름은 1자 이상 150자 이하로 입력해 주세요.')
  }

  const pcImageUrl = validateSafeImageUrl(input.pc_image_url, 'PC용 이미지', true)!
  const mobileImageUrl = validateSafeImageUrl(input.mobile_image_url, '모바일용 이미지', false)

  const rawAltText = typeof input.alt_text === 'string' ? input.alt_text.trim() : ''
  const altText = rawAltText || name
  if (altText.length > 200) {
    throw new Error('이미지 대체 텍스트는 200자 이하로 입력해 주세요.')
  }

  const linkUrl = validateSafeLinkUrl(input.link_url)

  const rawTarget = typeof input.target_pages === 'string' ? input.target_pages.trim() : 'both'
  if (rawTarget !== 'main' && rawTarget !== 'shop' && rawTarget !== 'both') {
    throw new Error('노출 대상은 메인페이지, 비밀상점, 또는 두 페이지 중 하나를 선택해 주세요.')
  }

  const hideTodayEnabled =
    input.hide_today_enabled === undefined ? true : Boolean(input.hide_today_enabled)
  const isActive = input.is_active === undefined ? true : Boolean(input.is_active)
  const startAt = parseOptionalIsoDate(input.start_at, '게시 시작일')
  const endAt = parseOptionalIsoDate(input.end_at, '게시 종료일')

  if (startAt && endAt && Date.parse(endAt) <= Date.parse(startAt)) {
    throw new Error('게시 종료일은 게시 시작일보다 이후여야 합니다.')
  }

  return {
    name,
    pc_image_url: pcImageUrl,
    mobile_image_url: mobileImageUrl,
    alt_text: altText,
    link_url: linkUrl,
    target_pages: rawTarget,
    hide_today_enabled: hideTodayEnabled,
    is_active: isActive,
    start_at: startAt,
    end_at: endAt,
  }
}

/**
 * 두 게시 기간 [startA, endA)와 [startB, endB)가 겹치는지 판별한다.
 * - start가 null이면 -Infinity, end가 null이면 +Infinity로 간주한다.
 * - endA === startB (경계가 딱 맞물리는 연속 게시)는 중복이 아닌 것으로 허용한다.
 */
export function doScheduleWindowsOverlap(
  a: { start_at: string | null; end_at: string | null },
  b: { start_at: string | null; end_at: string | null }
): boolean {
  const startA = a.start_at ? Date.parse(a.start_at) : -Infinity
  const endA = a.end_at ? Date.parse(a.end_at) : Infinity
  const startB = b.start_at ? Date.parse(b.start_at) : -Infinity
  const endB = b.end_at ? Date.parse(b.end_at) : Infinity
  return startA < endB && startB < endA
}

/**
 * 활성 배너 간 게시 기간 중복 검사.
 * - 이미 종료된(expired) 배너라도 기간이 겹치지 않으면 문제없고, 현재/미래 기간이 겹치는 활성 배너를 찾아 반환한다.
 */
export function findOverlappingActiveBanner(
  candidate: { is_active: boolean; start_at: string | null; end_at: string | null },
  existing: Array<Pick<EventBannerRecord, 'id' | 'name' | 'is_active' | 'start_at' | 'end_at'>>,
  excludeId?: string | null
): Pick<EventBannerRecord, 'id' | 'name' | 'is_active' | 'start_at' | 'end_at'> | null {
  if (!candidate.is_active) return null
  for (const item of existing) {
    if (excludeId && item.id === excludeId) continue
    if (!item.is_active) continue
    if (doScheduleWindowsOverlap(candidate, item)) {
      return item
    }
  }
  return null
}

export function doPopupTargetsOverlap(
  a: EventPopupTargetPage,
  b: EventPopupTargetPage
): boolean {
  if (a === 'both' || b === 'both') return true
  return a === b
}

/**
 * 같은 노출 대상(메인/비밀상점)에서 활성 팝업 간 게시 기간 중복 검사
 */
export function findOverlappingActivePopup(
  candidate: {
    is_active: boolean
    target_pages: EventPopupTargetPage
    start_at: string | null
    end_at: string | null
  },
  existing: Array<
    Pick<EventPopupRecord, 'id' | 'name' | 'is_active' | 'target_pages' | 'start_at' | 'end_at'>
  >,
  excludeId?: string | null
): Pick<
  EventPopupRecord,
  'id' | 'name' | 'is_active' | 'target_pages' | 'start_at' | 'end_at'
> | null {
  if (!candidate.is_active) return null
  for (const item of existing) {
    if (excludeId && item.id === excludeId) continue
    if (!item.is_active) continue
    if (!doPopupTargetsOverlap(candidate.target_pages, item.target_pages)) continue
    if (doScheduleWindowsOverlap(candidate, item)) {
      return item
    }
  }
  return null
}

/**
 * 공개 노출용 활성 배너 1건 선택 (현재 시점 게시 중인 항목 중 가장 최근 등록/수정된 1건)
 */
export function selectActiveBannerForDisplay(
  banners: EventBannerRecord[],
  nowMs: number = Date.now()
): EventBannerRecord | null {
  const active = banners.filter((b) => isEventVisibleNow(b, nowMs))
  if (active.length === 0) return null
  active.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0))
  return active[0]
}

/**
 * 공개 노출용 활성 팝업 1건 선택 (요청 페이지 대상 + 현재 시점 게시 중인 항목 중 1건)
 */
export function selectActivePopupForPage(
  popups: EventPopupRecord[],
  page: 'main' | 'shop',
  nowMs: number = Date.now()
): EventPopupRecord | null {
  const active = popups.filter((p) => {
    if (!isEventVisibleNow(p, nowMs)) return false
    return p.target_pages === 'both' || p.target_pages === page
  })
  if (active.length === 0) return null
  active.sort((a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0))
  return active[0]
}
