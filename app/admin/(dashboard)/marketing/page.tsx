'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Calendar,
  ExternalLink,
  Filter,
  Handshake,
  Info,
  Loader2,
  Mail,
  Package,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react'
import type {
  AnalyticsPeriodPreset,
  DataSectionStatus,
  MarketingAnalyticsResult,
} from '@/lib/marketing-analytics'

type MarketingTab =
  | 'overview'
  | 'channels'
  | 'contents'
  | 'funnels'
  | 'products'
  | 'customers'
  | 'newsletter'
  | 'affiliate'

const PERIOD_OPTIONS: Array<{ id: AnalyticsPeriodPreset; label: string }> = [
  { id: 'today', label: '오늘' },
  { id: 'yesterday', label: '어제' },
  { id: '7d', label: '최근 7일' },
  { id: '30d', label: '최근 30일' },
  { id: 'this_month', label: '이번 달' },
  { id: 'last_month', label: '지난달' },
  { id: 'custom', label: '사용자 지정' },
]

const TABS: Array<{ id: MarketingTab; label: string; icon: typeof BarChart3 }> = [
  { id: 'overview', label: '종합 현황', icon: BarChart3 },
  { id: 'channels', label: '유입 경로', icon: Sparkles },
  { id: 'contents', label: '콘텐츠 성과', icon: BookOpen },
  { id: 'funnels', label: '구매 전환 퍼널', icon: Filter },
  { id: 'products', label: '상품별 성과', icon: Package },
  { id: 'customers', label: '고객 성과', icon: Users },
  { id: 'newsletter', label: '뉴스레터 성과', icon: Mail },
  { id: 'affiliate', label: '추천인·파트너', icon: Handshake },
]

function formatWon(n: number | null | undefined): string {
  if (n === null || n === undefined) return '측정 불가'
  return `₩${Math.trunc(n).toLocaleString()}`
}

function formatNum(n: number | null | undefined, suffix = ''): string {
  if (n === null || n === undefined) return '측정 불가'
  return `${Math.trunc(n).toLocaleString()}${suffix}`
}

function formatRate(n: number | null | undefined): string {
  if (n === null || n === undefined) return '-'
  return `${n.toFixed(1)}%`
}

function StatusBadge({ status }: { status: DataSectionStatus }) {
  const map: Record<DataSectionStatus, { label: string; cls: string }> = {
    ok: { label: '실제 집계', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30' },
    zero: { label: '집계 0건', cls: 'bg-white/10 text-white/70 border-white/15' },
    collection_disabled: {
      label: '수집 비활성화 (OFF)',
      cls: 'bg-amber-500/15 text-amber-200 border-amber-400/35',
    },
    no_data: { label: '아직 데이터 없음', cls: 'bg-slate-500/20 text-slate-200 border-slate-400/30' },
    unmeasurable: { label: '현재 측정 불가', cls: 'bg-purple-500/15 text-purple-200 border-purple-400/30' },
    error: { label: '조회 오류', cls: 'bg-rose-500/20 text-rose-200 border-rose-400/35' },
  }
  const item = map[status]
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${item.cls}`}>
      {item.label}
    </span>
  )
}

function DeltaPill({ delta }: { delta: number | null }) {
  if (delta === null) {
    return <span className="text-[11px] text-white/40">이전 기간 비교 기준 없음</span>
  }
  const positive = delta >= 0
  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
        positive ? 'text-emerald-300' : 'text-rose-300'
      }`}
    >
      {positive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
      이전 기간 대비 {positive ? '+' : ''}
      {delta.toFixed(1)}%
    </span>
  )
}

function KpiCard({
  label,
  value,
  sub,
  delta,
}: {
  label: string
  value: string
  sub?: string
  delta?: number | null
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-2">
      <p className="text-xs text-white/60">{label}</p>
      <p className="text-2xl font-bold text-white tracking-tight">{value}</p>
      {delta !== undefined && <div><DeltaPill delta={delta} /></div>}
      {sub && <p className="text-[11px] text-white/45 break-keep">{sub}</p>}
    </div>
  )
}

