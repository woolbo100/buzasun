import { SITE_URL } from '@/lib/seo'

const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow'
const SITE_HOST = new URL(SITE_URL).host
const KEY_PATTERN = /^[a-zA-Z0-9-]{8,128}$/

const DISALLOWED_PATH_PREFIXES = [
  '/admin',
  '/api',
  '/auth',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/mypage',
  '/cart',
  '/checkout',
  '/order-success',
  '/orders',
  '/newsletter',
  '/coming-soon',
]

export type IndexNowStatus =
  | 'disabled'
  | 'dry_run'
  | 'skipped_empty'
  | 'received'
  | 'accepted_pending_key'
  | 'config_error'
  | 'rate_limited'
  | 'network_error'

export type IndexNowResult = {
  ok: boolean
  status: IndexNowStatus
  httpStatus?: number
  dryRun: boolean
  submittedUrls: string[]
  skippedUrls: string[]
  message: string
}

export function getIndexNowKey(): string | null {
  const key = String(process.env.INDEXNOW_KEY || '').trim()
  return KEY_PATTERN.test(key) ? key : null
}

export function isIndexNowEnabled(): boolean {
  return (
    process.env.INDEXNOW_ENABLED === 'true' &&
    process.env.VERCEL_ENV === 'production'
  )
}

export function filterIndexNowUrls(
  rawUrls: ReadonlyArray<string>,
): { valid: string[]; skipped: string[] } {
  const valid: string[] = []
  const skipped: string[] = []
  const seen = new Set<string>()

  for (const raw of rawUrls) {
    const trimmed = String(raw || '').trim()
    if (!trimmed) continue

    let parsed: URL
    try {
      parsed = trimmed.startsWith('/')
        ? new URL(trimmed, SITE_URL)
        : new URL(trimmed)
    } catch {
      skipped.push(trimmed)
      continue
    }

    if (parsed.protocol !== 'https:' || parsed.host !== SITE_HOST) {
      skipped.push(trimmed)
      continue
    }

    if (parsed.search || parsed.hash) {
      skipped.push(trimmed)
      continue
    }

    const pathname = parsed.pathname.toLowerCase()
    if (
      DISALLOWED_PATH_PREFIXES.some(
        (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
      ) ||
      pathname.endsWith('-coming-soon')
    ) {
      skipped.push(trimmed)
      continue
    }

    const normalized = parsed.toString()
    if (seen.has(normalized)) continue
    seen.add(normalized)
    valid.push(normalized)
    if (valid.length >= 100) break
  }

  return { valid, skipped }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function notifyIndexNow(
  rawUrls: ReadonlyArray<string>,
  options?: { dryRun?: boolean },
): Promise<IndexNowResult> {
  const { valid, skipped } = filterIndexNowUrls(rawUrls)

  if (valid.length === 0) {
    return {
      ok: true,
      status: 'skipped_empty',
      dryRun: Boolean(options?.dryRun),
      submittedUrls: [],
      skippedUrls: skipped,
      message: '통지 대상 공개 URL이 없습니다.',
    }
  }

  const enabled = isIndexNowEnabled()
  const dryRun = Boolean(options?.dryRun) || !enabled
  const key = getIndexNowKey()

  if (!enabled && !options?.dryRun) {
    return {
      ok: true,
      status: 'disabled',
      dryRun: true,
      submittedUrls: valid,
      skippedUrls: skipped,
      message: 'INDEXNOW_ENABLED가 OFF 상태이거나 운영 환경이 아니므로 실제 통지를 생략했습니다.',
    }
  }

  if (!key) {
    return {
      ok: false,
      status: 'config_error',
      dryRun,
      submittedUrls: [],
      skippedUrls: [...skipped, ...valid],
      message: '유효한 INDEXNOW_KEY 환경변수가 설정되지 않았습니다.',
    }
  }

  const payload = {
    host: SITE_HOST,
    key,
    keyLocation: `${SITE_URL}/indexnow-key.txt`,
    urlList: valid,
  }

  if (dryRun) {
    return {
      ok: true,
      status: 'dry_run',
      dryRun: true,
      submittedUrls: valid,
      skippedUrls: skipped,
      message: `Dry-run 검증 완료 (${valid.length}건, host=${payload.host})`,
    }
  }

  const retryDelays = [500, 1500]
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)

    try {
      const response = await fetch(INDEXNOW_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      clearTimeout(timer)

      if (response.status === 200) {
        return {
          ok: true,
          status: 'received',
          httpStatus: 200,
          dryRun: false,
          submittedUrls: valid,
          skippedUrls: skipped,
          message: 'IndexNow 엔드포인트 수신 성공 (색인 완료 보장이 아닌 수신 확인).',
        }
      }

      if (response.status === 202) {
        return {
          ok: true,
          status: 'accepted_pending_key',
          httpStatus: 202,
          dryRun: false,
          submittedUrls: valid,
          skippedUrls: skipped,
          message: 'IndexNow 수신 완료 및 키 검증 대기 상태입니다.',
        }
      }

      if (
        response.status === 400 ||
        response.status === 403 ||
        response.status === 422
      ) {
        return {
          ok: false,
          status: 'config_error',
          httpStatus: response.status,
          dryRun: false,
          submittedUrls: [],
          skippedUrls: skipped,
          message: `IndexNow 요청/키 설정 오류 (HTTP ${response.status}).`,
        }
      }

      if (response.status === 429) {
        if (attempt < retryDelays.length) {
          await sleep(retryDelays[attempt] * 2)
          continue
        }
        return {
          ok: false,
          status: 'rate_limited',
          httpStatus: 429,
          dryRun: false,
          submittedUrls: [],
          skippedUrls: skipped,
          message: 'IndexNow 요청 제한(HTTP 429)으로 재시도 보류.',
        }
      }

      if (response.status >= 500 && attempt < retryDelays.length) {
        await sleep(retryDelays[attempt])
        continue
      }

      return {
        ok: false,
        status: 'network_error',
        httpStatus: response.status,
        dryRun: false,
        submittedUrls: [],
        skippedUrls: skipped,
        message: `IndexNow 서버 응답 오류 (HTTP ${response.status}).`,
      }
    } catch {
      clearTimeout(timer)
      if (attempt < retryDelays.length) {
        await sleep(retryDelays[attempt])
        continue
      }
      return {
        ok: false,
        status: 'network_error',
        dryRun: false,
        submittedUrls: [],
        skippedUrls: skipped,
        message: 'IndexNow 네트워크/타임아웃 오류로 재시도 후 중단.',
      }
    }
  }

  return {
    ok: false,
    status: 'network_error',
    dryRun: false,
    submittedUrls: [],
    skippedUrls: skipped,
    message: 'IndexNow 통지 실패.',
  }
}
