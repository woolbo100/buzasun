'use client'

import { useState, useEffect, useCallback } from 'react'
import { authFetch } from '@/lib/auth-fetch'
import { uploadPromotionImage } from '@/lib/admin-image-upload'
import {
  formatKstDateTime,
  isoToKstDateTimeInput,
  kstDateTimeInputToIso,
  type EventDisplayStatus,
  type EventPopupTargetPage,
} from '@/lib/event-promotion'
import {
  Layers,
  Plus,
  Pencil,
  Trash2,
  Eye,
  EyeOff,
  Upload,
  X,
  Loader2,
  RefreshCw,
  Calendar,
  ExternalLink,
} from 'lucide-react'

interface AdminPopupItem {
  id: string
  name: string
  pc_image_url: string
  mobile_image_url: string | null
  alt_text: string
  link_url: string | null
  target_pages: EventPopupTargetPage
  hide_today_enabled: boolean
  is_active: boolean
  start_at: string | null
  end_at: string | null
  displayStatus: EventDisplayStatus
  created_at: string
  updated_at: string
}

interface PopupFormState {
  name: string
  pc_image_url: string
  mobile_image_url: string
  alt_text: string
  link_url: string
  target_pages: EventPopupTargetPage
  hide_today_enabled: boolean
  is_active: boolean
  start_at: string
  end_at: string
}

const EMPTY_FORM: PopupFormState = {
  name: '',
  pc_image_url: '',
  mobile_image_url: '',
  alt_text: '',
  link_url: '',
  target_pages: 'both',
  hide_today_enabled: true,
  is_active: true,
  start_at: '',
  end_at: '',
}

