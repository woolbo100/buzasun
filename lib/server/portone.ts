/**
 * PortOne V1 REST API 서버 전용 인증 및 조회 모듈.
 * API Key / Secret / Access Token은 서버 메모리에만 유지하며 외부로 노출하지 않는다.
 */
if (typeof window !== 'undefined') {
  throw new Error('lib/server/portone must only be used on the server')
}

const PORTONE_V1_BASE_URL = 'https://api.iamport.kr'

interface CachedToken {
  accessToken: string
  expiredAtEpochSec: number
}

let cachedToken: CachedToken | null = null

function getPortOneCredentials(): { impKey: string; impSecret: string } {
  const impKey = process.env.PORTONE_API_KEY
  const impSecret = process.env.PORTONE_API_SECRET
  if (!impKey || !impSecret) {
    throw new Error('PORTONE_API_KEY or PORTONE_API_SECRET is not configured')
  }
  return { impKey, impSecret }
}

/**
 * PortOne V1 Access Token 발급 (유효기간 만료 60초 전까지 메모리 캐시 재사용)
 */
export async function getPortOneAccessToken(): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000)
  if (cachedToken && cachedToken.expiredAtEpochSec - 60 > nowSec) {
    return cachedToken.accessToken
  }

  const { impKey, impSecret } = getPortOneCredentials()
  const res = await fetch(`${PORTONE_V1_BASE_URL}/users/getToken`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imp_key: impKey,
      imp_secret: impSecret,
    }),
    cache: 'no-store',
  })

  const data = await res.json().catch(() => null)
  if (!res.ok || !data || data.code !== 0 || !data.response?.access_token) {
    throw new Error(`PortOne token request failed (status=${res.status}, code=${data?.code ?? 'unknown'})`)
  }

  cachedToken = {
    accessToken: data.response.access_token,
    expiredAtEpochSec: Number(data.response.expired_at) || nowSec + 1800,
  }
  return cachedToken.accessToken
}

export interface PortOneV1Payment {
  imp_uid: string
  merchant_uid: string
  amount: number
  cancel_amount: number
  cancel_history?: unknown[] | null
  currency?: string
  status: string
  pay_method: string
  pg_provider: string
  emb_pg_provider?: string | null
  pg_id?: string | null
  pg_tid?: string | null
  channel?: string | null
  sandbox?: boolean
  paid_at: number | null
  fail_reason?: string | null
}

/**
 * 고객 개인정보(이름·이메일·전화번호·주소)를 제거한 결제 메타데이터만 추출
 */
export function sanitizePortOnePayload(payment: PortOneV1Payment): Record<string, unknown> {
  return {
    imp_uid: payment.imp_uid,
    merchant_uid: payment.merchant_uid,
    amount: payment.amount,
    cancel_amount: payment.cancel_amount ?? 0,
    cancel_history_count: Array.isArray(payment.cancel_history) ? payment.cancel_history.length : 0,
    currency: payment.currency ?? null,
    status: payment.status,
    pay_method: payment.pay_method,
    pg_provider: payment.pg_provider,
    emb_pg_provider: payment.emb_pg_provider ?? null,
    pg_id: payment.pg_id ?? null,
    pg_tid: payment.pg_tid ?? null,
    channel: payment.channel ?? null,
    sandbox: typeof payment.sandbox === 'boolean' ? payment.sandbox : null,
    paid_at: payment.paid_at ?? null,
  }
}

/**
 * PortOne V1 imp_uid 단건 결제 조회
 */
export async function getPortOnePaymentByImpUid(impUid: string): Promise<PortOneV1Payment | null> {
  if (!impUid || !impUid.trim()) {
    throw new Error('impUid is required')
  }
  const token = await getPortOneAccessToken()
  const res = await fetch(`${PORTONE_V1_BASE_URL}/payments/${encodeURIComponent(impUid.trim())}`, {
    method: 'GET',
    headers: {
      Authorization: token,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
  })

  if (res.status === 404) {
    return null
  }

  const data = await res.json().catch(() => null)
  if (!res.ok || !data) {
    throw new Error(`PortOne payment lookup failed (status=${res.status})`)
  }
  if (data.code !== 0 || !data.response) {
    return null
  }

  return data.response as PortOneV1Payment
}

/**
 * PortOne V1 merchant_uid 기준 최신 결제 조회 (미입금 카드 주문 취소 전 실제 승인 여부 확인용)
 */
export async function getPortOnePaymentByMerchantUid(merchantUid: string): Promise<PortOneV1Payment | null> {
  if (!merchantUid || !merchantUid.trim()) {
    throw new Error('merchantUid is required')
  }
  const token = await getPortOneAccessToken()
  const res = await fetch(`${PORTONE_V1_BASE_URL}/payments/find/${encodeURIComponent(merchantUid.trim())}`, {
    method: 'GET',
    headers: {
      Authorization: token,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
  })

  if (res.status === 404) {
    return null
  }

  const data = await res.json().catch(() => null)
  if (!res.ok || !data) {
    throw new Error(`PortOne merchant lookup failed (status=${res.status})`)
  }
  if (data.code !== 0 || !data.response) {
    return null
  }

  return data.response as PortOneV1Payment
}

export interface CancelPortOnePaymentParams {
  impUid: string
  merchantUid: string
  amount: number
  checksum: number
  reason: string
}

/**
 * PortOne V1 결제 취소 API (POST /payments/cancel)
 * 실제 취소 성공 여부는 호출 후 getPortOnePaymentByImpUid로 재조회하여 최종 검증한다.
 */
export async function cancelPortOnePayment(params: CancelPortOnePaymentParams): Promise<PortOneV1Payment> {
  if (!params.impUid?.trim() || !params.merchantUid?.trim()) {
    throw new Error('impUid and merchantUid are required for PortOne cancel')
  }
  if (!Number.isInteger(params.amount) || params.amount <= 0) {
    throw new Error('cancel amount must be a positive integer')
  }
  if (!Number.isInteger(params.checksum) || params.checksum <= 0) {
    throw new Error('checksum must be a positive integer')
  }

  const token = await getPortOneAccessToken()
  const res = await fetch(`${PORTONE_V1_BASE_URL}/payments/cancel`, {
    method: 'POST',
    headers: {
      Authorization: token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      imp_uid: params.impUid.trim(),
      merchant_uid: params.merchantUid.trim(),
      amount: params.amount,
      checksum: params.checksum,
      reason: params.reason.trim().slice(0, 200),
    }),
    cache: 'no-store',
  })

  const data = await res.json().catch(() => null)
  if (!res.ok || !data || data.code !== 0 || !data.response) {
    throw new Error(`PortOne cancel failed (status=${res.status}, code=${data?.code ?? 'unknown'}, msg=${data?.message ?? 'unknown'})`)
  }

  return data.response as PortOneV1Payment
}
