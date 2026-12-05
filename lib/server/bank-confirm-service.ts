if (typeof window !== 'undefined') {
  throw new Error('lib/server/bank-confirm-service must only be used on the server')
}

export interface ConfirmDepositInput {
  orderId: string
  confirmedAmount: number
  confirmedDepositorName?: string
  confirmMemo?: string
  bankReference?: string
}

export interface ConfirmDepositRepo {
  confirmDepositAtomic(params: {
    orderId: string
    adminUserId: string
    confirmedAmount: number
    confirmedDepositorName: string | null
    serverIsTest: boolean
    confirmMemo: string | null
    bankReference: string | null
  }): Promise<{
    deduplicated: boolean
    order_id: string
    merchant_uid: string
    payment_status: string
    order_status: string
  }>
}

export class ConfirmDepositError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function confirmBankDeposit(
  rawInput: unknown,
  adminUser: { id: string } | null,
  repo: ConfirmDepositRepo
) {
  if (!adminUser || !adminUser.id) {
    throw new ConfirmDepositError(401, 'UNAUTHORIZED', '관리자 인증이 필요합니다.')
  }
  if (!rawInput || typeof rawInput !== 'object') {
    throw new ConfirmDepositError(400, 'INVALID_BODY', '요청 본문이 올바르지 않습니다.')
  }

  const input = rawInput as Partial<ConfirmDepositInput>
  const orderId = typeof input.orderId === 'string' ? input.orderId.trim() : ''
  if (!UUID_REGEX.test(orderId)) {
    throw new ConfirmDepositError(400, 'INVALID_ORDER_ID', '유효한 주문 ID가 필요합니다.')
  }

  const confirmedAmount = Number(input.confirmedAmount)
  if (!Number.isInteger(confirmedAmount) || confirmedAmount <= 0) {
    throw new ConfirmDepositError(400, 'INVALID_CONFIRMED_AMOUNT', '실제 확인한 입금 금액은 0보다 큰 정수여야 합니다.')
  }

  const confirmMemo =
    typeof input.confirmMemo === 'string' && input.confirmMemo.trim()
      ? input.confirmMemo.trim().slice(0, 300)
      : null
  const bankReference =
    typeof input.bankReference === 'string' && input.bankReference.trim()
      ? input.bankReference.trim().slice(0, 120)
      : null

  const confirmedDepositorName =
    typeof input.confirmedDepositorName === 'string' && input.confirmedDepositorName.trim()
      ? input.confirmedDepositorName.trim().slice(0, 60)
      : ''
  if (!confirmedDepositorName) {
    throw new ConfirmDepositError(400, 'MISSING_DEPOSITOR_NAME', '실제 확인한 입금자명을 입력해 주세요.')
  }
  const serverIsTest =
    process.env.PORTONE_TEST_MODE === 'true' ||
    process.env.NEXT_PUBLIC_PAYMENT_TEST_MODE === 'true'

  const result = await repo.confirmDepositAtomic({
    orderId,
    adminUserId: adminUser.id,
    confirmedAmount,
    confirmedDepositorName,
    serverIsTest,
    confirmMemo,
    bankReference,
  })

  return {
    ok: true as const,
    deduplicated: result.deduplicated,
    order: {
      orderId: result.order_id,
      merchantUid: result.merchant_uid,
      paymentStatus: result.payment_status,
      orderStatus: result.order_status,
    },
  }
}
