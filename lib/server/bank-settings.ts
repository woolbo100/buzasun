import { createSupabaseAdminClient } from './supabase-admin'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/bank-settings must only be used on the server')
}

export const DEFAULT_BANK_PAYMENT_NOTICE =
  '주문 후 24시간 이내에 안내된 계좌로 입금해 주세요. 입금자명이 다를 경우 확인이 지연될 수 있습니다.'

export interface BankTransferPublicInfo {
  id: string
  bankName: string
  bankAccount: string
  accountHolder: string
  paymentNotice: string
  isDefault: boolean
  sortOrder: number
}

export interface BankAccountRecord {
  id: string
  bankName: string
  bankAccount: string
  accountHolder: string
  isActive: boolean
  isDefault: boolean
  sortOrder: number
}

export interface BankTransferConfig {
  settingsId: string | null
  accounts: BankAccountRecord[]
  activeAccounts: BankAccountRecord[]
  defaultAccount: BankAccountRecord | null
  paymentNotice: string
}

export class BankAccountValidationError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function parseBankAccountsFromSettingsRow(row: {
  id?: string | null
  bank_name?: string | null
  bank_account?: string | null
  account_holder?: string | null
  payment_notice?: string | null
  bank_accounts?: unknown
} | null): BankTransferConfig {
  const paymentNotice =
    typeof row?.payment_notice === 'string' && row.payment_notice.trim()
      ? row.payment_notice.trim()
      : DEFAULT_BANK_PAYMENT_NOTICE

  if (!row) {
    return {
      settingsId: null,
      accounts: [],
      activeAccounts: [],
      defaultAccount: null,
      paymentNotice,
    }
  }

  const parsed: BankAccountRecord[] = []
  if (Array.isArray(row.bank_accounts) && row.bank_accounts.length > 0) {
    for (const raw of row.bank_accounts) {
      if (!raw || typeof raw !== 'object') continue
      const item = raw as Record<string, unknown>
      const id = String(item.id || '').trim()
      const bankName = String(item.bank_name ?? item.bankName ?? '').trim()
      const bankAccount = String(item.bank_account ?? item.bankAccount ?? '').trim()
      const accountHolder = String(item.account_holder ?? item.accountHolder ?? '').trim()
      if (!id || !bankName || !bankAccount || !accountHolder) continue
      const isActive = Boolean(item.is_active ?? item.isActive)
      const isDefault = Boolean(item.is_default ?? item.isDefault)
      const sortOrderRaw = Number(item.sort_order ?? item.sortOrder ?? 100)
      parsed.push({
        id,
        bankName,
        bankAccount,
        accountHolder,
        isActive,
        isDefault: isActive && isDefault,
        sortOrder: Number.isFinite(sortOrderRaw) && sortOrderRaw >= 0 ? Math.floor(sortOrderRaw) : 100,
      })
    }
  }

  // bank_accounts 컬럼이 비어 있거나 아직 마이그레이션 전이면 기존 단일 계좌 컬럼으로 안전 폴백
  if (parsed.length === 0) {
    const bankName = typeof row.bank_name === 'string' ? row.bank_name.trim() : ''
    const bankAccount = typeof row.bank_account === 'string' ? row.bank_account.trim() : ''
    const accountHolder = typeof row.account_holder === 'string' ? row.account_holder.trim() : ''
    if (bankName && bankAccount && accountHolder) {
      parsed.push({
        id: 'acct-primary',
        bankName,
        bankAccount,
        accountHolder,
        isActive: true,
        isDefault: true,
        sortOrder: 10,
      })
    }
  }

  parsed.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))

  const activeAccounts = parsed.filter((a) => a.isActive)
  const defaultAccount = activeAccounts.find((a) => a.isDefault) || activeAccounts[0] || null

  return {
    settingsId: row.id ? String(row.id) : null,
    accounts: parsed,
    activeAccounts,
    defaultAccount,
    paymentNotice,
  }
}

