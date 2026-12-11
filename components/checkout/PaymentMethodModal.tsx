'use client'

import { useEffect, useRef, useState } from 'react'
import {
  CreditCard,
  Landmark,
  X,
  ShieldCheck,
  ChevronRight,
  AlertCircle,
  Copy,
  CheckCircle,
  Loader2,
} from 'lucide-react'

export interface BankAccountOption {
  id: string
  bankName: string
  bankAccount: string
  accountHolder: string
  paymentNotice?: string
  isDefault?: boolean
  sortOrder?: number
}

interface PaymentMethodModalProps {
  isOpen: boolean
  onClose: () => void
  onSelectMethod: (
    method: 'card' | 'bank_transfer_manual',
    depositorName?: string,
    selectedBankAccountId?: string
  ) => void
  amount: number
  isProcessing: boolean
  defaultDepositorName?: string
}

export default function PaymentMethodModal({
  isOpen,
  onClose,
  onSelectMethod,
  amount,
  isProcessing,
  defaultDepositorName = '',
}: PaymentMethodModalProps) {
  const modalRef = useRef<HTMLDivElement>(null)
  const firstButtonRef = useRef<HTMLButtonElement>(null)
  const depositorInputRef = useRef<HTMLInputElement>(null)

  const [selectedMethod, setSelectedMethod] = useState<'card' | 'bank_transfer_manual' | null>(null)
  const [depositorName, setDepositorName] = useState('')
  const [depositorError, setDepositorError] = useState('')

  // 복수 계좌 지원: 활성 계좌 1개면 자동 선택, 2개 이상이면 기본 계좌 최초 선택 후 변경 가능
  const [bankAccounts, setBankAccounts] = useState<BankAccountOption[]>([])
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string>('')
  const [bankLoading, setBankLoading] = useState(false)
  const [bankError, setBankError] = useState('')
  const [copiedAccount, setCopiedAccount] = useState(false)

  const activeBankAccount =
    bankAccounts.find((a) => a.id === selectedBankAccountId) ??
    bankAccounts.find((a) => a.isDefault) ??
    bankAccounts[0] ??
    null

  const fetchBankAccounts = async () => {
    try {
      setBankLoading(true)
      setBankError('')
      const res = await fetch('/api/bank-transfer/info', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '입금 계좌 정보를 불러올 수 없습니다.')
      }
      const list: BankAccountOption[] = Array.isArray(json.bankAccounts)
        ? json.bankAccounts
        : json.bankInfo
        ? [{ id: json.bankInfo.id || 'acct-primary', ...json.bankInfo }]
        : []
      if (list.length === 0) {
        throw new Error('현재 무통장 입금 계좌가 설정되지 않았습니다.')
      }
      setBankAccounts(list)
      const defaultAcc = list.find((a) => a.isDefault) || list[0]
      setSelectedBankAccountId((prev) =>
        prev && list.some((a) => a.id === prev) ? prev : defaultAcc.id
      )
    } catch (err: any) {
      setBankAccounts([])
      setSelectedBankAccountId('')
      setBankError(err?.message || '입금 계좌 정보를 불러오는 중 오류가 발생했습니다.')
    } finally {
      setBankLoading(false)
    }
  }

  useEffect(() => {
    if (!isOpen) {
      setSelectedMethod(null)
      setDepositorError('')
      setCopiedAccount(false)
      return
    }
    setSelectedMethod(null)
    setDepositorName(defaultDepositorName.trim())
    setDepositorError('')
    setCopiedAccount(false)
    fetchBankAccounts()
  }, [isOpen, defaultDepositorName])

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
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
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

  const handleChooseBankTransfer = () => {
    if (isProcessing) return
    setSelectedMethod('bank_transfer_manual')
    setDepositorError('')
    if (bankAccounts.length === 0 && !bankLoading) {
      fetchBankAccounts()
    }
    window.setTimeout(() => {
      depositorInputRef.current?.focus()
    }, 40)
  }

  const handleCopyAccount = async () => {
    if (!activeBankAccount?.bankAccount) return
    try {
      await navigator.clipboard.writeText(activeBankAccount.bankAccount)
      setCopiedAccount(true)
      window.setTimeout(() => setCopiedAccount(false), 2000)
    } catch {
      alert(`계좌번호를 직접 복사해 주세요: ${activeBankAccount.bankAccount}`)
    }
  }

  const handleConfirmBankTransfer = () => {
    if (isProcessing) return
    if (!activeBankAccount) {
      setDepositorError('입금 계좌 정보를 먼저 확인해 주세요.')
      return
    }
    const trimmed = depositorName.trim()
    if (!trimmed) {
      setDepositorError('무통장 입금자명을 입력해 주세요.')
      depositorInputRef.current?.focus()
      return
    }
    onSelectMethod('bank_transfer_manual', trimmed, activeBankAccount.id)
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-6 bg-[#2B211E]/60"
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
        className="w-full max-w-[540px] max-h-[92vh] flex flex-col rounded-2xl bg-[#FCFBF8] border-2 border-[#C7A97A] shadow-[0_24px_60px_rgba(43,33,30,0.28)] overflow-hidden"
      >
        {/* 모달 헤더 */}
        <div className="flex items-start justify-between gap-4 px-5 sm:px-8 pt-6 pb-4 border-b border-[#DED5C5] shrink-0">
          <div>
            <p className="text-[12px] font-bold tracking-[0.2em] uppercase text-[#C7A97A] mb-1">
              PAYMENT METHOD
            </p>
            <h2
              id="payment-method-modal-title"
              className="text-[22px] sm:text-[24px] font-bold text-[#6E2334] leading-snug"
            >
              결제수단 선택
            </h2>
            <p className="text-[14px] sm:text-[15px] text-[#6F6259] mt-1 leading-relaxed">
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
        <div className="px-5 sm:px-8 py-3.5 bg-[#F7F3EB] border-b border-[#DED5C5] flex items-center justify-between shrink-0">
          <span className="text-[14px] sm:text-[15px] font-medium text-[#6F6259]">최종 결제금액</span>
          <span className="text-[20px] sm:text-[24px] font-bold text-[#6E2334]">
            {amount.toLocaleString()}원
          </span>
        </div>

        {/* 결제수단 선택 카드 2종 (스크롤 가능 영역) */}
        <div className="p-5 sm:p-7 space-y-4 overflow-y-auto flex-1">
          {/* 1. 신용카드 · 간편결제 */}
          <button
            ref={firstButtonRef}
            type="button"
            disabled={isProcessing}
            onClick={() => onSelectMethod('card')}
            className="w-full text-left p-4 sm:p-5 rounded-xl bg-[#FFFFFF] border-2 border-[#DED5C5] hover:border-[#6E2334] hover:bg-[#FAF8F3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E2334] transition-all group disabled:opacity-50 disabled:cursor-not-allowed min-h-[88px]"
          >
            <div className="flex items-start gap-3.5 sm:gap-4">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-[#6E2334]/10 border border-[#C7A97A]/60 text-[#6E2334] flex items-center justify-center shrink-0 group-hover:bg-[#6E2334] group-hover:text-[#FAF8F3] transition-colors">
                <CreditCard className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[17px] sm:text-[18px] font-bold text-[#2B211E] group-hover:text-[#6E2334] transition-colors">
                    신용카드 · 간편결제
                  </span>
                  <ChevronRight className="w-5 h-5 text-[#C7A97A] group-hover:text-[#6E2334] group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>
                <p className="text-[13px] sm:text-[14px] text-[#6F6259] mt-1 leading-relaxed break-keep">
                  연동된 PG 결제창에서 신용·체크카드 및 지원되는 간편결제로 바로 결제합니다.
                </p>
              </div>
            </div>
          </button>

          {/* 2. 무통장입금 */}
          <div
            className={`rounded-xl border-2 transition-all ${
              selectedMethod === 'bank_transfer_manual'
                ? 'border-[#6E2334] bg-[#FAF8F3]'
                : 'border-[#DED5C5] bg-[#FFFFFF]'
            }`}
          >
            <button
              type="button"
              disabled={isProcessing}
              onClick={handleChooseBankTransfer}
              className="w-full text-left p-4 sm:p-5 rounded-xl hover:bg-[#FAF8F3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E2334] transition-all group disabled:opacity-50 disabled:cursor-not-allowed min-h-[88px]"
            >
              <div className="flex items-start gap-3.5 sm:gap-4">
                <div
                  className={`w-11 h-11 sm:w-12 sm:h-12 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                    selectedMethod === 'bank_transfer_manual'
                      ? 'bg-[#6E2334] border-[#6E2334] text-[#FAF8F3]'
                      : 'bg-[#F7F3EB] border-[#C7A97A]/70 text-[#6E2334] group-hover:bg-[#6E2334] group-hover:text-[#FAF8F3]'
                  }`}
                >
                  <Landmark className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[17px] sm:text-[18px] font-bold transition-colors ${
                        selectedMethod === 'bank_transfer_manual'
                          ? 'text-[#6E2334]'
                          : 'text-[#2B211E] group-hover:text-[#6E2334]'
                      }`}
                    >
                      무통장입금
                    </span>
                    <ChevronRight
                      className={`w-5 h-5 transition-all shrink-0 ${
                        selectedMethod === 'bank_transfer_manual'
                          ? 'text-[#6E2334] rotate-90'
                          : 'text-[#C7A97A] group-hover:text-[#6E2334] group-hover:translate-x-0.5'
                      }`}
                    />
                  </div>
                  <p className="text-[13px] sm:text-[14px] text-[#6F6259] mt-1 leading-relaxed break-keep">
                    안내되는 계좌로 입금해 주시면, 입금 확인 후 주문 처리가 진행됩니다.
                  </p>
                </div>
              </div>
            </button>

            {selectedMethod === 'bank_transfer_manual' && (
              <div className="px-4 sm:px-5 pb-4 sm:pb-5 pt-1 space-y-3.5">
                {/* 1) 입금 계좌 안내 상자 (입금자명 입력란 바로 위) */}
                <div className="rounded-xl bg-[#FFFFFF] border border-[#C7A97A]/70 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#DED5C5]">
                    <span className="text-[13px] font-bold text-[#6E2334] flex items-center gap-1.5">
                      <Landmark className="w-4 h-4 shrink-0" />
                      입금 계좌 안내
                    </span>
                    <span className="text-[11px] font-semibold text-[#6F6259]">
                      관리자 설정 계좌 연동
                    </span>
                  </div>

                  {bankLoading ? (
                    <div className="py-4 flex items-center justify-center gap-2 text-[13px] text-[#6F6259]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#6E2334]" />
                      <span>입금 계좌 정보를 불러오는 중...</span>
                    </div>
                  ) : bankError || !activeBankAccount ? (
                    <div className="py-2 space-y-2">
                      <p className="text-[13px] text-[#8A2432] font-semibold">
                        {bankError || '현재 입금 계좌 정보를 불러올 수 없습니다.'}
                      </p>
                      <button
                        type="button"
                        onClick={fetchBankAccounts}
                        className="text-[12px] font-bold text-[#6E2334] underline underline-offset-4"
                      >
                        계좌 정보 다시 불러오기
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2 text-[13px] sm:text-[14px]">
                      {bankAccounts.length > 1 && (
                        <div className="pb-2 mb-1 border-b border-[#DED5C5] space-y-1.5">
                          <label
                            htmlFor="modal-bank-account-select"
                            className="block text-[12px] font-bold text-[#6E2334]"
                          >
                            입금하실 계좌 선택
                          </label>
                          <select
                            id="modal-bank-account-select"
                            value={activeBankAccount.id}
                            onChange={(e) => {
                              setSelectedBankAccountId(e.target.value)
                              setCopiedAccount(false)
                            }}
                            className="w-full rounded-lg border border-[#C7A97A] bg-[#FAF8F3] px-3 py-2 text-[13px] font-semibold text-[#2B211E] focus:outline-none focus:border-[#6E2334]"
                          >
                            {bankAccounts.map((acc) => (
                              <option key={acc.id} value={acc.id}>
                                {acc.bankName} {acc.bankAccount} ({acc.accountHolder})
                                {acc.isDefault ? ' · 기본' : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#6F6259] shrink-0">은행명</span>
                        <span className="font-bold text-[#2B211E] text-right">
                          {activeBankAccount.bankName}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[#6F6259] shrink-0">계좌번호</span>
                        <div className="flex items-center gap-2 flex-wrap justify-end">
                          <span className="font-bold text-[#2B211E] tracking-tight select-all">
                            {activeBankAccount.bankAccount}
                          </span>
                          <button
                            type="button"
                            onClick={handleCopyAccount}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#6E2334] text-[#FAF8F3] text-[12px] font-bold hover:bg-[#5A1B29] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E2334] transition-colors shrink-0"
                          >
                            {copiedAccount ? (
                              <CheckCircle className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedAccount ? '복사됨' : '계좌번호 복사'}</span>
                          </button>
                        </div>
                      </div>

                      {copiedAccount && (
                        <p className="text-[12px] font-semibold text-[#6E2334] text-right">
                          계좌번호가 클립보드에 복사되었습니다.
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#6F6259] shrink-0">예금주</span>
                        <span className="font-bold text-[#2B211E] text-right">
                          {activeBankAccount.accountHolder}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#DED5C5]">
                        <span className="text-[#6F6259] font-medium shrink-0">입금 예정 금액</span>
                        <span className="text-[16px] font-bold text-[#6E2334] text-right">
                          {amount.toLocaleString()}원
                        </span>
                      </div>

                      <p className="text-[12px] text-[#6F6259] pt-1 leading-relaxed break-keep">
                        ※ 아래 <strong className="text-[#6E2334]">‘무통장입금 주문 접수하기’</strong>를 눌러
                        주문을 먼저 완료하신 후, 위 계좌로 입금해 주세요.
                      </p>
                    </div>
                  )}
                </div>

                {/* 2) 입금자명 입력 영역 */}
                <div className="rounded-xl bg-[#F7F3EB] border border-[#DED5C5] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="modal-depositor-name"
                      className="text-[14px] font-bold text-[#2B211E]"
                    >
                      입금자명 <span className="text-[#6E2334]">*</span>
                    </label>
                    <span className="text-[11px] font-bold text-[#6E2334] bg-[#6E2334]/10 px-2 py-0.5 rounded-md">
                      필수 입력
                    </span>
                  </div>

                  <input
                    ref={depositorInputRef}
                    id="modal-depositor-name"
                    type="text"
                    value={depositorName}
                    maxLength={60}
                    disabled={isProcessing}
                    onChange={(e) => {
                      setDepositorName(e.target.value)
                      if (depositorError) setDepositorError('')
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        handleConfirmBankTransfer()
                      }
                    }}
                    placeholder="실제 입금하실 분의 성함을 입력해 주세요"
                    aria-invalid={Boolean(depositorError)}
                    className={`w-full h-12 px-4 rounded-xl bg-[#FFFFFF] border-2 text-[15px] text-[#2B211E] placeholder:text-[#9A8D82] focus:outline-none transition-colors ${
                      depositorError
                        ? 'border-[#8A2432] focus:border-[#8A2432]'
                        : 'border-[#DED5C5] focus:border-[#6E2334]'
                    }`}
                  />

                  {depositorError && (
                    <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[#8A2432]">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{depositorError}</span>
                    </p>
                  )}

                  <p className="text-[13px] text-[#6F6259] leading-relaxed break-keep">
                    <strong className="text-[#6E2334]">
                      ※ 실제 입금자명과 동일하게 입력해 주세요.
                    </strong>{' '}
                    입금자명이 다를 경우 입금 확인이 지연될 수 있습니다.
                  </p>

                  <button
                    type="button"
                    disabled={isProcessing || bankLoading || !activeBankAccount}
                    onClick={handleConfirmBankTransfer}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#6E2334] text-[#FAF8F3] text-[15px] font-bold border border-[#C7A97A] hover:bg-[#5A1B29] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6E2334] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isProcessing ? '무통장입금 주문 접수 중...' : '무통장입금 주문 접수하기'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 모달 푸터 안내 */}
        <div className="px-5 sm:px-8 pb-5 pt-3 border-t border-[#DED5C5] bg-[#FCFBF8] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2 text-[12px] sm:text-[13px] text-[#6F6259]">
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
