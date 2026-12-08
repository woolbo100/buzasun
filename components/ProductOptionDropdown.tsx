'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'

export interface UnifiedProductOption {
  id: string
  slug: string
  name: string
  kind: 'digital_ebook' | 'digital_bundle' | 'physical_option'
  price: number
  basePrice?: number
  isSaleApplied?: boolean
  discountPercent?: number
  available: boolean
  reasonMessage?: string | null
  subtitle?: string | null
  savingsAmount?: number
  savingsPercent?: number
  optionValue?: string
}

export interface OptionDropdownTheme {
  triggerBg?: string
  triggerBorder?: string
  menuBg?: string
  selectedBg?: string
  selectedBorder?: string
  accentText?: string
  textPrimary?: string
  textMuted?: string
  badgeBg?: string
  badgeText?: string
  badgeBorder?: string
  radioSelectedBg?: string
  radioBorder?: string
}

interface ProductOptionDropdownProps {
  label?: string
  options: UnifiedProductOption[]
  selectedId: string
  onSelect: (option: UnifiedProductOption) => void
  loading?: boolean
  errorMessage?: string | null
  placeholder?: string
  theme?: OptionDropdownTheme
}

export default function ProductOptionDropdown({
  label = '상품 / 옵션 선택',
  options,
  selectedId,
  onSelect,
  loading = false,
  errorMessage = null,
  placeholder = '옵션을 선택해 주세요',
  theme,
}: ProductOptionDropdownProps) {
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleOutside)
    }
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [isOpen])

  if (!loading && options.length === 0) {
    return null
  }

  const selected = options.find((o) => o.id === selectedId) || null

  const t = {
    triggerBg: theme?.triggerBg || 'rgba(255, 255, 255, 0.05)',
    triggerBorder: theme?.triggerBorder || 'rgba(212, 178, 167, 0.35)',
    menuBg: theme?.menuBg || '#190B1C',
    selectedBg: theme?.selectedBg || 'rgba(181, 121, 135, 0.16)',
    selectedBorder: theme?.selectedBorder || 'rgba(229, 196, 187, 0.65)',
    accentText: theme?.accentText || '#E5C4BB',
    textPrimary: theme?.textPrimary || '#FAF7F2',
    textMuted: theme?.textMuted || 'rgba(237, 230, 218, 0.68)',
    badgeBg: theme?.badgeBg || 'rgba(135, 70, 91, 0.85)',
    badgeText: theme?.badgeText || '#FFF1E9',
    badgeBorder: theme?.badgeBorder || 'rgba(213, 175, 173, 0.5)',
    radioSelectedBg: theme?.radioSelectedBg || '#B57987',
    radioBorder: theme?.radioBorder || 'rgba(229, 196, 187, 0.55)',
  }

  return (
    <div ref={containerRef} className="relative w-full space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold tracking-wider uppercase" style={{ color: t.accentText }}>
          {label}
        </span>
        {errorMessage && (
          <span className="text-[11px] font-medium text-red-300 animate-pulse">{errorMessage}</span>
        )}
      </div>

      {loading ? (
        <div
          className="w-full rounded-xl px-4 py-3 text-sm animate-pulse border"
          style={{ background: t.triggerBg, borderColor: t.triggerBorder, color: t.textMuted }}
        >
          상품 구성 및 가격을 불러오는 중입니다...
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            aria-expanded={isOpen}
            className="w-full rounded-xl px-4 py-3 text-left transition-all duration-200 flex items-center justify-between gap-3 border cursor-pointer"
            style={{
              background: t.triggerBg,
              borderColor: errorMessage ? 'rgba(248, 113, 113, 0.7)' : isOpen ? t.selectedBorder : t.triggerBorder,
              color: t.textPrimary,
            }}
          >
            <div className="min-w-0 flex-1">
              {selected ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm sm:text-[15px] truncate">{selected.name}</span>
                  {selected.kind === 'digital_bundle' && (selected.savingsAmount ?? 0) > 0 && (
                    <span
                      className="px-2 py-0.5 rounded-md text-[11px] font-bold border whitespace-nowrap"
                      style={{ background: t.badgeBg, color: t.badgeText, borderColor: t.badgeBorder }}
                    >
                      {(selected.savingsAmount ?? 0).toLocaleString()}원 절약
                      {selected.savingsPercent ? ` (${selected.savingsPercent}%↓)` : ''}
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-sm" style={{ color: t.textMuted }}>
                  {placeholder}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {selected && (
                <span className="font-elegant font-bold text-sm sm:text-base" style={{ color: t.accentText }}>
                  {selected.price.toLocaleString()}원
                </span>
              )}
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                style={{ color: t.accentText }}
              />
            </div>
          </button>

          {isOpen && (
            <div
              className="absolute left-0 right-0 z-30 mt-1.5 rounded-2xl border p-2 shadow-2xl space-y-1.5 max-h-72 overflow-y-auto"
              style={{
                background: t.menuBg,
                borderColor: t.selectedBorder,
                boxShadow: '0 20px 40px rgba(0, 0, 0, 0.55)',
              }}
            >
              {options.map((opt) => {
                const isSelected = opt.id === selectedId
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!opt.available}
                    onClick={() => {
                      onSelect(opt)
                      setIsOpen(false)
                    }}
                    className={`w-full text-left rounded-xl p-3 transition-all border flex items-start justify-between gap-3 ${
                      !opt.available ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:brightness-110'
                    }`}
                    style={{
                      background: isSelected ? t.selectedBg : 'rgba(255, 255, 255, 0.02)',
                      borderColor: isSelected ? t.selectedBorder : 'rgba(255, 255, 255, 0.08)',
                    }}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className="w-4 h-4 rounded-full border flex items-center justify-center shrink-0 mt-0.5"
                        style={{
                          background: isSelected && opt.available ? t.radioSelectedBg : 'transparent',
                          borderColor: isSelected && opt.available ? t.selectedBorder : t.radioBorder,
                        }}
                      >
                        {isSelected && opt.available && <Check className="w-2.5 h-2.5 text-white" />}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-sm" style={{ color: t.textPrimary }}>
                            {opt.name}
                          </span>
                          {opt.kind === 'digital_bundle' && (opt.savingsAmount ?? 0) > 0 && (
                            <span
                              className="px-1.5 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap"
                              style={{ background: t.badgeBg, color: t.badgeText, borderColor: t.badgeBorder }}
                            >
                              {(opt.savingsAmount ?? 0).toLocaleString()}원 절약
                            </span>
                          )}
                          {!opt.available && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-white/10 text-white/75">
                              {opt.reasonMessage || '구매 불가'}
                            </span>
                          )}
                        </div>
                        {opt.subtitle && (
                          <p className="text-[11px] leading-snug break-keep" style={{ color: t.textMuted }}>
                            {opt.subtitle}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      {opt.isSaleApplied && opt.basePrice && opt.basePrice > opt.price && (
                        <p className="text-[11px] line-through" style={{ color: t.textMuted }}>
                          {opt.basePrice.toLocaleString()}원
                        </p>
                      )}
                      <p className="text-sm font-bold font-elegant" style={{ color: t.accentText }}>
                        {opt.price.toLocaleString()}원
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </>
      )}
    </div>
  )
}
