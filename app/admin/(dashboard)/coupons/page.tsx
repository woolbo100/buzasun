'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { authFetch } from '@/lib/auth-fetch'
import { copyTextToClipboard } from '@/lib/client/copy-text'
import AdminDateTimeInput from '@/components/admin/AdminDateTimeInput'
import { isoToKstDateTimeLocal, kstDateTimeLocalToIso } from '@/lib/pricing'
import {
  COUPON_APPLY_SCOPE_LABELS,
  COUPON_ISSUE_TYPE_LABELS,
  COUPON_PRODUCT_TYPE_OPTIONS,
  COUPON_TARGET_AUDIENCE_LABELS,
  USER_COUPON_STATUS_LABELS,
  formatCouponBenefit,
  formatKstDateTimeShort,
  generateRandomCouponCode,
  type CouponApplyScope,
  type CouponDiscountType,
  type CouponIssueType,
  type CouponTargetAudience,
  type CouponValidityType,
  type UserCouponStatus,
} from '@/lib/coupon'
import {
  Ticket,
  Plus,
  Search,
  RefreshCw,
  Pencil,
  Copy,
  Send,
  History,
  Trash2,
  Archive,
  X,
  Loader2,
  Wand2,
  ExternalLink,
  Check,
} from 'lucide-react'

interface AdminCouponItem {
  id: string
  name: string
  code: string | null
  description: string | null
  discount_type: CouponDiscountType
  discount_value: number
  max_discount_amount: number | null
  min_order_amount: number
  issue_type: CouponIssueType
  target_audience: CouponTargetAudience
  apply_scope: CouponApplyScope
  applicable_product_ids: string[]
  applicable_product_types: string[]
  allow_sale_overlap: boolean
  allow_bundle: boolean
  allow_addon: boolean
  total_quantity: number | null
  per_user_limit: number
  validity_type: CouponValidityType
  starts_at: string | null
  ends_at: string | null
  valid_days: number | null
  restore_on_full_cancel: boolean
  is_active: boolean
  is_archived: boolean
  campaign_tag: string | null
  created_at: string
  displayStatus: 'active' | 'scheduled' | 'expired' | 'inactive' | 'archived'
  stats: {
    issuedCount: number
    usedCount: number
    reservedCount: number
    remainingQuantity: number | null
    orderCount: number
    totalDiscountAmount: number
    totalOrderAmount: number
    firstPurchaseUsedCount: number
    repurchaseUsedCount: number
  }
}

interface ProductOptionItem {
  id: string
  name: string
  price: number
  sale_price: number | null
  is_sale_active: boolean
  type: string
  is_active: boolean
}

interface MemberCandidate {
  id: string
  name: string | null
  email: string | null
  validOrderCount: number
  purchaseSegment: 'none' | 'first' | 'repeat'
  accountStatus: 'active' | 'withdrawn'
}

interface CouponFormState {
  name: string
  code: string
  description: string
  discount_type: CouponDiscountType
  discount_value: string
  max_discount_amount: string
  min_order_amount: string
  issue_type: CouponIssueType
  target_audience: CouponTargetAudience
  apply_scope: CouponApplyScope
  applicable_product_ids: string[]
  applicable_product_types: string[]
  allow_sale_overlap: boolean
  allow_bundle: boolean
  allow_addon: boolean
  total_quantity: string
  per_user_limit: string
  validity_type: CouponValidityType
  starts_at: string
  ends_at: string
  valid_days: string
  restore_on_full_cancel: boolean
  is_active: boolean
  campaign_tag: string
}

const EMPTY_FORM: CouponFormState = {
  name: '',
  code: '',
  description: '',
  discount_type: 'fixed',
  discount_value: '3000',
  max_discount_amount: '',
  min_order_amount: '0',
  issue_type: 'code',
  target_audience: 'member',
  apply_scope: 'all',
  applicable_product_ids: [],
  applicable_product_types: [],
  allow_sale_overlap: false,
  allow_bundle: false,
  allow_addon: false,
  total_quantity: '',
  per_user_limit: '1',
  validity_type: 'fixed_period',
  starts_at: '',
  ends_at: '',
  valid_days: '30',
  restore_on_full_cancel: true,
  is_active: true,
  campaign_tag: '',
}

