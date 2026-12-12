'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { authFetch } from '@/lib/auth-fetch'
import {
  CRM_CHANNEL_LABELS,
  CRM_CUSTOMER_TYPE_LABELS,
  CRM_TAG_COLORS,
  MARKETING_CONSENT_LABELS,
  type CrmAttributionChannel,
  type CrmCustomerListItem,
  type CrmCustomerType,
  type CrmDashboardSummary,
  type CrmSegmentDefinition,
  type CrmSegmentFilters,
  type CrmTagColor,
  type CrmTagRecord,
  type MarketingConsentStatus,
} from '@/lib/crm'
import {
  Users,
  Search,
  RefreshCw,
  Loader2,
  Download,
  Tag,
  Layers,
  X,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  AlertCircle,
  Plus,
  Trash2,
  FlaskConical,
  Mail,
  TrendingUp,
  Check,
  ShieldAlert,
} from 'lucide-react'

function formatWon(n: number) {
  return `₩${Math.trunc(n || 0).toLocaleString()}`
}

function formatKstDate(iso: string | null | undefined) {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleDateString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

function getTagColorCls(color: CrmTagColor) {
  return CRM_TAG_COLORS.find((c) => c.id === color)?.badgeCls || CRM_TAG_COLORS[0].badgeCls
}

function getConsentBadgeCls(status: MarketingConsentStatus) {
  if (status === 'agreed') return 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35'
  if (status === 'withdrawn') return 'bg-rose-500/20 text-rose-200 border-rose-400/35'
  if (status === 'declined') return 'bg-amber-500/20 text-amber-200 border-amber-400/35'
  return 'bg-white/10 text-white/60 border-white/15'
}

export default function AdminCrmPage() {
  const [activeTab, setActiveTab] = useState<'customers' | 'segments' | 'tags'>('customers')
  const [mode, setMode] = useState<'live' | 'test'>('live')
  const [period, setPeriod] = useState<'7d' | '30d' | '90d' | 'custom'>('30d')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  // 필터·검색·정렬·페이지
  const [searchInput, setSearchInput] = useState('')
  const [q, setQ] = useState('')
  const [selectedSegmentId, setSelectedSegmentId] = useState('')
  const [memberScope, setMemberScope] = useState<'all' | 'member' | 'guest'>('all')
  const [customerType, setCustomerType] = useState<CrmCustomerType | 'all'>('all')
  const [marketingConsent, setMarketingConsent] = useState<MarketingConsentStatus | 'all'>('all')
  const [tagId, setTagId] = useState('')
  const [channel, setChannel] = useState<CrmAttributionChannel | 'all'>('all')
  const [productCategory, setProductCategory] = useState<'all' | 'digital_ebook' | 'digital_report' | 'digital_bundle' | 'physical'>('all')
  const [sortBy, setSortBy] = useState('recent_activity')
  const [page, setPage] = useState(1)

  // 데이터 상태
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [migrationPending, setMigrationPending] = useState(false)
  const [dashboard, setDashboard] = useState<CrmDashboardSummary | null>(null)
  const [customers, setCustomers] = useState<CrmCustomerListItem[]>([])
  const [tags, setTags] = useState<CrmTagRecord[]>([])
  const [segments, setSegments] = useState<CrmSegmentDefinition[]>([])
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, totalCount: 0, totalPages: 1 })

  // 상세 모달 상태
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailData, setDetailData] = useState<any | null>(null)
  const [detailNote, setDetailNote] = useState('')
  const [detailTagIds, setDetailTagIds] = useState<string[]>([])
  const [savingDetail, setSavingDetail] = useState(false)
  const [detailNotice, setDetailNotice] = useState<string | null>(null)

  // 태그 생성 상태
  const [newTagName, setNewTagName] = useState('')
  const [newTagColor, setNewTagColor] = useState<CrmTagColor>('plum')
  const [newTagDesc, setNewTagDesc] = useState('')
  const [savingTag, setSavingTag] = useState(false)

  // 세그먼트 생성 상태
  const [newSegName, setNewSegName] = useState('')
  const [newSegDesc, setNewSegDesc] = useState('')
  const [savingSeg, setSavingSeg] = useState(false)

  // 내보내기 상태
  const [exporting, setExporting] = useState(false)

  const fetchCrmData = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const params = new URLSearchParams({
        mode,
        period,
        memberScope,
        customerType,
        marketingConsent,
        channel,
        productCategory,
        sortBy,
        page: String(page),
        pageSize: '20',
      })
      if (period === 'custom' && startDate && endDate) {
        params.set('startDate', startDate)
        params.set('endDate', endDate)
      }
      if (q) params.set('q', q)
      if (selectedSegmentId) params.set('segmentId', selectedSegmentId)
      if (tagId) params.set('tagId', tagId)

      const res = await authFetch(`/api/admin/crm/customers?${params.toString()}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || 'CRM 고객 데이터를 불러오지 못했습니다.')
      }
      setMigrationPending(Boolean(json.migrationPending))
      setDashboard(json.dashboard)
      setCustomers(json.customers || [])
      setTags(json.tags || [])
      setSegments(json.segments || [])
      if (json.pagination) setPagination(json.pagination)
    } catch (err: any) {
      setError(err?.message || 'CRM 조회 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [
    mode,
    period,
    startDate,
    endDate,
    q,
    selectedSegmentId,
    memberScope,
    customerType,
    marketingConsent,
    tagId,
    channel,
    productCategory,
    sortBy,
    page,
  ])

  useEffect(() => {
    fetchCrmData()
  }, [fetchCrmData])

  const openCustomerDetail = async (customerKey: string) => {
    setDetailKey(customerKey)
    setDetailLoading(true)
    setDetailData(null)
    setDetailNotice(null)
    try {
      const res = await authFetch(`/api/admin/crm/customers/${encodeURIComponent(customerKey)}`, {
        cache: 'no-store',
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '고객 상세 정보를 불러오지 못했습니다.')
      }
      setDetailData(json)
      setDetailNote(json.adminNote || '')
      setDetailTagIds((json.customer?.customTags || []).map((t: CrmTagRecord) => t.id))
    } catch (err: any) {
      setDetailNotice(err?.message || '조회 오류')
    } finally {
      setDetailLoading(false)
    }
  }

  const handleSaveDetail = async () => {
    if (!detailKey) return
    setSavingDetail(true)
    setDetailNotice(null)
    try {
      const res = await authFetch(`/api/admin/crm/customers/${encodeURIComponent(detailKey)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminNote: detailNote,
          tagIds: detailTagIds,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '저장하지 못했습니다.')
      }
      setDetailData(json)
      setDetailNotice('태그 및 관리자 메모가 저장되었습니다.')
      fetchCrmData()
    } catch (err: any) {
      setDetailNotice(err?.message || '저장 오류')
    } finally {
      setSavingDetail(false)
    }
  }

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTagName.trim()) return
    setSavingTag(true)
    try {
      const res = await authFetch('/api/admin/crm/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newTagName.trim(), color: newTagColor, description: newTagDesc.trim() }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) throw new Error(json?.message || '태그 생성 실패')
      setNewTagName('')
      setNewTagDesc('')
      fetchCrmData()
    } catch (err: any) {
      alert(err?.message || '태그 생성 중 오류가 발생했습니다.')
    } finally {
      setSavingTag(false)
    }
  }

  const handleDeleteTag = async (id: string, name: string) => {
    if (!confirm(`"${name}" 태그를 삭제하시겠습니까? 고객에 지정된 태그 연결도 함께 해제됩니다.`)) return
    const res = await authFetch(`/api/admin/crm/tags/${encodeURIComponent(id)}`, { method: 'DELETE' })
    const json = await res.json().catch(() => null)
    if (!res.ok || !json?.ok) {
      alert(json?.message || '태그 삭제에 실패했습니다.')
      return
    }
    fetchCrmData()
  }

  const handleSaveCurrentAsSegment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newSegName.trim()) return
    setSavingSeg(true)
    try {
      const filters: CrmSegmentFilters = {
        memberScope,
        customerType,
        marketingConsent,
        tagId: tagId || null,
        channel,
        productCategory,
      }
      const res = await authFetch('/api/admin/crm/segments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newSegName.trim(),
          description: newSegDesc.trim(),
          filters,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) throw new Error(json?.message || '세그먼트 저장 실패')
      setNewSegName('')
      setNewSegDesc('')
      fetchCrmData()
    } catch (err: any) {
      alert(err?.message || '세그먼트 저장 중 오류가 발생했습니다.')
    } finally {
      setSavingSeg(false)
    }
  }

  const handleDeleteSegment = async (id: string, name: string) => {
    if (!confirm(`"${name}" 세그먼트를 삭제하시겠습니까?`)) return
    const res = await authFetch(`/api/admin/crm/segments/${encodeURIComponent(id)}`, { method: 'DELETE' })
    const json = await res.json().catch(() => null)
    if (!res.ok || !json?.ok) {
      alert(json?.message || '세그먼트 삭제 실패')
      return
    }
    if (selectedSegmentId === id) setSelectedSegmentId('')
    fetchCrmData()
  }

  const handleExportCsv = async (exportType: 'filtered' | 'segment' | 'marketing_agreed') => {
    setExporting(true)
    try {
      const res = await authFetch('/api/admin/crm/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exportType,
          segmentId: selectedSegmentId || undefined,
          q,
          filters: {
            memberScope,
            customerType,
            marketingConsent,
            tagId: tagId || null,
            channel,
            productCategory,
          },
        }),
      })
      if (!res.ok) {
        const json = await res.json().catch(() => null)
        throw new Error(json?.message || 'CSV 내보내기에 실패했습니다.')
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const today = new Date().toISOString().slice(0, 10).replace(/-/g, '')
      a.download = `baekdohwa_crm_${exportType}_${today}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (err: any) {
      alert(err?.message || 'CSV 내보내기 중 오류가 발생했습니다.')
    } finally {
      setExporting(false)
    }
  }

  const resetAllFilters = () => {
    setSearchInput('')
    setQ('')
    setSelectedSegmentId('')
    setMemberScope('all')
    setCustomerType('all')
    setMarketingConsent('all')
    setTagId('')
    setChannel('all')
    setProductCategory('all')
    setPage(1)
  }

  const maxSignupBar = Math.max(1, ...(dashboard?.signupTrend || []).map((p) => p.count))

  return (
    <main className="min-h-screen p-6 text-[#FAF8F3] md:p-10 space-y-8 pb-20">
      {/* 상단 헤더 */}
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.28em] text-[var(--accent-gold)]/80">
            Marketing Management · STEP 12 CRM
          </p>
          <h1 className="mt-2 text-3xl font-bold text-[#FAF8F3]">CRM 고객 관리</h1>
          <p className="mt-1.5 text-sm text-[#FAF8F3]/65">
            회원·비회원 구매 이력, 마케팅 수신 동의, 태그, 동적 세그먼트 및 유입 경로를 통합 관리합니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* 실제 운영 / 테스트 구분 */}
          <div className="inline-flex rounded-2xl border border-[var(--accent-gold)]/20 bg-white/5 p-1">
            <button
              type="button"
              onClick={() => { setMode('live'); setPage(1) }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                mode === 'live' ? 'bg-[#6E2334] text-[#FAF8F3]' : 'text-[#FAF8F3]/60 hover:text-white'
              }`}
            >
              실제 운영
            </button>
            <button
              type="button"
              onClick={() => { setMode('test'); setPage(1) }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 transition-all ${
                mode === 'test' ? 'bg-amber-500/30 text-amber-200 border border-amber-400/40' : 'text-[#FAF8F3]/60 hover:text-white'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5" />
              테스트
            </button>
          </div>

          {/* 기간 선택 */}
          <div className="inline-flex flex-wrap rounded-2xl border border-[var(--accent-gold)]/20 bg-white/5 p-1">
            {(['7d', '30d', '90d', 'custom'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  period === p ? 'bg-[var(--accent-gold)] text-[#1a0b2e]' : 'text-[#FAF8F3]/65 hover:text-white'
                }`}
              >
                {p === '7d' ? '7일' : p === '30d' ? '30일' : p === '90d' ? '90일' : '기간 설정'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={fetchCrmData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-2xl border border-[var(--accent-gold)]/30 bg-white/5 px-3.5 py-2 text-xs font-bold text-[var(--accent-gold)] hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            새로고침
          </button>
        </div>
      </section>

      {period === 'custom' && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 text-xs">
          <span className="text-white/60 font-semibold">조회 기간 (KST)</span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="admin-date-input rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-white"
          />
          <span className="text-white/40">~</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="admin-date-input rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-white"
          />
        </div>
      )}

      {migrationPending && (
        <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">031번 CRM DB 마이그레이션 적용 대기 중</p>
            <p className="text-amber-200/80 mt-0.5">
              기존 회원·주문 기반 고객 조회와 통계는 정상 표시됩니다. 태그 저장·관리자 메모·세그먼트 저장·마케팅 동의 이력은 031번 SQL 적용 후 활성화됩니다.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-sm text-rose-200 flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={fetchCrmData} className="text-xs underline font-bold">
            다시 조회
          </button>
        </div>
      )}

      {/* CRM-08 대시보드 요약 카드 (4열 × 2행) */}
      {dashboard && (
        <section className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-5 backdrop-blur-xl">
              <p className="text-xs text-[#FAF8F3]/60">전체 등록 고객 (누적)</p>
              <h2 className="mt-2 text-2xl font-bold">{dashboard.cumulative.totalCustomers.toLocaleString()}명</h2>
              <p className="mt-1.5 text-[11px] text-[#FAF8F3]/50">
                회원 {dashboard.cumulative.totalMembers} · 비회원 구매 {dashboard.cumulative.totalGuestBuyers}
              </p>
            </div>

            <div className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-5 backdrop-blur-xl">
              <p className="text-xs text-[#FAF8F3]/60">신규 가입 회원 ({dashboard.startDate} ~)</p>
              <h2 className="mt-2 text-2xl font-bold text-[var(--accent-gold)]">
                {dashboard.inPeriod.newMembers.toLocaleString()}명
              </h2>
              <p className="mt-1.5 text-[11px] text-[#FAF8F3]/50">
                기간 내 첫 구매 전환 {dashboard.inPeriod.newPurchasers}명
              </p>
            </div>

            <div className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-5 backdrop-blur-xl">
              <p className="text-xs text-[#FAF8F3]/60">구매 고객 / 첫 구매 / 재구매</p>
              <h2 className="mt-2 text-2xl font-bold">{dashboard.cumulative.purchasingCustomers.toLocaleString()}명</h2>
              <p className="mt-1.5 text-[11px] text-[#FAF8F3]/55">
                첫 구매 {dashboard.cumulative.firstPurchaseCustomers} · 재구매 {dashboard.cumulative.repeatPurchaseCustomers}
              </p>
            </div>

            <div className="rounded-3xl border border-[var(--accent-gold)]/25 bg-[#6E2334]/25 p-5 backdrop-blur-xl">
              <p className="text-xs text-[#FAF8F3]/75">재구매 고객 비율 (누적)</p>
              <h2 className="mt-2 text-2xl font-bold text-[var(--accent-gold)]">
                {dashboard.cumulative.repeatPurchaseRate}%
              </h2>
              <p className="mt-1.5 text-[11px] text-[#FAF8F3]/60">구매 고객 중 2회 이상 구매 비중</p>
            </div>

            <div className="rounded-3xl border border-white/10 bg-white/5 p-5 backdrop-blur-xl">
              <p className="text-xs text-[#FAF8F3]/60">미구매 회원 (누적)</p>
              <h2 className="mt-2 text-2xl font-bold">{dashboard.cumulative.nonPurchasingMembers.toLocaleString()}명</h2>
              <p className="mt-1.5 text-[11px] text-[#FAF8F3]/50">가입 후 유효 구매 이력 없음</p>
            </div>

            <div className="rounded-3xl border border-emerald-400/25 bg-emerald-500/10 p-5 backdrop-blur-xl">
              <p className="text-xs text-emerald-200/80">이메일 마케팅 수신 동의</p>
              <h2 className="mt-2 text-2xl font-bold text-emerald-200">
                {dashboard.cumulative.marketingAgreedCustomers.toLocaleString()}명
              </h2>
              <p className="mt-1.5 text-[11px] text-emerald-200/70">
                기간 신규 동의 {dashboard.inPeriod.newMarketingAgreed}건 · 탈퇴 제외
              </p>
            </div>

            {/* 카테고리별 구매 고객 분포 */}
            <div className="rounded-3xl border border-white/10 bg-white/5 p-5 backdrop-blur-xl">
              <p className="text-xs text-[#FAF8F3]/60 mb-2">카테고리별 구매 고객</p>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                {dashboard.categoryDistribution.map((c) => (
                  <div key={c.category} className="flex items-center justify-between rounded-lg bg-white/5 px-2 py-1">
                    <span className="text-white/70 truncate">{c.label}</span>
                    <span className="font-bold text-[var(--accent-gold)]">{c.customerCount}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* 유입 경로 분포 */}
            <div className="rounded-3xl border border-white/10 bg-white/5 p-5 backdrop-blur-xl">
              <p className="text-xs text-[#FAF8F3]/60 mb-2">유입 경로 분포 (상위)</p>
              <div className="space-y-1 text-[11px]">
                {dashboard.channelDistribution.slice(0, 4).map((ch) => (
                  <div key={ch.channel} className="flex items-center justify-between">
                    <span className="text-white/70">{ch.label}</span>
                    <span className="font-bold text-white/90">{ch.customerCount}명</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 가입 추이 미니 차트 */}
          <div className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-5 backdrop-blur-xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[var(--accent-gold)]" />
                신규 가입 회원 추이 ({dashboard.startDate} ~ {dashboard.endDate})
              </h3>
              <span className="text-[11px] text-white/50">기간 신규 가입 {dashboard.inPeriod.newMembers}명</span>
            </div>
            <div className="h-24 flex items-end gap-1 overflow-x-auto pb-1">
              {dashboard.signupTrend.map((pt) => (
                <div
                  key={pt.date}
                  title={`${pt.date}: ${pt.count}명`}
                  className="flex-1 min-w-[8px] flex flex-col items-center justify-end gap-1"
                >
                  <div
                    className="w-full max-w-[18px] rounded-t bg-gradient-to-t from-[#6E2334] to-[var(--accent-gold)]"
                    style={{
                      height: `${pt.count > 0 ? Math.max(6, Math.round((pt.count / maxSignupBar) * 64)) : 2}px`,
                      opacity: pt.count > 0 ? 1 : 0.2,
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 내부 탭 전환 (통합 고객 목록 / 세그먼트 관리 / 태그 관리) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="inline-flex rounded-2xl border border-white/10 bg-white/5 p-1 gap-1">
          {[
            { id: 'customers' as const, label: '통합 고객 목록', icon: Users },
            { id: 'segments' as const, label: `세그먼트 관리 (${segments.length})`, icon: Layers },
            { id: 'tags' as const, label: `태그 관리 (${tags.length})`, icon: Tag },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all ${
                activeTab === t.id ? 'bg-[var(--accent-gold)] text-[#1a0b2e]' : 'text-white/65 hover:text-white'
              }`}
            >
              <t.icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          ))}
        </div>

        {/* CSV 내보내기 버튼 그룹 */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExportCsv('filtered')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2 text-xs font-bold text-white/85 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
            현재 목록 CSV
          </button>
          {selectedSegmentId && (
            <button
              type="button"
              disabled={exporting}
              onClick={() => handleExportCsv('segment')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-gold)]/35 bg-[var(--accent-gold)]/10 hover:bg-[var(--accent-gold)]/20 px-3 py-2 text-xs font-bold text-[var(--accent-gold)] disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              선택 세그먼트 CSV
            </button>
          )}
          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExportCsv('marketing_agreed')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-2 text-xs font-bold text-emerald-200 disabled:opacity-50"
          >
            <Mail className="w-3.5 h-3.5" />
            마케팅 수신 동의 CSV
          </button>
        </div>
      </div>

      {/* 탭 1: 통합 고객 목록 */}
      {activeTab === 'customers' && (
        <section className="space-y-4">
          {/* 필터 바 */}
          <div className="rounded-3xl border border-white/10 bg-white/5 p-4 space-y-3">
            <div className="flex flex-col md:flex-row gap-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  setQ(searchInput.trim())
                  setPage(1)
                }}
                className="relative flex-1"
              >
                <Search className="w-4 h-4 text-white/35 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="고객명, 이메일, 태그 검색..."
                  className="w-full rounded-xl bg-white/5 border border-white/15 pl-10 pr-20 py-2.5 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[var(--accent-gold)]"
                />
                <button
                  type="submit"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg bg-[var(--accent-gold)] text-[#1a0b2e] px-3 py-1 text-xs font-bold"
                >
                  검색
                </button>
              </form>

              <select
                value={selectedSegmentId}
                onChange={(e) => { setSelectedSegmentId(e.target.value); setPage(1) }}
                className="rounded-xl bg-[#1A0B2E] border border-white/15 px-3 py-2.5 text-xs text-white"
              >
                <option value="">전체 세그먼트</option>
                {segments.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.customerCount ?? 0}명)
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => { setSortBy(e.target.value); setPage(1) }}
                className="rounded-xl bg-[#1A0B2E] border border-white/15 px-3 py-2.5 text-xs text-white"
              >
                <option value="recent_activity">최근 활동순</option>
                <option value="net_paid">순매출 높은순</option>
                <option value="purchase_count">구매 횟수 많은순</option>
                <option value="last_purchase">최근 구매일순</option>
                <option value="registered_at">최근 가입순</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={memberScope}
                onChange={(e) => { setMemberScope(e.target.value as any); setPage(1) }}
                className="rounded-xl bg-[#1A0B2E] border border-white/15 px-3 py-1.5 text-white"
              >
                <option value="all">회원/비회원 전체</option>
                <option value="member">회원만</option>
                <option value="guest">비회원 구매만</option>
              </select>

              <select
                value={marketingConsent}
                onChange={(e) => { setMarketingConsent(e.target.value as any); setPage(1) }}
                className="rounded-xl bg-[#1A0B2E] border border-white/15 px-3 py-1.5 text-white"
              >
                <option value="all">수신 동의 전체</option>
                <option value="agreed">수신 동의</option>
                <option value="declined">수신 미동의</option>
                <option value="no_history">동의 이력 없음</option>
                <option value="withdrawn">수신 철회</option>
              </select>

              <select
                value={productCategory}
                onChange={(e) => { setProductCategory(e.target.value as any); setPage(1) }}
                className="rounded-xl bg-[#1A0B2E] border border-white/15 px-3 py-1.5 text-white"
              >
                <option value="all">구매 상품 전체</option>
                <option value="digital_report">리포트 구매</option>
                <option value="digital_ebook">전자책·번들 구매</option>
                <option value="physical">실물 상품 구매</option>
              </select>

              <select
                value={tagId}
                onChange={(e) => { setTagId(e.target.value); setPage(1) }}
                className="rounded-xl bg-[#1A0B2E] border border-white/15 px-3 py-1.5 text-white"
              >
                <option value="">태그 전체</option>
                {tags.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>

              <select
                value={channel}
                onChange={(e) => { setChannel(e.target.value as any); setPage(1) }}
                className="rounded-xl bg-[#1A0B2E] border border-white/15 px-3 py-1.5 text-white"
              >
                <option value="all">유입 경로 전체</option>
                {Object.entries(CRM_CHANNEL_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>

              <button
                type="button"
                onClick={resetAllFilters}
                className="rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-1.5 text-white/75"
              >
                필터 초기화
              </button>
              <span className="ml-auto text-white/50">
                총 <strong className="text-[var(--accent-gold)]">{pagination.totalCount.toLocaleString()}명</strong>
              </span>
            </div>
          </div>

          {/* 고객 목록 테이블 */}
          <div className="rounded-3xl border border-white/10 bg-white/5 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-white/5 text-[11px] text-white/50">
                    <th className="px-4 py-3.5">고객 / 이메일</th>
                    <th className="px-4 py-3.5">고객 유형</th>
                    <th className="px-4 py-3.5">가입 / 구매일</th>
                    <th className="px-4 py-3.5 text-right">구매 / 순매출</th>
                    <th className="px-4 py-3.5">마케팅 동의</th>
                    <th className="px-4 py-3.5">태그</th>
                    <th className="px-4 py-3.5">유입 경로</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-16 text-center text-white/50">
                        <Loader2 className="w-6 h-6 text-[var(--accent-gold)] animate-spin mx-auto mb-2" />
                        고객 데이터를 불러오는 중...
                      </td>
                    </tr>
                  ) : customers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-16 text-center text-white/40">
                        조건에 일치하는 고객이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    customers.map((c) => (
                      <tr
                        key={c.customerKey}
                        onClick={() => openCustomerDetail(c.customerKey)}
                        className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-white text-sm">{c.displayName}</span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded border font-bold ${
                                c.isMember
                                  ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/30'
                                  : 'bg-white/10 text-white/60 border-white/15'
                              }`}
                            >
                              {c.isMember ? '회원' : '비회원'}
                            </span>
                          </div>
                          <p className="text-[11px] text-white/45 mt-0.5">{c.email || '-'}</p>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap gap-1">
                            {c.customerTypes.map((t) => (
                              <span
                                key={t}
                                className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-white/80 border border-white/10"
                              >
                                {CRM_CUSTOMER_TYPE_LABELS[t]}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap text-[11px] text-white/70 space-y-0.5">
                          <p>가입/등록: {formatKstDate(c.registeredAt)}</p>
                          <p className="text-white/45">
                            첫 구매: {formatKstDate(c.firstPurchaseAt)} · 최근: {formatKstDate(c.lastPurchaseAt)}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <p className="font-bold text-[var(--accent-gold)]">{formatWon(c.netPaidAmount)}</p>
                          <p className="text-[10px] text-white/50">
                            {c.purchaseCount}회 · 누적 {formatWon(c.grossPaidAmount)}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getConsentBadgeCls(c.marketingConsentStatus)}`}>
                            {MARKETING_CONSENT_LABELS[c.marketingConsentStatus]}
                          </span>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap gap-1 max-w-[200px]">
                            {c.customTags.map((t) => (
                              <span key={t.id} className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${getTagColorCls(t.color)}`}>
                                {t.name}
                              </span>
                            ))}
                            {c.customTags.length === 0 && c.autoTags.slice(0, 2).map((at) => (
                              <span key={at} className="text-[10px] px-2 py-0.5 rounded-full bg-white/5 text-white/55 border border-white/10">
                                {at}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap text-[11px] text-white/70">
                          <p>최초: {CRM_CHANNEL_LABELS[c.firstChannel]}</p>
                          <p className="text-white/45">최근: {CRM_CHANNEL_LABELS[c.lastChannel]}</p>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* 페이지네이션 */}
            <div className="flex items-center justify-between px-4 py-3 border-t border-white/10 text-xs text-white/60">
              <span>
                {pagination.page} / {pagination.totalPages} 페이지
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-white/15 hover:bg-white/10 disabled:opacity-35"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  className="p-1.5 rounded-lg border border-white/15 hover:bg-white/10 disabled:opacity-35"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 탭 2: 세그먼트 관리 */}
      {activeTab === 'segments' && (
        <section className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {segments.map((seg) => (
              <div
                key={seg.id}
                className="rounded-3xl border border-white/10 bg-white/5 p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-sm text-white">{seg.name}</h3>
                    {seg.isSystem ? (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-white/60">기본</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleDeleteSegment(seg.id, seg.name)}
                        className="text-rose-300/70 hover:text-rose-200"
                        title="세그먼트 삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-white/55 mt-1">{seg.description || '저장된 동적 조건 세그먼트'}</p>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-white/60">현재 일치 고객</span>
                    <span className="text-lg font-bold text-[var(--accent-gold)]">{(seg.customerCount ?? 0).toLocaleString()}명</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-emerald-200/70">마케팅 발송 가능(유효 동의)</span>
                    <span className="font-bold text-emerald-200">{(seg.marketingEligibleCount ?? 0).toLocaleString()}명</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSegmentId(seg.id)
                      setActiveTab('customers')
                      setPage(1)
                    }}
                    className="w-full py-2 rounded-xl border border-[var(--accent-gold)]/35 bg-[var(--accent-gold)]/10 hover:bg-[var(--accent-gold)]/20 text-xs font-bold text-[var(--accent-gold)]"
                  >
                    고객 목록 보기
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleSaveCurrentAsSegment} className="rounded-3xl border border-white/10 bg-white/5 p-6 space-y-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Plus className="w-4 h-4 text-[var(--accent-gold)]" />
              현재 필터 조건을 새 동적 세그먼트로 저장
            </h3>
            <p className="text-xs text-white/55">
              세그먼트는 명단을 고정 복사하지 않고 조건을 저장하여 조회 시점의 최신 고객을 동적으로 집계합니다.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={newSegName}
                onChange={(e) => setNewSegName(e.target.value)}
                placeholder="세그먼트 이름 (예: 리포트 재구매 수신 동의 고객)"
                className="rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-sm text-white"
              />
              <input
                type="text"
                value={newSegDesc}
                onChange={(e) => setNewSegDesc(e.target.value)}
                placeholder="설명 (선택)"
                className="rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-sm text-white"
              />
            </div>
            <button
              type="submit"
              disabled={savingSeg || migrationPending}
              className="rounded-xl bg-[var(--accent-gold)] text-[#1a0b2e] px-5 py-2.5 text-xs font-bold disabled:opacity-40"
            >
              {savingSeg ? '저장 중...' : '세그먼트 저장'}
            </button>
          </form>
        </section>
      )}

      {/* 탭 3: 태그 관리 */}
      {activeTab === 'tags' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateTag} className="lg:col-span-5 rounded-3xl border border-white/10 bg-white/5 p-6 space-y-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Plus className="w-4 h-4 text-[var(--accent-gold)]" />
              새 고객 태그 등록
            </h3>
            <div className="space-y-3">
              <input
                type="text"
                required
                maxLength={40}
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="태그 이름 (예: VIP, 특강 참여자, 연애 관심)"
                className="w-full rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-sm text-white"
              />
              <div className="flex flex-wrap gap-2">
                {CRM_TAG_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setNewTagColor(c.id)}
                    className={`px-3 py-1.5 rounded-full border text-xs font-bold ${c.badgeCls} ${
                      newTagColor === c.id ? 'ring-2 ring-white' : 'opacity-65'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                maxLength={200}
                value={newTagDesc}
                onChange={(e) => setNewTagDesc(e.target.value)}
                placeholder="태그 설명 (선택)"
                className="w-full rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-sm text-white"
              />
            </div>
            <p className="text-[11px] text-white/50">
              ※ 개인적인 관계 상황·심리 상태·경제적 어려움 등 민감한 추론 태그는 생성하지 마세요.
            </p>
            <button
              type="submit"
              disabled={savingTag || migrationPending}
              className="rounded-xl bg-[var(--accent-gold)] text-[#1a0b2e] px-5 py-2.5 text-xs font-bold disabled:opacity-40"
            >
              {savingTag ? '등록 중...' : '태그 생성'}
            </button>
          </form>

          <div className="lg:col-span-7 rounded-3xl border border-white/10 bg-white/5 p-6 space-y-4">
            <h3 className="text-sm font-bold">등록된 태그 목록 ({tags.length}개)</h3>
            {tags.length === 0 ? (
              <p className="text-xs text-white/45 py-8 text-center">등록된 관리자 태그가 없습니다.</p>
            ) : (
              <div className="space-y-2.5">
                {tags.map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`px-2.5 py-0.5 rounded-full border text-xs font-bold ${getTagColorCls(t.color)}`}>
                        {t.name}
                      </span>
                      {t.description && <span className="text-xs text-white/55 truncate">{t.description}</span>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setTagId(t.id)
                          setActiveTab('customers')
                          setPage(1)
                        }}
                        className="text-xs text-[var(--accent-gold)] hover:underline"
                      >
                        고객 보기
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTag(t.id, t.name)}
                        className="text-rose-300/70 hover:text-rose-200 p-1"
                        title="태그 삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* CRM-02 고객 상세 모달 */}
      {detailKey && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-3xl bg-[#1A0B2E] border border-[var(--accent-gold)]/35 p-6 space-y-6 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[var(--accent-gold)]/80">CRM Customer Detail</p>
                <h2 className="text-xl font-bold text-white mt-0.5">
                  {detailData?.customer?.displayName || '고객 상세'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailKey(null)}
                className="p-1.5 rounded-xl text-white/50 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading ? (
              <div className="py-16 text-center text-white/50">
                <Loader2 className="w-7 h-7 text-[var(--accent-gold)] animate-spin mx-auto mb-2" />
                고객 상세 정보를 불러오는 중...
              </div>
            ) : detailData?.customer ? (
              <div className="space-y-6 text-xs">
                {/* 기본 정보 & 바로가기 */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl border border-white/10 bg-white/5 p-4">
                  <div>
                    <p className="text-white/50">이메일 / 식별자</p>
                    <p className="font-bold text-white mt-0.5">{detailData.customer.email || '-'}</p>
                    <p className="text-[10px] text-white/40 font-mono">{detailData.customer.customerKey}</p>
                  </div>
                  <div>
                    <p className="text-white/50">가입일 / 가입 방식</p>
                    <p className="font-bold text-white mt-0.5">
                      {formatKstDate(detailData.customer.registeredAt)} ·{' '}
                      {detailData.authProviders?.length > 0 ? detailData.authProviders.join(', ') : detailData.customer.isMember ? '이메일' : '비회원 구매'}
                    </p>
                  </div>
                  <div>
                    <p className="text-white/50">마케팅 수신 동의 (고객 본인 변경 전용)</p>
                    <div className="mt-1">
                      <span className={`px-2.5 py-0.5 rounded-full border font-bold ${getConsentBadgeCls(detailData.customer.marketingConsentStatus)}`}>
                        {MARKETING_CONSENT_LABELS[detailData.customer.marketingConsentStatus as MarketingConsentStatus]}
                      </span>
                    </div>
                  </div>
                  <div>
                    <p className="text-white/50">유입 경로</p>
                    <p className="font-bold text-white mt-0.5">
                      최초 {CRM_CHANNEL_LABELS[detailData.customer.firstChannel as CrmAttributionChannel]} / 최근{' '}
                      {CRM_CHANNEL_LABELS[detailData.customer.lastChannel as CrmAttributionChannel]}
                    </p>
                    {detailData.attribution?.utmCampaign && (
                      <p className="text-[10px] text-white/45 mt-0.5">
                        캠페인: {detailData.attribution.utmCampaign}
                      </p>
                    )}
                  </div>
                  {detailData.memberAdminUrl && (
                    <div className="sm:col-span-2 pt-2 border-t border-white/10 flex gap-3">
                      <Link
                        href={detailData.memberAdminUrl}
                        className="inline-flex items-center gap-1 text-[var(--accent-gold)] hover:underline font-bold"
                      >
                        기존 회원 관리에서 보기 <ExternalLink className="w-3 h-3" />
                      </Link>
                    </div>
                  )}
                </div>

                {/* 구매 요약 */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                    <p className="text-white/50">구매 횟수</p>
                    <p className="text-lg font-bold mt-1">{detailData.customer.purchaseCount}회</p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                    <p className="text-white/50">누적 결제</p>
                    <p className="text-lg font-bold mt-1">{formatWon(detailData.customer.grossPaidAmount)}</p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-white/5 p-3">
                    <p className="text-white/50">환불 금액</p>
                    <p className="text-lg font-bold text-rose-300 mt-1">{formatWon(detailData.customer.refundedAmount)}</p>
                  </div>
                  <div className="rounded-2xl border border-[var(--accent-gold)]/25 bg-[#6E2334]/25 p-3">
                    <p className="text-white/70">순결제 금액</p>
                    <p className="text-lg font-bold text-[var(--accent-gold)] mt-1">{formatWon(detailData.customer.netPaidAmount)}</p>
                  </div>
                </div>

                {/* 주문 이력 */}
                <div className="space-y-2">
                  <h3 className="font-bold text-sm">주문 이력 ({detailData.orders?.length || 0}건)</h3>
                  {(!detailData.orders || detailData.orders.length === 0) ? (
                    <p className="text-white/45 py-3">주문 이력이 없습니다.</p>
                  ) : (
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                      {detailData.orders.map((o: any) => (
                        <div key={o.id} className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-bold text-white truncate">{o.productName}</p>
                            <p className="text-[11px] text-white/45">
                              {formatKstDate(o.createdAt)} · {o.paymentStatus}
                              {o.couponName ? ` · 쿠폰: ${o.couponName}` : ''}
                            </p>
                          </div>
                          <div className="text-right shrink-0 flex items-center gap-3">
                            <span className="font-bold text-[var(--accent-gold)]">{formatWon(o.totalAmount)}</span>
                            <Link
                              href={`/admin/orders/${o.id}`}
                              className="text-[11px] text-white/70 hover:text-[var(--accent-gold)] inline-flex items-center gap-0.5"
                            >
                              주문 상세 <ExternalLink className="w-3 h-3" />
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 태그 지정 및 관리자 메모 */}
                <div className="rounded-2xl border border-white/10 bg-white/5 p-4 space-y-4">
                  <div className="space-y-2">
                    <p className="font-bold text-white">관리자 태그 지정</p>
                    {tags.length === 0 ? (
                      <p className="text-white/45">등록된 태그가 없습니다. 태그 관리 탭에서 먼저 생성해 주세요.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {tags.map((t) => {
                          const selected = detailTagIds.includes(t.id)
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() =>
                                setDetailTagIds((prev) =>
                                  prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                                )
                              }
                              className={`px-3 py-1 rounded-full border text-xs font-bold inline-flex items-center gap-1 ${getTagColorCls(t.color)} ${
                                selected ? 'ring-2 ring-white' : 'opacity-45 hover:opacity-80'
                              }`}
                            >
                              {selected && <Check className="w-3 h-3" />}
                              {t.name}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="font-bold text-white block">관리자 메모</label>
                    <p className="text-[11px] text-amber-200/80 flex items-center gap-1">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      생년월일시·사주·비공개 상담 내용·주민번호 등 민감정보는 메모에 기록하지 마세요.
                    </p>
                    <textarea
                      rows={3}
                      maxLength={2000}
                      value={detailNote}
                      onChange={(e) => setDetailNote(e.target.value)}
                      placeholder="운영 참고용 간단한 메모를 입력하세요."
                      className="w-full rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-sm text-white"
                    />
                  </div>

                  {detailNotice && <p className="text-xs text-[var(--accent-gold)] font-semibold">{detailNotice}</p>}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingDetail || migrationPending}
                      onClick={handleSaveDetail}
                      className="rounded-xl bg-[var(--accent-gold)] text-[#1a0b2e] px-5 py-2 text-xs font-bold disabled:opacity-40"
                    >
                      {savingDetail ? '저장 중...' : '태그·메모 저장'}
                    </button>
                  </div>
                </div>

                {/* 마케팅 수신 동의 변경 이력 (읽기 전용 증빙) */}
                {detailData.consentLogs && detailData.consentLogs.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="font-bold text-sm">마케팅 수신 동의·철회 증빙 이력</h3>
                    <div className="space-y-1.5">
                      {detailData.consentLogs.map((log: any, idx: number) => (
                        <div key={log.id || idx} className="rounded-xl bg-white/[0.03] border border-white/10 px-3 py-2 flex items-center justify-between text-[11px]">
                          <span>
                            {log.previous_status} → <strong className="text-white">{log.new_status}</strong> ({log.consent_source} · {log.consent_version})
                          </span>
                          <span className="text-white/45">{formatKstDate(log.created_at)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-rose-300">{detailNotice || '고객 정보를 불러오지 못했습니다.'}</p>
            )}
          </div>
        </div>
      )}
    </main>
  )
}