export default function AdminMarketingAnalyticsPage() {
  const [tab, setTab] = useState<MarketingTab>('overview')
  const [period, setPeriod] = useState<AnalyticsPeriodPreset>('30d')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [data, setData] = useState<MarketingAnalyticsResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchAnalytics = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      const params = new URLSearchParams({ period })
      if (period === 'custom' && customStart && customEnd) {
        params.set('startDate', customStart)
        params.set('endDate', customEnd)
      }
      const res = await fetch(`/api/admin/marketing/analytics?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: 'no-store',
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok || !json?.analytics) {
        throw new Error(json?.message || '마케팅 성과 데이터를 불러오지 못했습니다.')
      }
      setData(json.analytics)
      if (!customStart) setCustomStart(json.analytics.range.startDate)
      if (!customEnd) setCustomEnd(json.analytics.range.endDate)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '마케팅 성과 조회 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [period, customStart, customEnd])

  useEffect(() => {
    if (period === 'custom' && (!customStart || !customEnd)) return
    fetchAnalytics()
  }, [fetchAnalytics, period, customStart, customEnd])

  if (loading && !data) {
    return (
      <main className="min-h-screen p-6 text-[#FAF8F3] md:p-10">
        <div className="py-32 text-center space-y-4">
          <Loader2 className="w-10 h-10 text-[var(--accent-gold)] animate-spin mx-auto" />
          <p className="text-sm text-white/70">백도화 마케팅 성과 실데이터를 집계하고 있습니다...</p>
        </div>
      </main>
    )
  }

  if (error && !data) {
    return (
      <main className="min-h-screen p-6 text-[#FAF8F3] md:p-10">
        <div className="max-w-2xl mx-auto py-20 text-center space-y-5 rounded-3xl border border-rose-500/30 bg-rose-950/20 p-10">
          <AlertCircle className="w-12 h-12 text-rose-400 mx-auto" />
          <h1 className="text-xl font-bold text-white">마케팅 성과 데이터를 불러오지 못했습니다</h1>
          <p className="text-sm text-rose-200/80">{error}</p>
          <button
            type="button"
            onClick={fetchAnalytics}
            className="inline-flex items-center gap-2 rounded-2xl bg-[var(--accent-gold)] text-[#1a0b2e] px-6 py-3 text-sm font-bold"
          >
            <RefreshCw className="w-4 h-4" />
            다시 조회하기
          </button>
        </div>
      </main>
    )
  }

  const d = data!

  return (
    <main className="min-h-screen p-6 text-[#FAF8F3] md:p-10 space-y-6">
      {/* 상단 헤더 */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs tracking-[0.25em] text-[var(--accent-gold)]/70 uppercase mb-1">
            MARKETING ANALYTICS V1.0
          </p>
          <h1 className="text-2xl md:text-3xl font-bold text-white">마케팅 성과 분석</h1>
          <p className="text-xs text-white/60 mt-1">
            기준 시간대: 한국 시간(Asia/Seoul) · 조회 기간: {d.range.startDate} ~ {d.range.endDate} ({d.range.days}일)
            {' · '}이전 비교 기간: {d.range.previousStartDate} ~ {d.range.previousEndDate}
          </p>
        </div>
        <button
          type="button"
          onClick={fetchAnalytics}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-4 py-2 text-xs font-semibold text-white"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          새로고침
        </button>
      </div>

      {/* 안전 스위치 상태 안내 배너 */}
      <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-amber-100/90 break-keep">
          <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-amber-200">
              안전 스위치 현황: 퍼널 이벤트 수집{' '}
              <strong>{d.safetySwitches.funnelCollectionEnabled ? 'ON' : 'OFF'}</strong>
              {' · '}추천인·파트너{' '}
              <strong>{d.safetySwitches.affiliateEnabled ? 'ON' : 'OFF'}</strong>
              {' · '}뉴스레터 대량발송{' '}
              <strong>{d.safetySwitches.newsletterLiveSendEnabled ? 'ON' : 'OFF'}</strong>
            </p>
            {!d.safetySwitches.funnelCollectionEnabled && (
              <p className="text-[11px] text-amber-100/75">
                현재 퍼널 이벤트 수집(MARKETING_FUNNEL_ENABLED)이 OFF 상태입니다. 주문·매출·CRM·뉴스레터 실데이터는 정상 집계되며, 방문 세션·CTA 클릭·공유·퍼널 전환 지표는 수집 활성화 이후부터 누적됩니다.
              </p>
            )}
          </div>
        </div>
        {d.externalAnalytics.ga4Configured && (
          <span className="text-[11px] text-white/60">
            외부 GA4({d.externalAnalytics.ga4MeasurementIdMasked}) 설치됨 · 서버 API 미연동
          </span>
        )}
      </div>

      {/* 기간 필터 바 */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.02] p-3">
        <Calendar className="w-4 h-4 text-[var(--accent-gold)] ml-1" />
        {PERIOD_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setPeriod(opt.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
              period === opt.id
                ? 'bg-[var(--accent-gold)] text-[#1A0B2E]'
                : 'bg-white/5 text-white/70 hover:bg-white/10 hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        ))}
        {period === 'custom' && (
          <div className="flex items-center gap-2 ml-2">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="rounded-lg bg-[#160B24] border border-white/15 px-2.5 py-1 text-xs text-white"
            />
            <span className="text-xs text-white/50">~</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="rounded-lg bg-[#160B24] border border-white/15 px-2.5 py-1 text-xs text-white"
            />
          </div>
        )}
      </div>

      {/* 8개 분석 탭 */}
      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {TABS.map((t) => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[var(--accent-gold)]/20 text-[var(--accent-gold)] border border-[var(--accent-gold)]/40'
                  : 'bg-white/[0.03] text-white/65 border border-white/5 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          )
        })}
      </div>

      {/* ================= TAB 1: 종합 현황 ================= */}
      {tab === 'overview' && (
        <section className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">마케팅 종합 현황</h2>
            <div className="flex items-center gap-2">
              <span className="text-xs text-white/50">매출 원장:</span>
              <StatusBadge status={d.sectionStatus.overview} />
              <span className="text-xs text-white/50 ml-2">퍼널 수집:</span>
              <StatusBadge status={d.sectionStatus.funnel} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="순매출 (실결제 - 환불)"
              value={formatWon(d.overview.netSales)}
              delta={d.overview.netSalesDelta}
              sub={`총 결제 ${formatWon(d.overview.grossSales)} · 환불 ${formatWon(d.overview.refundAmount)}`}
            />
            <KpiCard
              label="구매 완료 주문 수"
              value={formatNum(d.overview.paidOrderCount, '건')}
              delta={d.overview.paidOrderCountDelta}
              sub={`평균 주문금액 ${formatWon(d.overview.averageOrderValue)} · 테스트·미결제 제외`}
            />
            <KpiCard
              label="신규 구매 고객 / 재구매 고객"
              value={`${d.overview.newCustomers}명 / ${d.overview.repeatBuyersInPeriod}명`}
              delta={d.overview.newCustomersDelta}
              sub="첫 실결제 기준 신규 구매 · 누적 2회 이상 재구매"
            />
            <KpiCard
              label="퍼널 측정 고유 방문자(해시)"
              value={formatNum(d.overview.uniqueEventSessions, '명')}
              delta={d.overview.uniqueEventSessionsDelta}
              sub={`구매 전환율 ${formatRate(d.overview.purchaseConversionRate)} · ${d.overview.sessionMetricLabel}`}
            />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="상품 조회 이벤트" value={formatNum(d.overview.productViewEvents, '회')} />
            <KpiCard label="콘텐츠 CTA 클릭" value={formatNum(d.overview.ctaClickEvents, '회')} />
            <KpiCard label="장바구니 추가" value={formatNum(d.overview.addToCartEvents, '회')} />
            <KpiCard label="결제 시작" value={formatNum(d.overview.beginCheckoutEvents, '회')} />
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5 text-xs text-white/65 space-y-1.5">
            <p className="font-semibold text-white/90 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
              데이터 집계 원칙 및 지표 기준
            </p>
            <p>• 모든 매출·주문·환불은 실제 결제 검증된 orders/payments 원장 기준이며, 퍼널 구매 이벤트와 중복 합산하지 않습니다.</p>
            <p>• 고유 방문자(해시)는 회원 ID 또는 익명 IP·브라우저 조합 해시 기준이므로, 기기 변경·공용 네트워크 환경에 따라 실제 사람 수와 다를 수 있습니다.</p>
            <p>• 구매 전환율은 (검증된 구매 완료 고유 방문자 수 ÷ 해당 단계/채널 고유 방문자 수) 기준으로 계산합니다.</p>
            <p>• 광고비·ROAS·CAC 등 비용 데이터와 GA4 외부 방문자 수는 현재 서버 연동 대상이 아니므로 임의로 추정 표시하지 않습니다.</p>
          </div>
          {d.paginationTruncatedDomains.length > 0 && (
            <div className="rounded-2xl border border-rose-400/35 bg-rose-500/10 px-5 py-3.5 text-xs text-rose-200">
              조회 안전 상한에 도달한 영역이 있어 일부 과거 행이 제외되었습니다 ({d.paginationTruncatedDomains.join(', ')}). 더 짧은 기간으로 나누어 조회해 주세요.
            </div>
          )}
        </section>
      )}

      {/* ================= TAB 2: 유입 경로 & 루모라 ================= */}
      {tab === 'channels' && (
        <section className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">유입 경로별 성과 (13개 채널)</h2>
            <StatusBadge status={d.sectionStatus.channels} />
          </div>

          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.02]">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/5 text-white/70">
                <tr>
                  <th className="px-4 py-3">유입 채널</th>
                  <th className="px-4 py-3 text-right">고유 방문자(해시)</th>
                  <th className="px-4 py-3 text-right">퍼널 이벤트 수</th>
                  <th className="px-4 py-3 text-right">CRM 유입 고객</th>
                  <th className="px-4 py-3 text-right">귀속 구매 건수</th>
                  <th className="px-4 py-3 text-right">귀속 순매출</th>
                  <th className="px-4 py-3 text-right">구매 전환율 (구매/방문자)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {d.channels.map((row) => (
                  <tr key={row.channel} className="hover:bg-white/[0.03]">
                    <td className="px-4 py-3 font-medium text-white">{row.label}</td>
                    <td className="px-4 py-3 text-right">{row.uniqueSessions.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right">{row.eventCount.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right">{row.crmCustomers.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right">{row.attributedOrders.toLocaleString()}</td>
                    <td className="px-4 py-3 text-right">{formatWon(row.attributedNetSales)}</td>
                    <td className="px-4 py-3 text-right">{formatRate(row.conversionRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 루모라 → 백도화 유입 전용 분석 */}
          <div className="rounded-2xl border border-[var(--accent-gold)]/25 bg-[var(--accent-gold)]/[0.04] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-white">루모라(www.lumoracode.kr) → 백도화 유입 분석</h3>
                <p className="text-xs text-white/60 mt-0.5">{d.lumora.boundaryNote}</p>
              </div>
              <StatusBadge status={d.sectionStatus.lumora} />
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <KpiCard label="루모라 고유 방문자(해시)" value={formatNum(d.lumora.uniqueSessions, '명')} />
              <KpiCard label="귀속 구매 건수" value={formatNum(d.lumora.attributedOrders, '건')} />
              <KpiCard label="귀속 순매출" value={formatWon(d.lumora.attributedNetSales)} />
              <KpiCard label="루모라 전환율 (구매/방문자)" value={formatRate(d.lumora.conversionRate)} />
            </div>

            {d.lumora.byTestKey.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-white/85">① 무료 테스트별 유입 (utm_medium=test_result)</p>
                <div className="overflow-x-auto rounded-xl border border-white/10 bg-black/20">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-white/5 text-white/70">
                      <tr>
                        <th className="px-4 py-2.5">무료 테스트 키 (lumora_test_key)</th>
                        <th className="px-4 py-2.5 text-right">고유 방문자(해시)</th>
                        <th className="px-4 py-2.5 text-right">상품 조회</th>
                        <th className="px-4 py-2.5 text-right">귀속 구매</th>
                        <th className="px-4 py-2.5 text-right">귀속 매출</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {d.lumora.byTestKey.map((item) => (
                        <tr key={item.testKey}>
                          <td className="px-4 py-2.5 font-mono text-white">{item.testKey}</td>
                          <td className="px-4 py-2.5 text-right">{item.uniqueSessions}</td>
                          <td className="px-4 py-2.5 text-right">{item.productViews}</td>
                          <td className="px-4 py-2.5 text-right">{item.attributedOrders}</td>
                          <td className="px-4 py-2.5 text-right">{formatWon(item.attributedNetSales)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {d.lumora.byBlogPost.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-white/85">② 루모라 블로그 게시글별 유입 (utm_medium=blog)</p>
                <div className="overflow-x-auto rounded-xl border border-white/10 bg-black/20">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-white/5 text-white/70">
                      <tr>
                        <th className="px-4 py-2.5">블로그 게시글 slug (utm_content)</th>
                        <th className="px-4 py-2.5">캠페인</th>
                        <th className="px-4 py-2.5 text-right">고유 방문자(해시)</th>
                        <th className="px-4 py-2.5 text-right">상품 조회</th>
                        <th className="px-4 py-2.5 text-right">귀속 구매</th>
                        <th className="px-4 py-2.5 text-right">귀속 매출</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {d.lumora.byBlogPost.map((item) => (
                        <tr key={`${item.blogSlug}-${item.campaign}`}>
                          <td className="px-4 py-2.5 font-mono text-white">{item.blogSlug}</td>
                          <td className="px-4 py-2.5 text-white/70">{item.campaign}</td>
                          <td className="px-4 py-2.5 text-right">{item.uniqueSessions}</td>
                          <td className="px-4 py-2.5 text-right">{item.productViews}</td>
                          <td className="px-4 py-2.5 text-right">{item.attributedOrders}</td>
                          <td className="px-4 py-2.5 text-right">{formatWon(item.attributedNetSales)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {d.lumora.byLeadMagnet.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-white/85">③ 무료 전자책 캠페인별 유입 (utm_campaign=lead_magnet_*)</p>
                <div className="overflow-x-auto rounded-xl border border-white/10 bg-black/20">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-white/5 text-white/70">
                      <tr>
                        <th className="px-4 py-2.5">무료 전자책 캠페인</th>
                        <th className="px-4 py-2.5">유입 게시글 slug</th>
                        <th className="px-4 py-2.5 text-right">고유 방문자(해시)</th>
                        <th className="px-4 py-2.5 text-right">상품 조회</th>
                        <th className="px-4 py-2.5 text-right">귀속 구매</th>
                        <th className="px-4 py-2.5 text-right">귀속 매출</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {d.lumora.byLeadMagnet.map((item) => (
                        <tr key={`${item.campaign}-${item.blogSlug}`}>
                          <td className="px-4 py-2.5 font-mono text-white">{item.campaign}</td>
                          <td className="px-4 py-2.5 font-mono text-white/70">{item.blogSlug}</td>
                          <td className="px-4 py-2.5 text-right">{item.uniqueSessions}</td>
                          <td className="px-4 py-2.5 text-right">{item.productViews}</td>
                          <td className="px-4 py-2.5 text-right">{item.attributedOrders}</td>
                          <td className="px-4 py-2.5 text-right">{formatWon(item.attributedNetSales)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================= TAB 3: 콘텐츠 성과 ================= */}
      {tab === 'contents' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-white">비록 콘텐츠별 성과</h2>
              <p className="text-xs text-white/60">
                공유 수치는 버튼 클릭(시도) 기준이며 실제 카카오톡 메시지 전송 성공을 의미하지 않습니다.
              </p>
            </div>
            <StatusBadge status={d.sectionStatus.contents} />
          </div>

          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.02]">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/5 text-white/70">
                <tr>
                  <th className="px-4 py-3">게시글 제목</th>
                  <th className="px-3 py-3">카테고리</th>
                  <th className="px-3 py-3 text-right">조회</th>
                  <th className="px-3 py-3 text-right">고유 방문자(해시)</th>
                  <th className="px-3 py-3 text-right">CTA 클릭</th>
                  <th className="px-3 py-3 text-right">CTA율</th>
                  <th className="px-3 py-3 text-right">공유 (카톡/복사/모바일)</th>
                  <th className="px-3 py-3 text-right">상품 유입</th>
                  <th className="px-3 py-3 text-right">귀속 구매/매출</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {d.contents.map((c) => (
                  <tr key={c.slug} className="hover:bg-white/[0.03]">
                    <td className="px-4 py-3 font-medium text-white max-w-[260px] truncate" title={c.title}>
                      {c.title}
                    </td>
                    <td className="px-3 py-3 text-white/70">{c.categoryName}</td>
                    <td className="px-3 py-3 text-right">{c.views}</td>
                    <td className="px-3 py-3 text-right">{c.uniqueSessions}</td>
                    <td className="px-3 py-3 text-right">{c.ctaClicks}</td>
                    <td className="px-3 py-3 text-right">{formatRate(c.ctaCtr)}</td>
                    <td className="px-3 py-3 text-right font-mono">
                      {c.shareClicks} ({c.kakaoShareClicks}/{c.copyShareClicks}/{c.nativeShareClicks})
                    </td>
                    <td className="px-3 py-3 text-right">{c.attributedProductViews}</td>
                    <td className="px-3 py-3 text-right">
                      {c.attributionStatus === 'measured'
                        ? `${c.attributedOrders}건 / ${formatWon(c.attributedNetSales)}`
                        : '측정 불가'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ================= TAB 4: 구매 전환 퍼널 ================= */}
      {tab === 'funnels' && (
        <section className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">구매 전환 퍼널 (고유 방문자 해시 기준)</h2>
            <StatusBadge status={d.funnels.status} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 콘텐츠 퍼널 */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-white">콘텐츠 유입 퍼널</h3>
                <span className="text-xs text-[var(--accent-gold)]">
                  전체 전환율 {formatRate(d.funnels.contentFunnel.overallConversionRate)}
                </span>
              </div>
              <div className="space-y-3">
                {d.funnels.contentFunnel.steps.map((s) => (
                  <div key={s.key} className="rounded-xl border border-white/10 bg-black/20 p-3.5 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-white">{s.label}</p>
                      <p className="text-[11px] text-white/50">단순 이벤트 {s.eventCount.toLocaleString()}회</p>
                    </div>
                    <div className="text-right">
                      <p className="text-base font-bold text-[var(--accent-gold)]">{s.uniqueSessions.toLocaleString()}명 (해시)</p>
                      {s.stepConversionRate !== null && (
                        <p className="text-[11px] text-emerald-300">전환율 {formatRate(s.stepConversionRate)}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 상품 구매 퍼널 */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-white">상품 구매 퍼널</h3>
                <span className="text-xs text-[var(--accent-gold)]">
                  전체 전환율 {formatRate(d.funnels.productFunnel.overallConversionRate)}
                </span>
              </div>
              <div className="space-y-3">
                {d.funnels.productFunnel.steps.map((s) => (
                  <div key={s.key} className="rounded-xl border border-white/10 bg-black/20 p-3.5 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-white">{s.label}</p>
                      <p className="text-[11px] text-white/50">단순 이벤트 {s.eventCount.toLocaleString()}회</p>
                    </div>
                    <div className="text-right">
                      <p className="text-base font-bold text-[var(--accent-gold)]">{s.uniqueSessions.toLocaleString()}명 (해시)</p>
                      {s.stepConversionRate !== null && (
                        <p className="text-[11px] text-emerald-300">전환율 {formatRate(s.stepConversionRate)}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-white/55">
                장바구니 미경유 직접 결제 시작: <strong>{d.funnels.productFunnel.directCheckoutSessions}명(해시)</strong>
                {' · '}직접 구매 완료: <strong>{d.funnels.productFunnel.directPurchaseSessions}명(해시)</strong>
                {' · '}전환율 분모: 각 이전 단계 고유 방문자(해시)
              </p>
            </div>
          </div>
        </section>
      )}

      {/* ================= TAB 5: 상품별 성과 ================= */}
      {tab === 'products' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-white">상품별 성과 (비활성 상품 과거 매출 포함)</h2>
              <p className="text-xs text-white/60">
                다중 상품 주문은 order_items 항목별 금액(line_total)으로 집계해 매출 중복을 방지합니다.
              </p>
            </div>
            <StatusBadge status={d.sectionStatus.products} />
          </div>

          {d.products.unallocatedMultiItemRefundTotal > 0 && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              다중 상품 부분 환불 금액 <strong>{formatWon(d.products.unallocatedMultiItemRefundTotal)}</strong>은
              항목별 환불 배분 필드가 없어 임의 안분하지 않고 별도 표기했습니다.
            </div>
          )}

          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.02]">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/5 text-white/70">
                <tr>
                  <th className="px-4 py-3">상품명</th>
                  <th className="px-3 py-3">유형</th>
                  <th className="px-3 py-3 text-right">상품 조회</th>
                  <th className="px-3 py-3 text-right">장바구니</th>
                  <th className="px-3 py-3 text-right">판매 수량</th>
                  <th className="px-3 py-3 text-right">결제금액</th>
                  <th className="px-3 py-3 text-right">확정 환불</th>
                  <th className="px-3 py-3 text-right">순매출</th>
                  <th className="px-3 py-3 text-right">전환율</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {d.products.items.map((p) => (
                  <tr key={p.productKey} className="hover:bg-white/[0.03]">
                    <td className="px-4 py-3 font-medium text-white">
                      {p.name}
                      {!p.isActive && (
                        <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-white/50">비활성</span>
                      )}
                      {p.hasUnallocatedMultiItemRefund && (
                        <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200">부분환불 별도</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-white/60">{p.type}</td>
                    <td className="px-3 py-3 text-right">{formatNum(p.productViews)}</td>
                    <td className="px-3 py-3 text-right">{formatNum(p.addToCart)}</td>
                    <td className="px-3 py-3 text-right">{p.quantitySold.toLocaleString()}</td>
                    <td className="px-3 py-3 text-right">{formatWon(p.grossSales)}</td>
                    <td className="px-3 py-3 text-right">{formatWon(p.confirmedRefundAmount)}</td>
                    <td className="px-3 py-3 text-right font-semibold text-white">{formatWon(p.netSales)}</td>
                    <td className="px-3 py-3 text-right">{formatRate(p.conversionRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ================= TAB 6: 고객 성과 ================= */}
      {tab === 'customers' && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">고객 성과 (CRM · 주문 통합)</h2>
            <StatusBadge status={d.sectionStatus.customers} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard label="신규 가입 회원" value={formatNum(d.customers.newMembers, '명')} sub="회원가입 기준 (첫 구매와 구분)" />
            <KpiCard label="신규 구매 고객" value={formatNum(d.customers.newBuyers, '명')} sub="기간 내 첫 실결제 고객" />
            <KpiCard label="기존·재구매 고객" value={`${d.customers.existingBuyersInPeriod}명 / ${d.customers.repeatBuyersInPeriod}명`} sub="기존 구매자 재방문 / 누적 2회+ 고객" />
            <KpiCard label="평균 주문금액 (AOV)" value={formatWon(d.customers.averageOrderValue)} sub={`회원 주문 ${d.customers.memberOrdersInPeriod}건 · 비회원 ${d.customers.guestOrdersInPeriod}건`} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <KpiCard label="뉴스레터 활성 구독 고객" value={formatNum(d.customers.newsletterActiveSubscribers, '명')} />
            <KpiCard label="이메일 마케팅 수신 동의 고객" value={formatNum(d.customers.marketingAgreedCustomers, '명')} sub="crm_marketing_consents 기준" />
          </div>
          <p className="text-xs text-white/55">{d.customers.identityNote}</p>
        </section>
      )}

      {/* ================= TAB 7: 뉴스레터 성과 ================= */}
      {tab === 'newsletter' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-white">뉴스레터 성과</h2>
            <div className="flex items-center gap-3">
              <StatusBadge status={d.newsletter.status} />
              <Link
                href="/admin/newsletter"
                className="inline-flex items-center gap-1 text-xs text-[var(--accent-gold)] hover:underline"
              >
                뉴스레터 관리 이동 <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <KpiCard label="전체 / 활성 구독자" value={`${d.newsletter.totalSubscribers} / ${d.newsletter.activeSubscribers}명`} />
            <KpiCard label="기간 내 신규 / 수신 거부" value={`+${d.newsletter.newSubscribersInPeriod} / -${d.newsletter.unsubscribedInPeriod}명`} />
            <KpiCard label="마케팅 수신 동의" value={formatNum(d.newsletter.marketingAgreedCustomers, '명')} />
            <KpiCard label="기간 내 발송 캠페인" value={formatNum(d.newsletter.campaignsSentInPeriod, '건')} />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <KpiCard label="실제 발송 / 전달 성공" value={`${d.newsletter.sentCount} / ${d.newsletter.deliveredCount}건`} />
            <KpiCard label="발송 실패 / 반송" value={`${d.newsletter.failedCount} / ${d.newsletter.bouncedCount}건`} />
            <KpiCard label="웹훅 기록 열람" value={formatNum(d.newsletter.openedCount, '건')} sub="전달 성공과 별개" />
            <KpiCard label="웹훅 기록 클릭" value={formatNum(d.newsletter.clickedCount, '건')} />
          </div>

          <p className="text-xs text-white/55">{d.newsletter.openTrackingNote}</p>
        </section>
      )}

      {/* ================= TAB 8: 추천인·파트너 성과 ================= */}
      {tab === 'affiliate' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-white">추천인·파트너 성과 요약</h2>
            <div className="flex items-center gap-3">
              <StatusBadge status={d.affiliate.status} />
              <Link
                href="/admin/partners"
                className="inline-flex items-center gap-1 text-xs text-[var(--accent-gold)] hover:underline"
              >
                추천인·파트너 정산 관리 이동 <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <KpiCard label="활성 / 전체 파트너" value={`${d.affiliate.activePartners} / ${d.affiliate.totalPartners}명`} />
            <KpiCard label="기간 내 추천 유입 클릭" value={formatNum(d.affiliate.clicksInPeriod, '회')} />
            <KpiCard label="귀속 구매 / 귀속 순매출" value={`${d.affiliate.attributedOrders}건 / ${formatWon(d.affiliate.attributedNetRevenue)}`} />
            <KpiCard label="환불 조정 금액" value={formatWon(d.affiliate.refundAdjustments)} />
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <KpiCard label="정산 보류 수수료" value={formatWon(d.affiliate.pendingHoldCommission)} />
            <KpiCard label="정산 가능 수수료" value={formatWon(d.affiliate.eligibleCommission)} />
            <KpiCard label="승인 완료 수수료" value={formatWon(d.affiliate.approvedCommission)} />
            <KpiCard label="지급 완료 수수료" value={formatWon(d.affiliate.paidCommission)} />
          </div>
        </section>
      )}
    </main>
  )
}
