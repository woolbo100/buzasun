'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { authFetch } from '@/lib/auth-fetch'
import { resolveProductDetailHref } from '@/lib/product-catalog'
import {
  AFFILIATE_CHANNEL_LABELS,
  AFFILIATE_COMMISSION_STATUS_LABELS,
  AFFILIATE_PARTNER_STATUS_LABELS,
  AFFILIATE_SETTLEMENT_STATUS_LABELS,
  AFFILIATE_TAX_TYPE_LABELS,
  buildAffiliateReferralUrl,
  formatBpsToPercent,
  generateReferralCode,
  type AffiliateChannelType,
  type AffiliateCommissionBasis,
  type AffiliateCommissionStatus,
  type AffiliatePartnerStatus,
  type AffiliateSettlementStatus,
  type AffiliateSettingsConfig,
  type AffiliateTaxType,
} from '@/lib/affiliate'
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Handshake,
  Link2,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Save,
  Settings,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react'

type TabId = 'dashboard' | 'partners' | 'orders' | 'settlements' | 'settings'

interface ProductOption {
  id: string
  dbId: string
  slug: string
  name: string
  type: string
  price: number
  detailPath?: string
}

interface PartnerOverviewData {
  adminEmail: string
  brand: string
  migrationPending: boolean
  settings: AffiliateSettingsConfig
  products: ProductOption[]
  dashboard: {
    totalPartners: number
    activePartners: number
    totalClicks: number
    attributedOrders: number
    conversionRatePercent: number
    attributedSalesAmount: number
    pendingHoldCommission: number
    eligibleCommission: number
    paidCommission: number
    refundAdjustmentAmount: number
  }
  partnerStats: Array<{
    partnerId: string
    partnerName: string
    referralCode: string
    status: string
    clicks: number
    orders: number
    salesAmount: number
    pendingHoldCommission: number
    eligibleCommission: number
    paidCommission: number
  }>
  partners: Array<Record<string, any>>
  productRules: Array<Record<string, any>>
  commissions: Array<Record<string, any>>
  settlements: Array<Record<string, any>>
  adjustments: Array<Record<string, any>>
  syncEvents: Array<Record<string, any>>
}

