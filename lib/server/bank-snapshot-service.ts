import crypto from 'crypto'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/bank-snapshot-service must only be used on the server')
}

export interface OrderBankSnapshotRecord {
  id: string
  merchant_uid: string
  user_id: string | null
  buyer_type: string | null
  payment_method: string | null
  total_amount: number
  depositor_name: string | null
  bank_name: string | null
  bank_account: string | null
  account_holder: string | null
  bank_payment_notice: string | null
  is_legacy: boolean
}

export interface BankSnapshotRepo {
  findOrderByMerchantUid(merchantUid: string): Promise<OrderBankSnapshotRecord | null>
  findGuestAccessTokenHash(orderId: string): Promise<string | null>
}

export class BankSnapshotError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

function sha256(v: string): string {
  return crypto.createHash('sha256').update(v).digest('hex')
}

export async function getOrderBankSnapshot(
  merchantUid: string,
  authenticatedUser: { id: string } | null,
  guestAccessToken: string | null,
  repo: BankSnapshotRepo
) {
  const cleanMuid = (merchantUid || '').trim()
  if (!cleanMuid) {
    throw new BankSnapshotError(400, 'MISSING_MERCHANT_UID', '주문번호가 필요합니다.')
  }

  const order = await repo.findOrderByMerchantUid(cleanMuid)
  if (!order || order.is_legacy || order.payment_method !== 'bank_transfer_manual') {
    throw new BankSnapshotError(404, 'ORDER_NOT_FOUND', '무통장 입금 주문을 찾을 수 없습니다.')
  }

  // URL 주문번호만으로 타인 주문 접근 차단: 회원 소유권 또는 비회원 토큰 필수 검증
  if (order.buyer_type === 'member') {
    if (!authenticatedUser || !order.user_id || authenticatedUser.id !== order.user_id) {
      throw new BankSnapshotError(403, 'FORBIDDEN_ORDER_ACCESS', '본인의 주문 계좌 정보만 조회할 수 있습니다.')
    }
  } else {
    const token = (guestAccessToken || '').trim()
    const storedHash = await repo.findGuestAccessTokenHash(order.id)
    if (!token || !storedHash || sha256(token) !== storedHash) {
      throw new BankSnapshotError(403, 'FORBIDDEN_GUEST_ACCESS', '비회원 주문 접근 권한이 확인되지 않았습니다.')
    }
  }

  return {
    ok: true as const,
    snapshot: {
      merchantUid: order.merchant_uid,
      totalAmount: order.total_amount,
      depositorName: order.depositor_name,
      bankName: order.bank_name,
      bankAccount: order.bank_account,
      accountHolder: order.account_holder,
      paymentNotice: order.bank_payment_notice,
    },
  }
}