export function validateBankAccountsPayload(rawAccounts: unknown): Array<{
  id: string
  bank_name: string
  bank_account: string
  account_holder: string
  is_active: boolean
  is_default: boolean
  sort_order: number
}> {
  if (!Array.isArray(rawAccounts) || rawAccounts.length === 0) {
    throw new BankAccountValidationError(400, 'EMPTY_BANK_ACCOUNTS', '최소 1개 이상의 계좌를 등록해 주세요.')
  }
  if (rawAccounts.length > 20) {
    throw new BankAccountValidationError(400, 'TOO_MANY_BANK_ACCOUNTS', '계좌는 최대 20개까지 등록할 수 있습니다.')
  }

  const seenIds = new Set<string>()
  const normalized: Array<{
    id: string
    bank_name: string
    bank_account: string
    account_holder: string
    is_active: boolean
    is_default: boolean
    sort_order: number
  }> = []

  let activeCount = 0
  let defaultCount = 0

  for (const raw of rawAccounts) {
    if (!raw || typeof raw !== 'object') {
      throw new BankAccountValidationError(400, 'INVALID_ACCOUNT_ITEM', '올바르지 않은 계좌 항목입니다.')
    }
    const item = raw as Record<string, unknown>
    const id = String(item.id || '').trim()
    const bankName = String(item.bankName ?? item.bank_name ?? '').trim()
    const bankAccount = String(item.bankAccount ?? item.bank_account ?? '').trim()
    const accountHolder = String(item.accountHolder ?? item.account_holder ?? '').trim()
    const isActive = Boolean(item.isActive ?? item.is_active)
    const isDefault = Boolean(item.isDefault ?? item.is_default)
    const sortOrder = Number(item.sortOrder ?? item.sort_order ?? 100)

    if (!id || id.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(id)) {
      throw new BankAccountValidationError(400, 'INVALID_ACCOUNT_ID', '계좌 고유 ID 형식이 올바르지 않습니다.')
    }
    if (seenIds.has(id)) {
      throw new BankAccountValidationError(400, 'DUPLICATE_ACCOUNT_ID', `중복된 계좌 ID가 있습니다: ${id}`)
    }
    seenIds.add(id)

    if (!bankName || bankName.length > 60) {
      throw new BankAccountValidationError(400, 'INVALID_BANK_NAME', '모든 계좌의 은행명을 입력해 주세요.')
    }
    if (!bankAccount || bankAccount.length > 80) {
      throw new BankAccountValidationError(400, 'INVALID_BANK_ACCOUNT', '모든 계좌의 계좌번호를 입력해 주세요.')
    }
    if (!accountHolder || accountHolder.length > 60) {
      throw new BankAccountValidationError(400, 'INVALID_ACCOUNT_HOLDER', '모든 계좌의 예금주를 입력해 주세요.')
    }
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 100000) {
      throw new BankAccountValidationError(400, 'INVALID_SORT_ORDER', '노출 순서는 0 이상의 정수로 입력해 주세요.')
    }
    if (isDefault && !isActive) {
      throw new BankAccountValidationError(
        400,
        'DEFAULT_ACCOUNT_MUST_BE_ACTIVE',
        '기본 계좌는 활성 상태인 계좌만 지정할 수 있습니다.'
      )
    }

    if (isActive) activeCount += 1
    if (isDefault) defaultCount += 1

    normalized.push({
      id,
      bank_name: bankName,
      bank_account: bankAccount,
      account_holder: accountHolder,
      is_active: isActive,
      is_default: isDefault,
      sort_order: sortOrder,
    })
  }

  if (activeCount < 1) {
    throw new BankAccountValidationError(
      400,
      'LAST_ACTIVE_ACCOUNT_REQUIRED',
      '무통장 입금 결제를 위해 최소 1개 이상의 활성 계좌가 유지되어야 합니다.'
    )
  }

  if (defaultCount !== 1) {
    throw new BankAccountValidationError(
      400,
      'SINGLE_DEFAULT_REQUIRED',
      '기본 계좌는 활성 계좌 중 정확히 1개만 지정해야 합니다.'
    )
  }

  normalized.sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id))
  return normalized
}

