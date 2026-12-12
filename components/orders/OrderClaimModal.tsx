'use client'

import { useState } from 'react'
import { AlertCircle, CheckCircle2, Clock, Loader2, X, XCircle } from 'lucide-react'
import { authFetch } from '@/lib/auth-fetch'

export interface ClientClaimSummary {
  id: string
  claim_number: string
  order_id: string
  request_type: 'cancel_unpaid' | 'cancel' | 'return_refund' | 'refund'
  status:
    | 'requested'
    | 'approved'
    | 'return_requested'
    | 'return_received'
    | 'refund_processing'
    | 'completed'
    | 'rejected'
  reason_category: string
  is_seller_fault: boolean
  reason_detail: string | null
  requested_amount: number
  deducted_shipping_fee: number
  approved_refund_amount: number | null
  actual_refunded_amount: number | null
  refund_bank_name: string | null
  refund_bank_account_masked: string | null
  refund_account_holder: string | null
  resolution_type: string | null
  reject_reason: string | null
  created_at: string
  approved_at: string | null
  return_received_at: string | null
  completed_at: string | null
  rejected_at: string | null
  due_at: string | null
}

export interface ClientClaimEligibility {
  canApply: boolean
  buttonLabel: string | null
  requestType: 'cancel_unpaid' | 'cancel' | 'return_refund' | 'refund' | null
  requiresBankAccount: boolean
  isPhysicalShippedOrDelivered: boolean
  isDigitalProvided: boolean
  blockedReason: string | null
}

const REASON_OPTIONS = [
  { value: 'change_of_mind', label: '단순 변심', sellerFault: false },
  { value: 'defect_or_damage', label: '상품 불량·파손 (판매자 귀책)', sellerFault: true },
  { value: 'wrong_item', label: '오배송 (판매자 귀책)', sellerFault: true },
  { value: 'content_mismatch', label: '상품 설명·계약 내용과 다름 (판매자 귀책)', sellerFault: true },
  { value: 'access_error', label: '파일 오류·열람/다운로드 불가 (판매자 귀책)', sellerFault: true },
  { value: 'duplicate_payment', label: '중복 결제', sellerFault: false },
  { value: 'other', label: '기타 사유 (직접 입력)', sellerFault: false },
] as const

export function getClientClaimStatusLabel(
  status: ClientClaimSummary['status'],
  requestType?: string | null
): string {
  switch (status) {
    case 'requested':
      return '신청 접수'
    case 'approved':
      return '신청 승인 · 처리 대기'
    case 'return_requested':
      return '반품 회수 대기'
    case 'return_received':
      return '반품 회수 · 검수 완료'
    case 'refund_processing':
      return '환불 처리 중'
    case 'completed':
      return requestType === 'cancel_unpaid' ? '취소 완료' : '환불 완료'
    case 'rejected':
      return '신청 거절'
  }
}

export function getClientReasonLabel(category: string): string {
  return REASON_OPTIONS.find((o) => o.value === category)?.label || category
}

