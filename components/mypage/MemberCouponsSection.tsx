'use client'

import { useState, useEffect, useCallback } from 'react'
import { authFetch } from '@/lib/auth-fetch'
import {
  COUPON_ISSUE_TYPE_LABELS,
  COUPON_PRODUCT_TYPE_OPTIONS,
  USER_COUPON_STATUS_LABELS,
  formatCouponBenefit,
  formatKstDateShort,
  type MyCouponViewItem,
} from '@/lib/coupon'
import { Ticket, Loader2, RefreshCw, AlertCircle, CheckCircle2, Clock } from 'lucide-react'

const PRODUCT_TYPE_MAP = new Map<string, string>(
  COUPON_PRODUCT_TYPE_OPTIONS.map((o) => [o.value, o.label])
)

const STATUS_STYLE: Record<MyCouponViewItem['status'], string> = {
  available: 'bg-[#E9F5EE] text-[#1F6A43] border-[#B8DEC8]',
  reserved: 'bg-[#FEF4E4] text-[#9A5B13] border-[#EED3A8]',
  used: 'bg-[#F1ECE4] text-[#6F6259] border-[#D8C7AE]',
  expired: 'bg-[#F5F2EC] text-[#9A8D84] border-[#E4DACB]',
  revoked: 'bg-[#FCEAEA] text-[#9E2A3B] border-[#E7B7BE]',
}

export default function MemberCouponsSection() {
  const [coupons, setCoupons] = useState<MyCouponViewItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadCoupons = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const res = await authFetch('/api/mypage/coupons', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '쿠폰 목록을 불러오지 못했습니다.')
      }
      setCoupons(json.coupons || [])
    } catch (err: any) {
      setError(err?.message || '쿠폰 목록을 불러오는 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadCoupons()
  }, [loadCoupons])

  const availableCount = coupons.filter((c) => c.status === 'available').length

  return (
    <section className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-6 sm:p-8 shadow-sm space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7DAC6] pb-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-serif font-bold text-[#3B151E] flex items-center gap-2">
            <Ticket className="w-5 h-5 text-[#6B1D2F]" />
            나의 쿠폰
          </h2>
          <p className="text-xs sm:text-sm text-[#6B584E] mt-1">
            사용 가능한 쿠폰 <strong className="text-[#6B1D2F]">{availableCount}장</strong> · 결제 페이지에서 바로 선택해 적용하실 수 있습니다.
          </p>
        </div>
        <button
          type="button"
          onClick={loadCoupons}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F3EAD9] hover:bg-[#EADBC2] border border-[#D8C7AE] text-xs font-semibold text-[#4A2E23] transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          새로고침
        </button>
      </div>

      {loading ? (
        <div className="py-14 flex flex-col items-center justify-center gap-3 text-[#6B584E]">
          <Loader2 className="w-7 h-7 animate-spin text-[#6B1D2F]" />
          <p className="text-sm">보유 쿠폰을 불러오는 중입니다...</p>
        </div>
      ) : error ? (
        <div className="p-6 rounded-2xl border border-[#E5B4B4] bg-[#FFF5F5] text-center space-y-3">
          <AlertCircle className="w-7 h-7 text-[#8A2432] mx-auto" />
          <p className="text-sm text-[#8A2432]">{error}</p>
          <button
            type="button"
            onClick={loadCoupons}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#6B1D2F] text-[#FAF5EC]"
          >
            다시 시도
          </button>
        </div>
      ) : coupons.length === 0 ? (
        <div className="py-14 px-6 rounded-2xl border border-dashed border-[#D8C7AE] bg-[#FAF6EE] text-center space-y-2">
          <Ticket className="w-9 h-9 text-[#9B7847]/70 mx-auto" />
          <p className="text-base font-semibold text-[#3B151E]">보유 중인 쿠폰이 없습니다.</p>
          <p className="text-xs sm:text-sm text-[#6B584E]">
            이벤트 쿠폰 코드가 있으시다면 결제 페이지에서 직접 입력해 사용하실 수 있습니다.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {coupons.map((c) => {
            const isUsable = c.status === 'available'
            const scopeText =
              c.applyScope === 'all'
                ? '전체 상품 적용'
                : c.applyScope === 'products'
                ? c.applicableProductNames.length > 0
                  ? `적용 상품: ${c.applicableProductNames.join(', ')}`
                  : '특정 상품 전용'
                : `적용 유형: ${c.applicableProductTypes
                    .map((t) => PRODUCT_TYPE_MAP.get(t) || t)
                    .join(', ')}`

            const conditions: string[] = []
            if (c.minOrderAmount > 0) {
              conditions.push(`${c.minOrderAmount.toLocaleString()}원 이상 구매 시`)
            }
            if (!c.allowSaleOverlap) conditions.push('할인 상품 중복 불가')
            if (!c.allowBundle) conditions.push('묶음 상품 제외')
            if (!c.allowAddon) conditions.push('추가 구매 상품 제외')

            return (
              <div
                key={c.userCouponId}
                className={`rounded-2xl border p-5 sm:p-6 flex flex-col justify-between gap-4 transition-all ${
                  isUsable
                    ? 'border-[#C7A97A] bg-[#FAF6EE] shadow-sm'
                    : 'border-[#E4DACB] bg-[#F7F3EB]/60 opacity-70'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${STATUS_STYLE[c.status]}`}
                    >
                      {isUsable ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                      {USER_COUPON_STATUS_LABELS[c.status]}
                    </span>
                    <span className="text-[11px] text-[#8B7665]">
                      {COUPON_ISSUE_TYPE_LABELS[c.issueType]}
                    </span>
                  </div>

                  <div>
                    <p className="text-xl sm:text-2xl font-bold text-[#6B1D2F] tracking-tight">
                      {formatCouponBenefit(c.discountType, c.discountValue, c.maxDiscountAmount)}
                    </p>
                    <h3 className="text-base sm:text-lg font-bold text-[#2B1D1A] mt-0.5 break-keep">
                      {c.name}
                    </h3>
                    {c.description && (
                      <p className="text-xs text-[#6B584E] mt-1 break-keep">{c.description}</p>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E4DACB] space-y-1 text-xs text-[#5C473D]">
                  <p className="break-keep">• {scopeText}</p>
                  {conditions.length > 0 && (
                    <p className="break-keep">• {conditions.join(' · ')}</p>
                  )}
                  <p className="text-[#8B7665]">
                    • 사용 기간:{' '}
                    {c.expiresAt
                      ? `${c.startsAt ? `${formatKstDateShort(c.startsAt)} ~ ` : ''}${formatKstDateShort(c.expiresAt)} 까지`
                      : '기한 제한 없음'}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
