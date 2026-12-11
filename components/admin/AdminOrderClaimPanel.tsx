'use client'

import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock, Loader2, ShieldAlert, XCircle } from 'lucide-react'

interface AdminOrderClaimPanelProps {
  order: any
  claims: any[]
  downloadLogs: any[]
  returnRoundTripShippingFee: number
  getAuthHeaders: () => Promise<Record<string, string>>
  onUpdated: () => Promise<void>
  onOpenRefundModalWithClaim: (params: {
    claimId: string
    approvedRefundAmount: number
    allowPartial: boolean
    isFullItemReturn: boolean
    defaultReason: string
  }) => void
}

const CLAIM_TYPE_LABELS: Record<string, string> = {
  cancel_unpaid: '미입금 주문 취소 신청',
  cancel: '배송 전 주문 취소 신청',
  return_refund: '실물 반품·환불 신청',
  refund: '디지털 환불 신청',
}

const CLAIM_STATUS_LABELS: Record<string, string> = {
  requested: '신청 접수 (검토 대기)',
  approved: '신청 승인 · 환불/취소 대기',
  return_requested: '승인 · 반품 회수 대기',
  return_received: '반품 회수 · 검수 완료',
  refund_processing: '실제 환불 처리 중',
  completed: '처리 완료',
  rejected: '신청 거절',
}

const REASON_LABELS: Record<string, string> = {
  change_of_mind: '단순 변심',
  defect_or_damage: '상품 불량·파손 (판매자 귀책)',
  wrong_item: '오배송 (판매자 귀책)',
  content_mismatch: '상품 설명·계약 불일치 (판매자 귀책)',
  access_error: '파일 오류·열람 불가 (판매자 귀책)',
  duplicate_payment: '중복 결제',
  other: '기타 사유',
}

