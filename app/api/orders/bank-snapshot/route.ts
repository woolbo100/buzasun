import { NextResponse } from 'next/server'
import { createSupabaseAdminClient, getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import {
  getOrderBankSnapshot,
  BankSnapshotError,
  type BankSnapshotRepo,
  type OrderBankSnapshotRecord,
} from '@/lib/server/bank-snapshot-service'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const merchantUid = searchParams.get('merchant_uid') || ''
    const guestToken = request.headers.get('x-guest-access-token')
    const authenticatedUser = await getAuthenticatedServerUser(request)

    const admin = createSupabaseAdminClient()
    const repo: BankSnapshotRepo = {
      async findOrderByMerchantUid(muid): Promise<OrderBankSnapshotRecord | null> {
        const { data, error } = await admin
          .from('orders')
          .select('id, merchant_uid, user_id, buyer_type, payment_method, total_amount, depositor_name, bank_name, bank_account, account_holder, bank_payment_notice, is_legacy')
          .eq('merchant_uid', muid)
          .maybeSingle()
        if (error) throw new Error(error.message)
        return (data as OrderBankSnapshotRecord | null) ?? null
      },
      async findGuestAccessTokenHash(orderId): Promise<string | null> {
        const { data, error } = await admin
          .from('order_security_meta')
          .select('guest_access_token_hash')
          .eq('order_id', orderId)
          .maybeSingle()
        if (error) throw new Error(error.message)
        return (data as { guest_access_token_hash: string | null } | null)?.guest_access_token_hash ?? null
      },
    }

    const result = await getOrderBankSnapshot(merchantUid, authenticatedUser, guestToken, repo)
    return NextResponse.json(result, { status: 200 })
  } catch (err) {
    if (err instanceof BankSnapshotError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    console.error('[GET /api/orders/bank-snapshot] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: '주문 계좌 스냅샷 조회 중 오류가 발생했습니다.' }, { status: 500 })
  }
}
