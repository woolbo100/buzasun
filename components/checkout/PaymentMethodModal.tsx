'use client'

import { useEffect, useRef } from 'react'
import { CreditCard, Landmark, X, ShieldCheck, ChevronRight } from 'lucide-react'

interface PaymentMethodModalProps {
  isOpen: boolean
  onClose: () => void
  onSelectMethod: (method: 'card' | 'bank_transfer_manual') => void
  amount: number
  isProcessing: boolean
}

export default function PaymentMethodModal({
  isOpen,
  onClose,
  onSelectMethod,
  amount,
  isProcessing,
}: PaymentMethodModalProps) {
  const modalRef = useRef<HTMLDivElement>(null)
  const firstButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!isOpen) return

    const previousFocused = document.activeElement as HTMLElement | null
    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    // 모달이 열리면 첫 번째 결제수단 버튼으로 키보드 포커스 이동
    const timer = window.setTimeout(() => {
      firstButtonRef.current?.focus()
    }, 30)

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isProcessing) {
        onClose()
      }
      if (e.key === 'Tab' && modalRef.current) {
        const focusable = modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
        if (focusable.length === 0) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(timer)
      document.body.style.overflow = originalOverflow
      document.removeEventListener('keydown', handleKeyDown)
      previousFocused?.focus?.()
    }
  }, [isOpen, isProcessing, onClose])

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 sm:p-6 bg-[#2B211E]/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-method-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isProcessing) {
          onClose()
        }
      }}
    >
      <div
        ref={modalRef}
        className="w-full max-w-[520px] rounded-2xl bg-[#FCFBF8] border-2 border-[#C7A97A] shadow-[0_24px_60px_rgba(43,33,30,0.28)] overflow-hidden"
      >
        {/* 모달 헤더 */}
        <div className="flex items-start justify-between gap-4 px-6 sm:px-8 pt-7 pb-5 border-b border-[#DED5C5]">
          <div>
            <p className="text-[12px] font-bold tracking-[0.2em] uppercase text-[#C7A97A] mb-1.5">
              PAYMENT METHOD
            </p>
            <h2
              id="payment-method-modal-title"
              className="text-[24px] font-bold text-[#6E2334] leading-snug"
            >
              결제수단 선택
            </h2>
            <p className="text-[15px] text-[#6F6259] mt-1 leading-relaxed">
              원하시는 결제 방법을 선택해 주세요.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            aria-label="결제수단 선택 창 닫기"
            className="w-10 h-10 rounded-xl border border-[#DED5C5] bg-[#FFFFFF] text-[#6F6259] hover:text-[#2B211E] hover:border-[#C7A97A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E2334] flex items-center justify-center transition-colors shrink-0 disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 결제 금액 요약 바 */}
        <div className="px-6 sm:px-8 py-4 bg-[#F7F3EB] border-b border-[#DED5C5] flex items-center justify-between">
          <span className="text-[15px] font-medium text-[#6F6259]">최종 결제금액</span>
          <span className="text-[22px] sm:text-[24px] font-bold text-[#6E2334]">
            {amount.toLocaleString()}원
          </span>
        </div>

        {/* 결제수단 선택 카드 2종 */}
        <div className="p-6 sm:p-8 space-y-4">
          {/* 1. 신용카드 · 간편결제 */}
          <button
            ref={firstButtonRef}
            type="button"
            disabled={isProcessing}
            onClick={() => onSelectMethod('card')}
            className="w-full text-left p-5 sm:p-6 rounded-xl bg-[#FFFFFF] border-2 border-[#DED5C5] hover:border-[#6E2334] hover:bg-[#FAF8F3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E2334] transition-all group disabled:opacity-50 disabled:cursor-not-allowed min-h-[96px]"
          >
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-[#6E2334]/10 border border-[#C7A97A]/60 text-[#6E2334] flex items-center justify-center shrink-0 group-hover:bg-[#6E2334] group-hover:text-[#FAF8F3] transition-colors">
                <CreditCard className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[18px] font-bold text-[#2B211E] group-hover:text-[#6E2334] transition-colors">
                    신용카드 · 간편결제
                  </span>
                  <ChevronRight className="w-5 h-5 text-[#C7A97A] group-hover:text-[#6E2334] group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>
                <p className="text-[14px] text-[#6F6259] mt-1.5 leading-relaxed break-keep">
                  연동된 PG 결제창에서 신용·체크카드 및 지원되는 간편결제로 바로 결제합니다.
                </p>
              </div>
            </div>
          </button>

          {/* 2. 무통장입금 */}
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onSelectMethod('bank_transfer_manual')}
            className="w-full text-left p-5 sm:p-6 rounded-xl bg-[#FFFFFF] border-2 border-[#DED5C5] hover:border-[#6E2334] hover:bg-[#FAF8F3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E2334] transition-all group disabled:opacity-50 disabled:cursor-not-allowed min-h-[96px]"
          >
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-[#F7F3EB] border border-[#C7A97A]/70 text-[#6E2334] flex items-center justify-center shrink-0 group-hover:bg-[#6E2334] group-hover:text-[#FAF8F3] transition-colors">
                <Landmark className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[18px] font-bold text-[#2B211E] group-hover:text-[#6E2334] transition-colors">
                    무통장입금
                  </span>
                  <ChevronRight className="w-5 h-5 text-[#C7A97A] group-hover:text-[#6E2334] group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>
                <p className="text-[14px] text-[#6F6259] mt-1.5 leading-relaxed break-keep">
                  주문 접수 후 안내되는 계좌로 입금해 주시면, 입금 확인 후 주문 처리가 진행됩니다.
                </p>
              </div>
            </div>
          </button>
        </div>

        {/* 모달 푸터 안내 */}
        <div className="px-6 sm:px-8 pb-6 pt-1 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-[13px] text-[#6F6259]">
            <ShieldCheck className="w-4 h-4 text-[#6E2334] shrink-0" />
            <span>창을 닫아도 입력하신 주문 정보는 그대로 유지됩니다.</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="text-[14px] font-semibold text-[#6F6259] hover:text-[#2B211E] underline underline-offset-4 shrink-0 disabled:opacity-40"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  )
}
