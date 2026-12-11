'use client'

import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { authFetch } from '@/lib/auth-fetch'
import {
  Megaphone,
  Plus,
  Pencil,
  Trash2,
  Pin,
  Eye,
  EyeOff,
  Upload,
  Image as ImageIcon,
  X,
  Loader2,
  RefreshCw,
  Calendar,
} from 'lucide-react'

interface AdminNoticeItem {
  id: string
  title: string
  content: string
  image_url: string | null
  is_pinned: boolean
  is_published: boolean
  publish_at: string | null
  expire_at: string | null
  displayStatus: 'published' | 'scheduled' | 'expired' | 'hidden'
  created_at: string
  updated_at: string
}

interface NoticeFormState {
  title: string
  content: string
  image_url: string
  is_pinned: boolean
  is_published: boolean
  publish_at: string
  expire_at: string
}

const EMPTY_FORM: NoticeFormState = {
  title: '',
  content: '',
  image_url: '',
  is_pinned: false,
  is_published: true,
  publish_at: '',
  expire_at: '',
}

function isoToLocalDateTimeInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function localDateTimeInputToIso(val: string): string | null {
  if (!val || !val.trim()) return null
  const d = new Date(val)
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString()
}

function formatKstDateTime(iso: string | null): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const STATUS_BADGE: Record<AdminNoticeItem['displayStatus'], { label: string; cls: string }> = {
  published: { label: '게시 중', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  scheduled: { label: '예약 게시', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/30' },
  expired: { label: '게시 종료', cls: 'bg-amber-500/20 text-amber-200 border-amber-500/30' },
  hidden: { label: '비공개', cls: 'bg-white/10 text-white/50 border-white/15' },
}

export default function AdminNoticesPage() {
  const [notices, setNotices] = useState<AdminNoticeItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<NoticeFormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const fetchNotices = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const res = await authFetch('/api/admin/notices', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '공지사항 목록을 불러오지 못했습니다.')
      }
      setNotices(json.notices || [])
    } catch (err: any) {
      setError(err?.message || '공지사항 조회 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchNotices()
  }, [fetchNotices])

  const openCreateModal = () => {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setIsModalOpen(true)
  }

  const openEditModal = (item: AdminNoticeItem) => {
    setEditingId(item.id)
    setForm({
      title: item.title,
      content: item.content,
      image_url: item.image_url || '',
      is_pinned: Boolean(item.is_pinned),
      is_published: Boolean(item.is_published),
      publish_at: isoToLocalDateTimeInput(item.publish_at),
      expire_at: isoToLocalDateTimeInput(item.expire_at),
    })
    setIsModalOpen(true)
  }

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      setUploading(true)
      const extToMime: Record<string, string> = {
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        webp: 'image/webp',
      }
      const fileExt = (file.name.split('.').pop() || '').toLowerCase()
      const resolvedMime =
        extToMime[fileExt] || (file.type && file.type.startsWith('image/') ? file.type : '')
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(resolvedMime)) {
        throw new Error('JPG, PNG, WEBP 이미지 파일만 업로드할 수 있습니다.')
      }
      if (file.size > 10 * 1024 * 1024) {
        throw new Error('이미지 파일 용량은 10MB 이하만 업로드할 수 있습니다.')
      }

      const safeExt = fileExt && extToMime[fileExt] ? fileExt : 'png'
      const filePath = `notices/${Math.random().toString(36).substring(2)}-${Date.now()}.${safeExt}`

      const { error: uploadError } = await supabase.storage
        .from('product-images')
        .upload(filePath, file, { contentType: resolvedMime, upsert: false })

      if (uploadError) {
        throw new Error(`이미지 업로드 실패: ${uploadError.message}`)
      }

      const {
        data: { publicUrl },
      } = supabase.storage.from('product-images').getPublicUrl(filePath)

      if (!publicUrl || !publicUrl.startsWith('https://')) {
        throw new Error('업로드된 이미지의 공개 URL을 생성하지 못했습니다.')
      }
      setForm((prev) => ({ ...prev, image_url: publicUrl }))
    } catch (err: any) {
      alert(err?.message || '이미지 업로드 중 오류가 발생했습니다.')
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.title.trim()) {
      alert('공지사항 제목을 입력해 주세요.')
      return
    }
    if (!form.content.trim()) {
      alert('공지사항 본문 내용을 입력해 주세요.')
      return
    }

    const payload = {
      title: form.title.trim(),
      content: form.content.trim(),
      image_url: form.image_url.trim() || null,
      is_pinned: form.is_pinned,
      is_published: form.is_published,
      publish_at: localDateTimeInputToIso(form.publish_at),
      expire_at: localDateTimeInputToIso(form.expire_at),
    }

    try {
      setSaving(true)
      const url = editingId ? `/api/admin/notices/${editingId}` : '/api/admin/notices'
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
      await fetchNotices()
    } catch (err: any) {
      alert(err?.message || '공지사항 저장 중 오류가 발생했습니다.')
    } finally {
      setSaving(false)
    }
  }

  const handleQuickToggle = async (
    item: AdminNoticeItem,
    field: 'is_published' | 'is_pinned'
  ) => {
    try {
      setBusyId(item.id)
      const res = await authFetch(`/api/admin/notices/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: item.title,
          content: item.content,
          image_url: item.image_url,
          is_pinned: field === 'is_pinned' ? !item.is_pinned : item.is_pinned,
          is_published: field === 'is_published' ? !item.is_published : item.is_published,
          publish_at: item.publish_at,
          expire_at: item.expire_at,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '상태 변경에 실패했습니다.')
      }
      await fetchNotices()
    } catch (err: any) {
      alert(err?.message || '상태 변경 중 오류가 발생했습니다.')
    } finally {
      setBusyId(null)
    }
  }

  const handleDelete = async (item: AdminNoticeItem) => {
    if (!window.confirm(`"${item.title}" 공지사항을 삭제하시겠습니까?`)) return
    try {
      setBusyId(item.id)
      const res = await authFetch(`/api/admin/notices/${item.id}`, { method: 'DELETE' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '삭제에 실패했습니다.')
      }
      await fetchNotices()
    } catch (err: any) {
      alert(err?.message || '공지사항 삭제 중 오류가 발생했습니다.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="p-6 md:p-10 space-y-6 text-white">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs tracking-[0.25em] text-accent-gold/70 uppercase mb-1">
            Customer Care Notice
          </p>
          <h1 className="text-2xl md:text-3xl font-bold flex items-center gap-2.5">
            <Megaphone className="w-7 h-7 text-accent-gold" />
            공지사항 관리
          </h1>
          <p className="text-sm text-white/55 mt-1">
            고객센터 공지사항 등록·수정·고정·공개 및 예약 게시를 관리합니다.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={fetchNotices}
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
            새 공지 등록
          </button>
        </div>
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
            <span className="text-sm">공지사항 목록을 불러오는 중입니다...</span>
          </div>
        ) : notices.length === 0 ? (
          <div className="py-20 text-center text-white/50 text-sm">
            등록된 공지사항이 없습니다. 우측 상단의 &lsquo;새 공지 등록&rsquo; 버튼으로 첫 공지를 작성해 보세요.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-xs text-white/50">
                  <th className="py-3.5 px-4">상태</th>
                  <th className="py-3.5 px-4">제목</th>
                  <th className="py-3.5 px-4">게시 기간</th>
                  <th className="py-3.5 px-4">작성일</th>
                  <th className="py-3.5 px-4 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {notices.map((item) => {
                  const badge = STATUS_BADGE[item.displayStatus]
                  const isBusy = busyId === item.id
                  return (
                    <tr key={item.id} className="hover:bg-white/[0.03]">
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badge.cls}`}>
                            {badge.label}
                          </span>
                          {item.is_pinned && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#6E2334]/60 text-amber-200 border border-amber-400/30">
                              <Pin className="w-3 h-3" />
                              고정
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 max-w-md">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-white truncate">{item.title}</span>
                          {item.image_url && (
                            <ImageIcon className="w-4 h-4 text-accent-gold/80 shrink-0" />
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-white/60 whitespace-nowrap">
                        {item.publish_at || item.expire_at ? (
                          <div className="space-y-0.5">
                            <div>시작: {item.publish_at ? formatKstDateTime(item.publish_at) : '즉시'}</div>
                            <div>종료: {item.expire_at ? formatKstDateTime(item.expire_at) : '무기한'}</div>
                          </div>
                        ) : (
                          '상시 게시'
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-white/60 whitespace-nowrap">
                        {formatKstDateTime(item.created_at)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleQuickToggle(item, 'is_pinned')}
                            title={item.is_pinned ? '상단 고정 해제' : '중요 공지 상단 고정'}
                            className={`p-2 rounded-lg border text-xs transition-colors ${
                              item.is_pinned
                                ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                                : 'border-white/15 bg-white/5 text-white/60 hover:text-white'
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleQuickToggle(item, 'is_published')}
                            title={item.is_published ? '비공개로 전환' : '공개로 전환'}
                            className={`p-2 rounded-lg border text-xs transition-colors ${
                              item.is_published
                                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                                : 'border-white/15 bg-white/5 text-white/50 hover:text-white'
                            }`}
                          >
                            {item.is_published ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openEditModal(item)}
                            className="p-2 rounded-lg border border-white/15 bg-white/5 text-white/75 hover:text-white hover:border-accent-gold/40"
                            title="수정"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDelete(item)}
                            className="p-2 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                            title="삭제"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* 등록/수정 모달 */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-3xl border border-accent-gold/25 bg-[#190C29] p-6 md:p-8 shadow-2xl space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <h2 className="text-xl font-bold text-white">
                {editingId ? '공지사항 수정' : '새 공지사항 등록'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-accent-gold/90 mb-1.5">
                  제목 *
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="공지사항 제목을 입력해 주세요"
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/15 text-white placeholder:text-white/35 focus:outline-none focus:border-accent-gold"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-accent-gold/90 mb-1.5">
                  본문 내용 *
                </label>
                <textarea
                  rows={7}
                  value={form.content}
                  onChange={(e) => setForm((prev) => ({ ...prev, content: e.target.value }))}
                  placeholder="공지사항 상세 내용을 입력해 주세요"
                  className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/15 text-white placeholder:text-white/35 focus:outline-none focus:border-accent-gold leading-relaxed"
                  required
                />
              </div>

              {/* 이미지 첨부 */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-accent-gold/90">
                  첨부 이미지 (선택 · JPG/PNG/WEBP, 최대 10MB)
                </label>
                <p className="text-[11px] text-white/55">
                  권장 이미지 사이즈: <strong className="text-accent-gold/90">1600 × 900px (16:9)</strong> · 다른 비율의 이미지도 원본 비율 그대로 등록 가능합니다.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-accent-gold/35 bg-accent-gold/10 text-accent-gold text-xs font-bold cursor-pointer hover:bg-accent-gold/20">
                    {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    {uploading ? '업로드 중...' : '이미지 파일 업로드'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImageUpload}
                      disabled={uploading}
                      className="hidden"
                    />
                  </label>
                  {form.image_url && (
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, image_url: '' }))}
                      className="text-xs text-rose-300 hover:underline"
                    >
                      첨부 이미지 제거
                    </button>
                  )}
                </div>
                {form.image_url && (
                  <div className="mt-2 rounded-xl overflow-hidden border border-white/15 bg-black/30 p-2">
                    <img
                      src={form.image_url}
                      alt="첨부 미리보기"
                      className="max-h-48 object-contain mx-auto rounded-lg"
                    />
                  </div>
                )}
              </div>

              {/* 공개 / 상단 고정 옵션 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex items-center gap-3 p-3.5 rounded-xl border border-white/15 bg-white/5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_published}
                    onChange={(e) => setForm((prev) => ({ ...prev, is_published: e.target.checked }))}
                    className="w-4 h-4 accent-amber-400"
                  />
                  <div>
                    <p className="text-sm font-semibold text-white">공개 게시</p>
                    <p className="text-[11px] text-white/50">해제 시 고객센터에 노출되지 않음</p>
                  </div>
                </label>
                <label className="flex items-center gap-3 p-3.5 rounded-xl border border-white/15 bg-white/5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_pinned}
                    onChange={(e) => setForm((prev) => ({ ...prev, is_pinned: e.target.checked }))}
                    className="w-4 h-4 accent-amber-400"
                  />
                  <div>
                    <p className="text-sm font-semibold text-white">중요 공지 상단 고정</p>
                    <p className="text-[11px] text-white/50">공지사항 목록 최상단에 고정 표시</p>
                  </div>
                </label>
              </div>

              {/* 예약 게시 / 종료일 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-white/75 mb-1.5">
                    <Calendar className="w-3.5 h-3.5 text-accent-gold" />
                    예약 게시일 (선택 · 비우면 즉시 공개)
                  </label>
                  <input
                    type="datetime-local"
                    value={form.publish_at}
                    onChange={(e) => setForm((prev) => ({ ...prev, publish_at: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-sm text-white focus:outline-none focus:border-accent-gold"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-white/75 mb-1.5">
                    <Calendar className="w-3.5 h-3.5 text-accent-gold" />
                    게시 종료일 (선택 · 비우면 무기한)
                  </label>
                  <input
                    type="datetime-local"
                    value={form.expire_at}
                    onChange={(e) => setForm((prev) => ({ ...prev, expire_at: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-sm text-white focus:outline-none focus:border-accent-gold"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl border border-white/15 text-sm text-white/75 hover:bg-white/10"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={saving || uploading}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-accent-gold text-[#1a0b2e] text-sm font-bold hover:brightness-110 disabled:opacity-50"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editingId ? '수정 저장' : '공지 등록'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
