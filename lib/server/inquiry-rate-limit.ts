import crypto from 'node:crypto'
import { createSupabaseAdminClient } from './supabase-admin'
import { checkRateLimit, type RateLimitResult } from './rate-limit'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/inquiry-rate-limit must only be used on the server')
}

function hashBucketKey(scope: string, rawIdentifier: string): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${scope}:${rawIdentifier.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 40)
  return `${scope}:${digest}`
}

/**
 * Supabase 공유 DB 기반 요청 횟수 제한 (Vercel 서버리스 인스턴스 간 공유, 별도 유료 서비스 불필요)
 * - 원문 IP/이메일 대신 SHA-256 해시만 저장하여 개인정보 미보관
 * - DB RPC 미적용/일시 오류 시 기존 인메모리 checkRateLimit으로 안전 폴백
 */
export async function checkSharedInquiryRateLimit(
  scope:
    | 'inq_create_ip'
    | 'inq_guest_ip'
    | 'inq_guest_email'
    | 'coupon_validate_ip'
    | 'newsletter_sub_ip'
    | 'newsletter_sub_email'
    | 'newsletter_test_admin',
  rawIdentifier: string,
  maxRequests: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const bucketKey = hashBucketKey(scope, rawIdentifier || 'unknown')
  try {
    const admin = createSupabaseAdminClient()
    const { data, error } = await admin.rpc('check_inquiry_rate_limit', {
      p_bucket_key: bucketKey,
      p_max_requests: maxRequests,
      p_window_seconds: windowSeconds,
    })

    if (!error && data && typeof data === 'object') {
      const row = data as {
        allowed?: boolean
        remaining?: number
        retry_after_sec?: number
      }
      return {
        allowed: row.allowed !== false,
        remaining: typeof row.remaining === 'number' ? row.remaining : 0,
        retryAfterSec: typeof row.retry_after_sec === 'number' ? row.retry_after_sec : 0,
      }
    }
  } catch {
    // 폴백으로 인메모리 제한 사용
  }

  return checkRateLimit(bucketKey, maxRequests, windowSeconds * 1000)
}
