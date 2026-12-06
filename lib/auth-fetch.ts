import { supabase } from '@/lib/supabase'

/**
 * 인증 토큰이 외부 도메인으로 유출되지 않도록 동일 출처(Same-Origin) 요청인지 확인한다.
 */
function isSameOriginRequest(input: RequestInfo | URL): boolean {
  if (typeof window === 'undefined') return false

  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.href
      : input.url

  // 프로토콜 상대 URL('//evil.com') 차단
  if (rawUrl.startsWith('//')) return false
  if (rawUrl.startsWith('/')) return true

  try {
    const parsed = new URL(rawUrl, window.location.origin)
    return parsed.origin === window.location.origin
  } catch {
    return false
  }
}

/**
 * 현재 세션의 유효한 access_token을 조회한다.
 * 만료되었거나 30초 이내로 만료 예정이면 refreshSession()으로 갱신을 시도한다.
 */
async function getValidAccessToken(forceRefresh = false): Promise<string | null> {
  if (forceRefresh) {
    const { data, error } = await supabase.auth.refreshSession()
    if (error) return null
    return data.session?.access_token ?? null
  }

  const { data } = await supabase.auth.getSession()
  const session = data.session
  if (!session) return null

  const nowSec = Math.floor(Date.now() / 1000)
  if (session.expires_at && session.expires_at - nowSec <= 30) {
    const { data: refreshed, error } = await supabase.auth.refreshSession()
    if (!error && refreshed.session?.access_token) {
      return refreshed.session.access_token
    }
  }

  return session.access_token
}

/**
 * 브라우저 Supabase 세션의 access_token을 Authorization: Bearer 헤더에 안전하게 첨부하는 공통 fetch 헬퍼.
 * - 동일 출처(/api/... 등) 요청에만 토큰을 첨부해 외부 도메인 유출을 차단한다.
 * - 토큰 만료 임박 시 자동 갱신하며, 401 응답 시 1회 세션 갱신 후 재시도한다.
 */
export async function authFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!isSameOriginRequest(input)) {
    return fetch(input, init)
  }

  const buildHeaders = (token: string | null) => {
    const headers = new Headers(init?.headers)
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`)
    }
    return headers
  }

  const token = await getValidAccessToken(false)
  const firstRes = await fetch(input, {
    ...init,
    headers: buildHeaders(token),
  })

  if (firstRes.status === 401 && token) {
    const refreshedToken = await getValidAccessToken(true)
    if (refreshedToken && refreshedToken !== token) {
      return fetch(input, {
        ...init,
        headers: buildHeaders(refreshedToken),
      })
    }
  }

  return firstRes
}
