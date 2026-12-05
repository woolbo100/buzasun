/**
 * 단순 인메모리 슬라이딩 윈도우 요청 제한(Rate Limit) 유틸리티.
 * 서버리스 인스턴스 내 과도한 반복/봇 요청을 1차 차단한다.
 */
if (typeof window !== 'undefined') {
  throw new Error('lib/server/rate-limit must only be used on the server')
}

const bucket = new Map<string, number[]>()

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfterSec: number
}

export function checkRateLimit(
  key: string,
  maxRequests = 15,
  windowMs = 60_000
): RateLimitResult {
  const now = Date.now()
  const cutoff = now - windowMs
  const timestamps = (bucket.get(key) || []).filter((ts) => ts > cutoff)

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0] || now
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000))
    bucket.set(key, timestamps)
    return { allowed: false, remaining: 0, retryAfterSec }
  }

  timestamps.push(now)
  bucket.set(key, timestamps)
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - timestamps.length),
    retryAfterSec: 0,
  }
}

export function resetRateLimitForTest() {
  bucket.clear()
}
