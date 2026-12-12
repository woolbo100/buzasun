'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { authFetch } from '@/lib/auth-fetch'
import {
  maskReviewerName,
  translateReviewTypeLabel,
  type ReviewType,
} from '@/lib/review-privacy'
import {
  Pencil,
  Trash2,
  Plus,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  X,
  Loader2,
} from 'lucide-react'

interface AdminReviewItem {
  id: string
  customer_name: string
  masked_name: string
  product_id: string | null
  product_name: string | null
  rating: number
  content: string
  is_public: boolean
  show_on_main: boolean
  is_anonymous: boolean
  consent_confirmed: boolean
  review_type: ReviewType
  sort_order: number
  created_at: string
  updated_at?: string | null
}

interface ProductOption {
  id: string
  name: string
  slug: string
}

interface ReviewFormState {
  customer_name: string
  is_anonymous: boolean
  product_id: string
  product_name: string
  rating: number
  content: string
  consent_confirmed: boolean
  is_public: boolean
  show_on_main: boolean
  review_type: ReviewType
  sort_order: number
}

const EMPTY_FORM: ReviewFormState = {
  customer_name: '',
  is_anonymous: false,
  product_id: '',
  product_name: '',
  rating: 5,
  content: '',
  consent_confirmed: false,
  is_public: false,
  show_on_main: false,
  review_type: 'verified_purchase',
  sort_order: 100,
}

