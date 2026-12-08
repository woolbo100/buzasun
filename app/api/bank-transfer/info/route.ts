import { NextResponse } from 'next/server'
import { getActiveBankTransferSettings } from '@/lib/server/bank-settings'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const info = await getActiveBankTransferSettings()
    if (!info) {
      return NextResponse.json(
        {
          ok: false,
          code: 'BANK_TRANSFER_UNAVAILABLE',
          message: '현재 무통장 입금 계좌가 설정되지 않았습니다.',
        },
        { status: 503 }
      )
    }

    return NextResponse.json({
      ok: true,
      bankInfo: info,
    })
  } catch (err) {
    console.error('[GET /api/bank-transfer/info] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '입금 계좌 정보를 불러오는 중 오류가 발생했습니다.' },
      { status: 500 }
    )
  }
}
