'use client'

import React, { useRef } from 'react'
import { Calendar } from 'lucide-react'

export interface AdminDateTimeInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  type?: 'datetime-local' | 'date'
  sizeVariant?: 'default' | 'compact'
}

/**
 * 관리자 공용 날짜 / 날짜·시간 입력 컴포넌트
 * - 어두운 관리자 배경에서 샴페인 골드·로즈 베이지 달력 아이콘을 선명하게 표시
 * - 입력 영역 전체 클릭 시 브라우저 지원 범위 내에서 달력 팝업 자동 오픈 (showPicker)
 * - 직접 숫자 입력 및 키보드 접근성 유지
 * - 향후 쿠폰·예약 발송 등 모든 관리자 날짜 필드에 그대로 재사용 가능
 */
export default function AdminDateTimeInput({
  type = 'datetime-local',
  sizeVariant = 'default',
  className = '',
  disabled,
  onClick,
  ...rest
}: AdminDateTimeInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)

  const openPicker = () => {
    const el = inputRef.current
    if (!el || el.disabled) return
    el.focus()
    try {
      const pickerEl = el as HTMLInputElement & { showPicker?: () => void }
      if (typeof pickerEl.showPicker === 'function') {
        pickerEl.showPicker()
      }
    } catch {
      // 일부 브라우저/환경에서 showPicker 미지원 시 기본 입력 포커스 유지
    }
  }

  const handleInputClick = (e: React.MouseEvent<HTMLInputElement>) => {
    onClick?.(e)
    if (!e.defaultPrevented) {
      openPicker()
    }
  }

  const sizeClasses =
    sizeVariant === 'compact'
      ? 'pl-3 pr-10 py-2 text-xs'
      : 'pl-3.5 pr-12 py-2.5 text-sm'

  const iconBoxClasses =
    sizeVariant === 'compact'
      ? 'right-1.5 w-7 h-7'
      : 'right-2 w-8 h-8'

  return (
    <div
      className={`group relative w-full ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <input
        ref={inputRef}
        type={type}
        disabled={disabled}
        onClick={handleInputClick}
        className={`admin-date-input-custom w-full rounded-xl border border-white/20 bg-[#140921]/85 text-[#FAF8F3] font-medium tracking-tight transition-all duration-150 hover:border-[#D4B2A7]/70 hover:bg-[#1D0F2F] focus:outline-none focus:border-[#D4B2A7] focus:ring-2 focus:ring-[#D4B2A7]/25 cursor-pointer disabled:cursor-not-allowed ${sizeClasses} ${className}`}
        {...rest}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          openPicker()
        }}
        aria-label={type === 'date' ? '날짜 선택 달력 열기' : '날짜 및 시간 선택 달력 열기'}
        className={`absolute top-1/2 -translate-y-1/2 ${iconBoxClasses} rounded-lg flex items-center justify-center bg-[#D4B2A7]/15 border border-[#D4B2A7]/35 text-[#E8CBB9] group-hover:bg-[#D4B2A7]/25 group-hover:border-[#E8CBB9]/70 group-hover:text-[#F8E6D8] transition-all duration-150 cursor-pointer disabled:pointer-events-none`}
      >
        <Calendar className={sizeVariant === 'compact' ? 'w-3.5 h-3.5' : 'w-[18px] h-[18px]'} />
      </button>
    </div>
  )
}
