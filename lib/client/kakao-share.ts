'use client'

import type { KakaoFeedSharePayload } from '../marketing-cta'

/**
 * 카카오 공식 JavaScript SDK v2 CDN 주소
 */
export const KAKAO_JS_SDK_URL = 'https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js'
const KAKAO_SDK_SCRIPT_ID = 'baekdohwa-kakao-js-sdk'
const KAKAO_SDK_TIMEOUT_MS = 6000

interface KakaoSdkGlobal {
  init: (appKey: string) => void
  isInitialized: () => boolean
  Share?: {
    sendDefault: (settings: KakaoFeedSharePayload) => void
  }
}

declare global {
  interface Window {
    Kakao?: KakaoSdkGlobal
  }
}

export type KakaoShareResult =
  | { ok: true }
  | { ok: false; reason: 'missing_key' | 'sdk_unavailable' | 'share_error' }

let sdkLoadPromise: Promise<KakaoSdkGlobal | null> | null = null

/**
 * 환경변수에서 카카오 JavaScript 앱 키를 읽는다 (소스코드 하드코딩 금지).
 */
export function getKakaoJavascriptKey(): string {
  return (process.env.NEXT_PUBLIC_KAKAO_JAVASCRIPT_KEY || '').trim()
}

function initKakaoIfNeeded(kakao: KakaoSdkGlobal | undefined, appKey: string): KakaoSdkGlobal | null {
  if (!kakao || typeof kakao.init !== 'function' || typeof kakao.isInitialized !== 'function') {
    return null
  }
  try {
    if (!kakao.isInitialized()) {
      kakao.init(appKey)
    }
    return kakao.isInitialized() ? kakao : null
  } catch {
    return null
  }
}

/**
 * 카카오 JavaScript SDK를 지연 로드하고 중복 초기화를 방지한다.
 * - 공유 컴포넌트가 마운트된 페이지에서만 로드되어 결제·로그인 등 다른 페이지에 영향을 주지 않는다.
 */
export function ensureKakaoSdkInitialized(explicitKey?: string): Promise<KakaoSdkGlobal | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null)
  }

  const appKey = (explicitKey ?? getKakaoJavascriptKey()).trim()
  if (!appKey) {
    return Promise.resolve(null)
  }

  const existing = initKakaoIfNeeded(window.Kakao, appKey)
  if (existing) {
    return Promise.resolve(existing)
  }

  if (sdkLoadPromise) {
    return sdkLoadPromise
  }

  sdkLoadPromise = new Promise<KakaoSdkGlobal | null>((resolve) => {
    let settled = false
    const finish = (sdk: KakaoSdkGlobal | null) => {
      if (settled) return
      settled = true
      if (!sdk) {
        sdkLoadPromise = null
      }
      resolve(sdk)
    }

    const timer = window.setTimeout(() => {
      finish(null)
    }, KAKAO_SDK_TIMEOUT_MS)

    const onReady = () => {
      window.clearTimeout(timer)
      finish(initKakaoIfNeeded(window.Kakao, appKey))
    }

    const onFail = () => {
      window.clearTimeout(timer)
      finish(null)
    }

    const existingScript = document.getElementById(KAKAO_SDK_SCRIPT_ID) as HTMLScriptElement | null
    if (existingScript) {
      if (window.Kakao) {
        onReady()
        return
      }
      existingScript.addEventListener('load', onReady, { once: true })
      existingScript.addEventListener('error', onFail, { once: true })
      return
    }

    const script = document.createElement('script')
    script.id = KAKAO_SDK_SCRIPT_ID
    script.src = KAKAO_JS_SDK_URL
    script.async = true
    script.crossOrigin = 'anonymous'
    script.addEventListener('load', onReady, { once: true })
    script.addEventListener('error', onFail, { once: true })
    document.head.appendChild(script)
  })

  return sdkLoadPromise
}

/**
 * 카카오톡 피드형 공유 창을 실행한다.
 * - 사용자가 직접 공유 대상을 선택하며, 자동 메시지 발송은 수행하지 않는다.
 * - 이미 초기화된 경우 클릭 핸들러 내에서 동기 실행되어 모바일·PC 팝업 차단을 최소화한다.
 */
export async function shareViaKakaoFeed(
  payload: KakaoFeedSharePayload,
  explicitKey?: string
): Promise<KakaoShareResult> {
  const appKey = (explicitKey ?? getKakaoJavascriptKey()).trim()
  if (!appKey) {
    return { ok: false, reason: 'missing_key' }
  }

  // 이미 로드·초기화된 경우 즉시 동기 실행 (팝업 차단 방지)
  const readyKakao =
    typeof window !== 'undefined' ? initKakaoIfNeeded(window.Kakao, appKey) : null

  const kakao = readyKakao || (await ensureKakaoSdkInitialized(appKey))
  if (!kakao || !kakao.Share || typeof kakao.Share.sendDefault !== 'function') {
    return { ok: false, reason: 'sdk_unavailable' }
  }

  try {
    kakao.Share.sendDefault(payload)
    return { ok: true }
  } catch {
    return { ok: false, reason: 'share_error' }
  }
}
