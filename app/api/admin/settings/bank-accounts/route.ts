import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import {
  BankAccountValidationError,
  getBankTransferConfig,
  validateBankAccountsPayload,
} from '@/lib/server/bank-settings'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

function handleError(err: unknown) {
  if (err instanceof AdminAuthError) {
    return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
  }
  if (err instanceof BankAccountValidationError) {
    return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
  }
  const msg = err instanceof Error ? err.message : '무통장 계좌 처리 중 오류가 발생했습니다.'
  return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: msg }, { status: 500 })
}

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const config = await getBankTransferConfig()
    const admin = createSupabaseAdminClient()

    // 입금대기 주문이 남아 있는 계좌별 건수 집계 (비활성화·수정 시 관리자 안내용)
    const { data: pendingOrders } = await admin
      .from('orders')
      .select('bank_name, bank_account')
      .eq('payment_method', 'bank_transfer_manual')
      .eq('is_legacy', false)
      .in('payment_status', ['결제대기', '입금대기'])
      .eq('order_status', 'pending')

    const pendingCountsByAccountKey: Record<string, number> = {}
    for (const row of pendingOrders || []) {
      const key = `${String(row.bank_name || '').trim()}|${String(row.bank_account || '').trim()}`
      if (key === '|') continue
      pendingCountsByAccountKey[key] = (pendingCountsByAccountKey[key] || 0) + 1
    }

    return NextResponse.json(
      {
        ok: true,
        settingsId: config.settingsId,
        accounts: config.accounts,
        paymentNotice: config.paymentNotice,
        pendingCountsByAccountKey,
      },
      { headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    return handleError(err)
  }
}

export async function PUT(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    const config = await getBankTransferConfig()
    const settingsId = String(body?.settingsId || config.settingsId || '').trim()
    if (!settingsId) {
      return NextResponse.json(
        { ok: false, code: 'SETTINGS_NOT_FOUND', message: '운영 설정 레코드를 찾을 수 없습니다.' },
        { status: 404 }
      )
    }

    const normalizedAccounts = validateBankAccountsPayload(body?.accounts)
    const paymentNotice =
      typeof body?.paymentNotice === 'string' ? body.paymentNotice.trim() : null

    const admin = createSupabaseAdminClient()
    const { data, error } = await admin.rpc('save_admin_bank_accounts', {
      p_admin_user_id: adminUser.id,
      p_settings_id: settingsId,
      p_bank_accounts: normalizedAccounts,
      p_payment_notice: paymentNotice,
    })

    if (error) {
      if (error.message.includes('does not exist')) {
        return NextResponse.json(
          {
            ok: false,
            code: 'MIGRATION_REQUIRED',
            message: '복수 계좌 저장을 위해 DB 마이그레이션(20261211_016_bank_accounts_v2.sql) 적용이 필요합니다.',
          },
          { status: 503 }
        )
      }
      throw new BankAccountValidationError(400, 'BANK_ACCOUNTS_SAVE_FAILED', error.message)
    }

    if (!data || data.ok !== true) {
      throw new BankAccountValidationError(
        500,
        'BANK_ACCOUNTS_SAVE_UNCONFIRMED',
        'DB 계좌 저장 결과를 확인할 수 없습니다. 다시 시도해 주세요.'
      )
    }

    // 실제 DB에서 최신 계좌 목록을 다시 읽어 저장 완료를 검증
    const refreshed = await getBankTransferConfig()

    return NextResponse.json(
      {
        ok: true,
        result: data,
        accounts: refreshed.accounts,
        paymentNotice: refreshed.paymentNotice,
      },
      { headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    return handleError(err)
  }
}