export function resolveOrderBankSnapshot(
  config: BankTransferConfig,
  selectedBankAccountId?: string | null
): BankTransferPublicInfo {
  if (config.activeAccounts.length === 0) {
    throw new BankAccountValidationError(
      422,
      'BANK_TRANSFER_NOT_CONFIGURED',
      '현재 무통장 입금 계좌가 설정되지 않아 주문을 생성할 수 없습니다.'
    )
  }

  const cleanSelectedId = typeof selectedBankAccountId === 'string' ? selectedBankAccountId.trim() : ''

  if (cleanSelectedId) {
    const matched = config.accounts.find((a) => a.id === cleanSelectedId)
    if (!matched) {
      throw new BankAccountValidationError(
        409,
        'BANK_ACCOUNT_NOT_FOUND',
        '선택하신 입금 계좌가 변경되었거나 존재하지 않습니다. 입금 계좌를 다시 확인해 주세요.'
      )
    }
    if (!matched.isActive) {
      throw new BankAccountValidationError(
        409,
        'BANK_ACCOUNT_INACTIVE',
        '선택하신 입금 계좌가 비활성화되었습니다. 현재 이용 가능한 계좌를 다시 선택해 주세요.'
      )
    }
    return {
      id: matched.id,
      bankName: matched.bankName,
      bankAccount: matched.bankAccount,
      accountHolder: matched.accountHolder,
      paymentNotice: config.paymentNotice,
      isDefault: matched.isDefault,
      sortOrder: matched.sortOrder,
    }
  }

  // 계좌 ID가 생략된 경우: 활성 계좌가 1개일 때만 자동 선택, 2개 이상이면 명시적 선택 요구
  if (config.activeAccounts.length > 1) {
    throw new BankAccountValidationError(
      400,
      'BANK_ACCOUNT_SELECTION_REQUIRED',
      '입금하실 계좌를 선택해 주세요.'
    )
  }

  const onlyActive = config.activeAccounts[0]
  return {
    id: onlyActive.id,
    bankName: onlyActive.bankName,
    bankAccount: onlyActive.bankAccount,
    accountHolder: onlyActive.accountHolder,
    paymentNotice: config.paymentNotice,
    isDefault: onlyActive.isDefault,
    sortOrder: onlyActive.sortOrder,
  }
}

export async function getBankTransferConfig(): Promise<BankTransferConfig> {
  const admin = createSupabaseAdminClient()
  let { data, error } = await admin
    .from('settings')
    .select('id, bank_name, bank_account, account_holder, payment_notice, bank_accounts')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error && error.message.includes('does not exist')) {
    const fallback = await admin
      .from('settings')
      .select('id, bank_name, bank_account, account_holder, payment_notice')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    data = fallback.data as typeof data
    error = fallback.error
  }

  if (error) {
    throw new Error(`Failed to fetch bank settings: ${error.message}`)
  }

  return parseBankAccountsFromSettingsRow(data)
}

/**
 * 하위 호환용: 기본 활성 계좌 1건 반환
 */
export async function getActiveBankTransferSettings(): Promise<BankTransferPublicInfo | null> {
  const config = await getBankTransferConfig()
  if (!config.defaultAccount) return null
  return {
    id: config.defaultAccount.id,
    bankName: config.defaultAccount.bankName,
    bankAccount: config.defaultAccount.bankAccount,
    accountHolder: config.defaultAccount.accountHolder,
    paymentNotice: config.paymentNotice,
    isDefault: config.defaultAccount.isDefault,
    sortOrder: config.defaultAccount.sortOrder,
  }
}
