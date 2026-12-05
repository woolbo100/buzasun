/**
 * 서버 전용 결제 설정 및 결제 일시 중단 가드.
 * 클라이언트 번들에서 사용되지 않도록 서버 모듈에서만 참조한다.
 */
if (typeof window !== 'undefined') {
  throw new Error('lib/server/payment-config must only be used on the server')
}

export function isServerPaymentEnabled(): boolean {
  // 명시적으로 SERVER_PAYMENT_ENABLED=true가 설정된 경우에만 신규 주문/결제 허용
  return process.env.SERVER_PAYMENT_ENABLED === 'true'
}

export function getPaymentMaintenanceResponse() {
  return {
    ok: false as const,
    code: 'PAYMENT_MAINTENANCE',
    message: '현재 결제 시스템 보안 점검 중으로 신규 주문 및 결제가 일시 중단되었습니다.',
  }
}
