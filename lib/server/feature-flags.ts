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

/**
 * 동일 인물 복수 리포트 구매 기능 플래그 (STEP 02-1).
 * - 기본값은 false(안전 모드: 1주문 1리포트)이며,
 *   서버 환경변수 MULTI_REPORT_ENABLED=true AND DB settings.multi_report_purchase_enabled=true
 *   두 조건이 모두 켜져 있을 때만 신규 복수 리포트 주문을 허용한다.
 * - 판매를 꺼도 이미 생성된 복수 리포트 주문의 관리자 제작·고객 조회는 중단되지 않는다.
 */
export function isMultiReportEnabled(): boolean {
  const raw = (process.env.MULTI_REPORT_ENABLED || '').trim().toLowerCase()
  return raw === 'true' || raw === '1'
}
