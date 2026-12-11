'use client'

import Image from 'next/image'
import { Check, AlertCircle, Plus, Minus, Sparkles } from 'lucide-react'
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
  const boxCls = isDark
    ? 'rounded-2xl bg-white/[0.04] border border-[#D4B2A7]/25 p-4 space-y-3 text-[#FAF6EE]'
    : 'rounded-2xl bg-[#FFFDF8] border border-[#D8C7AE] p-4 space-y-3 text-[#2B211E]'
  const labelCls = isDark ? 'text-[#E3C598]' : 'text-[#9B7847]'
  const subTextCls = isDark ? 'text-white/65' : 'text-[#6F6259]'

  const optionGroupName = config?.options?.[0]?.groupName || '옵션'

  return (
    <div className="space-y-3 text-left">
      {/* 1. 기본 상품 옵션 선택 */}
      {showOptions && config && (
        <div className={boxCls}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[12px] font-bold tracking-wider uppercase ${labelCls}`}>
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
                        ? 'bg-[#C49A58]/20 border-[#C49A58] text-[#FAF6EE] font-bold'
                        : 'bg-[#FAF5EC] border-[#6E2334] text-[#6E2334] font-bold ring-1 ring-[#6E2334]'
                      : isDark
                      ? 'bg-white/[0.02] border-white/15 text-white/85 hover:border-[#C49A58]/60'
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
          <span className={`text-[13px] font-bold ${labelCls}`}>구매 수량</span>
          <div className="inline-flex items-center gap-3">
            <button
              type="button"
              onClick={() => setQuantity(quantity - 1)}
              disabled={quantity <= 1}
              aria-label="수량 감소"
              className="w-8 h-8 rounded-lg border border-[#C7A97A]/50 flex items-center justify-center disabled:opacity-35"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="text-[15px] font-bold w-6 text-center">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity(quantity + 1)}
              aria-label="수량 증가"
              className="w-8 h-8 rounded-lg border border-[#C7A97A]/50 flex items-center justify-center"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 3. 추가 구매 상품 목록 */}
      {showAddons && (
        <div className={boxCls}>
          <div className="flex items-center justify-between gap-2">
            <span className={`text-[12px] font-bold tracking-wider uppercase flex items-center gap-1.5 ${labelCls}`}>
              <Sparkles className="w-3.5 h-3.5" />
              함께 구매하면 좋은 추가 상품
            </span>
            {selectedAddonCount > 0 && (
              <span className={`text-[11px] font-bold ${isDark ? 'text-[#E3C598]' : 'text-[#6E2334]'}`}>
                {selectedAddonCount}건 선택됨
              </span>
            )}
          </div>

          <div className="space-y-2.5">
            {visibleAddons.map((addon) => {
              const sel = selectedAddons[addon.addonId]
              const isChecked = Boolean(sel)
              return (
                <div
                  key={addon.addonId}
                  className={`rounded-xl border p-3 transition-all ${
                    isChecked
                      ? isDark
                        ? 'bg-[#C49A58]/15 border-[#C49A58]'
                        : 'bg-[#FAF5EC] border-[#6E2334] ring-1 ring-[#6E2334]/40'
                      : isDark
                      ? 'bg-white/[0.02] border-white/10 hover:border-white/25'
                      : 'bg-white border-[#DED5C5] hover:border-[#C7A97A]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleAddon(addon)}
                    className="w-full text-left flex items-center gap-3"
                  >
                    <span
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                        isChecked
                          ? isDark
                            ? 'bg-[#C49A58] border-[#C49A58] text-[#291B16]'
                            : 'bg-[#6E2334] border-[#6E2334] text-white'
                          : isDark
                          ? 'border-white/30 bg-transparent'
                          : 'border-[#C7A97A] bg-white'
                      }`}
                    >
                      {isChecked && <Check className="w-3.5 h-3.5" />}
                    </span>

                    {addon.mainImage && (
                      <div className="relative w-12 h-14 rounded-lg overflow-hidden shrink-0 border border-[#C7A97A]/30">
                        <Image src={addon.mainImage} alt={addon.name} fill className="object-cover" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-bold leading-snug truncate">{addon.name}</p>
                      {addon.notice && (
                        <p className={`text-[11px] mt-0.5 line-clamp-1 ${subTextCls}`}>{addon.notice}</p>
                      )}
                      <div className="flex items-center gap-2 flex-wrap mt-1">
                        {addon.savingsAmount > 0 && (
                          <span className={`text-[12px] line-through ${subTextCls}`}>
                            {addon.normalPrice.toLocaleString()}원
                          </span>
                        )}
                        <span className={`text-[14px] font-bold ${isDark ? 'text-[#E3C598]' : 'text-[#6E2334]'}`}>
                          +{addon.addonPrice.toLocaleString()}원
                        </span>
                        {addon.savingsPercent > 0 && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                              isDark
                                ? 'bg-[#C49A58]/25 text-[#FAF6EE]'
                                : 'bg-[#6E2334]/10 text-[#6E2334]'
                            }`}
                          >
                            추가 구매 {addon.savingsPercent}% 특가
                          </span>
                        )}
                      </div>
                    </div>
                  </button>

                  {/* 선택된 추가 구매 상품의 자체 옵션 / 수량 */}
                  {isChecked && addon.options.length > 0 && (
                    <div className="mt-2.5 pt-2.5 border-t border-[#C7A97A]/25 space-y-1.5">
                      <p className={`text-[11px] font-bold ${labelCls}`}>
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
                                    ? 'bg-[#C49A58] text-[#291B16] border-[#C49A58] font-bold'
                                    : 'bg-[#6E2334] text-white border-[#6E2334] font-bold'
                                  : isDark
                                  ? 'bg-white/5 border-white/15 text-white/80'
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

                  {isChecked && addon.maxQuantity > 1 && addon.type !== 'digital_report' && (
                    <div className="mt-2 pt-2 border-t border-[#C7A97A]/20 flex items-center justify-between text-[12px]">
                      <span className={subTextCls}>추가 수량 (최대 {addon.maxQuantity}개)</span>
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setAddonQuantity(addon.addonId, (sel?.quantity || 1) - 1, addon.maxQuantity)}
                          disabled={(sel?.quantity || 1) <= 1}
                          className="w-6 h-6 rounded border border-[#C7A97A]/50 flex items-center justify-center disabled:opacity-30"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="font-bold w-4 text-center">{sel?.quantity || 1}</span>
                        <button
                          type="button"
                          onClick={() => setAddonQuantity(addon.addonId, (sel?.quantity || 1) + 1, addon.maxQuantity)}
                          disabled={(sel?.quantity || 1) >= addon.maxQuantity}
                          className="w-6 h-6 rounded border border-[#C7A97A]/50 flex items-center justify-center disabled:opacity-30"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* 4. 동일 인물 복수 리포트 안내 (2종 이상 리포트 선택 시) */}
      {selectedReportCount > 1 && (
        <div
          className={`p-3 rounded-xl border text-[12px] leading-relaxed ${
            isDark
              ? 'bg-[#C49A58]/10 border-[#C49A58]/40 text-[#FAF6EE]'
              : 'bg-[#FAF5EC] border-[#C7A97A] text-[#5C4426]'
          }`}
        >
          한 주문에 포함된 개별 리포트는 동일한 분의 출생정보를 기준으로 제작됩니다. 다른 분의 리포트를 구매하실 경우 별도로 주문해 주세요.
        </div>
      )}

      {/* 5. 선택 합계 금액 (옵션 추가금 또는 추가 구매 선택 시 표시) */}
      {(selectedAddonCount > 0 || (purchase.selectedBaseOption?.additionalPrice || 0) > 0 || quantity > 1) && (
        <div
          className={`px-4 py-3 rounded-xl border flex items-center justify-between ${
            isDark
              ? 'bg-[#C49A58]/15 border-[#C49A58]/50 text-[#FAF6EE]'
              : 'bg-[#FAF5EC] border-[#C7A97A] text-[#2B211E]'
          }`}
        >
          <span className="text-[13px] font-bold">
            총 결제 예정 금액 {selectedAddonCount > 0 ? `(추가 ${selectedAddonCount}건 포함)` : ''}
          </span>
          <span className={`text-[18px] font-bold ${isDark ? 'text-[#E3C598]' : 'text-[#6E2334]'}`}>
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
