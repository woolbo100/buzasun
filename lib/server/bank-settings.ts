import { createSupabaseAdminClient } from './supabase-admin'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/bank-settings must only be used on the server')
}

export interface BankTransferPublicInfo {
  bankName: string
  bankAccount: string
  accountHolder: string
  paymentNotice: string
}

/**
 * settings 테이블에서 무통장 입금에 필요한 4개 필드만 제한적으로 조회한다.
 * 계좌명·계좌번호·예금주 중 하나라도 비어 있으면 null을 반환해 주문을 차단한다.
 */
export async function getActiveBankTransferSettings(): Promise<BankTransferPublicInfo | null> {
  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('settings')
    .select('bank_name, bank_account, account_holder, payment_notice')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    throw new Error(`Failed to fetch bank settings: ${error.message}`)
  }
  if (!data) {
    return null
  }

  const bankName = typeof data.bank_name === 'string' ? data.bank_name.trim() : ''
  const bankAccount = typeof data.bank_account === 'string' ? data.bank_account.trim() : ''
  const accountHolder = typeof data.account_holder === 'string' ? data.account_holder.trim() : ''
  const paymentNotice =
    typeof data.payment_notice === 'string' && data.payment_notice.trim()
      ? data.payment_notice.trim()
      : '주문 후 24시간 이내에 안내된 계좌로 입금해 주세요. 입금자명이 다를 경우 확인이 지연될 수 있습니다.'

  if (!bankName || !bankAccount || !accountHolder) {
    return null
  }

  return {
    bankName,
    bankAccount,
    accountHolder,
    paymentNotice,
  }
}
