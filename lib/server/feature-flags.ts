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

/**
 * 회원 자가 탈퇴 실행 기능 플래그 (STEP 08).
 * - 개인정보 파기 및 법정 보존 범위가 최종 확정되기 전까지 기본값은 false(비활성화)로 유지한다.
 * - MEMBER_WITHDRAWAL_ENABLED=true 로 명시 설정하기 전에는 실제 탈퇴 실행을 차단한다.
 */
export function isMemberWithdrawalEnabled(): boolean {
  const raw = (process.env.MEMBER_WITHDRAWAL_ENABLED || '').trim().toLowerCase()
  return raw === 'true' || raw === '1'
}

/**
 * 광고성 뉴스레터 실제 고객 발송 전역 스위치 (STEP 13 MAIL-09).
 * - 개인정보처리방침·광고성 정보 요건 및 실운영 검수 완료 전까지 기본값은 false(차단) 유지.
 * - 관리자 작성, 임시저장, PC/모바일 미리보기, 승인된 관리자 테스트 발송은 OFF 상태에서도 가능.
 */
export function isNewsletterLiveSendingEnabled(): boolean {
  const raw = (process.env.NEWSLETTER_LIVE_SENDING_ENABLED || '').trim().toLowerCase()
  return raw === 'true' || raw === '1'
}

/**
 * 뉴스레터 예약 발송 자동 실행기 스위치 (STEP 13 MAIL-06).
 * - 유료 스케줄러/외부 작업기 미연동 및 실운영 승인 전까지 기본값은 false(OFF) 유지.
 */
export function isNewsletterSchedulerEnabled(): boolean {
  const raw = (process.env.NEWSLETTER_SCHEDULER_ENABLED || '').trim().toLowerCase()
  return raw === 'true' || raw === '1'
}
