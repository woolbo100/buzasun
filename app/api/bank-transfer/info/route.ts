import { NextResponse } from 'next/server'
import { getBankTransferConfig } from '@/lib/server/bank-settings'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function GET() {
  try {
    const config = await getBankTransferConfig()
    if (config.activeAccounts.length === 0 || !config.defaultAccount) {
      return NextResponse.json(
        {
          ok: false,
          code: 'BANK_TRANSFER_UNAVAILABLE',
          message: '현재 무통장 입금 계좌가 설정되지 않았습니다.',
        },
        { status: 503, headers: NO_CACHE_HEADERS }
      )
    }

    const bankAccounts = config.activeAccounts.map((a) => ({
      id: a.id,
      bankName: a.bankName,
      bankAccount: a.bankAccount,
      accountHolder: a.accountHolder,
      isDefault: a.isDefault,
      sortOrder: a.sortOrder,
      paymentNotice: config.paymentNotice,
    }))

    const defaultInfo =
      bankAccounts.find((a) => a.isDefault) || bankAccounts[0]

    return NextResponse.json(
      {
        ok: true,
        bankInfo: defaultInfo,
        bankAccounts,
        paymentNotice: config.paymentNotice,
      },
      { headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    console.error('[GET /api/bank-transfer/info] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '입금 계좌 정보를 불러오는 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