function fmtWon(n: number | null | undefined): string {
  return `${Math.round(Number(n || 0)).toLocaleString('ko-KR')}원`
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function getDefaultSettlementMonth(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

export default function AdminPartnersPage() {
  const [tab, setTab] = useState<TabId>('dashboard')
  const [data, setData] = useState<PartnerOverviewData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // 대시보드 필터
  const [periodDays, setPeriodDays] = useState<string>('30')
  const [filterPartnerId, setFilterPartnerId] = useState<string>('')

  // 신규 파트너 등록 폼
  const [partnerForm, setPartnerForm] = useState({
    name: '',
    channelType: 'instagram' as AffiliateChannelType,
    channelUrl: '',
    contactEmail: '',
    contactPhone: '',
    referralCode: '',
    status: 'active' as AffiliatePartnerStatus,
    defaultRatePercent: '',
    taxType: 'pending_review' as AffiliateTaxType,
    withholdingRatePercent: '3.3',
    businessVatRatePercent: '10',
    payoutBankName: '',
    payoutAccountHolder: '',
    payoutAccountNumber: '',
    adminMemo: '',
  })

  // 기존 파트너 정보 수정 모달 상태 (신규 등록 폼과 완전 분리)
  const [editingPartner, setEditingPartner] = useState<Record<string, any> | null>(null)
  const [editModalError, setEditModalError] = useState<string | null>(null)
  const [editForm, setEditForm] = useState({
    name: '',
    channelType: 'instagram' as AffiliateChannelType,
    channelUrl: '',
    contactEmail: '',
    contactPhone: '',
    referralCode: '',
    status: 'active' as AffiliatePartnerStatus,
    defaultRatePercent: '',
    taxType: 'pending_review' as AffiliateTaxType,
    withholdingRatePercent: '',
    businessVatRatePercent: '10',
    payoutBankName: '',
    payoutAccountHolder: '',
    currentAccountMasked: '',
    newAccountNumber: '',
    adminMemo: '',
  })
  const [selectedLinkProductPath, setSelectedLinkProductPath] = useState<string>('/')

  // 상품별 수수료 규칙 폼
  const [ruleForm, setRuleForm] = useState({
    partnerId: '',
    productId: '',
    isExcluded: false,
    ratePercent: '30',
  })

  // 월별 정산 상태
  const [settlementMonth, setSettlementMonth] = useState<string>(getDefaultSettlementMonth())
  const [expandedSettlementId, setExpandedSettlementId] = useState<string | null>(null)
  const [payoutModalSettlement, setPayoutModalSettlement] = useState<Record<string, any> | null>(null)
  const [payoutForm, setPayoutForm] = useState({
    taxDocumentVerified: true,
    taxDocumentType: '원천징수영수증 / 세금계산서 확인',
    taxDocumentNote: '',
    payoutMemo: '',
  })

  // 정책 설정 폼
  const [settingsForm, setSettingsForm] = useState({
    enabled: false,
    defaultRatePercent: '30',
    commissionBasis: 'net_paid_product' as AffiliateCommissionBasis,
    attributionWindowDays: '30',
    settlementHoldDays: '30',
    minPayoutAmount: '10000',
    payoutDayOfMonth: '15',
  })

  const [busy, setBusy] = useState(false)

  const notify = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text })
    setTimeout(() => setToast(null), 5000)
  }

  const loadOverview = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const sp = new URLSearchParams()
      if (periodDays && periodDays !== 'all') sp.set('periodDays', periodDays)
      if (filterPartnerId) sp.set('partnerId', filterPartnerId)
      const res = await authFetch(`/api/admin/partners/overview?${sp.toString()}`)
      const json = await res.json()
      if (!res.ok || !json.ok) {
        throw new Error(json.message || '데이터를 불러오지 못했습니다.')
      }
      setData(json as PartnerOverviewData)
      if (json.settings) {
        setSettingsForm({
          enabled: Boolean(json.settings.enabled),
          defaultRatePercent: String(Number(json.settings.defaultCommissionRateBps || 3000) / 100),
          commissionBasis: json.settings.commissionBasis || 'net_paid_product',
          attributionWindowDays: String(json.settings.attributionWindowDays ?? 30),
          settlementHoldDays: String(json.settings.settlementHoldDays ?? 30),
          minPayoutAmount: String(json.settings.minPayoutAmount ?? 10000),
          payoutDayOfMonth: String(json.settings.payoutDayOfMonth ?? 15),
        })
      }
    } catch (e: any) {
      setError(e?.message || '데이터 조회 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [periodDays, filterPartnerId])

  useEffect(() => {
    loadOverview()
  }, [loadOverview])

  const resetPartnerForm = () => {
    setPartnerForm({
      name: '',
      channelType: 'instagram',
      channelUrl: '',
      contactEmail: '',
      contactPhone: '',
      referralCode: '',
      status: 'active',
      defaultRatePercent: '',
      taxType: 'pending_review',
      withholdingRatePercent: '3.3',
      businessVatRatePercent: '10',
      payoutBankName: '',
      payoutAccountHolder: '',
      payoutAccountNumber: '',
      adminMemo: '',
    })
  }

  const openEditPartnerModal = (p: Record<string, any>) => {
    setEditModalError(null)
    setEditingPartner(p)
    setEditForm({
      name: String(p.name || ''),
      channelType: (p.channel_type || 'instagram') as AffiliateChannelType,
      channelUrl: String(p.channel_url || ''),
      contactEmail: String(p.contact_email || ''),
      contactPhone: String(p.contact_phone || ''),
      referralCode: String(p.referral_code || ''),
      status: (p.status || 'active') as AffiliatePartnerStatus,
      defaultRatePercent:
        typeof p.default_commission_rate_bps === 'number'
          ? String(p.default_commission_rate_bps / 100)
          : '',
      taxType: (p.tax_type || 'pending_review') as AffiliateTaxType,
      withholdingRatePercent:
        typeof p.withholding_rate_bps === 'number' ? String(p.withholding_rate_bps / 100) : '',
      businessVatRatePercent:
        typeof p.business_vat_rate_bps === 'number' ? String(p.business_vat_rate_bps / 100) : '10',
      payoutBankName: String(p.payout_bank_name || ''),
      payoutAccountHolder: String(p.payout_account_holder || ''),
      currentAccountMasked: String(p.payout_account_number_masked || ''),
      newAccountNumber: '',
      adminMemo: String(p.admin_memo || ''),
    })
  }

  const closeEditPartnerModal = () => {
    setEditingPartner(null)
    setEditModalError(null)
  }

  const handleSavePartner = async (e: React.FormEvent) => {
    e.preventDefault()
    const rawCode = partnerForm.referralCode.trim().toUpperCase()
    if (rawCode && !/^[A-Z0-9_-]{3,32}$/.test(rawCode)) {
      notify('err', '추천 코드는 영문·숫자·하이픈(-)·언더바(_) 조합 3~32자로 입력해 주세요.')
      return
    }
    setBusy(true)
    try {
      const payload = {
        name: partnerForm.name.trim(),
        channelType: partnerForm.channelType,
        channelUrl: partnerForm.channelUrl.trim() || null,
        contactEmail: partnerForm.contactEmail.trim() || null,
        contactPhone: partnerForm.contactPhone.trim() || null,
        referralCode: rawCode || null,
        status: partnerForm.status,
        defaultCommissionRateBps: partnerForm.defaultRatePercent.trim()
          ? Math.round(Number(partnerForm.defaultRatePercent) * 100)
          : null,
        taxType: partnerForm.taxType,
        withholdingRateBps:
          partnerForm.taxType === 'individual_withholding' &&
          partnerForm.withholdingRatePercent.trim()
            ? Math.round(Number(partnerForm.withholdingRatePercent) * 100)
            : null,
        businessVatRateBps: Math.round(Number(partnerForm.businessVatRatePercent || '10') * 100),
        payoutBankName: partnerForm.payoutBankName.trim() || null,
        payoutAccountHolder: partnerForm.payoutAccountHolder.trim() || null,
        payoutAccountNumber: partnerForm.payoutAccountNumber.trim() || null,
        adminMemo: partnerForm.adminMemo.trim() || null,
      }

      const res = await authFetch('/api/admin/partners', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.message || '파트너 등록에 실패했습니다.')

      notify('ok', '신규 파트너를 등록했습니다.')
      resetPartnerForm()
      await loadOverview()
    } catch (e: any) {
      notify('err', e?.message || '파트너 등록 중 오류가 발생했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const handleUpdatePartner = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingPartner) return
    setEditModalError(null)

    const canEditCode = Boolean(editingPartner.can_edit_referral_code)
    const nextCodeUpper = editForm.referralCode.trim().toUpperCase()
    const origCodeUpper = String(editingPartner.referral_code || '').trim().toUpperCase()
    if (canEditCode && nextCodeUpper !== origCodeUpper) {
      if (!/^[A-Z0-9_-]{3,32}$/.test(nextCodeUpper)) {
        const msg = '추천 코드는 영문·숫자·하이픈(-)·언더바(_) 조합 3~32자로 입력해 주세요.'
        setEditModalError(msg)
        notify('err', msg)
        return
      }
    }

    setBusy(true)
    try {
      const payload: Record<string, unknown> = {
        name: editForm.name.trim(),
        channelType: editForm.channelType,
        channelUrl: editForm.channelUrl.trim() || null,
        contactEmail: editForm.contactEmail.trim() || null,
        contactPhone: editForm.contactPhone.trim() || null,
        status: editForm.status,
        defaultCommissionRateBps: editForm.defaultRatePercent.trim()
          ? Math.round(Number(editForm.defaultRatePercent) * 100)
          : null,
        taxType: editForm.taxType,
        withholdingRateBps:
          editForm.taxType === 'individual_withholding' && editForm.withholdingRatePercent.trim()
            ? Math.round(Number(editForm.withholdingRatePercent) * 100)
            : null,
        businessVatRateBps: Math.round(Number(editForm.businessVatRatePercent || '10') * 100),
        payoutBankName: editForm.payoutBankName.trim() || null,
        payoutAccountHolder: editForm.payoutAccountHolder.trim() || null,
        adminMemo: editForm.adminMemo.trim() || null,
      }
      if (canEditCode && nextCodeUpper && nextCodeUpper !== origCodeUpper) {
        payload.referralCode = nextCodeUpper
      }
      // 새 계좌번호를 입력한 경우에만 전송하여 미변경 시 기존 마스킹 계좌정보 보호
      if (editForm.newAccountNumber.trim()) {
        payload.payoutAccountNumber = editForm.newAccountNumber.trim()
      }

      const res = await authFetch(`/api/admin/partners/${editingPartner.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.message || '파트너 정보 수정에 실패했습니다.')

      notify('ok', `[${editForm.name.trim()}] 파트너 정보를 저장했습니다.`)
      closeEditPartnerModal()
      await loadOverview()
    } catch (e: any) {
      const msg = e?.message || '파트너 정보 수정 중 오류가 발생했습니다.'
      setEditModalError(msg)
      notify('err', msg)
    } finally {
      setBusy(false)
    }
  }

  const handleEndOrDeletePartner = async (id: string, name: string) => {
    if (
      !confirm(
        `[${name}] 파트너를 종료/삭제하시겠습니까?\n기존 주문이나 정산 이력이 있으면 안전하게 '종료(ended)' 상태로만 전환됩니다.`
      )
    ) {
      return
    }
    setBusy(true)
    try {
      const res = await authFetch(`/api/admin/partners/${id}`, { method: 'DELETE' })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.message || '처리에 실패했습니다.')
      notify('ok', json.message || '처리가 완료되었습니다.')
      await loadOverview()
    } catch (e: any) {
      notify('err', e?.message || '처리 중 오류가 발생했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const handleCopyReferralLink = async (referralCode: string, pathOverride?: string) => {
    const url = buildAffiliateReferralUrl({
      brand: data?.brand,
      siteUrl: process.env.NEXT_PUBLIC_SITE_URL,
      path: pathOverride ?? selectedLinkProductPath,
      referralCode,
      utmSource: 'partner',
      utmMedium: 'referral',
      utmCampaign: referralCode.toLowerCase(),
    })
    try {
      await navigator.clipboard.writeText(url)
      notify('ok', `추천 링크가 복사되었습니다: ${url}`)
    } catch {
      notify('err', '클립보드 복사에 실패했습니다. 링크를 직접 복사해 주세요.')
    }
  }

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ruleForm.productId) {
      notify('err', '규칙을 적용할 상품을 선택해 주세요.')
      return
    }
    setBusy(true)
    try {
      const res = await authFetch('/api/admin/partners/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          partnerId: ruleForm.partnerId || null,
          productId: ruleForm.productId,
          isExcluded: ruleForm.isExcluded,
          commissionRateBps: ruleForm.isExcluded
            ? null
            : Math.round(Number(ruleForm.ratePercent || '30') * 100),
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.message || '규칙 저장에 실패했습니다.')
      notify('ok', '상품별 수수료 규칙을 저장했습니다.')
      await loadOverview()
    } catch (e: any) {
      notify('err', e?.message || '규칙 저장 중 오류가 발생했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteRule = async (id: string) => {
    setBusy(true)
    try {
      const res = await authFetch(`/api/admin/partners/rules?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.message || '규칙 삭제 실패')
      notify('ok', '상품 규칙을 삭제했습니다.')
      await loadOverview()
    } catch (e: any) {
      notify('err', e?.message || '규칙 삭제 중 오류가 발생했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const handleRetrySyncEvents = async () => {
    setBusy(true)
    try {
      const res = await authFetch('/api/admin/partners/sync/retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 30 }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.message || '재처리에 실패했습니다.')
      const r = json.result
      notify(
        'ok',
        `재처리 완료 — 큐 해결 ${r.retrySummary.resolved}건 / 주문 대사(결제 ${r.reconciledPaid}건, 환불 ${r.reconciledRefund}건)`
      )
      await loadOverview()
    } catch (e: any) {
      notify('err', e?.message || '재처리 중 오류가 발생했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const handleGenerateSettlements = async () => {
    setBusy(true)
    try {
      const res = await authFetch('/api/admin/partners/settlements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settlementMonth }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.message || '정산서 생성에 실패했습니다.')
      notify(
        'ok',
        `${settlementMonth} 정산서 생성 완료 (신규 ${json.summary.createdCount}건, 기존 건너뜀 ${json.summary.skippedExistingCount}건)`
      )
      await loadOverview()
    } catch (e: any) {
      notify('err', e?.message || '정산서 생성 중 오류가 발생했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const handleApproveSettlement = async (settlementId: string) => {
    setBusy(true)
    try {
      const res = await authFetch('/api/admin/partners/settlements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settlementId, action: 'approve' }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.message || '정산 승인에 실패했습니다.')
      notify('ok', '지급 직전 환불·분쟁 재검증을 통과하여 정산을 승인했습니다.')
      await loadOverview()
    } catch (e: any) {
      notify('err', e?.message || '정산 승인 중 오류가 발생했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const handleMarkPaidSettlement = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!payoutModalSettlement) return
    setBusy(true)
    try {
      const res = await authFetch('/api/admin/partners/settlements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settlementId: payoutModalSettlement.id,
          action: 'mark_paid',
          taxDocumentVerified: payoutForm.taxDocumentVerified,
          taxDocumentType: payoutForm.taxDocumentType,
          taxDocumentNote: payoutForm.taxDocumentNote,
          payoutMemo: payoutForm.payoutMemo,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.message || '지급 완료 처리에 실패했습니다.')
      notify('ok', '수동 계좌이체 지급 완료 및 증빙 기록을 확정했습니다.')
      setPayoutModalSettlement(null)
      await loadOverview()
    } catch (e: any) {
      notify('err', e?.message || '지급 완료 처리 중 오류가 발생했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const handleExportCsv = async () => {
    try {
      const res = await authFetch(
        `/api/admin/partners/settlements/export?month=${encodeURIComponent(settlementMonth)}`
      )
      if (!res.ok) throw new Error('CSV 다운로드에 실패했습니다.')
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `baekdohwa-partner-settlements-${settlementMonth}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e: any) {
      notify('err', e?.message || 'CSV 다운로드 중 오류가 발생했습니다.')
    }
  }

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await authFetch('/api/admin/partners/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: settingsForm.enabled,
          defaultCommissionRateBps: Math.round(Number(settingsForm.defaultRatePercent || '30') * 100),
          commissionBasis: settingsForm.commissionBasis,
          attributionWindowDays: Number(settingsForm.attributionWindowDays || '30'),
          settlementHoldDays: Number(settingsForm.settlementHoldDays || '30'),
          minPayoutAmount: Number(settingsForm.minPayoutAmount || '10000'),
          payoutDayOfMonth: Number(settingsForm.payoutDayOfMonth || '15'),
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.message || '정책 저장에 실패했습니다.')
      notify('ok', '추천인 정책 설정을 저장했습니다. 변경 사항은 향후 주문부터 적용됩니다.')
      await loadOverview()
    } catch (e: any) {
      notify('err', e?.message || '정책 저장 중 오류가 발생했습니다.')
    } finally {
      setBusy(false)
    }
  }

  const pendingSyncCount = useMemo(
    () => (data?.syncEvents || []).filter((e) => e.status === 'pending' || e.status === 'retrying').length,
    [data]
  )

  return (
    <div className="p-6 md:p-8 text-white space-y-6">
      {/* 상단 헤더 */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] tracking-[0.25em] uppercase text-accent-gold/70 font-semibold">
            MARKETING · AFFILIATE STUDIO
          </p>
          <h1 className="text-2xl md:text-3xl font-bold text-[#FAF3E8] mt-1 flex items-center gap-2.5">
            <Handshake className="w-7 h-7 text-[#DFC295]" />
            추천인·파트너 관리
          </h1>
          <p className="text-xs text-white/60 mt-1">
            파트너 추천 링크 발급, 주문·환불 수수료 추적, 월별 정산 및 세무 증빙을 한 곳에서 관리합니다.
          </p>
        </div>

        <button
          type="button"
          onClick={loadOverview}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          새로고침
        </button>
      </div>

      {/* 전역 안전 스위치 배너 */}
      {data && (
        <div className="rounded-2xl bg-[#271222] border border-[#C7A97A]/35 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#DFC295] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-[#FAF3E8]">
                추천인 전역 안전 스위치:{' '}
                <span className={data.settings.enabled ? 'text-emerald-300' : 'text-amber-300'}>
                  {data.settings.enabled
                    ? 'ON (공개 추천 링크 추적 및 신규 주문 귀속 활성)'
                    : 'OFF (신규 추천 추적 중단 · 기존 결제 무영향 · 기발생 수수료 환불 조정은 안전 유지)'}
                </span>
              </p>
              <p className="text-white/65">
                기본 수수료율: <strong>{formatBpsToPercent(data.settings.defaultCommissionRateBps)}</strong> ·
                추천 유효기간: <strong>{data.settings.attributionWindowDays}일</strong> · 정산 보류:{' '}
                <strong>{data.settings.settlementHoldDays}일</strong> · 최소 지급액:{' '}
                <strong>{fmtWon(data.settings.minPayoutAmount)}</strong> · 지급일:{' '}
                <strong>매월 {data.settings.payoutDayOfMonth}일</strong>
              </p>
            </div>
          </div>
          {data.migrationPending && (
            <span className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 font-semibold">
              033번 DB 적용 대기 중
            </span>
          )}
        </div>
      )}

      {toast && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs flex items-center gap-2 border ${
            toast.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-400/40 text-emerald-100'
              : 'bg-rose-950/70 border-rose-400/40 text-rose-100'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast.text}</span>
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-rose-950/60 border border-rose-400/40 p-4 text-sm text-rose-100">
          {error}
        </div>
      )}

      {/* 5개 탭 네비게이션 */}
      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {[
          { id: 'dashboard' as TabId, label: '대시보드', icon: BarChart3 },
          { id: 'partners' as TabId, label: `파트너 관리 (${data?.partners.length ?? 0})`, icon: Users },
          {
            id: 'orders' as TabId,
            label: `추천 주문·수수료${pendingSyncCount > 0 ? ` (오류 ${pendingSyncCount})` : ''}`,
            icon: ShoppingBag,
          },
          { id: 'settlements' as TabId, label: '월별 정산 관리', icon: Wallet },
          { id: 'settings' as TabId, label: '정책 설정', icon: Settings },
        ].map((item) => {
          const Icon = item.icon
          const active = tab === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition ${
                active
                  ? 'bg-[#6E2334] text-[#FAF5EC] border border-[#C7A97A]/60'
                  : 'bg-white/5 text-white/70 hover:bg-white/10 border border-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          )
        })}
      </div>

      {loading && !data ? (
        <div className="py-16 text-center text-sm text-white/60">
          추천인·파트너 스튜디오를 불러오는 중입니다...
        </div>
      ) : null}

      {/* ================================================================= */}
      {/* TAB 1: 대시보드                                                    */}
      {/* ================================================================= */}
      {data && tab === 'dashboard' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={periodDays}
              onChange={(e) => setPeriodDays(e.target.value)}
              className="bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="7">최근 7일</option>
              <option value="30">최근 30일</option>
              <option value="90">최근 90일</option>
              <option value="all">전체 기간</option>
            </select>

            <select
              value={filterPartnerId}
              onChange={(e) => setFilterPartnerId(e.target.value)}
              className="bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="">전체 파트너</option>
              {data.partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.referral_code})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              {
                label: '전체 / 활성 파트너',
                value: `${data.dashboard.totalPartners}명 / ${data.dashboard.activePartners}명`,
              },
              { label: '추천 링크 유입 수', value: `${data.dashboard.totalClicks.toLocaleString()}회` },
              {
                label: '추천 구매 / 전환율',
                value: `${data.dashboard.attributedOrders}건 (${data.dashboard.conversionRatePercent}%)`,
              },
              { label: '실제 추천 매출', value: fmtWon(data.dashboard.attributedSalesAmount), highlight: true },
              { label: '정산 보류 수수료', value: fmtWon(data.dashboard.pendingHoldCommission) },
              { label: '정산 가능 수수료', value: fmtWon(data.dashboard.eligibleCommission), highlight: true },
              { label: '지급 완료 수수료', value: fmtWon(data.dashboard.paidCommission) },
              { label: '취소·환불 조정 금액', value: fmtWon(data.dashboard.refundAdjustmentAmount) },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className={`rounded-2xl p-4 border ${
                  kpi.highlight
                    ? 'bg-[#36162A] border-[#C7A97A]/50'
                    : 'bg-white/[0.04] border-white/10'
                }`}
              >
                <p className="text-[11px] text-white/60">{kpi.label}</p>
                <p className="text-lg font-bold text-[#FAF3E8] mt-1.5">{kpi.value}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-white/[0.04] border border-white/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#FAF3E8]">파트너별 실적 요약</h2>
              <span className="text-[11px] text-white/50">실제 DB 집계 기준 (가상 데이터 없음)</span>
            </div>
            {data.partnerStats.length === 0 ? (
              <div className="p-10 text-center text-xs text-white/55">
                아직 등록된 파트너 또는 집계된 추천 실적이 없습니다.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-white/5 text-white/60">
                    <tr>
                      <th className="px-4 py-3">파트너</th>
                      <th className="px-4 py-3">추천코드</th>
                      <th className="px-4 py-3">상태</th>
                      <th className="px-4 py-3 text-right">유입</th>
                      <th className="px-4 py-3 text-right">구매</th>
                      <th className="px-4 py-3 text-right">추천 매출</th>
                      <th className="px-4 py-3 text-right">보류 수수료</th>
                      <th className="px-4 py-3 text-right">정산 가능</th>
                      <th className="px-4 py-3 text-right">지급 완료</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {data.partnerStats.map((st) => (
                      <tr key={st.partnerId} className="hover:bg-white/[0.03]">
                        <td className="px-4 py-3 font-semibold text-[#FAF3E8]">{st.partnerName}</td>
                        <td className="px-4 py-3 font-mono text-[#DFC295]">{st.referralCode}</td>
                        <td className="px-4 py-3">
                          {AFFILIATE_PARTNER_STATUS_LABELS[st.status as AffiliatePartnerStatus] || st.status}
                        </td>
                        <td className="px-4 py-3 text-right">{st.clicks.toLocaleString()}</td>
                        <td className="px-4 py-3 text-right">{st.orders.toLocaleString()}</td>
                        <td className="px-4 py-3 text-right font-semibold">{fmtWon(st.salesAmount)}</td>
                        <td className="px-4 py-3 text-right">{fmtWon(st.pendingHoldCommission)}</td>
                        <td className="px-4 py-3 text-right text-emerald-300 font-semibold">
                          {fmtWon(st.eligibleCommission)}
                        </td>
                        <td className="px-4 py-3 text-right">{fmtWon(st.paidCommission)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: 파트너 관리                                                 */}
      {/* ================================================================= */}
      {data && tab === 'partners' && (
        <div className="space-y-6">
          {/* 광고 표시 및 추적 한계 안내문 */}
          <div className="rounded-2xl bg-[#1F122B] border border-white/15 p-4 text-xs text-white/75 space-y-1.5">
            <p className="font-bold text-[#DFC295] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              파트너 전달용 필수 안내 (광고 표시 및 쿠키 추적 한계)
            </p>
            <p>
              • 공정거래위원회 추천·보증 등에 관한 표시·광고 심사지침에 따라, 파트너 콘텐츠에는{' '}
              <strong>&ldquo;본 게시글/영상의 추천 링크를 통해 구매 시 일정 수수료를 제공받습니다&rdquo;</strong>{' '}
              등 경제적 이해관계를 명확히 표기하도록 안내해 주세요.
            </p>
            <p>
              • 추천 추적은 마지막 유효 링크 클릭 후 30일간 서명 쿠키 기반으로 동작하며, 인앱 브라우저 전환·시크릿 모드·쿠키 삭제·기기 변경 시 추적이 제한될 수 있습니다.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* 신규 파트너 등록 폼 */}
            <form
              onSubmit={handleSavePartner}
              className="lg:col-span-5 rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#FAF3E8]">신규 파트너 등록</h2>
                <span className="text-[11px] text-white/50">기존 파트너는 오른쪽 목록에서 수정</span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="col-span-2">
                  <label className="block text-white/65 mb-1">파트너명 *</label>
                  <input
                    required
                    value={partnerForm.name}
                    onChange={(e) => setPartnerForm({ ...partnerForm, name: e.target.value })}
                    placeholder="예: 도화인플루언서"
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                </div>

                <div>
                  <label className="block text-white/65 mb-1">활동 채널</label>
                  <select
                    value={partnerForm.channelType}
                    onChange={(e) =>
                      setPartnerForm({ ...partnerForm, channelType: e.target.value as AffiliateChannelType })
                    }
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  >
                    {Object.entries(AFFILIATE_CHANNEL_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-white/65 mb-1">상태</label>
                  <select
                    value={partnerForm.status}
                    onChange={(e) =>
                      setPartnerForm({ ...partnerForm, status: e.target.value as AffiliatePartnerStatus })
                    }
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  >
                    {Object.entries(AFFILIATE_PARTNER_STATUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-span-2">
                  <label className="block text-white/65 mb-1">채널 URL</label>
                  <input
                    value={partnerForm.channelUrl}
                    onChange={(e) => setPartnerForm({ ...partnerForm, channelUrl: e.target.value })}
                    placeholder="https://instagram.com/..."
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                </div>

                <div>
                  <label className="block text-white/65 mb-1">이메일 (자기추천 차단 겸용)</label>
                  <input
                    type="email"
                    value={partnerForm.contactEmail}
                    onChange={(e) => setPartnerForm({ ...partnerForm, contactEmail: e.target.value })}
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                </div>

                <div>
                  <label className="block text-white/65 mb-1">연락처</label>
                  <input
                    value={partnerForm.contactPhone}
                    onChange={(e) => setPartnerForm({ ...partnerForm, contactPhone: e.target.value })}
                    placeholder="010-0000-0000"
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                </div>

                <div>
                  <label className="block text-white/65 mb-1">추천인 코드 (직접 입력 또는 자동 생성)</label>
                  <div className="flex gap-1.5">
                    <input
                      value={partnerForm.referralCode}
                      onChange={(e) => setPartnerForm({ ...partnerForm, referralCode: e.target.value.toUpperCase() })}
                      placeholder="예: BDH2026 또는 비움"
                      className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white font-mono"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setPartnerForm({ ...partnerForm, referralCode: generateReferralCode('BDH') })
                      }
                      className="px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-[11px] shrink-0"
                    >
                      자동생성
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-white/65 mb-1">파트너 기본 수수료율(%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={partnerForm.defaultRatePercent}
                    onChange={(e) => setPartnerForm({ ...partnerForm, defaultRatePercent: e.target.value })}
                    placeholder={`비우면 브랜드 기본(${formatBpsToPercent(data.settings.defaultCommissionRateBps)})`}
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                </div>

                <div className="col-span-2">
                  <label className="block text-white/65 mb-1">세무 유형 (3.3% 일괄 강제 금지 — 확인 후 선택)</label>
                  <select
                    value={partnerForm.taxType}
                    onChange={(e) =>
                      setPartnerForm({ ...partnerForm, taxType: e.target.value as AffiliateTaxType })
                    }
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  >
                    {Object.entries(AFFILIATE_TAX_TYPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                {partnerForm.taxType === 'individual_withholding' && (
                  <div className="col-span-2">
                    <label className="block text-white/65 mb-1">관리자 지정 원천징수율(%)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="50"
                      value={partnerForm.withholdingRatePercent}
                      onChange={(e) =>
                        setPartnerForm({ ...partnerForm, withholdingRatePercent: e.target.value })
                      }
                      className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-white/65 mb-1">은행명</label>
                  <input
                    value={partnerForm.payoutBankName}
                    onChange={(e) => setPartnerForm({ ...partnerForm, payoutBankName: e.target.value })}
                    placeholder="예: 국민은행"
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                </div>

                <div>
                  <label className="block text-white/65 mb-1">예금주</label>
                  <input
                    value={partnerForm.payoutAccountHolder}
                    onChange={(e) => setPartnerForm({ ...partnerForm, payoutAccountHolder: e.target.value })}
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                </div>

                <div className="col-span-2">
                  <label className="block text-white/65 mb-1">
                    마스킹 계좌정보 (원문 입력 시에도 서버에서 자동 마스킹 저장 · 주민번호 저장 금지)
                  </label>
                  <input
                    value={partnerForm.payoutAccountNumber}
                    onChange={(e) => setPartnerForm({ ...partnerForm, payoutAccountNumber: e.target.value })}
                    placeholder="예: 123-****-5678"
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                </div>

                <div className="col-span-2">
                  <label className="block text-white/65 mb-1">관리용 메모</label>
                  <textarea
                    rows={2}
                    value={partnerForm.adminMemo}
                    onChange={(e) => setPartnerForm({ ...partnerForm, adminMemo: e.target.value })}
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || data.migrationPending}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#6E2334] hover:bg-[#822B3F] border border-[#C7A97A]/50 text-xs font-bold disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                파트너 신규 등록
              </button>
            </form>

            {/* 파트너 목록 & 추천 링크 복사 + 상품별 차등 규칙 */}
            <div className="lg:col-span-7 space-y-6">
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-sm font-bold text-[#FAF3E8]">등록된 파트너 & 추천 링크 생성</h2>
                  <div className="flex items-center gap-2 text-xs">
                    <Link2 className="w-3.5 h-3.5 text-[#DFC295]" />
                    <select
                      value={selectedLinkProductPath}
                      onChange={(e) => setSelectedLinkProductPath(e.target.value)}
                      className="bg-[#160B24] border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white max-w-[220px]"
                    >
                      <option value="/">메인 페이지 (/)</option>
                      {data.products.map((prod) => {
                        const officialPath =
                          prod.detailPath ||
                          resolveProductDetailHref({
                            slug: prod.slug,
                            product_id: prod.id,
                            type: prod.type,
                          })
                        return (
                          <option key={prod.dbId} value={officialPath}>
                            상품: {prod.name} ({officialPath})
                          </option>
                        )
                      })}
                    </select>
                  </div>
                </div>

                {data.partners.length === 0 ? (
                  <p className="py-8 text-center text-xs text-white/55">
                    등록된 파트너가 없습니다. 왼쪽 폼에서 첫 파트너를 등록해 주세요.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {data.partners.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-xl bg-[#160B24]/80 border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-[#FAF3E8] text-sm">{p.name}</span>
                            <span className="px-2 py-0.5 rounded-full bg-white/10 font-mono text-[#DFC295]">
                              {p.referral_code}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-white/5 text-white/70">
                              {AFFILIATE_PARTNER_STATUS_LABELS[p.status as AffiliatePartnerStatus] || p.status}
                            </span>
                            <span className="text-white/55">
                              {AFFILIATE_CHANNEL_LABELS[p.channel_type as AffiliateChannelType] || p.channel_type}
                            </span>
                          </div>
                          <p className="text-white/60">
                            세무: {AFFILIATE_TAX_TYPE_LABELS[p.tax_type as AffiliateTaxType] || p.tax_type} ·
                            요율:{' '}
                            {typeof p.default_commission_rate_bps === 'number'
                              ? formatBpsToPercent(p.default_commission_rate_bps)
                              : `브랜드 기본(${formatBpsToPercent(data.settings.defaultCommissionRateBps)})`}
                            {p.payout_bank_name
                              ? ` · 계좌: ${p.payout_bank_name} ${p.payout_account_number_masked || ''}`
                              : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopyReferralLink(p.referral_code, '/')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15"
                          >
                            <Copy className="w-3 h-3" /> 메인 링크
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyReferralLink(p.referral_code)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#6E2334] hover:bg-[#822B3F] border border-[#C7A97A]/40"
                          >
                            <Link2 className="w-3 h-3" /> 선택 상품 링크
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditPartnerModal(p)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2A1429] hover:bg-[#3A1C38] border border-[#C7A97A]/60 text-[#F5E6C8] font-bold"
                          >
                            <Pencil className="w-3 h-3 text-[#DFC295]" /> 정보 수정
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEndOrDeletePartner(p.id, p.name)}
                            className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300"
                            title="종료 또는 삭제"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 상품별 차등 수수료율 및 제외 규칙 */}
              <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-4">
                <h2 className="text-sm font-bold text-[#FAF3E8]">상품별 차등 수수료율 · 제외 설정</h2>
                <form onSubmit={handleSaveRule} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                  <select
                    value={ruleForm.partnerId}
                    onChange={(e) => setRuleForm({ ...ruleForm, partnerId: e.target.value })}
                    className="bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  >
                    <option value="">전체 파트너 공통</option>
                    {data.partners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={ruleForm.productId}
                    onChange={(e) => setRuleForm({ ...ruleForm, productId: e.target.value })}
                    className="bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  >
                    <option value="">상품 선택 *</option>
                    {data.products.map((prod) => (
                      <option key={prod.dbId} value={prod.id}>
                        {prod.name}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-white/75 shrink-0">
                      <input
                        type="checkbox"
                        checked={ruleForm.isExcluded}
                        onChange={(e) => setRuleForm({ ...ruleForm, isExcluded: e.target.checked })}
                      />
                      제외
                    </label>
                    {!ruleForm.isExcluded && (
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={ruleForm.ratePercent}
                        onChange={(e) => setRuleForm({ ...ruleForm, ratePercent: e.target.value })}
                        placeholder="%"
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-2.5 py-2 text-white"
                      />
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={busy || data.migrationPending}
                    className="px-3 py-2 rounded-xl bg-[#6E2334] hover:bg-[#822B3F] font-bold disabled:opacity-50"
                  >
                    규칙 저장
                  </button>
                </form>

                {data.productRules.length > 0 && (
                  <div className="space-y-2 text-xs">
                    {data.productRules.map((r) => {
                      const pName =
                        data.partners.find((p) => p.id === r.partner_id)?.name || '전체 파트너 공통'
                      const prodName =
                        data.products.find((pr) => pr.id === r.product_id)?.name || r.product_id
                      return (
                        <div
                          key={r.id}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/5 border border-white/10"
                        >
                          <span>
                            <strong>{pName}</strong> · {prodName} →{' '}
                            {r.is_excluded ? (
                              <span className="text-rose-300 font-semibold">수수료 제외</span>
                            ) : (
                              <span className="text-emerald-300 font-semibold">
                                {formatBpsToPercent(Number(r.commission_rate_bps || 0))}
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteRule(r.id)}
                            className="text-rose-300 hover:underline text-[11px]"
                          >
                            삭제
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 기존 파트너 정보 수정 전용 모달 */}
          {editingPartner && (
            <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
              <form
                onSubmit={handleUpdatePartner}
                className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#1A0B2E] border border-[#C7A97A]/50 shadow-2xl overflow-hidden text-xs"
              >
                <div className="px-6 py-4 bg-[#271222] border-b border-white/10 flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-[#FAF3E8] flex items-center gap-2">
                      <Pencil className="w-4 h-4 text-[#DFC295]" />
                      파트너 정보 수정
                    </h3>
                    <p className="text-[11px] text-white/60 mt-0.5">
                      변경하지 않은 기존 정보는 안전하게 유지되며, 수수료율 변경은 향후 주문부터 적용됩니다.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={closeEditPartnerModal}
                    className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-white/70 hover:text-white"
                    aria-label="수정 창 닫기"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-6 overflow-y-auto space-y-4">
                  {editModalError && (
                    <div className="rounded-xl bg-rose-950/70 border border-rose-400/40 px-4 py-3 text-rose-100">
                      {editModalError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="sm:col-span-2">
                      <label className="block text-white/70 mb-1">파트너명 *</label>
                      <input
                        required
                        value={editForm.name}
                        onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-white/70 mb-1">활동 채널</label>
                      <select
                        value={editForm.channelType}
                        onChange={(e) =>
                          setEditForm({ ...editForm, channelType: e.target.value as AffiliateChannelType })
                        }
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                      >
                        {Object.entries(AFFILIATE_CHANNEL_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-white/70 mb-1">상태</label>
                      <select
                        value={editForm.status}
                        onChange={(e) =>
                          setEditForm({ ...editForm, status: e.target.value as AffiliatePartnerStatus })
                        }
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                      >
                        {Object.entries(AFFILIATE_PARTNER_STATUS_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-white/70 mb-1">채널 URL</label>
                      <input
                        value={editForm.channelUrl}
                        onChange={(e) => setEditForm({ ...editForm, channelUrl: e.target.value })}
                        placeholder="https://instagram.com/..."
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-white/70 mb-1">이메일</label>
                      <input
                        type="email"
                        value={editForm.contactEmail}
                        onChange={(e) => setEditForm({ ...editForm, contactEmail: e.target.value })}
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-white/70 mb-1">연락처</label>
                      <input
                        value={editForm.contactPhone}
                        onChange={(e) => setEditForm({ ...editForm, contactPhone: e.target.value })}
                        placeholder="010-0000-0000"
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-white/70 mb-1">
                        추천인 코드{' '}
                        {editingPartner.can_edit_referral_code ? '(이력 없음 · 수정 가능)' : '(수정 제한)'}
                      </label>
                      {editingPartner.can_edit_referral_code ? (
                        <>
                          <div className="flex gap-1.5">
                            <input
                              value={editForm.referralCode}
                              onChange={(e) =>
                                setEditForm({ ...editForm, referralCode: e.target.value.toUpperCase() })
                              }
                              placeholder="영문·숫자 3~32자"
                              className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-[#DFC295] font-mono"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setEditForm({ ...editForm, referralCode: generateReferralCode('BDH') })
                              }
                              className="px-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-[11px] shrink-0"
                            >
                              자동생성
                            </button>
                          </div>
                          <p className="text-[11px] text-amber-200/80 mt-1">
                            코드를 변경하면 이미 외부에 공유한 기존 링크는 무효화될 수 있으며, 저장 즉시 추천 링크가 새 코드로 갱신됩니다.
                          </p>
                        </>
                      ) : (
                        <>
                          <input
                            value={editForm.referralCode}
                            disabled
                            className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-[#DFC295] font-mono opacity-80 cursor-not-allowed"
                          />
                          <p className="text-[11px] text-rose-200/80 mt-1">
                            {editingPartner.referral_code_lock_reason ||
                              '관련 이력이 있어 기존 홍보 링크 보호를 위해 추천 코드를 수정할 수 없습니다.'}
                          </p>
                        </>
                      )}
                    </div>

                    <div>
                      <label className="block text-white/70 mb-1">파트너별 기본 수수료율 (%)</label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={editForm.defaultRatePercent}
                        onChange={(e) => setEditForm({ ...editForm, defaultRatePercent: e.target.value })}
                        placeholder={`비우면 브랜드 기본(${formatBpsToPercent(data.settings.defaultCommissionRateBps)})`}
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                      />
                      <p className="text-[11px] text-white/50 mt-1">
                        향후 신규 주문부터 적용 (기존 주문·정산 불변)
                      </p>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-white/70 mb-1">세무 유형</label>
                      <select
                        value={editForm.taxType}
                        onChange={(e) =>
                          setEditForm({ ...editForm, taxType: e.target.value as AffiliateTaxType })
                        }
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                      >
                        {Object.entries(AFFILIATE_TAX_TYPE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>

                    {editForm.taxType === 'individual_withholding' && (
                      <div className="sm:col-span-2">
                        <label className="block text-white/70 mb-1">관리자 지정 원천징수율 (%)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="50"
                          value={editForm.withholdingRatePercent}
                          onChange={(e) =>
                            setEditForm({ ...editForm, withholdingRatePercent: e.target.value })
                          }
                          placeholder="예: 3.3"
                          className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                        />
                      </div>
                    )}

                    {(editForm.taxType === 'business_vat_included' ||
                      editForm.taxType === 'business_vat_separate') && (
                      <div className="sm:col-span-2">
                        <label className="block text-white/70 mb-1">부가세율 (%)</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="30"
                          value={editForm.businessVatRatePercent}
                          onChange={(e) =>
                            setEditForm({ ...editForm, businessVatRatePercent: e.target.value })
                          }
                          className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-white/70 mb-1">은행명</label>
                      <input
                        value={editForm.payoutBankName}
                        onChange={(e) => setEditForm({ ...editForm, payoutBankName: e.target.value })}
                        placeholder="예: 국민은행"
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-white/70 mb-1">예금주</label>
                      <input
                        value={editForm.payoutAccountHolder}
                        onChange={(e) => setEditForm({ ...editForm, payoutAccountHolder: e.target.value })}
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                      />
                    </div>

                    <div className="sm:col-span-2 rounded-xl bg-white/5 border border-white/10 p-3 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-white/65">현재 저장된 마스킹 계좌</span>
                        <span className="font-mono text-[#DFC295]">
                          {editForm.currentAccountMasked || '(미등록)'}
                        </span>
                      </div>
                      <label className="block text-white/70">
                        계좌번호 변경 (변경할 때만 입력 · 비워두면 기존 계좌 유지 · 자동 마스킹 저장)
                      </label>
                      <input
                        value={editForm.newAccountNumber}
                        onChange={(e) => setEditForm({ ...editForm, newAccountNumber: e.target.value })}
                        placeholder="새 계좌번호 입력 시 서버에서 자동 마스킹 저장 (주민번호 입력 금지)"
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-white/70 mb-1">관리자 메모</label>
                      <textarea
                        rows={3}
                        value={editForm.adminMemo}
                        onChange={(e) => setEditForm({ ...editForm, adminMemo: e.target.value })}
                        className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                  </div>
                </div>

                <div className="px-6 py-4 bg-[#160B24] border-t border-white/10 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={closeEditPartnerModal}
                    disabled={busy}
                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white/85 font-semibold"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#6E2334] hover:bg-[#822B3F] border border-[#C7A97A]/60 text-[#FAF3E8] font-bold disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    {busy ? '저장 중...' : '변경사항 저장'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: 추천 주문 및 수수료 관리 (+ 실패 기록 및 수동 재처리)        */}
      {/* ================================================================= */}
      {data && tab === 'orders' && (
        <div className="space-y-6">
          <div className="rounded-2xl bg-white/[0.04] border border-white/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#FAF3E8]">추천 주문 및 수수료 내역</h2>
              <span className="text-[11px] text-white/50">총 {data.commissions.length}건</span>
            </div>
            {data.commissions.length === 0 ? (
              <div className="p-10 text-center text-xs text-white/55">
                아직 추천 링크를 통해 집계된 주문이 없습니다.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-white/5 text-white/60">
                    <tr>
                      <th className="px-4 py-3">주문번호 / 결제일</th>
                      <th className="px-4 py-3">귀속 파트너</th>
                      <th className="px-4 py-3">구분</th>
                      <th className="px-4 py-3">상품 / 결제수단</th>
                      <th className="px-4 py-3 text-right">실결제 상품액</th>
                      <th className="px-4 py-3 text-right">쿠폰 / 환불</th>
                      <th className="px-4 py-3 text-right">확정 수수료</th>
                      <th className="px-4 py-3">보류 만료일</th>
                      <th className="px-4 py-3">결제·분쟁 / 정산상태</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {data.commissions.map((c) => (
                      <tr key={c.id} className="hover:bg-white/[0.03]">
                        <td className="px-4 py-3">
                          <Link
                            href={`/admin/orders/${c.order_id}`}
                            className="font-mono text-[#DFC295] hover:underline inline-flex items-center gap-1"
                          >
                            {c.merchant_uid || String(c.order_id).slice(0, 8)}
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                          <div className="text-[11px] text-white/50 mt-0.5">
                            {fmtDate(c.paid_at || c.created_at)}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#FAF3E8]">{c.partner_name}</div>
                          <div className="text-[11px] font-mono text-white/55">{c.referral_code_snapshot}</div>
                        </td>
                        <td className="px-4 py-3">{c.buyer_type === 'member' ? '회원' : '비회원'}</td>
                        <td className="px-4 py-3">
                          <div className="max-w-[180px] truncate">{c.order_product_name}</div>
                          <div className="text-[11px] text-white/50">{c.order_payment_method}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold">
                          {fmtWon(c.eligible_product_amount)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div>할인 {fmtWon(c.order_discount_amount)}</div>
                          {Number(c.order_refund_amount || 0) > 0 && (
                            <div className="text-rose-300">환불 {fmtWon(c.order_refund_amount)}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-emerald-300">
                          {fmtWon(c.commission_amount)}
                          {c.is_self_referral_blocked && (
                            <div className="text-[10px] text-rose-300 font-normal">자기추천 차단</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[11px] text-white/70">{fmtDate(c.hold_until_at)}</td>
                        <td className="px-4 py-3">
                          <div className="text-[11px] text-white/70">
                            {c.order_payment_status}
                            {c.is_dispute_hold ? ' · 분쟁보류' : ''}
                          </div>
                          <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-white/10 text-[11px]">
                            {AFFILIATE_COMMISSION_STATUS_LABELS[c.status as AffiliateCommissionStatus] ||
                              c.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 추천인 처리 실패 기록 및 관리자 수동 재처리 */}
          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#FAF3E8]">
                  추천인 처리 실패 기록 및 수동 재처리 · 주문 대사
                </h2>
                <p className="text-[11px] text-white/55 mt-0.5">
                  결제·환불 중 추천인 훅 오류가 발생해도 정상 결제는 중단되지 않으며, 아래 기록에서 중복 없이 재처리할 수 있습니다. (자동 크론 미활성)
                </p>
              </div>
              <button
                type="button"
                disabled={busy || data.migrationPending}
                onClick={handleRetrySyncEvents}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#6E2334] hover:bg-[#822B3F] border border-[#C7A97A]/50 text-xs font-bold disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                실패 이벤트 재처리 + 누락 주문 대사
              </button>
            </div>

            {data.syncEvents.length === 0 ? (
              <p className="py-6 text-center text-xs text-white/55">
                기록된 추천인 처리 실패 이벤트가 없습니다.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-white/5 text-white/60">
                    <tr>
                      <th className="px-3 py-2.5">유형</th>
                      <th className="px-3 py-2.5">주문 ID</th>
                      <th className="px-3 py-2.5">상태</th>
                      <th className="px-3 py-2.5">시도 횟수</th>
                      <th className="px-3 py-2.5">오류 내용</th>
                      <th className="px-3 py-2.5">기록 시각</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {data.syncEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="px-3 py-2.5 font-mono">{ev.event_type}</td>
                        <td className="px-3 py-2.5 font-mono text-white/70">
                          {ev.order_id ? String(ev.order_id).slice(0, 8) : '-'}
                        </td>
                        <td className="px-3 py-2.5">
                          {ev.status === 'resolved' ? (
                            <span className="text-emerald-300 font-semibold">재처리 성공</span>
                          ) : ev.status === 'abandoned' ? (
                            <span className="text-rose-300 font-semibold">최대 재시도 초과</span>
                          ) : (
                            <span className="text-amber-300 font-semibold">재처리 가능 ({ev.status})</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">{ev.attempt_count}회</td>
                        <td className="px-3 py-2.5 text-white/70 max-w-[260px] truncate">
                          {ev.last_error_code}: {ev.last_error_message}
                        </td>
                        <td className="px-3 py-2.5 text-white/55">{fmtDate(ev.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: 월별 정산 관리                                              */}
      {/* ================================================================= */}
      {data && tab === 'settlements' && (
        <div className="space-y-6">
          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs text-white/70">정산월 선택</label>
              <input
                type="month"
                value={settlementMonth}
                onChange={(e) => setSettlementMonth(e.target.value)}
                className="bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
              />
              <button
                type="button"
                disabled={busy || data.migrationPending}
                onClick={handleGenerateSettlements}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#6E2334] hover:bg-[#822B3F] border border-[#C7A97A]/50 text-xs font-bold disabled:opacity-50"
              >
                <Receipt className="w-3.5 h-3.5" />
                월별 정산서 생성
              </button>
            </div>

            <button
              type="button"
              disabled={data.migrationPending}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              정산 CSV 내보내기
            </button>
          </div>

          <div className="rounded-2xl bg-white/[0.04] border border-white/10 overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#FAF3E8]">월별 파트너 정산서 목록</h2>
              <span className="text-[11px] text-white/55">
                지급 완료 건은 수정·삭제 불가 (사후 환불 시 차기 정산 자동 차감 원장 생성)
              </span>
            </div>

            {data.settlements.length === 0 ? (
              <div className="p-10 text-center text-xs text-white/55">
                생성된 월별 정산서가 없습니다.
              </div>
            ) : (
              <div className="divide-y divide-white/10">
                {data.settlements.map((s) => {
                  const linkedOrders = data.commissions.filter((c) => c.settlement_id === s.id)
                  const isExpanded = expandedSettlementId === s.id
                  return (
                    <div key={s.id} className="p-4 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-bold text-[#DFC295]">{s.settlement_month}</span>
                            <span className="font-bold text-[#FAF3E8] text-sm">{s.partner_name}</span>
                            <span className="px-2 py-0.5 rounded-full bg-white/10 text-[11px]">
                              {AFFILIATE_SETTLEMENT_STATUS_LABELS[s.status as AffiliateSettlementStatus] ||
                                s.status}
                            </span>
                            <span className="text-white/55">
                              {AFFILIATE_TAX_TYPE_LABELS[s.tax_type_snapshot as AffiliateTaxType] ||
                                s.tax_type_snapshot}
                            </span>
                          </div>
                          <p className="text-white/65">
                            확정 {fmtWon(s.gross_commission_amount)} · 조정 {fmtWon(s.adjustment_amount)} ·
                            전월이월 {fmtWon(s.carryover_in_amount)} · 원천징수 {fmtWon(s.withholding_tax_amount)} ·
                            부가세 {fmtWon(s.vat_amount)} →{' '}
                            <strong className="text-emerald-300">실지급액 {fmtWon(s.net_payable_amount)}</strong>
                            {Number(s.carryover_out_amount || 0) !== 0
                              ? ` (차월 이월 ${fmtWon(s.carryover_out_amount)})`
                              : ''}
                          </p>
                          {s.paid_at && (
                            <p className="text-[11px] text-white/55">
                              지급일: {fmtDate(s.paid_at)} · 증빙:{' '}
                              {s.tax_document_verified ? '확인 완료' : '미확인'}
                              {s.payout_memo ? ` · 메모: ${s.payout_memo}` : ''}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setExpandedSettlementId(isExpanded ? null : s.id)}
                            className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10"
                          >
                            대상 주문 ({linkedOrders.length})
                          </button>
                          {s.status === 'draft' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleApproveSettlement(s.id)}
                              className="px-3 py-1.5 rounded-lg bg-[#6E2334] hover:bg-[#822B3F] border border-[#C7A97A]/50 font-bold"
                            >
                              정산 승인
                            </button>
                          )}
                          {s.status === 'approved' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setPayoutModalSettlement(s)
                                setPayoutForm({
                                  taxDocumentVerified: true,
                                  taxDocumentType: '계좌이체 증빙 확인',
                                  taxDocumentNote: '',
                                  payoutMemo: '',
                                })
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 font-bold"
                            >
                              지급 완료 처리
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="rounded-xl bg-[#160B24] border border-white/10 p-3 space-y-1.5">
                          <p className="text-[11px] font-semibold text-white/70">포함된 추천 주문</p>
                          {linkedOrders.length === 0 ? (
                            <p className="text-[11px] text-white/50">연결된 주문이 없습니다 (이월/조정 정산).</p>
                          ) : (
                            linkedOrders.map((o) => (
                              <div key={o.id} className="flex items-center justify-between text-[11px]">
                                <Link
                                  href={`/admin/orders/${o.order_id}`}
                                  className="font-mono text-[#DFC295] hover:underline"
                                >
                                  {o.merchant_uid || o.order_id}
                                </Link>
                                <span>
                                  {o.order_product_name} · 수수료 {fmtWon(o.commission_amount)}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* 지급 완료 후 환불 차감(Clawback) 조정 원장 */}
          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#FAF3E8]">환불·차감 조정 원장 (불변 이력)</h2>
            {data.adjustments.length === 0 ? (
              <p className="text-xs text-white/55">기록된 차감 조정 원장이 없습니다.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {data.adjustments.map((adj) => (
                  <div
                    key={adj.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10"
                  >
                    <span>
                      <strong className="text-rose-300">{fmtWon(adj.amount)}</strong> · {adj.reason} (
                      {adj.adjustment_type})
                    </span>
                    <span className="text-white/55">
                      {adj.recovery_status} · {fmtDate(adj.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 지급 완료 확인 모달 */}
          {payoutModalSettlement && (
            <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
              <form
                onSubmit={handleMarkPaidSettlement}
                className="w-full max-w-md rounded-2xl bg-[#1A0B2E] border border-[#C7A97A]/40 p-6 space-y-4 text-xs"
              >
                <h3 className="text-base font-bold text-[#FAF3E8]">
                  수동 계좌이체 지급 완료 확정 ({payoutModalSettlement.partner_name})
                </h3>
                <p className="text-white/70">
                  실지급액 <strong className="text-emerald-300">{fmtWon(payoutModalSettlement.net_payable_amount)}</strong>{' '}
                  이체 완료 후 확정합니다. 확정된 정산서는 수정·삭제할 수 없습니다.
                </p>

                <label className="flex items-center gap-2 text-white/85">
                  <input
                    type="checkbox"
                    checked={payoutForm.taxDocumentVerified}
                    onChange={(e) =>
                      setPayoutForm({ ...payoutForm, taxDocumentVerified: e.target.checked })
                    }
                  />
                  세무 증빙(세금계산서 / 원천징수 신고 자료) 확인 완료
                </label>

                <div>
                  <label className="block text-white/65 mb-1">증빙 유형</label>
                  <input
                    value={payoutForm.taxDocumentType}
                    onChange={(e) => setPayoutForm({ ...payoutForm, taxDocumentType: e.target.value })}
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                </div>

                <div>
                  <label className="block text-white/65 mb-1">지급 메모 (이체 일시/참조)</label>
                  <input
                    value={payoutForm.payoutMemo}
                    onChange={(e) => setPayoutForm({ ...payoutForm, payoutMemo: e.target.value })}
                    placeholder="예: 12/15 14:00 계좌이체 완료"
                    className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPayoutModalSettlement(null)}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 font-bold"
                  >
                    지급 완료 확정
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 5: 정책 설정                                                   */}
      {/* ================================================================= */}
      {data && tab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-2xl rounded-2xl bg-white/[0.04] border border-white/10 p-6 space-y-5 text-xs"
        >
          <div>
            <h2 className="text-base font-bold text-[#FAF3E8]">추천인·파트너 정책 설정</h2>
            <p className="text-white/60 mt-1">
              정책 변경은 <strong>향후 신규 주문부터 적용</strong>되며, 이미 생성된 주문의 수수료 및 정책 스냅샷은 절대 변경되지 않습니다.
            </p>
          </div>

          <div className="rounded-xl bg-[#271222] border border-[#C7A97A]/35 p-4 flex items-center justify-between gap-4">
            <div>
              <p className="font-bold text-[#FAF3E8]">추천인 전역 안전 스위치</p>
              <p className="text-white/65 mt-0.5">
                OFF 상태에서는 신규 클릭 추적 및 신규 주문 귀속이 중단됩니다. 단, 이미 발생한 수수료의 환불 조정은 누락되지 않도록 계속 안전하게 처리됩니다.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 shrink-0 font-bold">
              <input
                type="checkbox"
                checked={settingsForm.enabled}
                onChange={(e) => setSettingsForm({ ...settingsForm, enabled: e.target.checked })}
                className="w-4 h-4"
              />
              {settingsForm.enabled ? 'ON' : 'OFF'}
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-white/65 mb-1">기본 수수료율 (%)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={settingsForm.defaultRatePercent}
                onChange={(e) => setSettingsForm({ ...settingsForm, defaultRatePercent: e.target.value })}
                className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
              />
            </div>

            <div>
              <label className="block text-white/65 mb-1">수수료 산정 기준</label>
              <select
                value={settingsForm.commissionBasis}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    commissionBasis: e.target.value as AffiliateCommissionBasis,
                  })
                }
                className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
              >
                <option value="net_paid_product">실결제 상품 금액 기준 (부가세 포함 · 기본)</option>
                <option value="ex_vat_supply">부가세 제외 공급가액 기준</option>
              </select>
            </div>

            <div>
              <label className="block text-white/65 mb-1">추천 유효기간 (일)</label>
              <input
                type="number"
                min="1"
                max="365"
                value={settingsForm.attributionWindowDays}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, attributionWindowDays: e.target.value })
                }
                className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
              />
            </div>

            <div>
              <label className="block text-white/65 mb-1">정산 보류기간 (일)</label>
              <input
                type="number"
                min="0"
                max="180"
                value={settingsForm.settlementHoldDays}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, settlementHoldDays: e.target.value })
                }
                className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
              />
            </div>

            <div>
              <label className="block text-white/65 mb-1">최소 지급액 (원)</label>
              <input
                type="number"
                min="0"
                step="1000"
                value={settingsForm.minPayoutAmount}
                onChange={(e) => setSettingsForm({ ...settingsForm, minPayoutAmount: e.target.value })}
                className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
              />
            </div>

            <div>
              <label className="block text-white/65 mb-1">정산 지급일 (매월 N일)</label>
              <input
                type="number"
                min="1"
                max="28"
                value={settingsForm.payoutDayOfMonth}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, payoutDayOfMonth: e.target.value })
                }
                className="w-full bg-[#160B24] border border-white/15 rounded-xl px-3 py-2 text-white"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy || data.migrationPending}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#6E2334] hover:bg-[#822B3F] border border-[#C7A97A]/50 font-bold disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            정책 설정 저장
          </button>
        </form>
      )}
    </div>
  )
}
