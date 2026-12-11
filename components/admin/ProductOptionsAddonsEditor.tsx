'use client'

import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { Loader2, Plus, Save, Trash2, Layers, PackagePlus, Search } from 'lucide-react'

interface OptionDraft {
  id?: string
  group_name: string
  option_name: string
  additional_price: number
  is_required: boolean
  is_active: boolean
  sort_order: number
  stock_quantity: string
}

interface AddonDraft {
  id?: string
  addon_product_id: string
  addon_price: number
  is_active: boolean
  sort_order: number
  notice: string
  max_quantity: number
}

interface AvailableProduct {
  id: string
  name: string
  slug: string | null
  type: string
  is_active: boolean
  main_image: string | null
  base_price: number
  effective_price: number
}

const TYPE_LABELS: Record<string, string> = {
  digital_ebook: '전자책',
  digital_report: '리포트',
  digital_bundle: '번들',
  bundle: '번들',
  physical: '실물',
}

export default function ProductOptionsAddonsEditor({ productId }: { productId: string }) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [options, setOptions] = useState<OptionDraft[]>([])
  const [addons, setAddons] = useState<AddonDraft[]>([])
  const [availableProducts, setAvailableProducts] = useState<AvailableProduct[]>([])
  const [addonSearch, setAddonSearch] = useState('')
  const [groupNameCommon, setGroupNameCommon] = useState('옵션 선택')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const getAuthHeaders = async (): Promise<Record<string, string>> => {
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    return token ? { Authorization: `Bearer ${token}` } : {}
  }

  const loadConfig = useCallback(async () => {
    try {
      setLoading(true)
      setFeedback(null)
      const headers = await getAuthHeaders()
      const res = await fetch(`/api/admin/products/${encodeURIComponent(productId)}/options-addons`, {
        headers,
        cache: 'no-store',
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '옵션 및 추가 구매 설정을 불러오지 못했습니다.')
      }

      const loadedOptions = (json.options || []).map((o: any) => ({
        id: o.id,
        group_name: o.group_name || '옵션 선택',
        option_name: o.option_name || '',
        additional_price: Number(o.additional_price || 0),
        is_required: o.is_required !== false,
        is_active: o.is_active !== false,
        sort_order: Number(o.sort_order ?? 100),
        stock_quantity: o.stock_quantity === null || o.stock_quantity === undefined ? '' : String(o.stock_quantity),
      }))
      if (loadedOptions.length > 0) {
        setGroupNameCommon(loadedOptions[0].group_name)
      }
      setOptions(loadedOptions)

      setAddons(
        (json.addons || []).map((a: any) => ({
          id: a.id,
          addon_product_id: a.addon_product_id,
          addon_price: Number(a.addon_price || 0),
          is_active: a.is_active !== false,
          sort_order: Number(a.sort_order ?? 100),
          notice: a.notice || '',
          max_quantity: Number(a.max_quantity ?? 1),
        }))
      )
      setAvailableProducts(json.availableProducts || [])
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || '설정을 불러오는 중 오류가 발생했습니다.' })
    } finally {
      setLoading(false)
    }
  }, [productId])

  useEffect(() => {
    if (productId) loadConfig()
  }, [productId, loadConfig])

  const handleAddOption = () => {
    setOptions((prev) => [
      ...prev,
      {
        group_name: groupNameCommon || '옵션 선택',
        option_name: '',
        additional_price: 0,
        is_required: true,
        is_active: true,
        sort_order: (prev.length + 1) * 10,
        stock_quantity: '',
      },
    ])
  }

  const handleAddAddon = (target: AvailableProduct) => {
    if (addons.some((a) => a.addon_product_id === target.id)) {
      alert('이미 추가 구매 목록에 연결된 상품입니다.')
      return
    }
    setAddons((prev) => [
      ...prev,
      {
        addon_product_id: target.id,
        addon_price: Math.max(1000, target.effective_price),
        is_active: true,
        sort_order: (prev.length + 1) * 10,
        notice: '',
        max_quantity: 1,
      },
    ])
  }

  const handleSave = async () => {
    try {
      setSaving(true)
      setFeedback(null)
      const headers = await getAuthHeaders()
      const res = await fetch(`/api/admin/products/${encodeURIComponent(productId)}/options-addons`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          options: options.map((o) => ({
            id: o.id,
            group_name: groupNameCommon.trim() || o.group_name,
            option_name: o.option_name,
            additional_price: Number(o.additional_price),
            is_required: o.is_required,
            is_active: o.is_active,
            sort_order: Number(o.sort_order),
            stock_quantity: o.stock_quantity.trim() === '' ? null : Number(o.stock_quantity),
          })),
          addons: addons.map((a) => ({
            id: a.id,
            addon_product_id: a.addon_product_id,
            addon_price: Number(a.addon_price),
            is_active: a.is_active,
            sort_order: Number(a.sort_order),
            notice: a.notice.trim() || null,
            max_quantity: Number(a.max_quantity),
          })),
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '저장에 실패했습니다.')
      }
      setFeedback({ type: 'success', text: '상품 옵션 및 추가 구매 설정이 저장되었습니다.' })
      await loadConfig()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || '저장 중 오류가 발생했습니다.' })
    } finally {
      setSaving(false)
    }
  }

  const productById = new Map(availableProducts.map((p) => [p.id, p]))
  const filteredCandidates = availableProducts.filter((p) => {
    const q = addonSearch.trim().toLowerCase()
    if (!q) return true
    return p.name.toLowerCase().includes(q) || (p.slug || '').toLowerCase().includes(q)
  })

  if (loading) {
    return (
      <div className="p-6 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center justify-center gap-2 text-xs text-white/50">
        <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-gold)]" />
        옵션 및 추가 구매 설정을 불러오는 중...
      </div>
    )
  }

  return (
    <div className="space-y-6 p-5 rounded-2xl bg-white/[0.03] border border-[var(--accent-gold)]/25">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div>
          <h4 className="text-sm font-bold text-[var(--accent-gold)]">
            상품 옵션 및 추가 구매 상품 관리 (STEP 02)
          </h4>
          <p className="text-[11px] text-white/50 mt-0.5">
            옵션 추가 금액(0원 이상)과 기본 상품별 추가 구매 전용가를 코드 수정 없이 자유롭게 설정할 수 있습니다.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="px-4 py-2 rounded-xl bg-[var(--accent-gold)] text-[#1A0F2E] font-bold text-xs flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          옵션·추가구매 저장
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs border ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* 1. 상품 옵션 관리 */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[var(--accent-gold)]" />
            <span className="text-xs font-bold text-white">상품 옵션 관리 ({options.length}개)</span>
          </div>
          <button
            type="button"
            onClick={handleAddOption}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-semibold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> 옵션 항목 추가
          </button>
        </div>

        {options.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-white/60 shrink-0">옵션 그룹명:</span>
              <input
                type="text"
                value={groupNameCommon}
                onChange={(e) => setGroupNameCommon(e.target.value)}
                placeholder="예: 색상 / 크기 / 구성"
                className="px-3 py-1.5 rounded-lg bg-black/40 border border-white/15 text-white text-xs w-64"
              />
            </div>

            {options.map((opt, idx) => (
              <div
                key={opt.id || `new-opt-${idx}`}
                className="p-3 rounded-xl bg-black/30 border border-white/10 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center text-xs"
              >
                <input
                  type="text"
                  value={opt.option_name}
                  onChange={(e) =>
                    setOptions((prev) => prev.map((it, i) => (i === idx ? { ...it, option_name: e.target.value } : it)))
                  }
                  placeholder="옵션 항목명 (예: 골드 16cm)"
                  className="md:col-span-4 px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/15 text-white"
                />
                <label className="md:col-span-2 flex items-center gap-1 text-white/60">
                  <span>+</span>
                  <input
                    type="number"
                    min={0}
                    value={opt.additional_price}
                    onChange={(e) =>
                      setOptions((prev) =>
                        prev.map((it, i) =>
                          i === idx ? { ...it, additional_price: Math.max(0, Number(e.target.value) || 0) } : it
                        )
                      )
                    }
                    className="w-full px-2 py-1.5 rounded-lg bg-black/40 border border-white/15 text-white"
                  />
                  <span>원</span>
                </label>
                <input
                  type="number"
                  min={0}
                  value={opt.stock_quantity}
                  onChange={(e) =>
                    setOptions((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, stock_quantity: e.target.value } : it))
                    )
                  }
                  placeholder="재고(선택)"
                  className="md:col-span-2 px-2 py-1.5 rounded-lg bg-black/40 border border-white/15 text-white"
                />
                <input
                  type="number"
                  min={0}
                  value={opt.sort_order}
                  onChange={(e) =>
                    setOptions((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, sort_order: Number(e.target.value) || 0 } : it))
                    )
                  }
                  placeholder="순서"
                  className="md:col-span-1 px-2 py-1.5 rounded-lg bg-black/40 border border-white/15 text-white"
                />
                <div className="md:col-span-2 flex items-center gap-2">
                  <label className="flex items-center gap-1 text-white/70 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={opt.is_active}
                      onChange={(e) =>
                        setOptions((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, is_active: e.target.checked } : it))
                        )
                      }
                    />
                    <span>{opt.is_active ? '판매중' : '품절'}</span>
                  </label>
                  <label className="flex items-center gap-1 text-white/70 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={opt.is_required}
                      onChange={(e) =>
                        setOptions((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, is_required: e.target.checked } : it))
                        )
                      }
                    />
                    <span>필수</span>
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                  className="md:col-span-1 p-1.5 rounded-lg text-rose-300 hover:bg-rose-500/20 justify-self-end"
                  title="옵션 삭제"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. 추가 구매 상품 관리 */}
      <div className="space-y-3 pt-4 border-t border-white/10">
        <div className="flex items-center gap-2">
          <PackagePlus className="w-4 h-4 text-[var(--accent-gold)]" />
          <span className="text-xs font-bold text-white">추가 구매 상품 연결 ({addons.length}개)</span>
        </div>

        {/* 기존 등록 상품 검색 및 추가 */}
        <div className="p-3 rounded-xl bg-black/25 border border-white/10 space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={addonSearch}
              onChange={(e) => setAddonSearch(e.target.value)}
              placeholder="추가 구매로 연결할 기존 상품 검색 (전자책·리포트·번들·실물 모두 가능)"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-black/40 border border-white/15 text-xs text-white"
            />
          </div>
          <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {filteredCandidates.map((p) => {
              const alreadyLinked = addons.some((a) => a.addon_product_id === p.id)
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={alreadyLinked}
                  onClick={() => handleAddAddon(p)}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-left text-xs disabled:opacity-40"
                >
                  <span className="truncate text-white/90">
                    [{TYPE_LABELS[p.type] || p.type}] {p.name}
                    {!p.is_active && ' (비활성)'}
                  </span>
                  <span className="text-[var(--accent-gold)] shrink-0 font-semibold">
                    ₩{p.effective_price.toLocaleString()} +
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* 연결된 추가 구매 상품 목록 */}
        {addons.length > 0 && (
          <div className="space-y-2.5">
            {addons.map((addon, idx) => {
              const target = productById.get(addon.addon_product_id)
              return (
                <div
                  key={addon.id || `addon-${addon.addon_product_id}`}
                  className="p-3.5 rounded-xl bg-black/30 border border-white/10 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-white/10 text-white/70 text-[10px] font-bold">
                        {TYPE_LABELS[target?.type || ''] || target?.type || '상품'}
                      </span>
                      <strong className="text-white">{target?.name || addon.addon_product_id}</strong>
                      <span className="text-white/50">
                        (정상가 ₩{(target?.effective_price ?? 0).toLocaleString()})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddons((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-300 hover:text-rose-200 text-[11px] flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> 연결 해제
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                    <label className="md:col-span-3 flex items-center gap-1 text-white/70">
                      <span className="shrink-0">추가구매가:</span>
                      <input
                        type="number"
                        min={1}
                        value={addon.addon_price}
                        onChange={(e) =>
                          setAddons((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, addon_price: Math.max(0, Number(e.target.value) || 0) } : it
                            )
                          )
                        }
                        className="w-full px-2 py-1.5 rounded-lg bg-black/40 border border-white/15 text-[var(--accent-gold)] font-bold"
                      />
                    </label>
                    <label className="md:col-span-2 flex items-center gap-1 text-white/70">
                      <span className="shrink-0">최대수량:</span>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        value={addon.max_quantity}
                        onChange={(e) =>
                          setAddons((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, max_quantity: Math.max(1, Number(e.target.value) || 1) } : it
                            )
                          )
                        }
                        className="w-full px-2 py-1.5 rounded-lg bg-black/40 border border-white/15 text-white"
                      />
                    </label>
                    <label className="md:col-span-2 flex items-center gap-1 text-white/70">
                      <span className="shrink-0">순서:</span>
                      <input
                        type="number"
                        min={0}
                        value={addon.sort_order}
                        onChange={(e) =>
                          setAddons((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, sort_order: Number(e.target.value) || 0 } : it))
                          )
                        }
                        className="w-full px-2 py-1.5 rounded-lg bg-black/40 border border-white/15 text-white"
                      />
                    </label>
                    <input
                      type="text"
                      value={addon.notice}
                      onChange={(e) =>
                        setAddons((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, notice: e.target.value } : it))
                        )
                      }
                      placeholder="고객 안내 문구 (선택)"
                      className="md:col-span-3 px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/15 text-white"
                    />
                    <label className="md:col-span-2 flex items-center gap-1.5 text-white/80 cursor-pointer justify-end">
                      <input
                        type="checkbox"
                        checked={addon.is_active}
                        onChange={(e) =>
                          setAddons((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, is_active: e.target.checked } : it))
                          )
                        }
                      />
                      <span>{addon.is_active ? '활성' : '비활성'}</span>
                    </label>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