export default function AdminReviewsPage() {
  const [reviews, setReviews] = useState<AdminReviewItem[]>([])
  const [products, setProducts] = useState<ProductOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [migrationPending, setMigrationPending] = useState(false)

  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [formData, setFormData] = useState<ReviewFormState>(EMPTY_FORM)

  const fetchReviews = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const res = await authFetch('/api/admin/reviews', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '후기 목록을 불러오지 못했습니다.')
      }
      setMigrationPending(Boolean(json.migrationPending))
      setReviews(json.reviews || [])
      setProducts(json.products || [])
    } catch (err: any) {
      setError(err?.message || '후기 조회 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchReviews()
  }, [fetchReviews])

  const openCreateModal = () => {
    setEditingId(null)
    setFormData(EMPTY_FORM)
    setIsFormOpen(true)
  }

  const openEditModal = (review: AdminReviewItem) => {
    setEditingId(review.id)
    setFormData({
      customer_name: review.customer_name || '',
      is_anonymous: Boolean(review.is_anonymous),
      product_id: review.product_id || '',
      product_name: review.product_name || '',
      rating: review.rating || 5,
      content: review.content || '',
      consent_confirmed: Boolean(review.consent_confirmed),
      is_public: Boolean(review.is_public),
      show_on_main: Boolean(review.show_on_main),
      review_type:
        review.review_type === 'experience_group' ? 'experience_group' : 'verified_purchase',
      sort_order: typeof review.sort_order === 'number' ? review.sort_order : 100,
    })
    setIsFormOpen(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.is_anonymous && !formData.customer_name.trim()) {
      alert('고객명을 입력해 주세요. (또는 완전 익명 표시를 선택해 주세요.)')
      return
    }
    if (!formData.content.trim()) {
      alert('후기 내용을 입력해 주세요.')
      return
    }
    if (formData.is_public && !formData.consent_confirmed) {
      alert('고객 공개 동의 확인에 체크한 후에만 후기를 공개할 수 있습니다.')
      return
    }

    const payload = {
      customer_name: formData.customer_name.trim() || (formData.is_anonymous ? '익명' : ''),
      is_anonymous: formData.is_anonymous,
      product_id: formData.product_id || null,
      product_name: formData.product_name.trim() || null,
      rating: formData.rating,
      content: formData.content.trim(),
      consent_confirmed: formData.consent_confirmed,
      is_public: formData.is_public,
      show_on_main: formData.is_public ? formData.show_on_main : false,
      review_type: formData.review_type,
      sort_order: Number(formData.sort_order) || 100,
    }

    try {
      setIsSubmitting(true)
      const url = editingId ? `/api/admin/reviews/${editingId}` : '/api/admin/reviews'
      const method = editingId ? 'PATCH' : 'POST'
      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '저장에 실패했습니다.')
      }

      setIsFormOpen(false)
      setEditingId(null)
      setFormData(EMPTY_FORM)
      await fetchReviews()
    } catch (err: any) {
      alert(err?.message || '후기 저장 중 오류가 발생했습니다.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDelete = async (review: AdminReviewItem) => {
    if (!window.confirm(`"${review.masked_name}" 고객님의 후기를 삭제하시겠습니까?`)) return
    try {
      setBusyId(review.id)
      const res = await authFetch(`/api/admin/reviews/${review.id}`, { method: 'DELETE' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '삭제에 실패했습니다.')
      }
      await fetchReviews()
    } catch (err: any) {
      alert(err?.message || '후기 삭제 중 오류가 발생했습니다.')
    } finally {
      setBusyId(null)
    }
  }

  const getToggleBadge = (active: boolean) => {
    return active
      ? 'bg-accent-gold/20 text-accent-gold border border-accent-gold/30'
      : 'bg-white/5 text-white/40 border border-white/10'
  }

  const renderStars = (rating: number) => {
    const safe = Math.min(5, Math.max(1, Number(rating) || 5))
    return '★'.repeat(safe) + '☆'.repeat(5 - safe)
  }

  const unconfirmedPublicCount = reviews.filter(
    (r) => r.is_public && !r.consent_confirmed
  ).length

  const previewMaskedName = maskReviewerName(formData.customer_name, formData.is_anonymous)

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_#2A103D,_#160B24,_#0B0612)] text-white p-6 md:p-10 relative">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <section className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <Link
              href="/admin"
              className="text-sm text-accent-gold/60 hover:text-accent-gold transition-colors flex items-center gap-2 mb-2"
            >
              ← 대시보드로 돌아가기
            </Link>
            <h1 className="text-3xl md:text-4xl font-semibold">후기 관리</h1>
            <p className="text-white/70 mt-2 text-sm">
              고객명 자동 마스킹(김**, 이**, 박**)과 공개 동의 확인 후 메인페이지에 선택적으로 후기를 노출합니다.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={fetchReviews}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              새로고침
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 rounded-2xl border border-accent-gold/30 bg-accent-gold/10 px-6 py-3 text-accent-gold hover:bg-accent-gold/20 transition-all shadow-lg font-medium"
            >
              <Plus className="w-4 h-4" />
              후기 직접 등록
            </button>
          </div>
        </section>

        {migrationPending && (
          <div className="rounded-2xl border border-amber-400/35 bg-amber-950/30 p-4 text-xs text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              후기 개인정보 보호 DB 마이그레이션(025번)이 아직 적용되지 않았습니다. 적용 완료 전까지 신규 등록·수정은 제한되며 고객 화면에는 안전하게 미노출됩니다.
            </span>
          </div>
        )}

        {unconfirmedPublicCount > 0 && (
          <div className="rounded-2xl border border-amber-400/35 bg-amber-950/25 p-4 text-xs text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              기존 후기 중 <strong>공개 동의가 아직 확인되지 않은 항목 {unconfirmedPublicCount}건</strong>이 있습니다.
              개인정보 보호를 위해 동의 확인 전에는 고객 메인페이지에 노출되지 않으며, 각 항목의 수정 버튼에서 본문 개인정보 및 공개 동의를 확인한 뒤 저장해 주세요.
            </span>
          </div>
        )}

        {/* Status Handling */}
        {loading ? (
          <div className="text-center py-20 bg-white/5 rounded-3xl border border-white/10">
            <p className="text-accent-gold animate-pulse">데이터를 불러오는 중...</p>
          </div>
        ) : error ? (
          <div className="text-center py-20 bg-red-500/10 rounded-3xl border border-red-500/20">
            <p className="text-red-400">오류가 발생했습니다: {error}</p>
          </div>
        ) : reviews.length === 0 ? (
          <div className="text-center py-20 bg-white/5 rounded-3xl border border-white/10">
            <p className="text-white/40">아직 등록된 후기 데이터가 없습니다.</p>
          </div>
        ) : (
          /* Reviews Table */
          <section className="rounded-3xl border border-accent-gold/20 bg-white/5 backdrop-blur-xl overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-white/10 bg-white/5 text-xs text-white/60">
                    <th className="p-4 font-medium">순서</th>
                    <th className="p-4 font-medium">고객명 (고객 노출명)</th>
                    <th className="p-4 font-medium">상품명 / 유형 / 별점</th>
                    <th className="p-4 font-medium">후기 내용</th>
                    <th className="p-4 font-medium text-center">동의</th>
                    <th className="p-4 font-medium text-center">공개</th>
                    <th className="p-4 font-medium text-center">메인노출</th>
                    <th className="p-4 font-medium text-right">관리</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {reviews.map((review) => {
                    const isBusy = busyId === review.id
                    const needsConsent = review.is_public && !review.consent_confirmed
                    return (
                      <tr key={review.id} className="hover:bg-white/5 transition-colors">
                        <td className="p-4 text-xs text-white/60 whitespace-nowrap">
                          {review.sort_order ?? 100}
                        </td>
                        <td className="p-4 whitespace-nowrap">
                          <p className="font-medium text-white">{review.customer_name}</p>
                          <p className="text-xs text-accent-gold mt-0.5">
                            노출: {review.masked_name}
                            {review.is_anonymous && ' (완전 익명)'}
                          </p>
                          <p className="text-[11px] text-white/40 mt-0.5">
                            {new Date(review.created_at).toLocaleDateString('ko-KR')}
                          </p>
                        </td>
                        <td className="p-4">
                          <p className="text-sm text-white/90">{review.product_name || '미지정'}</p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-white/75">
                              {translateReviewTypeLabel(review.review_type)}
                            </span>
                            <span className="text-xs text-accent-gold/80">
                              {renderStars(review.rating)}
                            </span>
                          </div>
                        </td>
                        <td className="p-4 text-sm max-w-xs">
                          <p className="line-clamp-2 text-white/80" title={review.content}>
                            {review.content}
                          </p>
                          {needsConsent && (
                            <span className="inline-block mt-1 text-[10px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/30">
                              공개 동의 미확인 · 고객 미노출
                            </span>
                          )}
                        </td>
                        <td className="p-4 text-center whitespace-nowrap">
                          <span
                            className={`text-[10px] font-bold px-2 py-1 rounded-md ${
                              review.consent_confirmed
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-200 border border-amber-500/30'
                            }`}
                          >
                            {review.consent_confirmed ? '확인됨' : '미확인'}
                          </span>
                        </td>
                        <td className="p-4 text-center whitespace-nowrap">
                          <span
                            className={`text-[10px] font-bold px-2 py-1 rounded-md uppercase ${getToggleBadge(
                              review.is_public
                            )}`}
                          >
                            {review.is_public ? 'ON' : 'OFF'}
                          </span>
                        </td>
                        <td className="p-4 text-center whitespace-nowrap">
                          <span
                            className={`text-[10px] font-bold px-2 py-1 rounded-md uppercase ${getToggleBadge(
                              review.is_public && review.show_on_main && review.consent_confirmed
                            )}`}
                          >
                            {review.show_on_main ? 'ON' : 'OFF'}
                          </span>
                        </td>
                        <td className="p-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openEditModal(review)}
                              title="수정"
                              className="p-2 rounded-lg border border-white/10 bg-white/5 text-white/70 hover:text-accent-gold hover:bg-white/10 disabled:opacity-40"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDelete(review)}
                              title="삭제"
                              className="p-2 rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 disabled:opacity-40"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="p-4 border-t border-white/5 text-center text-xs text-white/45">
              총 {reviews.length}개의 후기 (메인 실제 노출:{' '}
              {
                reviews.filter((r) => r.is_public && r.show_on_main && r.consent_confirmed)
                  .length
              }
              건)
            </div>
          </section>
        )}
      </div>

      {/* 등록 / 수정 모달 */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-xl rounded-3xl border border-accent-gold/30 bg-[#1A0B2E] p-6 md:p-8 shadow-2xl relative my-8">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-xl font-semibold">
                {editingId ? '후기 수정' : '후기 직접 등록'}
              </h2>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 max-h-[78vh] overflow-y-auto pr-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs text-white/70">
                    고객명 {!formData.is_anonymous && <span className="text-rose-400">*</span>}
                  </label>
                  <input
                    type="text"
                    required={!formData.is_anonymous}
                    placeholder="예: 김민정"
                    className="w-full bg-white/5 border border-white/15 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-accent-gold/60"
                    value={formData.customer_name}
                    onChange={(e) =>
                      setFormData({ ...formData, customer_name: e.target.value })
                    }
                  />
                  <p className="text-[11px] text-accent-gold">
                    고객 화면 표시명 미리보기: <strong>{previewMaskedName}</strong>
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs text-white/70">관련 상품 연결</label>
                  <select
                    value={formData.product_id}
                    onChange={(e) => {
                      const pid = e.target.value
                      const matched = products.find((p) => p.id === pid)
                      setFormData({
                        ...formData,
                        product_id: pid,
                        product_name: matched ? matched.name : formData.product_name,
                      })
                    }}
                    className="w-full bg-white/5 border border-white/15 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-accent-gold/60"
                  >
                    <option value="">직접 입력 / 미선택</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="상품명 직접 입력 (선택)"
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:border-accent-gold/50"
                    value={formData.product_name}
                    onChange={(e) =>
                      setFormData({ ...formData, product_name: e.target.value })
                    }
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-white/80 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.is_anonymous}
                  onChange={(e) =>
                    setFormData({ ...formData, is_anonymous: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#D4B2A7]"
                />
                완전 익명 표시 (&lsquo;익명 고객&rsquo;으로 노출)
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs text-white/70">별점 ({formData.rating}점)</label>
                  <input
                    type="range"
                    min="1"
                    max="5"
                    className="w-full accent-accent-gold"
                    value={formData.rating}
                    onChange={(e) =>
                      setFormData({ ...formData, rating: parseInt(e.target.value, 10) })
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs text-white/70">후기 구분</label>
                  <select
                    value={formData.review_type}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        review_type:
                          e.target.value === 'experience_group'
                            ? 'experience_group'
                            : 'verified_purchase',
                      })
                    }
                    className="w-full bg-white/5 border border-white/15 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-accent-gold/60"
                  >
                    <option value="verified_purchase">실제 구매 후기</option>
                    <option value="experience_group">체험단 후기</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs text-white/70">노출 순서 (낮을수록 우선)</label>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={formData.sort_order}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        sort_order: Math.max(0, parseInt(e.target.value || '100', 10)),
                      })
                    }
                    className="w-full bg-white/5 border border-white/15 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-accent-gold/60"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs text-white/70">
                  후기 내용 <span className="text-rose-400">*</span>
                </label>
                <textarea
                  required
                  rows={4}
                  className="w-full bg-white/5 border border-white/15 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:border-accent-gold/60 resize-none"
                  value={formData.content}
                  onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                />
                <p className="text-[11px] text-amber-200/80">
                  ※ 후기 본문에 실명·전화번호·이메일·생년월일 등 개인을 식별할 수 있는 내용이 포함되지 않았는지 반드시 확인해 주세요.
                </p>
              </div>

              {/* 개인정보 공개 동의 및 노출 설정 */}
              <div className="rounded-2xl border border-accent-gold/25 bg-black/25 p-4 space-y-3">
                <label className="flex items-start gap-2.5 cursor-pointer text-xs text-white/90">
                  <input
                    type="checkbox"
                    checked={formData.consent_confirmed}
                    onChange={(e) => {
                      const checked = e.target.checked
                      setFormData((prev) => ({
                        ...prev,
                        consent_confirmed: checked,
                        is_public: checked ? prev.is_public : false,
                        show_on_main: checked ? prev.show_on_main : false,
                      }))
                    }}
                    className="w-4 h-4 mt-0.5 accent-[#D4B2A7]"
                  />
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>
                      <strong>고객 공개 동의 및 본문 개인정보 미포함 확인</strong> (동의 확인 시에만 공개 가능)
                    </span>
                  </span>
                </label>

                <div className="flex flex-wrap gap-6 pt-1">
                  <label
                    className={`flex items-center gap-2 text-sm ${
                      formData.consent_confirmed
                        ? 'cursor-pointer text-white/85'
                        : 'opacity-45 cursor-not-allowed text-white/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!formData.consent_confirmed}
                      checked={formData.is_public}
                      onChange={(e) => {
                        const checked = e.target.checked
                        setFormData((prev) => ({
                          ...prev,
                          is_public: checked,
                          show_on_main: checked ? prev.show_on_main : false,
                        }))
                      }}
                      className="w-4 h-4 accent-[#D4B2A7]"
                    />
                    <span>공개 여부 (ON/OFF)</span>
                  </label>

                  <label
                    className={`flex items-center gap-2 text-sm ${
                      formData.is_public && formData.consent_confirmed
                        ? 'cursor-pointer text-white/85'
                        : 'opacity-45 cursor-not-allowed text-white/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={!formData.is_public || !formData.consent_confirmed}
                      checked={formData.show_on_main}
                      onChange={(e) =>
                        setFormData({ ...formData, show_on_main: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#D4B2A7]"
                    />
                    <span>메인페이지 노출</span>
                  </label>
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="flex-1 rounded-xl border border-white/10 bg-white/5 py-3 text-sm hover:bg-white/10 transition-all"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || migrationPending}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-accent-gold text-[#1a0b2e] py-3 text-sm font-bold hover:brightness-110 transition-all disabled:opacity-50"
                >
                  {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editingId ? '후기 수정 저장' : '후기 저장하기'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  )
}
