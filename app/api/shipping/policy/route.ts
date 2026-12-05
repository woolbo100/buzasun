import { NextResponse } from 'next/server'
import { getShippingPolicy } from '@/lib/server/shipping-policy-repo'

export async function GET() {
  try {
    const policy = await getShippingPolicy()
    return NextResponse.json(
      { ok: true, policy },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (err) {
    console.error('[GET /api/shipping/policy] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '배송 정책을 불러오는 중 오류가 발생했습니다.' },
      { status: 500 }
    )
  }
}