const STATUS_BADGE: Record<AdminCouponItem['displayStatus'], { label: string; cls: string }> = {
  active: { label: '활성', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  scheduled: { label: '예약', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/30' },
  expired: { label: '만료', cls: 'bg-amber-500/20 text-amber-200 border-amber-500/30' },
  inactive: { label: '비활성', cls: 'bg-white/10 text-white/55 border-white/15' },
  archived: { label: '보관', cls: 'bg-white/5 text-white/40 border-white/10' },
}

export default function AdminCouponsPage() {
  const [coupons, setCoupons] = useState<AdminCouponItem[]>([])
  const [products, setProducts] = useState<ProductOptionItem[]>([])
  const [summary, setSummary] = useState({
    totalCoupons: 0,
    activeCoupons: 0,
    usedOrders: 0,
    totalDiscountAmount: 0,
    actualPurchaseAmount: 0,
    firstPurchaseUsed: 0,
    repurchaseUsed: 0,
  })
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')

  // 생성/수정 모달
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<CouponFormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // 회원 직접 발급 모달
  const [issueModalCoupon, setIssueModalCoupon] = useState<AdminCouponItem | null>(null)
  const [members, setMembers] = useState<MemberCandidate[]>([])
  const [memberSearch, setMemberSearch] = useState('')
  const [onlyRepurchaseMembers, setOnlyRepurchaseMembers] = useState(false)
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([])
  const [issueMemo, setIssueMemo] = useState('')
  const [sendIssueEmail, setSendIssueEmail] = useState(false)
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null)
  const [issuing, setIssuing] = useState(false)
  const [loadingMembers, setLoadingMembers] = useState(false)
  const [memberLoadError, setMemberLoadError] = useState<string | null>(null)

  // 발급/사용 내역 모달
  const [historyModalCoupon, setHistoryModalCoupon] = useState<AdminCouponItem | null>(null)
  const [historyData, setHistoryData] = useState<{ issuances: any[]; redemptions: any[] } | null>(null)
  const [loadingHistory, setLoadingHistory] = useState(false)

  const fetchCoupons = useCallback(async () => {
    try {
      setLoading(true)
      const params = new URLSearchParams()
      if (search.trim()) params.set('search', search.trim())
      if (statusFilter !== 'all') params.set('status', statusFilter)
      const res = await authFetch(`/api/admin/coupons?${params.toString()}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '쿠폰 목록을 불러오지 못했습니다.')
      }
      setCoupons(json.coupons || [])
      if (json.summary) setSummary(json.summary)
      if (Array.isArray(json.products)) setProducts(json.products)
    } catch (err: any) {
      alert(err?.message || '쿠폰 목록 조회 오류')
    } finally {
      setLoading(false)
    }
  }, [search, statusFilter])

  useEffect(() => {
    fetchCoupons()
  }, [fetchCoupons])

  const openCreateModal = () => {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setFormError(null)
    setFormOpen(true)
  }

  const openEditModal = (c: AdminCouponItem) => {
    setEditingId(c.id)
    setForm({
      name: c.name,
      code: c.code || '',
      description: c.description || '',
      discount_type: c.discount_type,
      discount_value: String(c.discount_value),
      max_discount_amount: c.max_discount_amount ? String(c.max_discount_amount) : '',
      min_order_amount: String(c.min_order_amount || 0),
      issue_type: c.issue_type,
      target_audience: c.target_audience,
      apply_scope: c.apply_scope,
      applicable_product_ids: c.applicable_product_ids || [],
      applicable_product_types: c.applicable_product_types || [],
      allow_sale_overlap: c.allow_sale_overlap,
      allow_bundle: c.allow_bundle,
      allow_addon: c.allow_addon,
      total_quantity: c.total_quantity ? String(c.total_quantity) : '',
      per_user_limit: String(c.per_user_limit || 1),
      validity_type: c.validity_type,
      starts_at: isoToKstDateTimeLocal(c.starts_at),
      ends_at: isoToKstDateTimeLocal(c.ends_at),
      valid_days: c.valid_days ? String(c.valid_days) : '30',
      restore_on_full_cancel: c.restore_on_full_cancel,
      is_active: c.is_active,
      campaign_tag: c.campaign_tag || '',
    })
    setFormError(null)
    setFormOpen(true)
  }

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setFormError(null)
    try {
      const payload = {
        name: form.name.trim(),
        code: form.code.trim() || null,
        description: form.description.trim() || null,
        discount_type: form.discount_type,
        discount_value: Number(form.discount_value),
        max_discount_amount:
          form.discount_type === 'percent' && form.max_discount_amount.trim()
            ? Number(form.max_discount_amount)
            : null,
        min_order_amount: form.min_order_amount.trim() ? Number(form.min_order_amount) : 0,
        issue_type: form.issue_type,
        target_audience: form.issue_type === 'code' ? form.target_audience : 'member',
        apply_scope: form.apply_scope,
        applicable_product_ids: form.apply_scope === 'products' ? form.applicable_product_ids : [],
        applicable_product_types: form.apply_scope === 'product_types' ? form.applicable_product_types : [],
        allow_sale_overlap: form.allow_sale_overlap,
        allow_bundle: form.allow_bundle,
        allow_addon: form.allow_addon,
        total_quantity: form.total_quantity.trim() ? Number(form.total_quantity) : null,
        per_user_limit: form.per_user_limit.trim() ? Number(form.per_user_limit) : 1,
        validity_type: form.validity_type,
        starts_at: form.validity_type === 'fixed_period' ? kstDateTimeLocalToIso(form.starts_at) : null,
        ends_at: form.validity_type === 'fixed_period' ? kstDateTimeLocalToIso(form.ends_at) : null,
        valid_days: form.validity_type === 'days_after_issue' ? Number(form.valid_days) : null,
        restore_on_full_cancel: form.restore_on_full_cancel,
        is_active: form.is_active,
        campaign_tag: form.campaign_tag.trim() || null,
      }

      const url = editingId ? `/api/admin/coupons/${editingId}` : '/api/admin/coupons'
      const method = editingId ? 'PATCH' : 'POST'
      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '쿠폰 저장에 실패했습니다.')
      }
      setFormOpen(false)
      await fetchCoupons()
    } catch (err: any) {
      setFormError(err?.message || '쿠폰 저장 중 오류가 발생했습니다.')
    } finally {
      setSaving(false)
    }
  }

  const handleToggleActive = async (c: AdminCouponItem) => {
    const res = await authFetch(`/api/admin/coupons/${c.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quickAction: 'toggle_active', is_active: !c.is_active }),
    })
    const json = await res.json().catch(() => null)
    if (!res.ok || !json?.ok) {
      alert(json?.message || '상태 변경에 실패했습니다.')
      return
    }
    await fetchCoupons()
  }

  const handleDuplicate = async (c: AdminCouponItem) => {
    if (!confirm(`"${c.name}" 쿠폰을 복제하시겠습니까? (복제본은 비활성 상태로 생성됩니다)`)) return
    const res = await authFetch(`/api/admin/coupons/${c.id}/duplicate`, { method: 'POST' })
    const json = await res.json().catch(() => null)
    if (!res.ok || !json?.ok) {
      alert(json?.message || '쿠폰 복제에 실패했습니다.')
      return
    }
    await fetchCoupons()
  }

  const handleArchiveOrDelete = async (c: AdminCouponItem) => {
    const hasHistory = c.stats.issuedCount > 0 || c.stats.usedCount > 0 || c.stats.reservedCount > 0
    if (hasHistory) {
      if (!confirm(`"${c.name}" 쿠폰은 발급/사용 이력이 있어 영구 삭제 대신 보관 처리됩니다. 보관하시겠습니까?`)) return
      const res = await authFetch(`/api/admin/coupons/${c.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quickAction: 'archive' }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) alert(json?.message || '보관 처리에 실패했습니다.')
      else await fetchCoupons()
      return
    }

    if (!confirm(`"${c.name}" 쿠폰을 삭제하시겠습니까?`)) return
    const res = await authFetch(`/api/admin/coupons/${c.id}`, { method: 'DELETE' })
    const json = await res.json().catch(() => null)
    if (!res.ok || !json?.ok) alert(json?.message || '삭제에 실패했습니다.')
    else await fetchCoupons()
  }

  const fetchMemberCandidates = useCallback(async () => {
    setLoadingMembers(true)
    setMemberLoadError(null)
    try {
      const res = await authFetch('/api/admin/members?status=active', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '회원 목록을 불러오지 못했습니다.')
      }
      const rawList = Array.isArray(json.items)
        ? json.items
        : Array.isArray(json.members)
        ? json.members
        : []
      setMembers(
        rawList.map((m: any) => ({
          id: String(m.id),
          name: typeof m.name === 'string' && m.name.trim() ? m.name.trim() : null,
          email: typeof m.email === 'string' && m.email.trim() ? m.email.trim() : null,
          validOrderCount: Number(m.validOrderCount ?? m.paidOrderCount ?? 0),
          purchaseSegment: m.purchaseSegment || 'none',
          accountStatus: m.accountStatus === 'withdrawn' ? 'withdrawn' : 'active',
        }))
      )
    } catch (err: any) {
      setMembers([])
      setMemberLoadError(err?.message || '회원 목록 조회 중 서버 오류가 발생했습니다.')
    } finally {
      setLoadingMembers(false)
    }
  }, [])

  const openIssueModal = async (c: AdminCouponItem) => {
    setIssueModalCoupon(c)
    setSelectedUserIds([])
    setIssueMemo('')
    setSendIssueEmail(false)
    setMemberSearch('')
    setOnlyRepurchaseMembers(c.issue_type === 'repurchase')
    await fetchMemberCandidates()
  }

  const handleCopyCouponCode = async (couponId: string, code: string) => {
    const ok = await copyTextToClipboard(code)
    if (ok) {
      setCopiedCodeId(couponId)
      setTimeout(() => {
        setCopiedCodeId((cur) => (cur === couponId ? null : cur))
      }, 2000)
    }
  }

  const handleIssueSubmit = async () => {
    if (!issueModalCoupon || selectedUserIds.length === 0) return
    setIssuing(true)
    try {
      const res = await authFetch(`/api/admin/coupons/${issueModalCoupon.id}/issue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userIds: selectedUserIds,
          issueSource: issueModalCoupon.issue_type === 'repurchase' ? 'repurchase' : 'direct',
          memo: issueMemo.trim() || null,
          sendEmail: sendIssueEmail,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '쿠폰 발급에 실패했습니다.')
      }
      const emailSummary = json.emailResult
        ? `\n이메일 안내: 발송 ${json.emailResult.sentCount}건${json.emailResult.failedCount > 0 ? `, 실패 ${json.emailResult.failedCount}건` : ''}${json.emailResult.skippedCount > 0 ? `, 제외 ${json.emailResult.skippedCount}건` : ''}`
        : ''
      alert(`발급 완료: ${json.issuedCount}명 발급 (${json.skippedCount}명 이미 보유로 제외)${emailSummary}`)
      setIssueModalCoupon(null)
      await fetchCoupons()
    } catch (err: any) {
      alert(err?.message || '쿠폰 발급 중 오류가 발생했습니다.')
    } finally {
      setIssuing(false)
    }
  }

  const openHistoryModal = async (c: AdminCouponItem) => {
    setHistoryModalCoupon(c)
    setHistoryData(null)
    setLoadingHistory(true)
    try {
      const res = await authFetch(`/api/admin/coupons/${c.id}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.ok) {
        setHistoryData({
          issuances: json.issuances || [],
          redemptions: json.redemptions || [],
        })
      }
    } finally {
      setLoadingHistory(false)
    }
  }

  const getMemberIneligibleReason = (m: MemberCandidate, coupon: AdminCouponItem | null): string | null => {
    if (!coupon) return null
    if (m.accountStatus === 'withdrawn') return '탈퇴한 회원'
    if (coupon.issue_type === 'first_purchase' && m.validOrderCount >= 1) {
      return '첫 구매 전용 쿠폰 (구매 이력 있음)'
    }
    if (coupon.issue_type === 'repurchase' && m.validOrderCount < 1) {
      return '재구매 전용 쿠폰 (구매 이력 없음)'
    }
    return null
  }

  const normalizedMemberSearch = memberSearch.trim().toLowerCase()
  const filteredMembers = members.filter((m) => {
    if (onlyRepurchaseMembers && m.validOrderCount < 1) return false
    if (normalizedMemberSearch) {
      const hay = `${m.name || ''} ${m.email || ''}`.toLowerCase()
      return hay.includes(normalizedMemberSearch)
    }
    return true
  })

  return (
    <div className="p-6 md:p-10 space-y-8 text-white">
      {/* 헤더 */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs tracking-[0.25em] uppercase text-[var(--accent-gold)]/70 mb-1">
            MARKETING & PROMOTION
          </p>
          <h1 className="text-2xl md:text-3xl font-bold flex items-center gap-2.5">
            <Ticket className="w-7 h-7 text-[var(--accent-gold)]" />
            쿠폰 관리
          </h1>
          <p className="text-sm text-white/55 mt-1">
            신규 가입, 첫 구매, 재구매, 이벤트 코드 및 특정 회원 대상 쿠폰을 생성하고 발급·사용 현황을 관리합니다.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={fetchCoupons}
            className="px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            새로고침
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2.5 rounded-xl bg-[var(--accent-gold)] text-[#160B24] font-bold text-sm hover:brightness-110 flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            새 쿠폰 만들기
          </button>
        </div>
      </div>

      {/* 상단 통계 카드 */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4">
          <p className="text-xs text-white/50">전체 / 활성 쿠폰</p>
          <p className="text-xl font-bold mt-1">
            {summary.totalCoupons}개 <span className="text-sm text-emerald-300 font-semibold">/ {summary.activeCoupons}개</span>
          </p>
        </div>
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4">
          <p className="text-xs text-white/50">쿠폰 사용 주문</p>
          <p className="text-xl font-bold mt-1">{summary.usedOrders.toLocaleString()}건</p>
        </div>
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4">
          <p className="text-xs text-white/50">총 쿠폰 할인 누계</p>
          <p className="text-xl font-bold text-[var(--accent-gold)] mt-1">
            {summary.totalDiscountAmount.toLocaleString()}원
          </p>
        </div>
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4">
          <p className="text-xs text-white/50">쿠폰 주문 실결제액</p>
          <p className="text-xl font-bold mt-1">{summary.actualPurchaseAmount.toLocaleString()}원</p>
        </div>
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 col-span-2 lg:col-span-1">
          <p className="text-xs text-white/50">첫 구매 / 재구매 사용</p>
          <p className="text-xl font-bold mt-1">
            {summary.firstPurchaseUsed}건 <span className="text-white/40">/</span> {summary.repurchaseUsed}건
          </p>
        </div>
      </div>

      {/* 검색 및 상태 필터 */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="쿠폰 이름, 쿠폰 코드, 설명, 캠페인 태그 검색..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-white/35 focus:outline-none focus:border-[var(--accent-gold)]/60"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { value: 'all', label: '전체' },
            { value: 'active', label: '활성' },
            { value: 'scheduled', label: '예약' },
            { value: 'expired', label: '만료' },
            { value: 'inactive', label: '비활성' },
            { value: 'archived', label: '보관' },
          ].map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setStatusFilter(tab.value)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                statusFilter === tab.value
                  ? 'bg-[var(--accent-gold)]/20 text-[var(--accent-gold)] border-[var(--accent-gold)]/50'
                  : 'bg-white/5 text-white/60 border-white/10 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 쿠폰 목록 */}
      <div className="rounded-2xl bg-white/[0.03] border border-white/10 overflow-hidden">
        {loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-white/55">
            <Loader2 className="w-5 h-5 animate-spin text-[var(--accent-gold)]" />
            <span className="text-sm">쿠폰 목록을 불러오는 중입니다...</span>
          </div>
        ) : coupons.length === 0 ? (
          <div className="py-16 text-center text-white/50 text-sm">
            조건에 맞는 쿠폰이 없습니다. 상단의 &ldquo;새 쿠폰 만들기&rdquo; 버튼으로 첫 쿠폰을 등록해 보세요.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/[0.04] text-white/60 border-b border-white/10">
                <tr>
                  <th className="py-3.5 px-4">쿠폰명 / 코드</th>
                  <th className="py-3.5 px-3">할인 혜택</th>
                  <th className="py-3.5 px-3">발급 방식 / 대상</th>
                  <th className="py-3.5 px-3">사용 기간</th>
                  <th className="py-3.5 px-3">발급 · 사용 · 예약 · 잔여</th>
                  <th className="py-3.5 px-3">할인 누계</th>
                  <th className="py-3.5 px-3">상태</th>
                  <th className="py-3.5 px-4 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {coupons.map((c) => {
                  const badge = STATUS_BADGE[c.displayStatus]
                  const hasHistory =
                    c.stats.issuedCount > 0 || c.stats.usedCount > 0 || c.stats.reservedCount > 0
                  return (
                    <tr key={c.id} className="hover:bg-white/[0.02]">
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-white text-sm">{c.name}</p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          {c.code && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 font-mono text-[11px] text-[var(--accent-gold)]">
                              <span>{c.code}</span>
                              <button
                                type="button"
                                onClick={() => handleCopyCouponCode(c.id, c.code!)}
                                className="ml-0.5 px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-sans text-white/85 transition-colors"
                                title="쿠폰 코드 복사"
                              >
                                {copiedCodeId === c.id ? '복사됨' : '복사'}
                              </button>
                            </span>
                          )}
                          {c.campaign_tag && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 text-[10px]">
                              #{c.campaign_tag}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <p className="font-bold text-[var(--accent-gold)]">
                          {formatCouponBenefit(c.discount_type, c.discount_value, c.max_discount_amount)}
                        </p>
                        {c.min_order_amount > 0 && (
                          <p className="text-[11px] text-white/50 mt-0.5">
                            최소 {c.min_order_amount.toLocaleString()}원
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-3">
                        <p className="text-white/90">{COUPON_ISSUE_TYPE_LABELS[c.issue_type]}</p>
                        <p className="text-[11px] text-white/50 mt-0.5">
                          {COUPON_TARGET_AUDIENCE_LABELS[c.target_audience]} · {COUPON_APPLY_SCOPE_LABELS[c.apply_scope]}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 text-white/75">
                        {c.validity_type === 'days_after_issue' ? (
                          <span>발급일로부터 {c.valid_days}일</span>
                        ) : c.starts_at || c.ends_at ? (
                          <div className="space-y-0.5">
                            <p>{c.starts_at ? formatKstDateTimeShort(c.starts_at) : '제한 없음'} ~</p>
                            <p>{c.ends_at ? formatKstDateTimeShort(c.ends_at) : '제한 없음'}</p>
                          </div>
                        ) : (
                          <span>상시 사용</span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-white/80">
                        <p>
                          발급 <strong>{c.stats.issuedCount}</strong> · 사용 <strong>{c.stats.usedCount}</strong> · 대기{' '}
                          <strong className="text-amber-200">{c.stats.reservedCount}</strong>
                        </p>
                        <p className="text-[11px] text-white/50 mt-0.5">
                          잔여:{' '}
                          {c.stats.remainingQuantity === null
                            ? '무제한'
                            : `${c.stats.remainingQuantity} / ${c.total_quantity}`}
                        </p>
                      </td>
                      <td className="py-3.5 px-3">
                        <p className="font-semibold text-white">{c.stats.totalDiscountAmount.toLocaleString()}원</p>
                        <p className="text-[11px] text-white/50">{c.stats.orderCount}건 주문</p>
                      </td>
                      <td className="py-3.5 px-3">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(c)}
                          disabled={c.is_archived}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badge.cls} disabled:opacity-50`}
                          title="클릭하여 활성/비활성 전환"
                        >
                          {badge.label}
                        </button>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            className="group relative p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white/80"
                            title="수정"
                            aria-label="쿠폰 수정"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#120720] border border-white/15 px-2 py-0.5 text-[10px] text-white opacity-0 group-hover:opacity-100 transition-opacity shadow-lg z-20">
                              수정
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDuplicate(c)}
                            className="group relative p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white/80"
                            title="복제"
                            aria-label="쿠폰 복제"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#120720] border border-white/15 px-2 py-0.5 text-[10px] text-white opacity-0 group-hover:opacity-100 transition-opacity shadow-lg z-20">
                              복제
                            </span>
                          </button>
                          {!c.is_archived && c.is_active && (
                            <button
                              type="button"
                              onClick={() => openIssueModal(c)}
                              className="group relative inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent-gold)]/15 hover:bg-[var(--accent-gold)]/25 border border-[var(--accent-gold)]/30 text-[var(--accent-gold)] text-[11px] font-semibold whitespace-nowrap"
                              title="쿠폰 발급"
                              aria-label="쿠폰 발급"
                            >
                              <Send className="w-3 h-3" />
                              <span>쿠폰 발급</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openHistoryModal(c)}
                            className="group relative p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white/80"
                            title="발급·사용 내역"
                            aria-label="발급·사용 내역"
                          >
                            <History className="w-3.5 h-3.5" />
                            <span className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#120720] border border-white/15 px-2 py-0.5 text-[10px] text-white opacity-0 group-hover:opacity-100 transition-opacity shadow-lg z-20">
                              발급·사용 내역
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleArchiveOrDelete(c)}
                            className="group relative p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300"
                            title={hasHistory ? '보관 처리' : '삭제'}
                            aria-label={hasHistory ? '쿠폰 보관 처리' : '쿠폰 삭제'}
                          >
                            {hasHistory ? <Archive className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                            <span className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#120720] border border-white/15 px-2 py-0.5 text-[10px] text-white opacity-0 group-hover:opacity-100 transition-opacity shadow-lg z-20">
                              {hasHistory ? '보관' : '삭제'}
                            </span>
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

      {/* 생성 / 수정 모달 */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-3xl bg-[#190C2B] border border-[var(--accent-gold)]/25 p-6 md:p-8 space-y-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <h2 className="text-xl font-bold">{editingId ? '쿠폰 수정' : '새 쿠폰 만들기'}</h2>
              <button type="button" onClick={() => setFormOpen(false)} className="text-white/60 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {editingId && (
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-100/90 leading-relaxed break-keep">
                <strong>안내:</strong> 쿠폰 수정 시 아직 사용하지 않은 기존 발급 쿠폰의 할인 혜택 및 적용 조건도 함께 변경됩니다.
                (기존 발급 쿠폰의 만료일과 이미 결제 완료된 과거 주문 기록은 변경되지 않습니다.)
                기존 조건을 그대로 두고 새 조건의 쿠폰을 운영하시려면 목록의 <strong>복제</strong> 기능을 활용해 주세요.
              </div>
            )}

            {formError && (
              <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-sm text-rose-200">
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveCoupon} className="space-y-5 text-sm">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-white/70 mb-1.5">쿠폰 이름 *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="예: 신규 회원가입 환영 3,000원 쿠폰"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-white/70 mb-1.5">
                    쿠폰 코드 {form.issue_type === 'code' ? '*' : '(선택)'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={form.code}
                      onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                      placeholder="예: WELCOME2026"
                      className="flex-1 px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, code: generateRandomCouponCode('BDH') })}
                      className="px-3 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs flex items-center gap-1 shrink-0"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      자동 생성
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs text-white/70 mb-1.5">쿠폰 설명 (선택)</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="고객 마이페이지에 표시될 안내 문구"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white"
                />
              </div>

              {/* 할인 설정 */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-2xl bg-white/[0.03] border border-white/10">
                <div>
                  <label className="block text-xs text-white/70 mb-1.5">할인 방식 *</label>
                  <select
                    value={form.discount_type}
                    onChange={(e) => setForm({ ...form, discount_type: e.target.value as CouponDiscountType })}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#120720] border border-white/15 text-white"
                  >
                    <option value="fixed">정액 할인 (원)</option>
                    <option value="percent">정률 할인 (%)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-white/70 mb-1.5">
                    {form.discount_type === 'fixed' ? '할인 금액 (원) *' : '할인율 (1~100%) *'}
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={form.discount_type === 'percent' ? 100 : undefined}
                    value={form.discount_value}
                    onChange={(e) => setForm({ ...form, discount_value: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-white/70 mb-1.5">
                    {form.discount_type === 'percent' ? '최대 할인 금액 (원, 선택)' : '최소 구매 금액 (원)'}
                  </label>
                  {form.discount_type === 'percent' ? (
                    <input
                      type="number"
                      min={1}
                      value={form.max_discount_amount}
                      onChange={(e) => setForm({ ...form, max_discount_amount: e.target.value })}
                      placeholder="제한 없음"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white"
                    />
                  ) : (
                    <input
                      type="number"
                      min={0}
                      value={form.min_order_amount}
                      onChange={(e) => setForm({ ...form, min_order_amount: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white"
                    />
                  )}
                </div>
                {form.discount_type === 'percent' && (
                  <div className="md:col-span-3">
                    <label className="block text-xs text-white/70 mb-1.5">최소 구매 금액 (원, 0=제한 없음)</label>
                    <input
                      type="number"
                      min={0}
                      value={form.min_order_amount}
                      onChange={(e) => setForm({ ...form, min_order_amount: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white"
                    />
                  </div>
                )}
              </div>

              {/* 발급 방식 & 대상 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-white/70 mb-1.5">쿠폰 발급 방식 *</label>
                  <select
                    value={form.issue_type}
                    onChange={(e) => {
                      const next = e.target.value as CouponIssueType
                      setForm({
                        ...form,
                        issue_type: next,
                        target_audience: next === 'code' ? form.target_audience : 'member',
                      })
                    }}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#120720] border border-white/15 text-white"
                  >
                    {Object.entries(COUPON_ISSUE_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-white/70 mb-1.5">사용 대상</label>
                  <select
                    value={form.issue_type === 'code' ? form.target_audience : 'member'}
                    disabled={form.issue_type !== 'code'}
                    onChange={(e) => {
                      const aud = e.target.value as CouponTargetAudience
                      setForm({
                        ...form,
                        target_audience: aud,
                        validity_type: aud === 'all' ? 'fixed_period' : form.validity_type,
                      })
                    }}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#120720] border border-white/15 text-white disabled:opacity-50"
                  >
                    <option value="member">회원 전용</option>
                    {form.issue_type === 'code' && <option value="all">회원 · 비회원 공용</option>}
                  </select>
                  {form.target_audience === 'all' && form.issue_type === 'code' && (
                    <p className="text-[11px] text-amber-200/80 mt-1">
                      ※ 비회원 공용 쿠폰은 전체 사용 수량 제한을 설정해 관리하는 것을 권장합니다.
                    </p>
                  )}
                </div>
              </div>

              {/* 적용 상품 범위 */}
              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
                <label className="block text-xs text-white/70">쿠폰 적용 상품 범위</label>
                <div className="flex flex-wrap gap-2">
                  {(['all', 'products', 'product_types'] as CouponApplyScope[]).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => setForm({ ...form, apply_scope: sc })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                        form.apply_scope === sc
                          ? 'bg-[var(--accent-gold)]/20 text-[var(--accent-gold)] border-[var(--accent-gold)]/50'
                          : 'bg-white/5 text-white/60 border-white/10'
                      }`}
                    >
                      {COUPON_APPLY_SCOPE_LABELS[sc]}
                    </button>
                  ))}
                </div>

                {form.apply_scope === 'products' && (
                  <div className="max-h-44 overflow-y-auto space-y-1.5 pt-2 border-t border-white/10">
                    {products.map((p) => {
                      const checked = form.applicable_product_ids.includes(p.id)
                      return (
                        <label key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] cursor-pointer text-xs">
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...form.applicable_product_ids, p.id]
                                  : form.applicable_product_ids.filter((id) => id !== p.id)
                                setForm({ ...form, applicable_product_ids: next })
                              }}
                              className="accent-[#D4B2A7]"
                            />
                            <span className="text-white">{p.name}</span>
                            {!p.is_active && <span className="text-rose-300 text-[10px]">(비활성)</span>}
                          </span>
                          <span className="text-white/55">{Number(p.price || 0).toLocaleString()}원</span>
                        </label>
                      )
                    })}
                  </div>
                )}

                {form.apply_scope === 'product_types' && (
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-white/10">
                    {COUPON_PRODUCT_TYPE_OPTIONS.map((opt) => {
                      const checked = form.applicable_product_types.includes(opt.value)
                      return (
                        <label key={opt.value} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...form.applicable_product_types, opt.value]
                                : form.applicable_product_types.filter((t) => t !== opt.value)
                              setForm({ ...form, applicable_product_types: next })
                            }}
                            className="accent-[#D4B2A7]"
                          />
                          {opt.label}
                        </label>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* 유효기간 방식 (충돌 방지: 기간 고정 vs 발급일 기준 중 택1) */}
              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs text-white/70">유효기간 방식</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, validity_type: 'fixed_period' })}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold border ${
                        form.validity_type === 'fixed_period'
                          ? 'bg-[var(--accent-gold)]/20 text-[var(--accent-gold)] border-[var(--accent-gold)]/50'
                          : 'bg-white/5 text-white/60 border-white/10'
                      }`}
                    >
                      기간 고정 (시작일~종료일)
                    </button>
                    <button
                      type="button"
                      disabled={form.target_audience === 'all'}
                      onClick={() => setForm({ ...form, validity_type: 'days_after_issue' })}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold border disabled:opacity-40 ${
                        form.validity_type === 'days_after_issue'
                          ? 'bg-[var(--accent-gold)]/20 text-[var(--accent-gold)] border-[var(--accent-gold)]/50'
                          : 'bg-white/5 text-white/60 border-white/10'
                      }`}
                    >
                      발급일 기준 N일
                    </button>
                  </div>
                </div>

                {form.validity_type === 'fixed_period' ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs text-white/60 mb-1">사용 시작일 (KST, 선택)</label>
                      <AdminDateTimeInput
                        value={form.starts_at}
                        onChange={(e) => setForm({ ...form, starts_at: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-white/60 mb-1">사용 종료일 (KST, 선택)</label>
                      <AdminDateTimeInput
                        value={form.ends_at}
                        onChange={(e) => setForm({ ...form, ends_at: e.target.value })}
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs text-white/60 mb-1">발급일로부터 사용 가능 일수 *</label>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={form.valid_days}
                      onChange={(e) => setForm({ ...form, valid_days: e.target.value })}
                      className="w-40 px-3.5 py-2 rounded-xl bg-white/5 border border-white/15 text-white"
                    />{' '}
                    <span className="text-xs text-white/60 ml-1">일 (기존 발급분 만료일은 유지되며 신규 발급분부터 적용)</span>
                  </div>
                )}
              </div>

              {/* 수량 및 정책 옵션 */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-white/70 mb-1.5">총 발급/사용 가능 수량 (비우면 무제한)</label>
                  <input
                    type="number"
                    min={1}
                    value={form.total_quantity}
                    onChange={(e) => setForm({ ...form, total_quantity: e.target.value })}
                    placeholder="무제한"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-white/70 mb-1.5">회원별 사용 가능 횟수 *</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={form.per_user_limit}
                    onChange={(e) => setForm({ ...form, per_user_limit: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-white/70 mb-1.5">캠페인 태그 (선택, CRM/SNS 연동용)</label>
                  <input
                    type="text"
                    value={form.campaign_tag}
                    onChange={(e) => setForm({ ...form, campaign_tag: e.target.value })}
                    placeholder="예: christmas_2026"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-4 rounded-2xl bg-white/[0.03] border border-white/10 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.allow_sale_overlap}
                    onChange={(e) => setForm({ ...form, allow_sale_overlap: e.target.checked })}
                    className="accent-[#D4B2A7]"
                  />
                  기존 상품 기간 할인과 중복 적용 허용 (기본 OFF)
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.allow_bundle}
                    onChange={(e) => setForm({ ...form, allow_bundle: e.target.checked })}
                    className="accent-[#D4B2A7]"
                  />
                  묶음 상품 적용 허용 (기본 OFF)
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.allow_addon}
                    onChange={(e) => setForm({ ...form, allow_addon: e.target.checked })}
                    className="accent-[#D4B2A7]"
                  />
                  추가 구매 상품 적용 허용 (기본 OFF)
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.restore_on_full_cancel}
                    onChange={(e) => setForm({ ...form, restore_on_full_cancel: e.target.checked })}
                    className="accent-[#D4B2A7]"
                  />
                  전체 취소·전액 환불 시 유효기간 잔여 쿠폰 복원 (기본 ON)
                </label>
                <label className="flex items-center gap-2 cursor-pointer sm:col-span-2 pt-1 border-t border-white/10">
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                    className="accent-[#D4B2A7]"
                  />
                  <span className="font-semibold text-[var(--accent-gold)]">쿠폰 활성화 (즉시 사용/발급 가능)</span>
                </label>
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-white/15 text-white/70 hover:bg-white/5"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-6 py-2.5 rounded-xl bg-[var(--accent-gold)] text-[#160B24] font-bold hover:brightness-110 disabled:opacity-50 flex items-center gap-1.5"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editingId ? '변경 사항 저장' : '쿠폰 생성하기'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 특정 회원 직접 발급 모달 */}
      {issueModalCoupon && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl max-h-[85vh] overflow-y-auto rounded-3xl bg-[#190C2B] border border-[var(--accent-gold)]/25 p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h2 className="text-lg font-bold">회원 직접 발급</h2>
                <p className="text-xs text-[var(--accent-gold)] mt-0.5">{issueModalCoupon.name}</p>
              </div>
              <button type="button" onClick={() => setIssueModalCoupon(null)} className="text-white/60 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="회원 이름 또는 이메일 검색..."
                className="flex-1 px-3.5 py-2 rounded-xl bg-white/5 border border-white/15 text-xs text-white"
              />
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyRepurchaseMembers}
                  onChange={(e) => setOnlyRepurchaseMembers(e.target.checked)}
                  className="accent-[#D4B2A7]"
                />
                구매 이력 회원만
              </label>
            </div>

            <div className="max-h-60 overflow-y-auto space-y-1.5 border border-white/10 rounded-xl p-2 bg-black/20">
              {loadingMembers ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-white/55">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-gold)]" />
                  <span>회원 목록을 불러오는 중입니다...</span>
                </div>
              ) : memberLoadError ? (
                <div className="py-6 px-4 text-center space-y-2.5">
                  <p className="text-xs text-rose-300">회원 목록 조회 오류: {memberLoadError}</p>
                  <button
                    type="button"
                    onClick={fetchMemberCandidates}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] text-white"
                  >
                    다시 불러오기
                  </button>
                </div>
              ) : filteredMembers.length === 0 ? (
                <div className="py-8 text-center text-xs text-white/50 space-y-1">
                  <p>
                    {normalizedMemberSearch
                      ? `"${memberSearch.trim()}" 검색 결과가 없습니다.`
                      : onlyRepurchaseMembers
                      ? '구매 이력이 있는 회원이 없습니다.'
                      : '등록된 활성 회원이 없습니다.'}
                  </p>
                  {onlyRepurchaseMembers && issueModalCoupon.issue_type !== 'repurchase' && (
                    <p className="text-[11px] text-white/40">
                      상단의 &ldquo;구매 이력 회원만&rdquo; 체크를 해제하면 전체 회원을 볼 수 있습니다.
                    </p>
                  )}
                </div>
              ) : (
                filteredMembers.map((m) => {
                  const ineligibleReason = getMemberIneligibleReason(m, issueModalCoupon)
                  const checked = selectedUserIds.includes(m.id)
                  return (
                    <label
                      key={m.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs ${
                        ineligibleReason
                          ? 'opacity-55 cursor-not-allowed bg-white/[0.02]'
                          : checked
                          ? 'bg-[var(--accent-gold)]/15 border border-[var(--accent-gold)]/40 cursor-pointer'
                          : 'hover:bg-white/5 cursor-pointer'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          disabled={Boolean(ineligibleReason)}
                          checked={checked}
                          onChange={(e) => {
                            if (ineligibleReason) return
                            setSelectedUserIds(
                              e.target.checked
                                ? [...selectedUserIds, m.id]
                                : selectedUserIds.filter((id) => id !== m.id)
                            )
                          }}
                          className="accent-[#D4B2A7] shrink-0"
                        />
                        <span className="font-medium text-white shrink-0">{m.name || '이름 미등록'}</span>
                        <span className="text-white/55 truncate">{m.email || '이메일 없음'}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {ineligibleReason && (
                          <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-200 text-[10px]">
                            {ineligibleReason}
                          </span>
                        )}
                        <span className="text-[11px] text-white/45">구매 {m.validOrderCount}건</span>
                      </span>
                    </label>
                  )
                })
              )}
            </div>

            <div>
              <label className="block text-xs text-white/60 mb-1">발급 메모 (선택)</label>
              <input
                type="text"
                value={issueMemo}
                onChange={(e) => setIssueMemo(e.target.value)}
                placeholder="예: 재구매 감사 이벤트 발급"
                className="w-full px-3.5 py-2 rounded-xl bg-white/5 border border-white/15 text-xs text-white"
              />
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-1.5">
              <label className="flex items-center gap-2 text-xs text-white/55 cursor-not-allowed">
                <input
                  type="checkbox"
                  checked={false}
                  disabled
                  readOnly
                  className="accent-[#D4B2A7] opacity-50"
                />
                <span className="font-semibold">고객에게 이메일로 쿠폰 발급 안내 보내기 (준비 중)</span>
              </label>
              <p className="text-[11px] text-amber-200/80 leading-relaxed pl-5 break-keep">
                ※ 광고성 이메일 수신 동의 관리(STEP 12 CRM · STEP 13 뉴스레터) 연동 전까지 프로모션 쿠폰 안내 이메일 발송은 서버에서 제한됩니다. 발급된 쿠폰은 회원 마이페이지 ‘나의 쿠폰’과 결제 페이지에서 즉시 확인·사용할 수 있습니다.
              </p>
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-white/60">선택된 회원: <strong className="text-[var(--accent-gold)]">{selectedUserIds.length}명</strong></span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setIssueModalCoupon(null)}
                  className="px-4 py-2 rounded-xl border border-white/15 text-xs text-white/70"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={issuing || selectedUserIds.length === 0}
                  onClick={handleIssueSubmit}
                  className="px-5 py-2 rounded-xl bg-[var(--accent-gold)] text-[#160B24] font-bold text-xs disabled:opacity-50 flex items-center gap-1.5"
                >
                  {issuing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  선택 회원에게 발급
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 발급 및 사용 내역 모달 */}
      {historyModalCoupon && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[85vh] overflow-y-auto rounded-3xl bg-[#190C2B] border border-[var(--accent-gold)]/25 p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h2 className="text-lg font-bold">발급 및 사용 내역</h2>
                <p className="text-xs text-[var(--accent-gold)] mt-0.5">{historyModalCoupon.name}</p>
              </div>
              <button type="button" onClick={() => setHistoryModalCoupon(null)} className="text-white/60 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {loadingHistory ? (
              <div className="py-12 text-center text-xs text-white/55">내역을 불러오는 중입니다...</div>
            ) : (
              <div className="space-y-6 text-xs">
                <div>
                  <h3 className="font-bold text-sm text-white mb-2">
                    사용 / 예약 내역 ({historyData?.redemptions.length || 0}건)
                  </h3>
                  {!historyData?.redemptions.length ? (
                    <p className="text-white/45 py-3">아직 사용 내역이 없습니다.</p>
                  ) : (
                    <div className="overflow-x-auto border border-white/10 rounded-xl">
                      <table className="w-full text-left">
                        <thead className="bg-white/5 text-white/60">
                          <tr>
                            <th className="py-2 px-3">주문번호</th>
                            <th className="py-2 px-3">고객</th>
                            <th className="py-2 px-3">할인액 / 실결제액</th>
                            <th className="py-2 px-3">상태</th>
                            <th className="py-2 px-3">일시</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {historyData.redemptions.map((r: any) => (
                            <tr key={r.id}>
                              <td className="py-2 px-3">
                                <Link
                                  href={`/admin/orders?search=${encodeURIComponent(r.merchantUid || '')}`}
                                  className="text-[var(--accent-gold)] hover:underline inline-flex items-center gap-1 font-mono"
                                >
                                  {r.merchantUid}
                                  <ExternalLink className="w-3 h-3" />
                                </Link>
                              </td>
                              <td className="py-2 px-3">
                                {r.customerName} ({r.customer_email || '-'})
                              </td>
                              <td className="py-2 px-3">
                                -{Number(r.discount_amount || 0).toLocaleString()}원 /{' '}
                                {Number(r.final_total_amount || 0).toLocaleString()}원
                              </td>
                              <td className="py-2 px-3">{r.status}</td>
                              <td className="py-2 px-3 text-white/55">
                                {formatKstDateTimeShort(r.confirmed_at || r.reserved_at)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="font-bold text-sm text-white mb-2">
                    회원 발급 내역 ({historyData?.issuances.length || 0}건)
                  </h3>
                  {!historyData?.issuances.length ? (
                    <p className="text-white/45 py-3">아직 개별 발급 내역이 없습니다.</p>
                  ) : (
                    <div className="overflow-x-auto border border-white/10 rounded-xl">
                      <table className="w-full text-left">
                        <thead className="bg-white/5 text-white/60">
                          <tr>
                            <th className="py-2 px-3">회원</th>
                            <th className="py-2 px-3">발급 경로</th>
                            <th className="py-2 px-3">상태</th>
                            <th className="py-2 px-3">이메일 안내</th>
                            <th className="py-2 px-3">발급일 / 만료일</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {historyData.issuances.map((it: any) => (
                            <tr key={it.id}>
                              <td className="py-2 px-3">
                                {it.memberName} ({it.memberEmail})
                              </td>
                              <td className="py-2 px-3">{it.issue_source}</td>
                              <td className="py-2 px-3">
                                {USER_COUPON_STATUS_LABELS[it.status as UserCouponStatus] || it.status}
                              </td>
                              <td className="py-2 px-3">
                                {it.emailStatus === 'accepted_by_provider' ? (
                                  <span className="text-emerald-300">발송 완료</span>
                                ) : it.emailStatus === 'failed' || it.emailStatus === 'retry_waiting' ? (
                                  <span className="text-rose-300">발송 실패</span>
                                ) : (
                                  <span className="text-white/40">미발송</span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-white/55">
                                {formatKstDateTimeShort(it.issued_at)} ~{' '}
                                {it.expires_at ? formatKstDateTimeShort(it.expires_at) : '제한 없음'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
