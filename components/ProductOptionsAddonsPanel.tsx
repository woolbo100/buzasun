'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { Check, AlertCircle, Plus, Minus, ChevronDown } from 'lucide-react'
import type { useProductPurchaseConfig } from '@/hooks/useProductPurchaseConfig'

type PurchaseConfigHookReturn = ReturnType<typeof useProductPurchaseConfig>

interface ProductOptionsAddonsPanelProps {
  purchase: PurchaseConfigHookReturn
  theme?: 'light' | 'dark'
  showQuantity?: boolean
}

export default function ProductOptionsAddonsPanel({
  purchase,
  theme = 'light',
  showQuantity = false,
}: ProductOptionsAddonsPanelProps) {
  const [isAddonsOpen, setIsAddonsOpen] = useState(false)
  const addonsContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isAddonsOpen) return
    const handleOutside = (e: MouseEvent) => {
      if (addonsContainerRef.current && !addonsContainerRef.current.contains(e.target as Node)) {
        setIsAddonsOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddonsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isAddonsOpen])

  const {
    config,
    hasConfiguredOptions,
    visibleAddons,
    selectedOptionId,
    setSelectedOptionId,
    quantity,
    setQuantity,
    isPhysical,
    selectedAddons,
    selectedAddonCount,
    selectedReportCount,
    toggleAddon,
    setAddonOption,
    setAddonQuantity,
    totalPrice,
    validationError,
  } = purchase

  const showOptions = hasConfiguredOptions && (config?.options?.length || 0) > 0
  const showAddons = visibleAddons.length > 0
  const showQtyControl = showQuantity && isPhysical

  // 옵션과 추가 구매가 모두 없으면 화면에 불필요한 영역을 표시하지 않음 (기존 디자인 100% 유지)
  if (!showOptions && !showAddons && !showQtyControl && !validationError) {
    return null
  }

  const isDark = theme === 'dark'

  // 번들 상품 드롭다운(ProductOptionDropdown)과 동일한 다크 플럼·버건디·피치 핑크 계열 토큰
  const darkTokens = {
    triggerBg: 'rgba(255, 255, 255, 0.05)',
    triggerBorder: 'rgba(212, 178, 167, 0.4)',
    menuBg: '#1B0B1E',
    selectedBg: 'rgba(135, 70, 91, 0.28)',
    selectedBorder: 'rgba(229, 196, 187, 0.65)',
    accentText: '#E5C4BB',
    textPrimary: '#FAF7F2',
    textMuted: 'rgba(237, 230, 218, 0.65)',
    badgeBg: '#87465B',
    badgeText: '#FFF1E9',
    badgeBorder: '#D5AFAD',
    checkSelectedBg: '#B57987',
    checkBorder: 'rgba(229, 196, 187, 0.55)',
  }

  const boxCls = isDark
    ? 'rounded-2xl bg-white/[0.04] border border-[#D4B2A7]/30 p-4 space-y-3 text-[#FAF7F2]'
    : 'rounded-2xl bg-[#FFFDF8] border border-[#D8C7AE] p-4 space-y-3 text-[#2B211E]'
  const labelCls = isDark ? 'text-[#E5C4BB]' : 'text-[#6E2334]'
  const subTextCls = isDark ? 'text-[#EDE6DA]/65' : 'text-[#6F6259]'

  const optionGroupName = config?.options?.[0]?.groupName || '옵션'

  // 접힌 헤더 요약용 추가 상품 합계 금액 계산 (기존 계산 로직과 동일하게 읽기만 수행)
  const selectedAddonsSubtotal = visibleAddons.reduce((sum, addon) => {
    const sel = selectedAddons[addon.addonId]
    if (!sel) return sum
    const optExtra =
      sel.optionId
        ? addon.options.find((o) => o.id === sel.optionId)?.additionalPrice || 0
        : 0
    return sum + (addon.addonPrice + optExtra) * (sel.quantity || 1)
  }, 0)

  return (
    <div className="space-y-3 text-left">
      {/* 1. 기본 상품 옵션 선택 */}
      {showOptions && config && (
        <div className={boxCls}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-xs font-semibold tracking-wider uppercase ${labelCls}`}>
              {optionGroupName} 선택 {config.hasRequiredOption ? '(필수)' : '(선택)'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {config.options.map((opt) => {
              const isSelected = selectedOptionId === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={!opt.inStock}
                  onClick={() => setSelectedOptionId(isSelected && !config.hasRequiredOption ? null : opt.id)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-[13px] transition-all flex items-center justify-between gap-2 ${
                    !opt.inStock
                      ? isDark
                        ? 'bg-white/[0.02] border-white/10 text-white/30 cursor-not-allowed line-through'
                        : 'bg-[#F5EFE6]/70 border-[#DED5C5] text-[#9A8D84] cursor-not-allowed line-through'
                      : isSelected
                      ? isDark
                        ? 'bg-[#87465B]/30 border-[#E5C4BB]/70 text-[#FAF7F2] font-bold'
                        : 'bg-[#FAF5EC] border-[#6E2334] text-[#6E2334] font-bold ring-1 ring-[#6E2334]'
                      : isDark
                      ? 'bg-white/[0.03] border-white/12 text-[#FAF7F2]/85 hover:border-[#E5C4BB]/45'
                      : 'bg-white border-[#DED5C5] text-[#2B211E] hover:border-[#C7A97A]'
                  }`}
                >
                  <span className="truncate">{opt.optionName}</span>
                  <span className="text-[12px] shrink-0">
                    {!opt.inStock
                      ? '품절'
                      : opt.additionalPrice > 0
                      ? `+${opt.additionalPrice.toLocaleString()}원`
                      : '기본'}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* 2. 실물 상품 수량 선택 (필요한 경우) */}
      {showQtyControl && (
        <div className={`${boxCls} flex items-center justify-between`}>
          <span className={`text-[13px] font-semibold ${labelCls}`}>구매 수량</span>
          <div className="inline-flex items-center gap-3">
            <button
              type="button"
              onClick={() => setQuantity(quantity - 1)}
              disabled={quantity <= 1}
              aria-label="수량 감소"
              className={`w-8 h-8 rounded-lg border flex items-center justify-center disabled:opacity-35 transition-colors ${
                isDark
                  ? 'border-[#D4B2A7]/40 text-[#E5C4BB] hover:bg-white/5'
                  : 'border-[#C7A97A]/50 text-[#2B211E]'
              }`}
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="text-[15px] font-bold w-6 text-center">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity(quantity + 1)}
              aria-label="수량 증가"
              className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${
                isDark
                  ? 'border-[#D4B2A7]/40 text-[#E5C4BB] hover:bg-white/5'
                  : 'border-[#C7A97A]/50 text-[#2B211E]'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 3. 추가 구매 상품 선택 (번들 상품 드롭다운 UI와 동일한 접힘·펼침 구조 및 색상 체계) */}
      {showAddons && (
        <div ref={addonsContainerRef} className="relative w-full space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-xs font-semibold tracking-wider uppercase"
              style={{ color: isDark ? darkTokens.accentText : '#6E2334' }}
            >
              추가 구매 상품 (선택)
            </span>
            {selectedAddonCount > 0 && (
              <span
                className="text-[11px] font-semibold"
                style={{ color: isDark ? darkTokens.accentText : '#6E2334' }}
              >
                {selectedAddonCount}건 선택됨
              </span>
            )}
          </div>

          {/* 접힘/펼침 트리거 버튼 (번들 드롭다운 헤더와 동일한 한 줄 요약 구조) */}
          <button
            type="button"
            onClick={() => setIsAddonsOpen((prev) => !prev)}
            aria-expanded={isAddonsOpen}
            className="w-full rounded-xl px-4 py-3 text-left transition-all duration-200 flex items-center justify-between gap-3 border cursor-pointer"
            style={
              isDark
                ? {
                    background:
                      selectedAddonCount > 0 ? 'rgba(135, 70, 91, 0.16)' : darkTokens.triggerBg,
                    borderColor:
                      isAddonsOpen || selectedAddonCount > 0
                        ? darkTokens.selectedBorder
                        : darkTokens.triggerBorder,
                    color: darkTokens.textPrimary,
                  }
                : {
                    background: selectedAddonCount > 0 ? '#FAF5EC' : '#FFFDF8',
                    borderColor: isAddonsOpen || selectedAddonCount > 0 ? '#6E2334' : '#D8C7AE',
                    color: '#2B211E',
                  }
            }
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-sm sm:text-[15px] truncate">
                  함께 구매하면 좋은 추가 상품
                </span>
                {selectedAddonCount > 0 ? (
                  <span
                    className="px-2 py-0.5 rounded-md text-[11px] font-bold border whitespace-nowrap"
                    style={
                      isDark
                        ? {
                            background: darkTokens.badgeBg,
                            color: darkTokens.badgeText,
                            borderColor: darkTokens.badgeBorder,
                          }
                        : {
                            background: 'rgba(110, 35, 52, 0.1)',
                            color: '#6E2334',
                            borderColor: 'rgba(110, 35, 52, 0.3)',
                          }
                    }
                  >
                    {selectedAddonCount}건 선택됨
                  </span>
                ) : (
                  <span
                    className="text-xs whitespace-nowrap"
                    style={{ color: isDark ? darkTokens.textMuted : '#6F6259' }}
                  >
                    ({visibleAddons.length}종)
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {selectedAddonCount > 0 && (
                <span
                  className="font-elegant font-bold text-sm sm:text-base whitespace-nowrap"
                  style={{ color: isDark ? darkTokens.accentText : '#6E2334' }}
                >
                  +{selectedAddonsSubtotal.toLocaleString()}원
                </span>
              )}
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ${isAddonsOpen ? 'rotate-180' : ''}`}
                style={{ color: isDark ? darkTokens.accentText : '#6E2334' }}
              />
            </div>
          </button>

          {/* 드롭다운 오버레이 목록 (바깥 카드 전체 높이가 과도하게 늘어나지 않도록 처리) */}
          {isAddonsOpen && (
            <div
              className="absolute left-0 right-0 z-30 mt-1.5 rounded-2xl border p-2 shadow-2xl space-y-1.5 max-h-80 overflow-y-auto"
              style={
                isDark
                  ? {
                      background: darkTokens.menuBg,
                      borderColor: darkTokens.selectedBorder,
                      boxShadow: '0 20px 40px rgba(0, 0, 0, 0.55)',
                    }
                  : {
                      background: '#FFFDF8',
                      borderColor: '#6E2334',
                      boxShadow: '0 16px 32px rgba(43, 33, 30, 0.16)',
                    }
              }
            >
              {visibleAddons.map((addon) => {
                const sel = selectedAddons[addon.addonId]
                const isChecked = Boolean(sel)
                return (
                  <div
                    key={addon.addonId}
                    className="rounded-xl border p-3 transition-all"
                    style={
                      isDark
                        ? {
                            background: isChecked
                              ? darkTokens.selectedBg
                              : 'rgba(255, 255, 255, 0.02)',
                            borderColor: isChecked
                              ? darkTokens.selectedBorder
                              : 'rgba(255, 255, 255, 0.08)',
                          }
                        : {
                            background: isChecked ? '#FAF5EC' : '#FFFFFF',
                            borderColor: isChecked ? '#6E2334' : '#DED5C5',
                          }
                    }
                  >
                    <button
                      type="button"
                      onClick={() => toggleAddon(addon)}
                      className="w-full text-left flex items-start justify-between gap-3 cursor-pointer"
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <span
                          className="w-4 h-4 rounded-[5px] border flex items-center justify-center shrink-0 mt-0.5 transition-colors"
                          style={
                            isDark
                              ? {
                                  background: isChecked ? darkTokens.checkSelectedBg : 'transparent',
                                  borderColor: isChecked
                                    ? darkTokens.selectedBorder
                                    : darkTokens.checkBorder,
                                }
                              : {
                                  background: isChecked ? '#6E2334' : '#FFFFFF',
                                  borderColor: isChecked ? '#6E2334' : '#C7A97A',
                                }
                          }
                        >
                          {isChecked && <Check className="w-2.5 h-2.5 text-white" />}
                        </span>

                        {addon.mainImage && (
                          <div
                            className="relative w-10 h-12 rounded-lg overflow-hidden shrink-0 border"
                            style={{
                              borderColor: isDark
                                ? 'rgba(213, 175, 173, 0.3)'
                                : 'rgba(199, 169, 122, 0.35)',
                            }}
                          >
                            <Image src={addon.mainImage} alt={addon.name} fill className="object-cover" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className="font-semibold text-sm leading-snug break-keep"
                              style={{ color: isDark ? darkTokens.textPrimary : '#2B211E' }}
                            >
                              {addon.name}
                            </span>
                            {addon.savingsPercent > 0 && (
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-bold border whitespace-nowrap"
                                style={
                                  isDark
                                    ? {
                                        background: darkTokens.badgeBg,
                                        color: darkTokens.badgeText,
                                        borderColor: darkTokens.badgeBorder,
                                      }
                                    : {
                                        background: 'rgba(110, 35, 52, 0.1)',
                                        color: '#6E2334',
                                        borderColor: 'rgba(110, 35, 52, 0.25)',
                                      }
                                }
                              >
                                추가 구매 {addon.savingsPercent}% 특가
                              </span>
                            )}
                          </div>
                          {addon.notice && (
                            <p
                              className="text-[11px] leading-snug line-clamp-1"
                              style={{ color: isDark ? darkTokens.textMuted : '#6F6259' }}
                            >
                              {addon.notice}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        {addon.savingsAmount > 0 && (
                          <p
                            className="text-[11px] line-through"
                            style={{ color: isDark ? darkTokens.textMuted : '#9A8D84' }}
                          >
                            {addon.normalPrice.toLocaleString()}원
                          </p>
                        )}
                        <p
                          className="text-sm font-bold font-elegant whitespace-nowrap"
                          style={{ color: isDark ? darkTokens.accentText : '#6E2334' }}
                        >
                          +{addon.addonPrice.toLocaleString()}원
                        </p>
                      </div>
                    </button>

                    {/* 선택된 추가 구매 상품의 자체 옵션 */}
                    {isChecked && addon.options.length > 0 && (
                      <div
                        className="mt-2.5 pt-2.5 border-t space-y-1.5"
                        style={{
                          borderColor: isDark
                            ? 'rgba(229, 196, 187, 0.2)'
                            : 'rgba(199, 169, 122, 0.25)',
                        }}
                      >
                        <p className={`text-[11px] font-semibold ${labelCls}`}>
                          {addon.options[0].groupName} 선택 {addon.hasRequiredOption ? '(필수)' : '(선택)'}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {addon.options.map((opt) => {
                            const optSelected = sel?.optionId === opt.id
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={!opt.inStock}
                                onClick={() =>
                                  setAddonOption(
                                    addon.addonId,
                                    optSelected && !addon.hasRequiredOption ? null : opt.id
                                  )
                                }
                                className={`px-2.5 py-1.5 rounded-lg border text-[12px] transition-all ${
                                  !opt.inStock
                                    ? 'opacity-40 cursor-not-allowed line-through border-white/15'
                                    : optSelected
                                    ? isDark
                                      ? 'bg-[#87465B] text-[#FFF1E9] border-[#D5AFAD] font-bold'
                                      : 'bg-[#6E2334] text-white border-[#6E2334] font-bold'
                                    : isDark
                                    ? 'bg-white/5 border-white/15 text-[#FAF7F2]/85 hover:border-[#E5C4BB]/50'
                                    : 'bg-white border-[#DED5C5] text-[#2B211E]'
                                }`}
                              >
                                {opt.optionName}
                                {opt.additionalPrice > 0 ? ` (+${opt.additionalPrice.toLocaleString()}원)` : ''}
                                {!opt.inStock ? ' (품절)' : ''}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    {/* 선택된 추가 구매 상품의 수량 조절 */}
                    {isChecked && addon.maxQuantity > 1 && addon.type !== 'digital_report' && (
                      <div
                        className="mt-2 pt-2 border-t flex items-center justify-between text-[12px]"
                        style={{
                          borderColor: isDark
                            ? 'rgba(229, 196, 187, 0.18)'
                            : 'rgba(199, 169, 122, 0.2)',
                        }}
                      >
                        <span className={subTextCls}>추가 수량 (최대 {addon.maxQuantity}개)</span>
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setAddonQuantity(addon.addonId, (sel?.quantity || 1) - 1, addon.maxQuantity)
                            }
                            disabled={(sel?.quantity || 1) <= 1}
                            className={`w-6 h-6 rounded border flex items-center justify-center disabled:opacity-30 ${
                              isDark
                                ? 'border-[#D5AFAD]/45 text-[#E5C4BB]'
                                : 'border-[#C7A97A]/50 text-[#2B211E]'
                            }`}
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-bold w-4 text-center">{sel?.quantity || 1}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setAddonQuantity(addon.addonId, (sel?.quantity || 1) + 1, addon.maxQuantity)
                            }
                            disabled={(sel?.quantity || 1) >= addon.maxQuantity}
                            className={`w-6 h-6 rounded border flex items-center justify-center disabled:opacity-30 ${
                              isDark
                                ? 'border-[#D5AFAD]/45 text-[#E5C4BB]'
                                : 'border-[#C7A97A]/50 text-[#2B211E]'
                            }`}
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setIsAddonsOpen(false)}
                  className="px-3 py-1 rounded-lg text-[11px] font-semibold transition-colors"
                  style={
                    isDark
                      ? {
                          background: 'rgba(135, 70, 91, 0.35)',
                          color: '#FFF1E9',
                          border: '1px solid rgba(213, 175, 173, 0.45)',
                        }
                      : {
                          background: '#6E2334',
                          color: '#FFFFFF',
                        }
                  }
                >
                  선택 완료
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. 동일 인물 복수 리포트 안내 (2종 이상 리포트 선택 시) */}
      {selectedReportCount > 1 && (
        <div
          className={`p-3 rounded-xl border text-[12px] leading-relaxed ${
            isDark
              ? 'bg-[#87465B]/15 border-[#D5AFAD]/35 text-[#FAF7F2]/90'
              : 'bg-[#FAF5EC] border-[#C7A97A] text-[#5C4426]'
          }`}
        >
          한 주문에 포함된 개별 리포트는 동일한 분의 출생정보를 기준으로 제작됩니다. 다른 분의 리포트를 구매하실 경우 별도로 주문해 주세요.
        </div>
      )}

      {/* 5. 선택 합계 금액 (추가 구매 상품이 등록된 상세페이지는 미선택 시에도 기본 표시하여 높이 변동 방지) */}
      {(showAddons || selectedAddonCount > 0 || (purchase.selectedBaseOption?.additionalPrice || 0) > 0 || quantity > 1) && (
        <div
          className={`px-4 py-3 rounded-xl border flex items-center justify-between gap-2 ${
            isDark
              ? 'bg-[#87465B]/22 border-[#E5C4BB]/45 text-[#FAF7F2]'
              : 'bg-[#FAF5EC] border-[#6E2334]/35 text-[#2B211E]'
          }`}
        >
          <span className="text-[13px] font-semibold truncate">
            총 결제 예정 금액{selectedAddonCount > 0 ? `(추가 ${selectedAddonCount}건 포함)` : ''}
          </span>
          <span className={`text-[18px] font-elegant font-bold whitespace-nowrap shrink-0 ${isDark ? 'text-[#E5C4BB]' : 'text-[#6E2334]'}`}>
            {totalPrice.toLocaleString()}원
          </span>
        </div>
      )}

      {/* 6. 필수 옵션 누락 등 유효성 안내 */}
      {validationError && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-400/40 text-red-600 dark:text-red-300 text-[12px] font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}
    </div>
  )
}
