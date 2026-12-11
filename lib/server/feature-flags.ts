if (typeof window !== 'undefined') {
  throw new Error('lib/server/feature-flags must only be used on the server')
}

/**
 * 복수 파일(추가 파일) 기능 플래그.
 * - 기본값은 false(안전 모드)이며, 운영 환경변수 MULTI_FILE_ENABLED=true 일 때 활성화된다.
 * - 문제 발생 시 DB나 Storage를 건드리지 않고 이 플래그를 false로 끄면 기존 단일 파일 모드로 즉시 복귀한다.
 */
export function isMultiFileEnabled(): boolean {
  const raw = (process.env.MULTI_FILE_ENABLED || '').trim().toLowerCase()
  return raw === 'true' || raw === '1'
}
