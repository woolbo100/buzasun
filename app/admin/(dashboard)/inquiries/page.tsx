'use client'

import { useState, useEffect, useCallback, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { authFetch } from '@/lib/auth-fetch'
import {
  INQUIRY_CATEGORIES,
  type AdminInquiryView,
  type InquiryStatus,
} from '@/lib/inquiry'
import {
  Inbox,
  Search,
  RefreshCw,
  Loader2,
  X,
  Send,
  ChevronLeft,
  ChevronRight,
  Mail,
} from 'lucide-react'

function formatKstDateTime(iso: string | null | undefined): string {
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

const STATUS_BADGE: Record<InquiryStatus, { label: string; cls: string }> = {
  received: { label: '접수', cls: 'bg-amber-500/20 text-amber-200 border-amber-400/35' },
  in_progress: { label: '처리 중', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/35' },
  answered: { label: '답변 완료', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35' },
}

function AdminInquiriesContent() {
  const searchParams = useSearchParams()
  const initialStatus = searchParams.get('status') || 'all'
  const initialId = searchParams.get('id') || ''

  const [inquiries, setInquiries] = useState<AdminInquiryView[]>([])
  const [summary, setSummary] = useState({
    total: 0,
    unanswered: 0,
    received: 0,
    inProgress: 0,
    answered: 0,
  })
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 20,
    totalCount: 0,
    totalPages: 1,
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [migrationPending, setMigrationPending] = useState(false)

  const [statusFilter, setStatusFilter] = useState<string>(initialStatus)
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [authorFilter, setAuthorFilter] = useState<string>('all')
  const [searchInput, setSearchInput] = useState('')
  const [queryText, setQueryText] = useState('')
  const [page, setPage] = useState(1)

  const [selected, setSelected] = useState<AdminInquiryView | null>(null)
  const [replyStatus, setReplyStatus] = useState<InquiryStatus>('answered')
  const [replyText, setReplyText] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveNotice, setSaveNotice] = useState<string | null>(null)

  const fetchInquiries = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const params = new URLSearchParams({
        status: statusFilter,
        category: categoryFilter,
        authorType: authorFilter,
        page: String(page),
        pageSize: '20',
      })
      if (queryText) params.set('q', queryText)

      const res = await authFetch(`/api/admin/inquiries?${params.toString()}`, {
        cache: 'no-store',
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '1:1 문의 목록을 불러오지 못했습니다.')
      }
      setMigrationPending(Boolean(json.migrationPending))
      setInquiries(json.inquiries || [])
      if (json.summary) setSummary(json.summary)
      if (json.pagination) setPagination(json.pagination)
    } catch (err: any) {
      setError(err?.message || '문의 조회 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [statusFilter, categoryFilter, authorFilter, queryText, page])

  useEffect(() => {
    fetchInquiries()
  }, [fetchInquiries])

  const openDetailModal = useCallback((item: AdminInquiryView) => {
    setSelected(item)
    setReplyStatus(item.status === 'answered' ? 'answered' : 'answered')
    setReplyText(item.adminReply || item.adminReplyDraft || '')
    setSaveNotice(null)
  }, [])

  // 알림 이메일 링크(?id=...)로 진입 시 해당 문의 자동 오픈
  useEffect(() => {
    if (!initialId) return
    let cancelled = false
    async function loadDirect() {
      try {
        const res = await authFetch(`/api/admin/inquiries/${encodeURIComponent(initialId)}`, {
          cache: 'no-store',
        })
        const json = await res.json().catch(() => null)
        if (!cancelled && res.ok && json?.ok && json.inquiry) {
          openDetailModal(json.inquiry as AdminInquiryView)
        }
      } catch {
        // ignore
      }
    }
    loadDirect()
    return () => {
      cancelled = true
    }
  }, [initialId, openDetailModal])

  const handleSaveReply = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selected || saving) return

    if (replyStatus === 'answered' && !replyText.trim()) {
      alert('답변 완료 상태로 저장하려면 고객에게 공개할 답변 내용을 입력해 주세요.')
      return
    }

    try {
      setSaving(true)
      setSaveNotice(null)
      const res = await authFetch(`/api/admin/inquiries/${selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: replyStatus,
          reply_text: replyText.trim(),
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '답변 저장에 실패했습니다.')
      }

      const updated = json.inquiry as AdminInquiryView
      setSelected(updated)
      setSaveNotice(
        replyStatus === 'answered'
          ? json.emailDispatched
            ? '답변이 공개 저장되었으며 고객에게 답변 안내 이메일을 발송했습니다.'
            : '답변이 공개 저장되었습니다. (기존 발송 완료 건은 중복 발송되지 않습니다.)'
          : '처리 상태 및 임시 답변이 저장되었습니다. (고객에게는 답변 완료 시 공개됩니다.)'
      )
      await fetchInquiries()
    } catch (err: any) {
      alert(err?.message || '저장 중 오류가 발생했습니다.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-6 md:p-10 space-y-6 text-white">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs tracking-[0.25em] text-accent-gold/70 uppercase mb-1">
            Private 1:1 Support
          </p>
          <h1 className="text-2xl md:text-3xl font-bold flex items-center gap-2.5">
            <Inbox className="w-7 h-7 text-accent-gold" />
            1:1 문의 관리
          </h1>
          <p className="text-sm text-white/55 mt-1">
            고객센터 비공개 1:1 문의를 확인하고 답변을 등록·수정합니다.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchInquiries}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-white/15 bg-white/5 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          새로고침
        </button>
      </div>

      {migrationPending && (
        <div className="rounded-2xl border border-amber-400/35 bg-amber-950/30 p-4 text-xs text-amber-200">
          비공개 1:1 문의 DB 마이그레이션(026번)이 아직 적용되지 않았습니다. 마이그레이션 적용 후 즉시 이용 가능합니다.
        </div>
      )}

      {/* 상태 요약 탭 */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'all', label: `전체 (${summary.total})` },
          { key: 'unanswered', label: `미답변 (${summary.unanswered})` },
          { key: 'received', label: `접수 (${summary.received})` },
          { key: 'in_progress', label: `처리 중 (${summary.inProgress})` },
          { key: 'answered', label: `답변 완료 (${summary.answered})` },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              setStatusFilter(tab.key)
              setPage(1)
            }}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-all ${
              statusFilter === tab.key
                ? 'border-accent-gold bg-accent-gold/15 text-accent-gold'
                : 'border-white/10 bg-white/5 text-white/65 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 필터 & 검색 */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value)
            setPage(1)
          }}
          className="rounded-xl border border-white/15 bg-black/30 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-accent-gold"
        >
          <option value="all">문의 유형 전체</option>
          {INQUIRY_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>

        <select
          value={authorFilter}
          onChange={(e) => {
            setAuthorFilter(e.target.value)
            setPage(1)
          }}
          className="rounded-xl border border-white/15 bg-black/30 px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-accent-gold"
        >
          <option value="all">회원·비회원 전체</option>
          <option value="member">회원</option>
          <option value="guest">비회원</option>
        </select>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            setQueryText(searchInput.trim())
            setPage(1)
          }}
          className="md:col-span-2 flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="고객명, 이메일, 문의 제목 검색..."
              className="w-full rounded-xl border border-white/15 bg-black/30 pl-10 pr-4 py-2.5 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-accent-gold"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2.5 rounded-xl bg-accent-gold text-[#1a0b2e] text-xs font-bold hover:brightness-110"
          >
            검색
          </button>
        </form>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* 문의 목록 테이블 */}
      <div className="rounded-3xl border border-white/10 bg-white/[0.04] backdrop-blur-xl overflow-hidden">
        {loading ? (
          <div className="py-20 text-center text-white/60 flex flex-col items-center gap-3">
            <Loader2 className="w-7 h-7 animate-spin text-accent-gold" />
            <span className="text-sm">1:1 문의 목록을 불러오는 중입니다...</span>
          </div>
        ) : inquiries.length === 0 ? (
          <div className="py-20 text-center text-white/50 text-sm">
            조건에 해당하는 1:1 문의가 없습니다.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-xs text-white/50">
                  <th className="py-3.5 px-4">상태</th>
                  <th className="py-3.5 px-4">접수일</th>
                  <th className="py-3.5 px-4">고객명 / 이메일</th>
                  <th className="py-3.5 px-4">구분 / 유형</th>
                  <th className="py-3.5 px-4">문의 제목</th>
                  <th className="py-3.5 px-4">답변 완료일</th>
                  <th className="py-3.5 px-4 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {inquiries.map((item) => {
                  const badge = STATUS_BADGE[item.status]
                  return (
                    <tr
                      key={item.id}
                      onClick={() => openDetailModal(item)}
                      className="hover:bg-white/[0.04] transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold border ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-white/65 whitespace-nowrap">
                        {formatKstDateTime(item.createdAt)}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-white">{item.customerName}</p>
                        <p className="text-xs text-white/50">{item.customerEmail}</p>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="text-[11px] px-2 py-0.5 rounded bg-white/10 text-accent-gold mr-1.5">
                          {item.authorType === 'member' ? '회원' : '비회원'}
                        </span>
                        <span className="text-xs text-white/75">{item.categoryLabel}</span>
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <p className="font-medium text-white truncate">{item.title}</p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-white/60 whitespace-nowrap">
                        {formatKstDateTime(item.answeredAt)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            openDetailModal(item)
                          }}
                          className="px-3 py-1.5 rounded-lg border border-accent-gold/35 bg-accent-gold/10 text-accent-gold text-xs font-semibold hover:bg-accent-gold/20"
                        >
                          상세 / 답변
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {pagination.totalPages > 1 && (
          <div className="p-4 border-t border-white/10 flex items-center justify-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-2 rounded-lg border border-white/15 text-white/70 hover:bg-white/10 disabled:opacity-35"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs text-white/70 px-2">
              {pagination.page} / {pagination.totalPages} (총 {pagination.totalCount}건)
            </span>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              className="p-2 rounded-lg border border-white/15 text-white/70 hover:bg-white/10 disabled:opacity-35"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* 문의 상세 및 답변 모달 */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-3xl border border-accent-gold/25 bg-[#190d29] shadow-2xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
              <div>
                <p className="text-[11px] text-accent-gold">{selected.categoryLabel}</p>
                <h2 className="text-lg font-bold text-white">{selected.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveReply} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              {/* 고객 메타 정보 (비밀번호/해시 미표시) */}
              <div className="rounded-xl border border-white/10 bg-black/25 p-4 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-white/75">
                <div>
                  <span className="text-white/45">고객명: </span>
                  <strong className="text-white">{selected.customerName}</strong>{' '}
                  <span className="text-accent-gold">
                    ({selected.authorType === 'member' ? '회원' : '비회원'})
                  </span>
                </div>
                <div>
                  <span className="text-white/45">이메일: </span>
                  {selected.customerEmail}
                </div>
                <div>
                  <span className="text-white/45">접수일: </span>
                  {formatKstDateTime(selected.createdAt)}
                </div>
                <div>
                  <span className="text-white/45">답변 완료일: </span>
                  {formatKstDateTime(selected.answeredAt)}
                </div>
              </div>

              {/* 문의 본문 */}
              <div>
                <p className="text-xs font-semibold text-accent-gold mb-1.5">고객 문의 내용</p>
                <div className="rounded-xl border border-white/10 bg-black/30 p-4 text-sm text-white/90 leading-relaxed whitespace-pre-wrap break-keep">
                  {selected.content}
                </div>
              </div>

              {/* 처리 상태 및 답변 입력 */}
              <div className="space-y-3 pt-2 border-t border-white/10">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-white/80">처리 상태</label>
                  {selected.answerEmailSentAt && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300">
                      <Mail className="w-3.5 h-3.5" />
                      답변 안내 이메일 발송 완료 ({formatKstDateTime(selected.answerEmailSentAt)})
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(['received', 'in_progress', 'answered'] as InquiryStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setReplyStatus(st)}
                      className={`py-2.5 rounded-xl border text-xs font-semibold transition-all ${
                        replyStatus === st
                          ? 'border-accent-gold bg-accent-gold/15 text-accent-gold'
                          : 'border-white/15 bg-white/5 text-white/65 hover:text-white'
                      }`}
                    >
                      {STATUS_BADGE[st].label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-white/80 mb-1.5">
                    관리자 답변{' '}
                    <span className="text-white/45 font-normal">
                      (
                      {replyStatus === 'answered'
                        ? '저장 시 고객에게 공개됩니다'
                        : '임시 저장 상태 — 고객에게는 아직 공개되지 않습니다'}
                      )
                    </span>
                  </label>
                  <textarea
                    rows={6}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="고객님께 전달할 답변을 입력해 주세요."
                    className="w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-accent-gold resize-y"
                  />
                </div>
              </div>

              {saveNotice && (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200">
                  {saveNotice}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="px-4 py-2.5 rounded-xl border border-white/15 text-sm text-white/75 hover:bg-white/5"
                >
                  닫기
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-accent-gold text-[#1a0b2e] text-sm font-bold hover:brightness-110 disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {replyStatus === 'answered'
                    ? selected.status === 'answered'
                      ? '답변 수정 저장'
                      : '답변 완료 및 이메일 안내'
                    : '상태 / 임시 답변 저장'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export default function AdminInquiriesPage() {
  return (
    <Suspense
      fallback={
        <div className="p-10 text-center text-white/60 text-sm">
          1:1 문의 관리 화면을 불러오는 중입니다...
        </div>
      }
    >
      <AdminInquiriesContent />
    </Suspense>
  )
}