const STATUS_BADGE: Record<EventDisplayStatus, { label: string; cls: string }> = {
  active: { label: '게시 중', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  scheduled: { label: '예약 게시', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/30' },
  expired: { label: '게시 종료', cls: 'bg-amber-500/20 text-amber-200 border-amber-500/30' },
  inactive: { label: '비활성화', cls: 'bg-white/10 text-white/50 border-white/15' },
}

const TARGET_LABEL: Record<EventPopupTargetPage, string> = {
  main: '메인페이지',
  shop: '비밀상점',
  both: '메인 + 비밀상점',
}

export default function AdminPopupsPage() {
  const [popups, setPopups] = useState<AdminPopupItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<PopupFormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [uploadingSlot, setUploadingSlot] = useState<'pc' | 'mobile' | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const fetchPopups = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const res = await authFetch('/api/admin/popups', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '이벤트 팝업 목록을 불러오지 못했습니다.')
      }
      setPopups(json.popups || [])
    } catch (err: any) {
      setError(err?.message || '이벤트 팝업 조회 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchPopups()
  }, [fetchPopups])

  const openCreateModal = () => {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setIsModalOpen(true)
  }

  const openEditModal = (item: AdminPopupItem) => {
    setEditingId(item.id)
    setForm({
      name: item.name,
      pc_image_url: item.pc_image_url,
      mobile_image_url: item.mobile_image_url || '',
      alt_text: item.alt_text,
      link_url: item.link_url || '',
      target_pages: item.target_pages,
      hide_today_enabled: Boolean(item.hide_today_enabled),
      is_active: Boolean(item.is_active),
      start_at: isoToKstDateTimeInput(item.start_at),
      end_at: isoToKstDateTimeInput(item.end_at),
    })
    setIsModalOpen(true)
  }

  const handleImageUpload = async (
    slot: 'pc' | 'mobile',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      setUploadingSlot(slot)
      const publicUrl = await uploadPromotionImage(file, 'popups')
      setForm((prev) => ({
        ...prev,
        [slot === 'pc' ? 'pc_image_url' : 'mobile_image_url']: publicUrl,
      }))
    } catch (err: any) {
      alert(err?.message || '이미지 업로드 중 오류가 발생했습니다.')
    } finally {
      setUploadingSlot(null)
      e.target.value = ''
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) {
      alert('팝업 이름을 입력해 주세요.')
      return
    }
    if (!form.pc_image_url.trim()) {
      alert('PC용 팝업 이미지를 등록해 주세요.')
      return
    }
    if (!form.alt_text.trim()) {
      alert('이미지 대체 텍스트를 입력해 주세요.')
      return
    }

    const payload = {
      name: form.name.trim(),
      pc_image_url: form.pc_image_url.trim(),
      mobile_image_url: form.mobile_image_url.trim() || null,
      alt_text: form.alt_text.trim(),
      link_url: form.link_url.trim() || null,
      target_pages: form.target_pages,
      hide_today_enabled: form.hide_today_enabled,
      is_active: form.is_active,
      start_at: kstDateTimeInputToIso(form.start_at),
      end_at: kstDateTimeInputToIso(form.end_at),
    }

    try {
      setSaving(true)
      const url = editingId ? `/api/admin/popups/${editingId}` : '/api/admin/popups'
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
      setIsModalOpen(false)
      await fetchPopups()
    } catch (err: any) {
      alert(err?.message || '이벤트 팝업 저장 중 오류가 발생했습니다.')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (item: AdminPopupItem) => {
    try {
      setBusyId(item.id)
      const res = await authFetch(`/api/admin/popups/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: item.name,
          pc_image_url: item.pc_image_url,
          mobile_image_url: item.mobile_image_url,
          alt_text: item.alt_text,
          link_url: item.link_url,
          target_pages: item.target_pages,
          hide_today_enabled: item.hide_today_enabled,
          is_active: !item.is_active,
          start_at: item.start_at,
          end_at: item.end_at,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '상태 변경에 실패했습니다.')
      }
      await fetchPopups()
    } catch (err: any) {
      alert(err?.message || '상태 변경 중 오류가 발생했습니다.')
    } finally {
      setBusyId(null)
    }
  }

  const handleDelete = async (item: AdminPopupItem) => {
    if (!window.confirm(`"${item.name}" 이벤트 팝업을 삭제하시겠습니까?`)) return
    try {
      setBusyId(item.id)
      const res = await authFetch(`/api/admin/popups/${item.id}`, { method: 'DELETE' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '삭제에 실패했습니다.')
      }
      await fetchPopups()
    } catch (err: any) {
      alert(err?.message || '이벤트 팝업 삭제 중 오류가 발생했습니다.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="p-6 md:p-10 space-y-6 text-white">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs tracking-[0.25em] text-accent-gold/70 uppercase mb-1">
            Special Event Popup
          </p>
          <h1 className="text-2xl md:text-3xl font-bold flex items-center gap-2.5">
            <Layers className="w-7 h-7 text-accent-gold" />
            이벤트 팝업 관리
          </h1>
          <p className="text-sm text-white/55 mt-1">
            특별 이벤트 기간에 메인페이지 또는 비밀상점에 노출되는 팝업 이미지를 관리합니다. (한 번에 1개 노출)
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={fetchPopups}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-white/15 bg-white/5 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            새로고침
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-accent-gold text-[#1a0b2e] text-sm font-bold hover:brightness-110 transition-all"
          >
            <Plus className="w-4 h-4" />
            새 팝업 등록
          </button>
        </div>
      </div>

      {/* 권장 규격 안내 */}
      <div className="rounded-2xl border border-accent-gold/20 bg-accent-gold/[0.06] px-5 py-3.5 text-xs text-white/75 flex flex-wrap items-center gap-x-6 gap-y-1.5">
        <span className="font-semibold text-accent-gold">권장 이미지 규격</span>
        <span>기본 권장: 800 × 1000px (4:5)</span>
        <span>다른 비율도 원본 비율 그대로 반응형 지원</span>
        <span>형식: JPG, PNG, WebP (10MB 이하)</span>
        <span className="text-white/55">※ 로그인·결제·장바구니·비밀서재·주문조회·관리자 페이지는 자동 제외됩니다.</span>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="rounded-3xl border border-white/10 bg-white/[0.04] backdrop-blur-xl overflow-hidden">
        {loading ? (
          <div className="py-20 text-center text-white/60 flex flex-col items-center gap-3">
            <Loader2 className="w-7 h-7 animate-spin text-accent-gold" />
            <span className="text-sm">이벤트 팝업 목록을 불러오는 중입니다...</span>
          </div>
        ) : popups.length === 0 ? (
          <div className="py-20 text-center text-white/50 text-sm">
            등록된 이벤트 팝업이 없습니다. 우측 상단의 &lsquo;새 팝업 등록&rsquo; 버튼으로 첫 팝업을 등록해 보세요.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-xs text-white/50">
                  <th className="py-3.5 px-4">상태</th>
                  <th className="py-3.5 px-4">미리보기</th>
                  <th className="py-3.5 px-4">팝업 이름 / 노출 대상</th>
                  <th className="py-3.5 px-4">게시 기간 (KST)</th>
                  <th className="py-3.5 px-4 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {popups.map((item) => {
                  const badge = STATUS_BADGE[item.displayStatus]
                  const isBusy = busyId === item.id
                  return (
                    <tr key={item.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="py-4 px-4 align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-4 px-4 align-middle">
                        <div className="w-20 rounded-lg overflow-hidden border border-white/10 bg-black/30">
                          <img
                            src={item.pc_image_url}
                            alt={item.alt_text}
                            className="w-full h-auto block"
                          />
                        </div>
                        {item.mobile_image_url && (
                          <span className="mt-1 inline-block text-[10px] text-accent-gold/80">
                            + 모바일 이미지
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-4 align-middle">
                        <p className="font-semibold text-white">{item.name}</p>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] bg-white/10 text-accent-gold border border-accent-gold/20">
                            {TARGET_LABEL[item.target_pages]}
                          </span>
                          <span className="text-[11px] text-white/55">
                            오늘 하루 보지 않기: {item.hide_today_enabled ? '사용' : '미사용'}
                          </span>
                        </div>
                        {item.link_url ? (
                          <p className="text-xs text-accent-gold/80 mt-1 inline-flex items-center gap-1 break-all">
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            {item.link_url}
                          </p>
                        ) : (
                          <p className="text-xs text-white/35 mt-1">연결 링크 없음</p>
                        )}
                      </td>
                      <td className="py-4 px-4 align-middle text-xs text-white/65 whitespace-nowrap">
                        <div className="space-y-0.5">
                          <div>시작: {item.start_at ? formatKstDateTime(item.start_at) : '즉시'}</div>
                          <div>종료: {item.end_at ? formatKstDateTime(item.end_at) : '상시'}</div>
                        </div>
                      </td>
                      <td className="py-4 px-4 align-middle text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleActive(item)}
                            title={item.is_active ? '비활성화' : '활성화'}
                            className="p-2 rounded-lg border border-white/10 bg-white/5 text-white/70 hover:text-white hover:bg-white/10 disabled:opacity-40"
                          >
                            {item.is_active ? (
                              <Eye className="w-4 h-4 text-emerald-300" />
                            ) : (
                              <EyeOff className="w-4 h-4 text-white/40" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openEditModal(item)}
                            title="수정"
                            className="p-2 rounded-lg border border-white/10 bg-white/5 text-white/70 hover:text-accent-gold hover:bg-white/10 disabled:opacity-40"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDelete(item)}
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
        )}
      </div>

      {/* 등록 / 수정 모달 */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-3xl border border-accent-gold/25 bg-[#190d29] shadow-2xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
              <h2 className="text-lg font-bold text-white">
                {editingId ? '이벤트 팝업 수정' : '새 이벤트 팝업 등록'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-white/75 mb-1.5">
                  팝업 이름 <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  maxLength={150}
                  required
                  placeholder="예: 신년 특별 리포트 오픈 이벤트 팝업"
                  className="w-full rounded-xl border border-white/15 bg-black/30 px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-accent-gold"
                />
              </div>

              {/* 노출 대상 */}
              <div>
                <label className="block text-xs font-semibold text-white/75 mb-2">
                  노출 대상 페이지 <span className="text-rose-400">*</span>
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  {(['main', 'shop', 'both'] as EventPopupTargetPage[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, target_pages: opt }))}
                      className={`px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all ${
                        form.target_pages === opt
                          ? 'border-accent-gold bg-accent-gold/15 text-accent-gold'
                          : 'border-white/15 bg-white/5 text-white/65 hover:text-white'
                      }`}
                    >
                      {TARGET_LABEL[opt]}
                    </button>
                  ))}
                </div>
              </div>

              {/* PC용 이미지 */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-white/75">
                  PC용 팝업 이미지 <span className="text-rose-400">*</span>{' '}
                  <span className="text-white/45 font-normal">(권장: 800 × 1000px, 4:5)</span>
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-accent-gold/40 bg-accent-gold/10 text-accent-gold text-xs font-semibold cursor-pointer hover:bg-accent-gold/20">
                    {uploadingSlot === 'pc' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    {uploadingSlot === 'pc' ? '업로드 중...' : 'PC 이미지 파일 업로드'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => handleImageUpload('pc', e)}
                      disabled={uploadingSlot !== null}
                      className="hidden"
                    />
                  </label>
                  {form.pc_image_url && (
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, pc_image_url: '' }))}
                      className="text-xs text-rose-300 hover:underline"
                    >
                      이미지 제거
                    </button>
                  )}
                </div>
                {form.pc_image_url && (
                  <div className="rounded-xl border border-white/10 bg-black/30 p-3 max-w-xs">
                    <p className="text-[11px] text-white/45 mb-2">PC 팝업 미리보기 (원본 비율)</p>
                    <img
                      src={form.pc_image_url}
                      alt={form.alt_text || 'PC 팝업 미리보기'}
                      className="w-full h-auto rounded-lg block"
                    />
                  </div>
                )}
              </div>

              {/* 모바일용 이미지 (선택) */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-white/75">
                  모바일용 팝업 이미지{' '}
                  <span className="text-white/45 font-normal">(선택 · 미등록 시 PC 이미지 자동 사용)</span>
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-white/20 bg-white/5 text-white/85 text-xs font-semibold cursor-pointer hover:bg-white/10">
                    {uploadingSlot === 'mobile' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    {uploadingSlot === 'mobile' ? '업로드 중...' : '모바일 이미지 파일 업로드'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => handleImageUpload('mobile', e)}
                      disabled={uploadingSlot !== null}
                      className="hidden"
                    />
                  </label>
                  {form.mobile_image_url && (
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, mobile_image_url: '' }))}
                      className="text-xs text-rose-300 hover:underline"
                    >
                      모바일 이미지 제거
                    </button>
                  )}
                </div>
                {form.mobile_image_url && (
                  <div className="rounded-xl border border-white/10 bg-black/30 p-3 max-w-xs">
                    <p className="text-[11px] text-white/45 mb-2">모바일 팝업 미리보기 (원본 비율)</p>
                    <img
                      src={form.mobile_image_url}
                      alt={form.alt_text || '모바일 팝업 미리보기'}
                      className="w-full h-auto rounded-lg block"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-white/75 mb-1.5">
                  이미지 대체 텍스트 <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={form.alt_text}
                  onChange={(e) => setForm((p) => ({ ...p, alt_text: e.target.value }))}
                  maxLength={200}
                  required
                  placeholder="예: 신년 특별 이벤트 안내 팝업"
                  className="w-full rounded-xl border border-white/15 bg-black/30 px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-accent-gold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-white/75 mb-1.5">
                  연결 링크 <span className="text-white/45 font-normal">(선택 · 비워두면 클릭 이동 없음)</span>
                </label>
                <input
                  type="text"
                  value={form.link_url}
                  onChange={(e) => setForm((p) => ({ ...p, link_url: e.target.value }))}
                  placeholder="예: /shop 또는 https://..."
                  className="w-full rounded-xl border border-white/15 bg-black/30 px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-accent-gold"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-white/75 mb-1.5">
                    <Calendar className="w-3.5 h-3.5 text-accent-gold" />
                    게시 시작일 (한국 시간, 선택)
                  </label>
                  <input
                    type="datetime-local"
                    value={form.start_at}
                    onChange={(e) => setForm((p) => ({ ...p, start_at: e.target.value }))}
                    className="w-full rounded-xl border border-white/15 bg-black/30 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-white/75 mb-1.5">
                    <Calendar className="w-3.5 h-3.5 text-accent-gold" />
                    게시 종료일 (한국 시간, 선택)
                  </label>
                  <input
                    type="datetime-local"
                    value={form.end_at}
                    onChange={(e) => setForm((p) => ({ ...p, end_at: e.target.value }))}
                    className="w-full rounded-xl border border-white/15 bg-black/30 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-accent-gold"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                <label className="flex items-center gap-2.5 text-sm text-white/85 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.hide_today_enabled}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, hide_today_enabled: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#D4B2A7]"
                  />
                  &lsquo;오늘 하루 보지 않기&rsquo; 버튼 표시 (한국 시간 자정까지 유지)
                </label>

                <label className="flex items-center gap-2.5 text-sm text-white/85 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) => setForm((p) => ({ ...p, is_active: e.target.checked }))}
                    className="w-4 h-4 accent-[#D4B2A7]"
                  />
                  팝업 활성화 (동일 노출 대상에서 다른 활성 팝업과 기간 중복 불가)
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-white/15 text-sm text-white/75 hover:bg-white/5"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingSlot !== null}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-accent-gold text-[#1a0b2e] text-sm font-bold hover:brightness-110 disabled:opacity-50"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editingId ? '수정 저장' : '팝업 등록'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