export function OrderClaimStatusCard({
  claim,
  orderRefundStatus,
}: {
  claim: ClientClaimSummary
  orderRefundStatus?: string | null
}) {
  const isRejected = claim.status === 'rejected'
  const isCompleted = claim.status === 'completed'
  const isNeedsReview = orderRefundStatus === 'failed_needs_review' || orderRefundStatus === 'partial_review_required'

  const statusText = isNeedsReview
    ? '환불 확인 중 (관리자 점검)'
    : claim.resolution_type === 'free_exchange' && isCompleted
    ? '무상 교환 완료'
    : getClientClaimStatusLabel(claim.status, claim.request_type)

  return (
    <div
      className={`rounded-xl border p-3.5 text-xs space-y-2 ${
        isRejected
          ? 'bg-[#FDF4F4] border-[#D9A7A7] text-[#6E2334]'
          : isCompleted
          ? 'bg-[#F3F8F4] border-[#B6D4BE] text-[#265338]'
          : 'bg-[#FAF5EC] border-[#D8C7AE] text-[#4A2E23]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold">
          {isRejected ? (
            <XCircle className="w-4 h-4 text-[#9B2C2C]" />
          ) : isCompleted ? (
            <CheckCircle2 className="w-4 h-4 text-[#265338]" />
          ) : (
            <Clock className="w-4 h-4 text-[#6B1D2F]" />
          )}
          <span>{statusText}</span>
          <span className="font-normal text-[#7A6254]">({claim.claim_number})</span>
        </div>
        <span className="text-[11px] text-[#7A6254]">
          신청일: {new Date(claim.created_at).toLocaleString('ko-KR')}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
        <div>
          <span className="text-[#7A6254]">신청 사유: </span>
          <span className="font-semibold">{getClientReasonLabel(claim.reason_category)}</span>
          {claim.reason_detail && <span className="text-[#5C473D]"> ({claim.reason_detail})</span>}
        </div>

        {claim.request_type !== 'cancel_unpaid' && (
          <div>
            {isCompleted && typeof claim.actual_refunded_amount === 'number' ? (
              <>
                <span className="text-[#7A6254]">실제 환불 금액: </span>
                <strong className="text-[#265338]">₩{claim.actual_refunded_amount.toLocaleString()}</strong>
              </>
            ) : (
              <>
                <span className="text-[#7A6254]">예상 환불 금액: </span>
                <strong className="text-[#6B1D2F]">
                  ₩{(claim.approved_refund_amount ?? claim.requested_amount).toLocaleString()}
                </strong>
                {claim.deducted_shipping_fee > 0 && (
                  <span className="text-[#7A6254]">
                    {' '}
                    (왕복 배송비 ₩{claim.deducted_shipping_fee.toLocaleString()} 차감 기준)
                  </span>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {claim.refund_bank_name && claim.refund_bank_account_masked && (
        <div className="text-[11px] text-[#5C473D]">
          환불 계좌: {claim.refund_bank_name} {claim.refund_bank_account_masked} ({claim.refund_account_holder})
        </div>
      )}

      {isRejected && claim.reject_reason && (
        <div className="p-2.5 rounded-lg bg-white/80 border border-[#E5BABA] text-[#7A1F2B]">
          <span className="font-bold">거절 사유: </span>
          {claim.reject_reason}
        </div>
      )}
    </div>
  )
}

interface OrderClaimModalProps {
  open: boolean
  onClose: () => void
  onSubmitted: () => void
  actorType: 'member' | 'guest'
  guestAccessToken?: string | null
  order: {
    id: string
    merchantUid: string
    productName: string
    totalAmount: number
    shippingFee?: number
    paymentMethod?: string | null
    paymentStatus: string
  }
  eligibility: ClientClaimEligibility
  roundTripShippingFee?: number
}

export default function OrderClaimModal({
  open,
  onClose,
  onSubmitted,
  actorType,
  guestAccessToken,
  order,
  eligibility,
  roundTripShippingFee = 6000,
}: OrderClaimModalProps) {
  const [reasonCategory, setReasonCategory] = useState<string>('change_of_mind')
  const [reasonDetail, setReasonDetail] = useState('')
  const [refundBankName, setRefundBankName] = useState('')
  const [refundBankAccount, setRefundBankAccount] = useState('')
  const [refundAccountHolder, setRefundAccountHolder] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  if (!open || !eligibility.requestType) return null

  const selectedReason = REASON_OPTIONS.find((r) => r.value === reasonCategory)
  const isSellerFault = Boolean(selectedReason?.sellerFault)
  const isReturnRefund = eligibility.requestType === 'return_refund'
  const isUnpaidCancel = eligibility.requestType === 'cancel_unpaid'
  const expectedDeductedFee = isReturnRefund && !isSellerFault ? roundTripShippingFee : 0
  const expectedRefundAmount = isUnpaidCancel ? 0 : Math.max(0, order.totalAmount - expectedDeductedFee)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    if (reasonCategory === 'other' && !reasonDetail.trim()) {
      setErrorMsg('기타 사유 선택 시 상세 내용을 입력해 주세요.')
      return
    }
    if (eligibility.requiresBankAccount) {
      if (!refundBankName.trim() || !refundBankAccount.trim() || !refundAccountHolder.trim()) {
        setErrorMsg('무통장 환불을 위해 은행명, 계좌번호, 예금주를 모두 입력해 주세요.')
        return
      }
    }

    try {
      setSubmitting(true)
      const payload = {
        orderId: order.id,
        merchantUid: order.merchantUid,
        accessToken: actorType === 'guest' ? guestAccessToken : undefined,
        reasonCategory,
        reasonDetail: reasonDetail.trim(),
        ...(eligibility.requiresBankAccount
          ? {
              refundBankName: refundBankName.trim(),
              refundBankAccount: refundBankAccount.trim(),
              refundAccountHolder: refundAccountHolder.trim(),
            }
          : {}),
      }

      const res =
        actorType === 'member'
          ? await authFetch('/api/orders/claims', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            })
          : await fetch('/api/orders/claims', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            })

      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        setErrorMsg(json?.message || '신청 접수 중 오류가 발생했습니다.')
        return
      }

      onSubmitted()
      onClose()
    } catch {
      setErrorMsg('네트워크 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
      <div className="customer-rose-inputs w-full max-w-lg rounded-2xl bg-[#FCFBF8] border border-[#D8C7AE] shadow-2xl overflow-hidden text-[#2B211E]">
        <div className="flex items-center justify-between px-5 py-4 bg-[#F7F1E5] border-b border-[#D8C7AE]">
          <div>
            <h3 className="text-base font-bold text-[#6B1D2F]">
              {eligibility.buttonLabel || '취소·반품·환불 신청'}
            </h3>
            <p className="text-xs text-[#7A6254] mt-0.5">주문번호: {order.merchantUid}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 rounded-lg text-[#7A6254] hover:bg-black/5"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {/* 주문 요약 */}
          <div className="rounded-xl bg-[#F7F1E5]/70 border border-[#E5D8C5] p-3.5 text-xs space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-[#7A6254]">신청 상품</span>
              <span className="font-semibold text-right">{order.productName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#7A6254]">총 결제금액</span>
              <span className="font-semibold">₩{order.totalAmount.toLocaleString()}</span>
            </div>
            {!isUnpaidCancel && (
              <>
                {expectedDeductedFee > 0 && (
                  <div className="flex justify-between gap-2 text-[#8C3B2B]">
                    <span>예상 차감 왕복 배송비</span>
                    <span>-₩{expectedDeductedFee.toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between gap-2 pt-1.5 border-t border-[#E5D8C5] font-bold text-[#6B1D2F]">
                  <span>예상 환불 금액 (관리자 확인 후 확정)</span>
                  <span>₩{expectedRefundAmount.toLocaleString()}</span>
                </div>
              </>
            )}
          </div>

          {/* 사유 선택 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-[#4A2E23]">신청 사유 선택</label>
            <select
              value={reasonCategory}
              onChange={(e) => setReasonCategory(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#C7A97A]/70 bg-white text-sm text-[#2B211E] focus:outline-none focus:border-[#6B1D2F]"
            >
              {REASON_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* 상세 사유 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-[#4A2E23]">
              상세 사유 {reasonCategory === 'other' ? '(필수)' : '(선택)'}
            </label>
            <textarea
              rows={3}
              value={reasonDetail}
              onChange={(e) => setReasonDetail(e.target.value)}
              maxLength={1000}
              placeholder="구체적인 사유나 확인이 필요한 내용을 입력해 주세요."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#C7A97A]/70 bg-white text-sm text-[#2B211E] focus:outline-none focus:border-[#6B1D2F]"
            />
          </div>

          {/* 무통장 입금 완료 주문 전용 환불 계좌 */}
          {eligibility.requiresBankAccount && (
            <div className="rounded-xl bg-[#FAF5EC] border border-[#D8C7AE] p-3.5 space-y-2.5">
              <p className="text-xs font-bold text-[#6B1D2F]">무통장 환불 계좌 정보 (필수)</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={refundBankName}
                  onChange={(e) => setRefundBankName(e.target.value)}
                  placeholder="은행명 (예: 카카오뱅크)"
                  className="px-3 py-2 rounded-lg border border-[#C7A97A]/70 bg-white text-xs"
                  required
                />
                <input
                  type="text"
                  value={refundAccountHolder}
                  onChange={(e) => setRefundAccountHolder(e.target.value)}
                  placeholder="예금주명"
                  className="px-3 py-2 rounded-lg border border-[#C7A97A]/70 bg-white text-xs"
                  required
                />
              </div>
              <input
                type="text"
                value={refundBankAccount}
                onChange={(e) => setRefundBankAccount(e.target.value)}
                placeholder="계좌번호 (숫자 및 하이픈만 입력)"
                className="w-full px-3 py-2 rounded-lg border border-[#C7A97A]/70 bg-white text-xs"
                required
              />
            </div>
          )}

          {/* 상품·사유별 안내 */}
          <div className="rounded-xl bg-[#F7F1E5] border border-[#E5D8C5] p-3 text-[11px] leading-relaxed text-[#5C473D] space-y-1">
            <p className="font-bold text-[#4A2E23]">처리 절차 및 안내</p>
            {isUnpaidCancel ? (
              <p>• 미입금 주문 취소 신청이 접수되면 관리자가 실제 입금 여부를 최종 확인한 뒤 취소 완료 처리합니다.</p>
            ) : isReturnRefund ? (
              <>
                <p>• 반품 신청 접수 → 관리자 승인 → 반품 상품 회수 및 검수 → 최종 환불 실행 순으로 진행됩니다.</p>
                {isSellerFault ? (
                  <p>• 상품 불량·파손·오배송 등 판매자 귀책이 확인되면 배송비 부담 없이 전액 환불 또는 무상 교환으로 안내해 드립니다. 빠른 교환 문의는 고객센터로도 연락하실 수 있습니다.</p>
                ) : (
                  <p>• 단순 변심 반품은 무료배송 여부와 관계없이 왕복 배송비(₩{roundTripShippingFee.toLocaleString()})가 차감되며, 실제 환불 금액은 검수 후 확정됩니다.</p>
                )}
              </>
            ) : (
              <p>• 신청 접수만으로 즉시 환불되지 않으며, 관리자가 제공·이용 상태 및 법정 환불 사유를 확인한 후 승인 및 환불을 진행합니다.</p>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 rounded-xl border border-[#D8C7AE] text-xs font-semibold text-[#5C473D] hover:bg-black/5"
            >
              닫기
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-[#6B1D2F] hover:bg-[#571625] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>신청 접수하기</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
