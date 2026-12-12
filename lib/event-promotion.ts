// 클라이언트·서버 공용 이벤트 배너/팝업 유틸리티 (한국 시간 Asia/Seoul 기준)

export type EventPopupTargetPage = 'main' | 'shop' | 'both'

export type EventDisplayStatus = 'active' | 'scheduled' | 'expired' | 'inactive'

export interface PublicEventBanner {
  id: string
  name: string
  pc_image_url: string
  mobile_image_url: string | null
  alt_text: string
  link_url: string | null
}

export interface PublicEventPopup {
  id: string
  name: string
  pc_image_url: string
  mobile_image_url: string | null
  alt_text: string
  link_url: string | null
  target_pages: EventPopupTargetPage
  hide_today_enabled: boolean
}

/**
 * 팝업 노출이 절대 금지되는 경로 접두사 목록
 * - 로그인/회원가입, 이메일 인증/비밀번호 재설정, 장바구니/결제, 비밀서재, 주문 조회, 관리자
 */
export const POPUP_EXCLUDED_PREFIXES = [
  '/login',
  '/signup',
  '/auth',
  '/forgot-password',
  '/reset-password',
  '/cart',
  '/checkout',
  '/order-success',
  '/mypage',
  '/orders',
  '/admin',
] as const

export function isPopupExcludedPath(pathname: string | null | undefined): boolean {
  if (!pathname) return true
  const normalized = pathname.trim().toLowerCase()
  if (!normalized.startsWith('/')) return true
  return POPUP_EXCLUDED_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  )
}

/**
 * 현재 경로에서 팝업을 조회할 페이지 키를 반환한다.
 * - 메인페이지('/') -> 'main'
 * - 비밀상점('/shop') -> 'shop'
 * - 그 외 모든 경로(제외 페이지 포함) -> null (조회·노출 안 함)
 */
export function resolvePopupPageKey(
  pathname: string | null | undefined
): 'main' | 'shop' | null {
  if (!pathname || isPopupExcludedPath(pathname)) return null
  const normalized = pathname.trim().replace(/\/+$/, '') || '/'
  if (normalized === '/') return 'main'
  if (normalized === '/shop') return 'shop'
  return null
}

/**
 * 한국 시간(Asia/Seoul, UTC+9) 기준 YYYY-MM-DD 날짜 문자열 반환.
 * '오늘 하루 보지 않기'의 자정(00:00 KST) 만료 기준 키로 사용한다.
 */
export function getKstDateString(nowMs: number = Date.now()): string {
  const kstMs = nowMs + 9 * 60 * 60 * 1000
  const d = new Date(kstMs)
  const yyyy = d.getUTCFullYear()
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(d.getUTCDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

/**
 * ISO 문자열 -> 한국 시간(Asia/Seoul) 기준 datetime-local 입력값 (YYYY-MM-DDTHH:mm)
 */
export function isoToKstDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const kst = new Date(ms + 9 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${kst.getUTCFullYear()}-${pad(kst.getUTCMonth() + 1)}-${pad(kst.getUTCDate())}T${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}`
}

/**
 * 한국 시간(Asia/Seoul) datetime-local 입력값 (YYYY-MM-DDTHH:mm) -> UTC ISO 문자열
 */
export function kstDateTimeInputToIso(val: string | null | undefined): string | null {
  if (!val || !val.trim()) return null
  const trimmed = val.trim()
  // 타임존이 이미 포함된 경우 그대로 파싱
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    const ms = Date.parse(trimmed)
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null
  }
  // YYYY-MM-DDTHH:mm 또는 YYYY-MM-DDTHH:mm:ss 형식은 KST(+09:00)로 해석
  const withSeconds = trimmed.length === 16 ? `${trimmed}:00` : trimmed
  const ms = Date.parse(`${withSeconds}+09:00`)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

/**
 * 한국 시간 기준 표시용 날짜 문자열
 */
export function formatKstDateTime(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function getPopupHideTodayStorageKey(popupId: string): string {
  return `bdh_popup_hide_today_${popupId}`
}

export function getPopupSessionSeenStorageKey(popupId: string): string {
  return `bdh_popup_seen_session_${popupId}`
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/**
 * 특정 팝업이 현재 노출 가능한지(오늘 하루 보지 않기 및 동일 세션 노출 기록 확인)
 */
export function shouldShowPopupForVisitor(
  popupId: string,
  localStore: StorageLike | null,
  sessionStore: StorageLike | null,
  nowMs: number = Date.now()
): boolean {
  if (!popupId) return false
  const todayKst = getKstDateString(nowMs)
  try {
    if (localStore && localStore.getItem(getPopupHideTodayStorageKey(popupId)) === todayKst) {
      return false
    }
  } catch {
    // storage 접근 불가 시 안전하게 통과
  }
  try {
    if (sessionStore && sessionStore.getItem(getPopupSessionSeenStorageKey(popupId)) === '1') {
      return false
    }
  } catch {
    // ignore
  }
  return true
}

export function markPopupSeenInSession(
  popupId: string,
  sessionStore: StorageLike | null
): void {
  if (!popupId || !sessionStore) return
  try {
    sessionStore.setItem(getPopupSessionSeenStorageKey(popupId), '1')
  } catch {
    // ignore
  }
}

export function markPopupHiddenTodayKst(
  popupId: string,
  localStore: StorageLike | null,
  sessionStore: StorageLike | null,
  nowMs: number = Date.now()
): void {
  if (!popupId) return
  const todayKst = getKstDateString(nowMs)
  try {
    localStore?.setItem(getPopupHideTodayStorageKey(popupId), todayKst)
  } catch {
    // ignore
  }
  markPopupSeenInSession(popupId, sessionStore)
}
