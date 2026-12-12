'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { authFetch } from '@/lib/auth-fetch'
import {
  Sparkles,
  Search,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Save,
  Loader2,
  Check,
} from 'lucide-react'

interface AvailableProductOption {
  id: string
  slug: string
  name: string
  type: string
  typeLabel: string
  category: string | null
  is_active: boolean
  in_stock: boolean
  image: string
  base_price: number
  effective_price: number
  is_sale_applied: boolean
  discount_percent: number
}

interface SelectedRecommendationItem {
  recommended_product_id: string
  sort_order: number
}

export default function ProductRecommendationsEditor({
  productId,
}: {
  productId: string
}) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const [migrationPending, setMigrationPending] = useState(false)

  const [enabled, setEnabled] = useState(true)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [availableProducts, setAvailableProducts] = useState<AvailableProductOption[]>([])
  const [searchQuery, setSearchQuery] = useState('')

  const loadConfig = useCallback(async () => {
    if (!productId) return
    try {
      setLoading(true)
      setError(null)
      const res = await authFetch(`/api/admin/products/${productId}/recommendations`, {
        cache: 'no-store',
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '추천 상품 설정을 불러오지 못했습니다.')
      }
      setMigrationPending(Boolean(json.migrationPending))
      setEnabled(json.recommendations_enabled !== false)
      setAvailableProducts(json.availableProducts || [])
      const recs: SelectedRecommendationItem[] = json.recommendations || []
      setSelectedIds(recs.map((r) => r.recommended_product_id))
    } catch (err: any) {
      setError(err?.message || '추천 상품 조회 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [productId])

  useEffect(() => {
    loadConfig()
  }, [loadConfig])

  const productById = useMemo(() => {
    const map = new Map<string, AvailableProductOption>()
    for (const p of availableProducts) {
      map.set(p.id, p)
    }
    return map
  }, [availableProducts])

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return availableProducts
    return availableProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.typeLabel.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q)
    )
  }, [availableProducts, searchQuery])

  const handleAdd = (targetId: string) => {
    if (targetId === productId || selectedSet.has(targetId)) return
    setSelectedIds((prev) => [...prev, targetId])
    setSavedNotice(null)
  }

  const handleRemove = (targetId: string) => {
    setSelectedIds((prev) => prev.filter((id) => id !== targetId))
    setSavedNotice(null)
  }

  const handleMove = (index: number, direction: -1 | 1) => {
    const nextIdx = index + direction
    if (nextIdx < 0 || nextIdx >= selectedIds.length) return
    setSelectedIds((prev) => {
      const copy = [...prev]
      const temp = copy[index]
      copy[index] = copy[nextIdx]
      copy[nextIdx] = temp
      return copy
    })
    setSavedNotice(null)
  }

  const handleSave = async () => {
    try {
      setSaving(true)
      setError(null)
      setSavedNotice(null)

      const payload = {
        recommendations_enabled: enabled,
        items: selectedIds.map((id, idx) => ({
          recommended_product_id: id,
          sort_order: (idx + 1) * 10,
        })),
      }

      const res = await authFetch(`/api/admin/products/${productId}/recommendations`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '추천 상품 설정 저장에 실패했습니다.')
      }
      setSavedNotice('추천 상품 설정이 저장되었습니다.')
      await loadConfig()
    } catch (err: any) {
      setError(err?.message || '저장 중 오류가 발생했습니다.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6 rounded-2xl border border-accent-gold/20 bg-white/[0.025] p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-accent-gold border-l-2 border-accent-gold pl-4">
          <Sparkles className="w-5 h-5" />
          <div>
            <span className="font-bold tracking-widest text-sm block">
              추천 상품 관리 (상세페이지 하단)
            </span>
            <span className="text-[11px] text-white/50 font-normal">
              상세페이지 하단에 함께 둘러보면 좋은 관련 상품을 직접 지정합니다. (2~4개 권장 · 추가 구매와 독립 동작)
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving || loading || migrationPending}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-accent-gold text-[#1a0b2e] text-xs font-bold hover:brightness-110 transition-all disabled:opacity-45"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          추천 상품 저장
        </button>
      </div>

      {migrationPending && (
        <div className="rounded-xl border border-amber-400/35 bg-amber-950/30 px-4 py-3 text-xs text-amber-200">
          추천 상품 DB 마이그레이션(024번)이 아직 적용되지 않아 저장할 수 없습니다. DB 적용 후 즉시 이용 가능합니다.
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {savedNotice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
          {savedNotice}
        </div>
      )}

      {loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-white/50">
          <Loader2 className="w-4 h-4 animate-spin text-accent-gold" />
          추천 상품 설정을 불러오는 중입니다...
        </div>
      ) : (
        <div className="space-y-5">
          {/* 노출 사용 여부 */}
          <label className="inline-flex items-center gap-2.5 text-sm text-white/85 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => {
                setEnabled(e.target.checked)
                setSavedNotice(null)
              }}
              className="w-4 h-4 accent-[#D4B2A7]"
            />
            <span>상세페이지 하단에 추천 상품 영역 노출 사용</span>
            {!enabled && (
              <span className="text-[11px] text-amber-300/80">
                (비활성화 시 선택한 목록은 보관되며 고객 화면에는 표시되지 않습니다)
              </span>
            )}
          </label>

          {/* 현재 선택된 추천 상품 목록 (순서 변경 및 제거) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-white/75">
                선택된 추천 상품 ({selectedIds.length}개)
              </p>
              <p className="text-[11px] text-white/40">
                위/아래 버튼으로 고객 화면 노출 순서를 변경할 수 있습니다.
              </p>
            </div>

            {selectedIds.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/15 bg-black/20 px-4 py-6 text-center text-xs text-white/45">
                선택된 추천 상품이 없습니다. 아래 목록에서 관련 상품을 선택해 추가해 보세요.
              </div>
            ) : (
              <div className="space-y-2">
                {selectedIds.map((id, idx) => {
                  const prod = productById.get(id)
                  if (!prod) return null
                  return (
                    <div
                      key={id}
                      className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/30 px-3.5 py-2.5"
                    >
                      <span className="w-6 h-6 rounded-full bg-accent-gold/15 border border-accent-gold/30 text-accent-gold text-[11px] font-bold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <img
                        src={prod.image}
                        alt={prod.name}
                        className="w-10 h-12 rounded-lg object-cover border border-white/10 shrink-0 bg-black/40"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-white truncate">
                            {prod.name}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-accent-gold">
                            {prod.typeLabel}
                          </span>
                          {!prod.is_active && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">
                              비활성(고객 미노출)
                            </span>
                          )}
                          {!prod.in_stock && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200">
                              품절(고객 미노출)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-white/60 mt-0.5">
                          {prod.is_sale_applied ? (
                            <>
                              <span className="line-through text-white/35 mr-1.5">
                                ₩{prod.base_price.toLocaleString()}
                              </span>
                              <span className="text-accent-gold font-semibold">
                                ₩{prod.effective_price.toLocaleString()}
                              </span>
                              <span className="ml-1.5 text-[10px] text-rose-300">
                                ({prod.discount_percent}% OFF)
                              </span>
                            </>
                          ) : (
                            <span>₩{prod.base_price.toLocaleString()}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleMove(idx, -1)}
                          disabled={idx === 0}
                          title="위로 이동"
                          className="p-1.5 rounded-lg border border-white/10 bg-white/5 text-white/70 hover:text-white disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMove(idx, 1)}
                          disabled={idx === selectedIds.length - 1}
                          title="아래로 이동"
                          className="p-1.5 rounded-lg border border-white/10 bg-white/5 text-white/70 hover:text-white disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemove(id)}
                          title="추천 제거"
                          className="p-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* 상품 검색 및 추가 */}
          <div className="space-y-2.5 pt-2 border-t border-white/10">
            <label className="block text-xs font-semibold text-white/75">
              등록된 상품 검색 및 추가
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="상품명, 상품 유형(리포트·전자책·실물), 슬러그로 검색..."
                className="w-full rounded-xl border border-white/15 bg-black/30 pl-10 pr-4 py-2 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-accent-gold"
              />
            </div>

            <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
              {filteredCandidates.length === 0 ? (
                <p className="py-4 text-center text-xs text-white/40">
                  검색 조건에 맞는 상품이 없습니다.
                </p>
              ) : (
                filteredCandidates.map((prod) => {
                  const isAdded = selectedSet.has(prod.id)
                  return (
                    <div
                      key={prod.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] hover:bg-white/[0.05] px-3 py-2 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={prod.image}
                          alt={prod.name}
                          className="w-8 h-10 rounded-md object-cover border border-white/10 shrink-0 bg-black/40"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-semibold text-white truncate">
                              {prod.name}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-white/70">
                              {prod.typeLabel}
                            </span>
                            {!prod.is_active && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">
                                비활성
                              </span>
                            )}
                            {!prod.in_stock && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200">
                                품절
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-white/55">
                            ₩{prod.effective_price.toLocaleString()}
                            {prod.is_sale_applied && (
                              <span className="ml-1 text-accent-gold">
                                (할인 {prod.discount_percent}% OFF)
                              </span>
                            )}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isAdded}
                        onClick={() => handleAdd(prod.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold shrink-0 transition-all ${
                          isAdded
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 cursor-default'
                            : 'bg-accent-gold/15 text-accent-gold border border-accent-gold/30 hover:bg-accent-gold/25'
                        }`}
                      >
                        {isAdded ? (
                          <>
                            <Check className="w-3 h-3" />
                            선택됨
                          </>
                        ) : (
                          <>
                            <Plus className="w-3 h-3" />
                            추가
                          </>
                        )}
                      </button>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