export default function AdminOrderClaimPanel({
  order,
  claims,
  downloadLogs,
  returnRoundTripShippingFee,
  getAuthHeaders,
  onUpdated,
  onOpenRefundModalWithClaim,
}: AdminOrderClaimPanelProps) {
  const activeClaim =
    claims.find((c) =>
      ['requested', 'approved', 'return_requested', 'return_received', 'refund_processing'].includes(c.status)
    ) || null

  const [separatePaidInput, setSeparatePaidInput] = useState<string>(
    activeClaim ? String(activeClaim.separate_return_shipping_paid ?? 0) : '0'
  )
  const [deductedFeeInput, setDeductedFeeInput] = useState<string>(
    activeClaim ? String(activeClaim.deducted_shipping_fee ?? 0) : '0'
  )
  const [deductedFeeManuallyEdited, setDeductedFeeManuallyEdited] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const [rejectReason, setRejectReason] = useState('')
  const [adminMemo, setAdminMemo] = useState<string>(activeClaim?.admin_memo || '')
  const [submitting, setSubmitting] = useState(false)

  if (!claims || claims.length === 0) return null

  const totalAmount = Number(order.total_amount ?? order.amount ?? 0)
  const subtotalAmount = Number(order.subtotal_amount ?? totalAmount)
  const initialShippingFee = Number(order.shipping_fee ?? 0)
  const alreadyRefunded = Number(order.refund_amount ?? 0)
  const remainingRefundable = Math.max(0, totalAmount - alreadyRefunded)

  const issuedLogs = (downloadLogs || []).filter((l) => l.status === 'issued')
  const firstIssuedAt = issuedLogs.length > 0 ? issuedLogs[issuedLogs.length - 1]?.created_at : null
  const lastIssuedAt = issuedLogs.length > 0 ? issuedLogs[0]?.created_at : null

  const callClaimAction = async (action: string, extra: Record<string, unknown> = {}) => {
    if (!activeClaim) return
    try {
      setSubmitting(true)
      const headers = await getAuthHeaders()
      const res = await fetch(`/api/admin/orders/${order.id}/claims`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          claimId: activeClaim.id,
          action,
          adminMemo,
          ...extra,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        alert(json?.message || '신청 처리 중 오류가 발생했습니다.')
        return
      }
      await onUpdated()
    } catch (err: any) {
      alert(err?.message || '신청 처리 중 오류가 발생했습니다.')
    } finally {
      setSubmitting(false)
    }
  }

  const parsedSeparatePaid = Math.max(0, Math.trunc(Number(separatePaidInput) || 0))
  const defaultDeductedFromSeparate =
    activeClaim?.request_type === 'return_refund' && !activeClaim?.is_seller_fault
      ? Math.max(0, returnRoundTripShippingFee - parsedSeparatePaid)
      : 0
  const parsedDeductedFee = deductedFeeManuallyEdited
    ? Math.max(0, Math.trunc(Number(deductedFeeInput) || 0))
    : defaultDeductedFromSeparate
  const computedExpectedRefund =
    activeClaim?.request_type === 'cancel_unpaid'
      ? 0
      : Math.max(0, remainingRefundable - parsedDeductedFee)

  return (
    <div className="gungjung-glass p-6 border border-amber-400/40 bg-amber-500/[0.04] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-amber-300" />
          <h2 className="text-base font-bold text-amber-200">
            고객 취소·반품·환불 신청 검토 ({claims.length}건)
          </h2>
        </div>
        {activeClaim?.due_at && (
          <span className="text-xs px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            법정 3영업일 안내 기한: {new Date(activeClaim.due_at).toLocaleDateString('ko-KR')}
          </span>
        )}
      </div>

      {activeClaim ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-1.5">
              <p className="text-[11px] font-bold text-amber-300">신청 정보</p>
              <p>
                <span className="text-white/50">신청번호: </span>
                <strong className="font-mono text-white">{activeClaim.claim_number}</strong>
              </p>
              <p>
                <span className="text-white/50">신청 유형: </span>
                <strong className="text-white">
                  {CLAIM_TYPE_LABELS[activeClaim.request_type] || activeClaim.request_type}
                </strong>
              </p>
              <p>
                <span className="text-white/50">현재 상태: </span>
                <strong className="text-amber-300">
                  {CLAIM_STATUS_LABELS[activeClaim.status] || activeClaim.status}
                </strong>
              </p>
              <p>
                <span className="text-white/50">신청 사유: </span>
                <strong className="text-white">
                  {REASON_LABELS[activeClaim.reason_category] || activeClaim.reason_category}
                </strong>
              </p>
              {activeClaim.reason_detail && (
                <p className="text-white/80 bg-white/5 p-2 rounded-lg">
                  상세: {activeClaim.reason_detail}
                </p>
              )}
              <p className="text-white/40">
                접수 일시: {new Date(activeClaim.created_at).toLocaleString('ko-KR')}
              </p>
              {activeClaim.refund_bank_name && (
                <div className="mt-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/30 text-amber-100">
                  <p className="font-bold text-[11px] mb-0.5">고객 무통장 환불 계좌 (관리자 전용)</p>
                  <p>
                    {activeClaim.refund_bank_name} / {activeClaim.refund_bank_account} / 예금주:{' '}
                    {activeClaim.refund_account_holder}
                  </p>
                </div>
              )}
            </div>

            {/* 금액 내역 9항목 */}
            <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-1.5">
              <p className="text-[11px] font-bold text-amber-300">환불 금액 상세 계산 (서버 검증 기준)</p>
              <div className="flex justify-between">
                <span className="text-white/50">최초 상품 결제금액</span>
                <span>₩{subtotalAmount.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/50">최초 결제 배송비</span>
                <span>₩{initialShippingFee.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/50">총 결제금액</span>
                <strong className="text-white">₩{totalAmount.toLocaleString()}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-white/50">기존 누적 환불액</span>
                <span>₩{alreadyRefunded.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/50">잔여 환불 가능 금액</span>
                <strong className="text-emerald-300">₩{remainingRefundable.toLocaleString()}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-white/50">배송비 차감액 (기본 왕복 ₩{returnRoundTripShippingFee.toLocaleString()})</span>
                <span className="text-rose-300">-₩{parsedDeductedFee.toLocaleString()}</span>
              </div>
              <div className="flex justify-between border-t border-white/10 pt-1.5 font-bold text-amber-200">
                <span>최종 승인 환불 예정액</span>
                <span>₩{(activeClaim.approved_refund_amount ?? computedExpectedRefund).toLocaleString()}</span>
              </div>
              <div className="flex justify-between text-emerald-300">
                <span>실제 환불 완료 금액</span>
                <strong>
                  {typeof activeClaim.actual_refunded_amount === 'number'
                    ? `₩${activeClaim.actual_refunded_amount.toLocaleString()}`
                    : '미완료'}
                </strong>
              </div>
            </div>
          </div>

          {/* 디지털 링크 발급 기록(링크 발급 기록임을 명시) & 리포트/배송 상태 요약 */}
          <div className="p-3.5 rounded-xl bg-black/25 border border-white/10 text-xs grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <p className="text-white/50 mb-0.5">전자책/리포트 다운로드 링크 발급 기록</p>
              <p className="text-white font-semibold">
                발급 {issuedLogs.length}회{' '}
                <span className="text-[11px] font-normal text-white/50">(실제 열람 완료 증명이 아님)</span>
              </p>
              {firstIssuedAt && (
                <p className="text-[11px] text-white/40">
                  최초: {new Date(firstIssuedAt).toLocaleString('ko-KR')} / 최근:{' '}
                  {new Date(lastIssuedAt).toLocaleString('ko-KR')}
                </p>
              )}
            </div>
            <div>
              <p className="text-white/50 mb-0.5">리포트 제작·전달 상태</p>
              <p className="text-white font-semibold">
                {order.report_status || '-'} / 검수: {order.report_review_status || '-'}
              </p>
            </div>
            <div>
              <p className="text-white/50 mb-0.5">실물 배송 상태</p>
              <p className="text-white font-semibold">
                {order.shipping_status || '해당 없음'}
                {order.courier ? ` (${order.courier} ${order.tracking_number || ''})` : ''}
              </p>
            </div>
          </div>

          {/* 배송비 조정 및 관리자 메모 */}
          {activeClaim.request_type === 'return_refund' &&
            ['requested', 'return_requested'].includes(activeClaim.status) && (
              <div className="p-4 rounded-xl bg-black/25 border border-white/10 space-y-2.5 text-xs">
                <p className="font-bold text-white/80">반품 배송비 차감 설정</p>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 text-white/70">
                    <span>고객 별도 납부 반품비(원):</span>
                    <input
                      type="number"
                      min={0}
                      max={returnRoundTripShippingFee}
                      value={separatePaidInput}
                      onChange={(e) => {
                        setSeparatePaidInput(e.target.value)
                        setDeductedFeeManuallyEdited(false)
                      }}
                      className="w-28 px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/15 text-white"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-white/70">
                    <span>추가 차감 배송비(원):</span>
                    <input
                      type="number"
                      min={0}
                      max={remainingRefundable}
                      value={deductedFeeManuallyEdited ? deductedFeeInput : String(defaultDeductedFromSeparate)}
                      onChange={(e) => {
                        setDeductedFeeInput(e.target.value)
                        setDeductedFeeManuallyEdited(true)
                      }}
                      className="w-28 px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/15 text-white"
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="기본 배송비 차감 금액을 변경하는 경우 변경 사유 필수 입력"
                  className="w-full px-3 py-2 rounded-lg bg-black/40 border border-white/15 text-white text-xs"
                />
              </div>
            )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <input
              type="text"
              value={adminMemo}
              onChange={(e) => setAdminMemo(e.target.value)}
              placeholder="신청 검토 관리자 메모"
              className="px-3 py-2 rounded-lg bg-black/40 border border-white/15 text-white"
            />
            <input
              type="text"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="거절 시 거절 사유 입력 (거절 버튼 클릭 시 필수)"
              className="px-3 py-2 rounded-lg bg-black/40 border border-white/15 text-white"
            />
          </div>

          {/* 관리자 단계별 액션 버튼 (승인과 실제 환불 실행 명확 분리) */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {activeClaim.status === 'requested' && (
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  callClaimAction('approve', {
                    separateReturnShippingPaidAmount: parsedSeparatePaid,
                    deductedShippingFee: parsedDeductedFee,
                    shippingFeeOverrideReason: overrideReason,
                  })
                }
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>
                  {activeClaim.request_type === 'return_refund'
                    ? '신청 승인 (반품 회수 대기로 전환)'
                    : '신청 승인 (처리 대기로 전환)'}
                </span>
              </button>
            )}

            {activeClaim.status === 'return_requested' && (
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  callClaimAction('mark_return_received', {
                    separateReturnShippingPaidAmount: parsedSeparatePaid,
                    deductedShippingFee: parsedDeductedFee,
                    shippingFeeOverrideReason: overrideReason,
                  })
                }
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>반품 회수 및 검수 완료 확인</span>
              </button>
            )}

            {['approved', 'return_received'].includes(activeClaim.status) && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  const targetAmt = Number(activeClaim.approved_refund_amount ?? computedExpectedRefund)
                  onOpenRefundModalWithClaim({
                    claimId: activeClaim.id,
                    approvedRefundAmount: targetAmt,
                    allowPartial: targetAmt > 0 && targetAmt < remainingRefundable,
                    isFullItemReturn: true,
                    defaultReason: `[${activeClaim.claim_number}] ${REASON_LABELS[activeClaim.reason_category] || activeClaim.reason_category}`,
                  })
                }}
                className="px-4 py-2 rounded-xl bg-[var(--accent-gold)] text-[#1A0F2E] hover:opacity-90 text-xs font-bold flex items-center gap-1.5"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>
                  {activeClaim.request_type === 'cancel_unpaid'
                    ? '실제 주문 취소 실행 (기존 취소 모달)'
                    : `실제 환불 실행 (₩${Number(activeClaim.approved_refund_amount ?? computedExpectedRefund).toLocaleString()})`}
                </span>
              </button>
            )}

            {activeClaim.is_seller_fault &&
              ['approved', 'return_requested', 'return_received'].includes(activeClaim.status) && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    if (window.confirm('판매자 귀책 무상 교환 처리 완료로 기록하시겠습니까?')) {
                      callClaimAction('complete_free_exchange')
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600/80 hover:bg-indigo-500 text-white text-xs font-bold"
                >
                  무상 교환 완료 기록
                </button>
              )}

            {['requested', 'return_requested', 'approved'].includes(activeClaim.status) && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  if (!rejectReason.trim()) {
                    alert('거절 사유를 입력해 주세요.')
                    return
                  }
                  callClaimAction('reject', { rejectReason: rejectReason.trim() })
                }}
                className="px-3.5 py-2 rounded-xl bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>신청 거절</span>
              </button>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={() => callClaimAction('save_memo')}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white/80 text-xs font-semibold"
            >
              메모 저장
            </button>
          </div>
        </div>
      ) : (
        <p className="text-xs text-white/60">현재 진행 중인 신청이 없습니다. 아래 이전 신청 이력을 확인하세요.</p>
      )}

      {/* 이전 신청 이력 보존 표시 */}
      {claims.length > (activeClaim ? 1 : 0) && (
        <div className="pt-3 border-t border-white/10 space-y-2">
          <p className="text-xs font-bold text-white/60">이전 신청 처리 이력</p>
          {claims
            .filter((c) => !activeClaim || c.id !== activeClaim.id)
            .map((c) => (
              <div
                key={c.id}
                className="p-3 rounded-lg bg-black/25 border border-white/10 text-xs flex flex-wrap justify-between gap-2 text-white/70"
              >
                <span>
                  <strong className="font-mono text-white/90">{c.claim_number}</strong> ·{' '}
                  {CLAIM_TYPE_LABELS[c.request_type] || c.request_type} ·{' '}
                  <strong className={c.status === 'rejected' ? 'text-rose-300' : 'text-emerald-300'}>
                    {CLAIM_STATUS_LABELS[c.status] || c.status}
                  </strong>
                  {c.reject_reason ? ` (거절 사유: ${c.reject_reason})` : ''}
                </span>
                <span className="text-white/40">{new Date(c.created_at).toLocaleString('ko-KR')}</span>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
