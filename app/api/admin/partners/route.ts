import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import { AdminAffiliateError, createAffiliatePartner } from '@/lib/server/admin-affiliate-service'

export const dynamic = 'force-dynamic'

const NO_CACHE = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { ok: false, code: 'INVALID_BODY', message: '요청 형식이 올바르지 않습니다.' },
        { status: 400, headers: NO_CACHE }
      )
    }

    const partner = await createAffiliatePartner({
      adminUserId: adminUser.id,
      name: String(body.name || ''),
      channelType: typeof body.channelType === 'string' ? body.channelType : 'instagram',
      channelUrl: typeof body.channelUrl === 'string' ? body.channelUrl : null,
      contactEmail: typeof body.contactEmail === 'string' ? body.contactEmail : null,
      contactPhone: typeof body.contactPhone === 'string' ? body.contactPhone : null,
      referralCode: typeof body.referralCode === 'string' ? body.referralCode : null,
      status: typeof body.status === 'string' ? body.status : 'active',
      defaultCommissionRateBps:
        body.defaultCommissionRateBps === null || body.defaultCommissionRateBps === '' || body.defaultCommissionRateBps === undefined
          ? null
          : Number(body.defaultCommissionRateBps),
      taxType: typeof body.taxType === 'string' ? body.taxType : 'pending_review',
      withholdingRateBps:
        body.withholdingRateBps === null || body.withholdingRateBps === '' || body.withholdingRateBps === undefined
          ? null
          : Number(body.withholdingRateBps),
      businessVatRateBps:
        typeof body.businessVatRateBps === 'number' ? body.businessVatRateBps : 1000,
      payoutBankName: typeof body.payoutBankName === 'string' ? body.payoutBankName : null,
      payoutAccountHolder:
        typeof body.payoutAccountHolder === 'string' ? body.payoutAccountHolder : null,
      payoutAccountNumber:
        typeof body.payoutAccountNumber === 'string' ? body.payoutAccountNumber : null,
      adminMemo: typeof body.adminMemo === 'string' ? body.adminMemo : null,
    })

    return NextResponse.json({ ok: true, partner }, { status: 201, headers: NO_CACHE })
  } catch (err) {
    if (err instanceof AdminAuthError || err instanceof AdminAffiliateError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE }
      )
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '파트너 등록 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE }
    )
  }
}
