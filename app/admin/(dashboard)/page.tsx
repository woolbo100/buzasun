'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import {
  TrendingUp,
  CreditCard,
  Clock,
  Users,
  FileText,
  ClipboardCheck,
  Truck,
  Package,
  AlertTriangle,
  RefreshCw,
  Loader2,
  AlertCircle,
  ChevronRight,
  FlaskConical,
  Archive,
  Mail,
  Download,
  XCircle,
  RotateCcw,
  Wallet,
  Inbox,
} from 'lucide-react'
import type { AdminDashboardResult, DashboardMode, DashboardPeriod } from '@/lib/server/admin-dashboard-service'

const PERIOD_OPTIONS: Array<{ id: DashboardPeriod; label: string }> = [
  { id: 'today', label: '오늘' },
  { id: '7d', label: '최근 7일' },
  { id: '30d', label: '최근 30일' },
  { id: 'month', label: '이번 달' },
  { id: 'all', label: '전체 기간' },
]

function formatWon(n: number) {
  return `₩${Math.trunc(n || 0).toLocaleString()}`
}

export default function AdminDashboardPage() {
  const [period, setPeriod] = useState<DashboardPeriod>('30d')
  const [mode, setMode] = useState<DashboardMode>('live')
  const [trendRange, setTrendRange] = useState<'7d' | '30d'>('7d')
  const [data, setData] = useState<AdminDashboardResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchDashboard = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      const res = await fetch(
        `/api/admin/dashboard?period=${encodeURIComponent(period)}&mode=${encodeURIComponent(mode)}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        }
      )
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok || !json?.dashboard) {
        throw new Error(json?.message || '대시보드 데이터를 불러오지 못했습니다.')
      }
      setData(json.dashboard)
    } catch (err: any) {
      setError(err?.message || '대시보드 조회 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [period, mode])

  useEffect(() => {
    fetchDashboard()
  }, [fetchDashboard])

  if (loading && !data) {
    return (
      <main className="min-h-screen bg-[radial-gradient(circle_at_top,_#2A103D,_#160B24,_#0B0612)] p-6 text-[#FAF8F3] md:p-10">
        <div className="mx-auto max-w-7xl py-32 text-center space-y-4">
          <Loader2 className="w-10 h-10 text-[var(--accent-gold)] animate-spin mx-auto" />
          <p className="text-sm text-[#FAF8F3]/70">운영 DB 실데이터를 집계하는 중입니다...</p>
        </div>
      </main>
    )
  }

  if (error && !data) {
    return (
      <main className="min-h-screen bg-[radial-gradient(circle_at_top,_#2A103D,_#160B24,_#0B0612)] p-6 text-[#FAF8F3] md:p-10">
        <div className="mx-auto max-w-2xl py-24 text-center space-y-5 rounded-3xl border border-rose-500/30 bg-rose-950/20 p-10">
          <AlertCircle className="w-12 h-12 text-rose-400 mx-auto" />
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-white">대시보드 데이터를 불러오지 못했습니다</h1>
            <p className="text-sm text-rose-200/80">{error}</p>
          </div>
          <button
            type="button"
            onClick={fetchDashboard}
            className="inline-flex items-center gap-2 rounded-2xl bg-[var(--accent-gold)] text-[#1a0b2e] px-6 py-3 text-sm font-bold hover:opacity-90"
          >
            <RefreshCw className="w-4 h-4" />
            다시 조회하기
          </button>
        </div>
      </main>
    )
  }

  const d = data!
  const modeQuery = mode === 'test' ? '&mode=test' : ''
  const modeOnlyQuery = mode === 'test' ? '?mode=test' : ''
  const awaitingDepositTotal = d.pendingTasks?.awaitingDeposit ?? d.kpi.awaitingDepositCount
  const shippingPendingTotal = d.pendingTasks?.shippingPending ?? (d.shipping.pending + d.shipping.preparing)
  const reportReceivedTotal = d.pendingTasks?.reportReceived ?? d.reports.received
  const reportPendingReviewTotal = d.pendingTasks?.reportPendingReview ?? d.reports.pending_review
  const cancelRequestTotal = d.pendingTasks?.cancelRequest ?? 0
  const returnRequestTotal = d.pendingTasks?.returnRequest ?? 0
  const refundPendingTotal = d.pendingTasks?.refundPending ?? 0
  const inquiriesSummary = (d as AdminDashboardResult & {
    inquiries?: { unansweredCount: number | null; loadError: boolean }
  }).inquiries
  const unansweredInquiryError = Boolean(inquiriesSummary?.loadError) || inquiriesSummary?.unansweredCount === null
  const unansweredInquiryCount = inquiriesSummary?.unansweredCount ?? 0
  const trendPoints = trendRange === '7d' ? d.trends.last7Days : d.trends.last30Days
  const maxTrendVal = Math.max(1, ...trendPoints.map((p) => Math.max(p.paidAmount, p.netSales)))
  const totalBuyerOrders = d.breakdown.byBuyerType.memberOrders + d.breakdown.byBuyerType.guestOrders
  const memberRatio =
    totalBuyerOrders > 0 ? Math.round((d.breakdown.byBuyerType.memberOrders / totalBuyerOrders) * 100) : 0

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_#2A103D,_#160B24,_#0B0612)] p-6 text-[#FAF8F3] md:p-10">
      <div className="mx-auto max-w-7xl space-y-8 pb-16">
        {/* Header & Filters */}
        <section className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.28em] text-[var(--accent-gold)]/80">
              Baekdohwa Operations · KST ({d.kstToday})
            </p>
            <h1 className="mt-2 text-3xl font-bold md:text-4xl text-[#FAF8F3]">
              백도화 관리자 대시보드
            </h1>
            <p className="mt-2 text-sm text-[#FAF8F3]/70">
              검증된 결제·환불·리포트·배송·이메일 실데이터를 한국 시간(KST) 기준으로 실시간 집계합니다.
            </p>
            <p className="mt-1 text-[11px] text-[#FAF8F3]/50">
              ※ 순결제매출 기준: 현금흐름 기준(결제일 기준 승인금액 − 환불 확정일 기준 환불액) · PG 수수료·세금·원가 차감 전
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* 실데이터 / 테스트 구분 */}
            <div className="inline-flex rounded-2xl border border-[var(--accent-gold)]/20 bg-white/5 p-1">
              <button
                type="button"
                onClick={() => setMode('live')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                  mode === 'live'
                    ? 'bg-[#6E2334] text-[#FAF8F3] shadow'
                    : 'text-[#FAF8F3]/60 hover:text-white'
                }`}
              >
                실제 운영 데이터
              </button>
              <button
                type="button"
                onClick={() => setMode('test')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all inline-flex items-center gap-1.5 ${
                  mode === 'test'
                    ? 'bg-amber-500/30 text-amber-200 border border-amber-400/40'
                    : 'text-[#FAF8F3]/60 hover:text-white'
                }`}
              >
                <FlaskConical className="w-3.5 h-3.5" />
                테스트 ({d.counts.testOrderCount})
              </button>
            </div>

            {/* 기간 필터 */}
            <div className="inline-flex flex-wrap rounded-2xl border border-[var(--accent-gold)]/20 bg-white/5 p-1">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriod(opt.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold transition-all ${
                    period === opt.id
                      ? 'bg-[var(--accent-gold)] text-[#1a0b2e]'
                      : 'text-[#FAF8F3]/65 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={fetchDashboard}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-[var(--accent-gold)]/30 bg-white/5 px-4 py-2.5 text-xs font-bold text-[var(--accent-gold)] hover:bg-white/10 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              새로고침
            </button>
          </div>
        </section>

        {/* 경고 배너: 테스트 모드 / 레거시 안내 / 부분환불 안내 / 재조회 에러 */}
        {error && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-950/40 px-4 py-3 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span>최신 조회 중 오류가 발생했습니다: {error}</span>
            <button type="button" onClick={fetchDashboard} className="underline font-bold">
              재조회
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {mode === 'test' && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-3.5 py-1.5 text-amber-200 font-semibold">
              <FlaskConical className="w-3.5 h-3.5" />
              현재 테스트 주문 전용 조회 모드입니다 (실제 운영 매출과 분리됨)
            </span>
          )}
          <Link
            href="/admin/orders?filter=LEGACY"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-[#FAF8F3]/75 hover:border-[var(--accent-gold)]/40"
          >
            <Archive className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
            미검증 기존(legacy) 주문 {d.counts.legacyOrderCount}건 별도 보관 · 실제 매출 제외
          </Link>
          {d.kpi.partialRefundOrderCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-500/10 px-3.5 py-1.5 text-rose-200">
              부분 환불 {d.kpi.partialRefundOrderCount}건 ({formatWon(d.kpi.partialRefundAmount)}) — 상품별 임의 배분 없이 순매출에만 반영
            </span>
          )}
        </div>

        {/* 3. 핵심 경영·운영 지표 (12 KPI · 4열 × 3행) */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {/* 1행 — 매출 현황 */}
          <div className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl">
            <p className="text-xs text-[#FAF8F3]/60">오늘 결제금액 (KST)</p>
            <h2 className="mt-2 text-2xl font-bold text-[#FAF8F3]">{formatWon(d.kpi.todayPaidAmount)}</h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/50">검증된 결제 승인 기준</p>
          </div>

          <div className="rounded-3xl border border-[var(--accent-gold)]/25 bg-[#6E2334]/25 p-6 backdrop-blur-xl">
            <p className="text-xs text-[#FAF8F3]/75">오늘 순매출 (KST)</p>
            <h2 className="mt-2 text-2xl font-bold text-[var(--accent-gold)]">{formatWon(d.kpi.todayNetSales)}</h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/60">
              오늘 환불 {formatWon(d.kpi.todayRefundedAmount)} 차감 (수수료·비용 차감 전)
            </p>
          </div>

          <div className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl">
            <p className="text-xs text-[#FAF8F3]/60">이번 달 결제금액 ({d.kstMonth})</p>
            <h2 className="mt-2 text-2xl font-bold text-[#FAF8F3]">{formatWon(d.kpi.monthPaidAmount)}</h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/50">
              선택 기간 배송비 합계 {formatWon(d.kpi.shippingFeeTotal)} (상품 매출과 구분)
            </p>
          </div>

          <div className="rounded-3xl border border-[var(--accent-gold)]/25 bg-[#6E2334]/25 p-6 backdrop-blur-xl">
            <p className="text-xs text-[#FAF8F3]/75">이번 달 순매출 ({d.kstMonth})</p>
            <h2 className="mt-2 text-2xl font-bold text-[var(--accent-gold)]">{formatWon(d.kpi.monthNetSales)}</h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/60">
              이번 달 확정 환불 {formatWon(d.kpi.monthRefundedAmount)} 차감
            </p>
          </div>

          {/* 2행 — 주문 및 회원 현황 */}
          <Link
            href={`/admin/orders?filter=PAID${modeQuery}`}
            className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl hover:bg-white/10 transition-all"
          >
            <div className="flex items-center justify-between text-xs text-[#FAF8F3]/60">
              <span>결제 승인 주문 수 ({PERIOD_OPTIONS.find((o) => o.id === period)?.label})</span>
              <CreditCard className="w-4 h-4 text-[var(--accent-gold)]" />
            </div>
            <h2 className="mt-2 text-2xl font-bold">{d.kpi.paidOrderCount.toLocaleString()}건</h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/50">
              기간 순결제매출 {formatWon(d.kpi.periodNetSales)} · 전액 {formatWon(d.kpi.fullRefundAmount)} / 부분 {formatWon(d.kpi.partialRefundAmount)} (클릭 시 전체 결제완료 목록)
            </p>
          </Link>

          <Link
            href={`/admin/orders?filter=CANCELLED_REFUNDED${modeQuery}`}
            className="rounded-3xl border border-rose-400/25 bg-rose-500/10 p-6 backdrop-blur-xl hover:bg-rose-500/15 transition-all"
          >
            <div className="flex items-center justify-between text-xs text-rose-200/80">
              <span>오늘 환불·취소 금액 (KST)</span>
              <AlertTriangle className="w-4 h-4 text-rose-300" />
            </div>
            <h2 className="mt-2 text-2xl font-bold text-rose-200">
              {formatWon(d.kpi.todayRefundedAmount)}
            </h2>
            <p className="mt-2 text-[11px] text-rose-200/70">
              오늘 확정 환불 {d.kpi.todayRefundCount.toLocaleString()}건 · 미결제 취소 제외
            </p>
          </Link>

          <Link
            href="/admin/members"
            className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl hover:bg-white/10 transition-all"
          >
            <div className="flex items-center justify-between text-xs text-[#FAF8F3]/60">
              <span>전체 회원 수</span>
              <Users className="w-4 h-4 text-[var(--accent-gold)]" />
            </div>
            <h2 className="mt-2 text-2xl font-bold">{d.kpi.totalMemberCount.toLocaleString()}명</h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/50">관리자 제외 가입 회원 · 클릭 시 회원 관리 이동</p>
          </Link>

          <Link
            href="/admin/members"
            className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl hover:bg-white/10 transition-all"
          >
            <div className="flex items-center justify-between text-xs text-[#FAF8F3]/60">
              <span>신규 가입 회원 ({PERIOD_OPTIONS.find((o) => o.id === period)?.label})</span>
              <Users className="w-4 h-4 text-emerald-400" />
            </div>
            <h2 className="mt-2 text-2xl font-bold">{d.kpi.newMemberCount.toLocaleString()}명</h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/50">KST 가입일 기준 · 클릭 시 회원 관리 이동</p>
          </Link>

          {/* 3행 — 처리 대기 업무 1행 (기존 업무 처리 카드 4개 · 기간 무관 현재 미처리 전체 건수) */}
          <Link
            href={`/admin/orders?status=WAITING_DEPOSIT${modeQuery}`}
            className={`rounded-3xl border p-6 backdrop-blur-xl transition-all ${
              awaitingDepositTotal > 0
                ? 'border-amber-400/35 bg-amber-500/12 hover:bg-amber-500/18'
                : 'border-[var(--accent-gold)]/20 bg-white/5 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[#FAF8F3]/75">
              <span>무통장 입금 확인 대기</span>
              <Clock className={`w-4 h-4 ${awaitingDepositTotal > 0 ? 'text-amber-300' : 'text-[var(--accent-gold)]'}`} />
            </div>
            <h2
              className={`mt-2 text-2xl font-bold ${
                awaitingDepositTotal > 0 ? 'text-amber-200' : 'text-[#FAF8F3]'
              }`}
            >
              {awaitingDepositTotal.toLocaleString()}건
            </h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/55">클릭 시 입금 확인 대기 주문으로 이동</p>
          </Link>

          <Link
            href={`/admin/orders?status=SHIPPING_PENDING${modeQuery}`}
            className={`rounded-3xl border p-6 backdrop-blur-xl transition-all ${
              shippingPendingTotal > 0
                ? 'border-amber-400/35 bg-amber-500/12 hover:bg-amber-500/18'
                : 'border-[var(--accent-gold)]/20 bg-white/5 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[#FAF8F3]/75">
              <span>배송 처리 대기</span>
              <Truck className={`w-4 h-4 ${shippingPendingTotal > 0 ? 'text-amber-300' : 'text-[var(--accent-gold)]'}`} />
            </div>
            <h2
              className={`mt-2 text-2xl font-bold ${
                shippingPendingTotal > 0 ? 'text-amber-200' : 'text-[#FAF8F3]'
              }`}
            >
              {shippingPendingTotal.toLocaleString()}건
            </h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/55">
              결제완료 실물 미발송 (대기 {d.shipping.pending} · 준비 {d.shipping.preparing})
            </p>
          </Link>

          <Link
            href={`/admin/reports?status=received${modeQuery}`}
            className={`rounded-3xl border p-6 backdrop-blur-xl transition-all ${
              reportReceivedTotal > 0
                ? 'border-amber-400/35 bg-amber-500/12 hover:bg-amber-500/18'
                : 'border-[var(--accent-gold)]/20 bg-white/5 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[#FAF8F3]/75">
              <span>리포트 제작 대기</span>
              <FileText className={`w-4 h-4 ${reportReceivedTotal > 0 ? 'text-amber-300' : 'text-[var(--accent-gold)]'}`} />
            </div>
            <h2
              className={`mt-2 text-2xl font-bold ${
                reportReceivedTotal > 0 ? 'text-amber-200' : 'text-[#FAF8F3]'
              }`}
            >
              {reportReceivedTotal.toLocaleString()}건
            </h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/55">
              클릭 시 신규 접수·제작 대기 목록으로 이동
            </p>
          </Link>

          <Link
            href={`/admin/reports?status=pending_review${modeQuery}`}
            className={`rounded-3xl border p-6 backdrop-blur-xl transition-all ${
              reportPendingReviewTotal > 0
                ? 'border-amber-400/35 bg-amber-500/12 hover:bg-amber-500/18'
                : 'border-[var(--accent-gold)]/20 bg-white/5 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[#FAF8F3]/75">
              <span>리포트 검수 대기</span>
              <ClipboardCheck className={`w-4 h-4 ${reportPendingReviewTotal > 0 ? 'text-amber-300' : 'text-[var(--accent-gold)]'}`} />
            </div>
            <h2
              className={`mt-2 text-2xl font-bold ${
                reportPendingReviewTotal > 0 ? 'text-amber-200' : 'text-[#FAF8F3]'
              }`}
            >
              {reportPendingReviewTotal.toLocaleString()}건
            </h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/55">
              클릭 시 검수·승인 대기 목록으로 이동
            </p>
          </Link>

          {/* 4행 — 처리 대기 업무 2행 (추가 업무 처리 카드 4개 · 기간 무관 현재 미처리 전체 건수) */}
          <Link
            href={`/admin/orders?task=CANCEL_REQUEST${modeQuery}`}
            className={`rounded-3xl border p-6 backdrop-blur-xl transition-all ${
              cancelRequestTotal > 0
                ? 'border-rose-400/40 bg-[#6E2334]/35 hover:bg-[#6E2334]/45'
                : 'border-[var(--accent-gold)]/20 bg-white/5 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[#FAF8F3]/75">
              <span>취소 신청 대기</span>
              <XCircle className={`w-4 h-4 ${cancelRequestTotal > 0 ? 'text-rose-300' : 'text-[var(--accent-gold)]'}`} />
            </div>
            <h2
              className={`mt-2 text-2xl font-bold ${
                cancelRequestTotal > 0 ? 'text-rose-200' : 'text-[#FAF8F3]'
              }`}
            >
              {cancelRequestTotal.toLocaleString()}건
            </h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/55">
              클릭 시 취소 신청 대기 주문으로 이동
            </p>
          </Link>

          <Link
            href={`/admin/orders?task=RETURN_REQUEST${modeQuery}`}
            className={`rounded-3xl border p-6 backdrop-blur-xl transition-all ${
              returnRequestTotal > 0
                ? 'border-rose-400/40 bg-[#6E2334]/35 hover:bg-[#6E2334]/45'
                : 'border-[var(--accent-gold)]/20 bg-white/5 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[#FAF8F3]/75">
              <span>반품 신청 대기</span>
              <RotateCcw className={`w-4 h-4 ${returnRequestTotal > 0 ? 'text-rose-300' : 'text-[var(--accent-gold)]'}`} />
            </div>
            <h2
              className={`mt-2 text-2xl font-bold ${
                returnRequestTotal > 0 ? 'text-rose-200' : 'text-[#FAF8F3]'
              }`}
            >
              {returnRequestTotal.toLocaleString()}건
            </h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/55">
              클릭 시 반품 신청·회수 대기 주문으로 이동
            </p>
          </Link>

          <Link
            href={`/admin/orders?task=REFUND_PENDING${modeQuery}`}
            className={`rounded-3xl border p-6 backdrop-blur-xl transition-all ${
              refundPendingTotal > 0
                ? 'border-rose-400/40 bg-[#6E2334]/35 hover:bg-[#6E2334]/45'
                : 'border-[var(--accent-gold)]/20 bg-white/5 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[#FAF8F3]/75">
              <span>환불 처리 대기</span>
              <Wallet className={`w-4 h-4 ${refundPendingTotal > 0 ? 'text-rose-300' : 'text-[var(--accent-gold)]'}`} />
            </div>
            <h2
              className={`mt-2 text-2xl font-bold ${
                refundPendingTotal > 0 ? 'text-rose-200' : 'text-[#FAF8F3]'
              }`}
            >
              {refundPendingTotal.toLocaleString()}건
            </h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/55">
              클릭 시 환불 처리 대기 주문으로 이동
            </p>
          </Link>

          <Link
            href="/admin/inquiries?status=unanswered"
            className={`rounded-3xl border p-6 backdrop-blur-xl transition-all ${
              unansweredInquiryError
                ? 'border-rose-500/45 bg-rose-950/35 hover:bg-rose-950/45'
                : unansweredInquiryCount > 0
                ? 'border-rose-400/40 bg-[#6E2334]/35 hover:bg-[#6E2334]/45'
                : 'border-[var(--accent-gold)]/20 bg-white/5 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[#FAF8F3]/75">
              <span>비공개 1:1 문의 미답변</span>
              <Inbox
                className={`w-4 h-4 ${
                  unansweredInquiryError || unansweredInquiryCount > 0
                    ? 'text-rose-300'
                    : 'text-[var(--accent-gold)]'
                }`}
              />
            </div>
            <h2
              className={`mt-2 text-2xl font-bold ${
                unansweredInquiryError
                  ? 'text-rose-300'
                  : unansweredInquiryCount > 0
                  ? 'text-rose-200'
                  : 'text-[#FAF8F3]'
              }`}
            >
              {unansweredInquiryError ? '조회 오류' : `${unansweredInquiryCount.toLocaleString()}건`}
            </h2>
            <p className="mt-2 text-[11px] text-[#FAF8F3]/55">
              {unansweredInquiryError
                ? '문의 집계 조회 실패 · 클릭하여 직접 확인'
                : '클릭 시 미답변 1:1 문의 목록으로 이동'}
            </p>
          </Link>
        </section>

        {/* 4. 매출 추이 그래프 & 상품 유형/순위 */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <TrendingUp className="w-5 h-5 text-[var(--accent-gold)]" />
                  매출 추이 (KST)
                </h2>
                <p className="text-xs text-[#FAF8F3]/55 mt-0.5">결제금액 대비 순매출 일별 흐름</p>
              </div>
              <div className="inline-flex rounded-xl border border-white/10 bg-white/5 p-1">
                <button
                  type="button"
                  onClick={() => setTrendRange('7d')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold ${
                    trendRange === '7d' ? 'bg-[var(--accent-gold)] text-[#1a0b2e]' : 'text-white/60'
                  }`}
                >
                  최근 7일
                </button>
                <button
                  type="button"
                  onClick={() => setTrendRange('30d')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold ${
                    trendRange === '30d' ? 'bg-[var(--accent-gold)] text-[#1a0b2e]' : 'text-white/60'
                  }`}
                >
                  최근 30일
                </button>
              </div>
            </div>

            <div className="h-52 flex items-end gap-1.5 pt-6 border-b border-white/10 pb-2 overflow-x-auto">
              {trendPoints.map((pt) => {
                const barH = Math.max(4, Math.round((pt.paidAmount / maxTrendVal) * 140))
                return (
                  <div
                    key={pt.date}
                    title={`${pt.date} | 결제 ${formatWon(pt.paidAmount)} | 순매출 ${formatWon(pt.netSales)} | ${pt.orderCount}건`}
                    className="flex-1 min-w-[14px] flex flex-col items-center justify-end gap-1.5 group"
                  >
                    <div
                      className="w-full max-w-[26px] rounded-t-md bg-gradient-to-t from-[#6E2334] to-[var(--accent-gold)] transition-all group-hover:opacity-85"
                      style={{ height: `${pt.paidAmount > 0 ? barH : 3}px`, opacity: pt.paidAmount > 0 ? 1 : 0.2 }}
                    />
                    <span className="text-[10px] text-[#FAF8F3]/45 whitespace-nowrap">
                      {trendRange === '7d' ? pt.label : pt.date.endsWith('01') || pt.date.endsWith('15') || pt.date === d.kstToday ? pt.label : ''}
                    </span>
                  </div>
                )
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#FAF8F3]/60">
              <span>막대에 마우스를 올리면 일자별 결제·순매출·건수가 표시됩니다.</span>
              <span>기간 결제합계 {formatWon(d.kpi.periodPaidAmount)}</span>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl space-y-5">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Package className="w-5 h-5 text-[var(--accent-gold)]" />
              상품 유형 · 구매 비중
            </h2>

            <div className="space-y-3">
              {d.breakdown.byProductType.map((t) => (
                <div key={t.type} className="flex items-center justify-between rounded-2xl bg-white/5 border border-white/10 px-4 py-2.5 text-sm">
                  <div>
                    <span className="font-semibold text-[#FAF8F3]">{t.label}</span>
                    <span className="text-xs text-[#FAF8F3]/50 ml-2">{t.quantity}개 · {t.orderCount}건</span>
                  </div>
                  <span className="font-bold text-[var(--accent-gold)]">{formatWon(t.salesAmount)}</span>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-white/10 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#FAF8F3]/65">회원 vs 비회원 주문 비중 (주문 건수 기준)</span>
                <span className="font-bold">
                  회원 {d.breakdown.byBuyerType.memberOrders}건 ({memberRatio}%) · 비회원 {d.breakdown.byBuyerType.guestOrders}건
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/10 overflow-hidden flex">
                <div className="bg-[var(--accent-gold)] h-full" style={{ width: `${memberRatio}%` }} />
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {d.breakdown.byPaymentMethod.length > 0 ? (
                  d.breakdown.byPaymentMethod.map((pm) => (
                    <span key={pm.method} className="rounded-lg bg-white/5 border border-white/10 px-2.5 py-1 text-[11px] text-[#FAF8F3]/80">
                      {pm.label}: {pm.orderCount}건 ({formatWon(pm.amount)})
                    </span>
                  ))
                ) : (
                  <span className="text-[#FAF8F3]/45">선택 기간 결제수단 집계 없음</span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 상품별 판매 순위 */}
        <section className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">상품별 판매 순위 (주문 당시 확정 금액 기준)</h2>
            <span className="text-xs text-[#FAF8F3]/50">번들·구성 전자책 중복 합산 없음</span>
          </div>
          {d.breakdown.topProducts.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#FAF8F3]/50">선택 기간 내 검증된 상품 판매 기록이 없습니다.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs text-[#FAF8F3]/50">
                    <th className="py-2.5 pr-4">순위</th>
                    <th className="py-2.5 pr-4">상품명</th>
                    <th className="py-2.5 pr-4">유형</th>
                    <th className="py-2.5 pr-4 text-right">판매 수량</th>
                    <th className="py-2.5 text-right">확정 판매금액</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {d.breakdown.topProducts.map((p, idx) => (
                    <tr key={p.productKey}>
                      <td className="py-2.5 pr-4 font-bold text-[var(--accent-gold)]">{idx + 1}</td>
                      <td className="py-2.5 pr-4 font-medium">{p.productName}</td>
                      <td className="py-2.5 pr-4 text-xs text-[#FAF8F3]/65">{p.productTypeLabel}</td>
                      <td className="py-2.5 pr-4 text-right">{p.quantity.toLocaleString()}개</td>
                      <td className="py-2.5 text-right font-bold">{formatWon(p.salesAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* 5. 리포트 제작 관리 현황 & 6. 실물 배송 현황 */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <FileText className="w-5 h-5 text-[var(--accent-gold)]" />
                  리포트 제작 관리 현황
                </h2>
                <p className="text-[11px] text-[#FAF8F3]/50 mt-0.5">개별 리포트 제작 건수 기준 (복수 리포트 주문 시 주문 수와 구분)</p>
              </div>
              <Link href={`/admin/reports${modeOnlyQuery}`} className="text-xs text-[var(--accent-gold)] hover:underline">
                리포트 제작소 →
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                { label: '신규 접수', count: d.reports.received, href: `/admin/reports?status=received${modeQuery}` },
                { label: '제작 중', count: d.reports.writing, href: `/admin/reports?status=writing${modeQuery}` },
                { label: '검수 대기', count: d.reports.pending_review, href: `/admin/reports?status=pending_review${modeQuery}` },
                { label: '수정 필요', count: d.reports.rejected, href: `/admin/reports?status=rejected${modeQuery}` },
                { label: '승인 완료', count: d.reports.approved, href: `/admin/reports?status=completed${modeQuery}` },
                { label: '고객 전달 완료', count: d.reports.delivered, href: `/admin/reports?status=completed${modeQuery}` },
              ].map((st) => (
                <Link
                  key={st.label}
                  href={st.href}
                  className="rounded-2xl border border-white/10 bg-white/5 p-3.5 hover:border-[var(--accent-gold)]/40 transition-all"
                >
                  <p className="text-xs text-[#FAF8F3]/60">{st.label}</p>
                  <p className="mt-1 text-xl font-bold text-[#FAF8F3]">{st.count}건</p>
                </Link>
              ))}
            </div>
          </div>

          <div className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Truck className="w-5 h-5 text-[var(--accent-gold)]" />
                실물 상품 배송 현황
              </h2>
              <span
                className={`text-[11px] px-2.5 py-1 rounded-full border font-bold ${
                  d.shipping.physicalSalesEnabled
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/15 bg-white/5 text-[#FAF8F3]/60'
                }`}
              >
                실물 판매: {d.shipping.physicalSalesEnabled ? '활성화' : '비활성(준비중)'}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: '배송 처리 대기', count: d.shipping.pending, href: `/admin/orders?filter=SHIPPING_PENDING${modeQuery}` },
                { label: '배송 준비 중', count: d.shipping.preparing, href: `/admin/orders?filter=SHIPPING_PENDING${modeQuery}` },
                { label: '배송 중', count: d.shipping.shipped, href: `/admin/orders?filter=SHIPPING_IN_PROGRESS${modeQuery}` },
                { label: '배송 완료', count: d.shipping.delivered, href: `/admin/orders?filter=SHIPPING_DELIVERED${modeQuery}` },
              ].map((st) => (
                <Link
                  key={st.label}
                  href={st.href}
                  className="rounded-2xl border border-white/10 bg-white/5 p-3.5 hover:border-[var(--accent-gold)]/40 transition-all"
                >
                  <p className="text-xs text-[#FAF8F3]/60">{st.label}</p>
                  <p className="mt-1 text-xl font-bold text-[#FAF8F3]">{st.count}건</p>
                </Link>
              ))}
            </div>
            <p className="text-xs text-[#FAF8F3]/55">
              결제 완료·미환불 실물 주문만 발송 가능 집계 · 입금 대기 실물 주문 {d.shipping.unpaidPhysicalCount}건 (발송 불가)
            </p>
          </div>
        </section>

        {/* 6-2. 취소·반품·환불 신청 현황 (실제 order_claim_requests DB 연동) */}
        <section className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-rose-300" />
              취소·반품·환불 신청 현황
            </h2>
            <Link
              href={`/admin/orders?claimStatus=PENDING${modeQuery}`}
              className="text-xs text-[var(--accent-gold)] hover:underline"
            >
              신청 대기 주문 보기 →
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { label: '신규 신청 (검토 대기)', count: d.claims.requested, href: `/admin/orders?claimStatus=PENDING${modeQuery}`, highlight: d.claims.requested > 0 },
              { label: '관리자 검토 중', count: d.claims.reviewing, href: `/admin/orders?claimStatus=PENDING${modeQuery}`, highlight: d.claims.reviewing > 0 },
              { label: '반품 회수·검수 대기', count: d.claims.returnWaiting, href: `/admin/orders?task=RETURN_REQUEST${modeQuery}`, highlight: d.claims.returnWaiting > 0 },
              { label: '환불 처리 대기', count: refundPendingTotal, href: `/admin/orders?task=REFUND_PENDING${modeQuery}`, highlight: refundPendingTotal > 0 },
              { label: '처리 완료', count: d.claims.completed, href: `/admin/orders?status=CANCELLED_REFUNDED${modeQuery}`, highlight: false },
            ].map((st) => (
              <Link
                key={st.label}
                href={st.href}
                className={`rounded-2xl border p-3.5 transition-all ${
                  st.highlight
                    ? 'border-rose-400/40 bg-rose-500/10 hover:bg-rose-500/20'
                    : 'border-white/10 bg-white/5 hover:border-[var(--accent-gold)]/40'
                }`}
              >
                <p className="text-xs text-[#FAF8F3]/65">{st.label}</p>
                <p className={`mt-1 text-xl font-bold ${st.highlight ? 'text-rose-200' : 'text-[#FAF8F3]'}`}>
                  {st.count}건
                </p>
              </Link>
            ))}
          </div>
        </section>

        {/* 7. 고객·상품 관리 현황 & 8. 운영 알림 */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">상품 · 고객 관리 현황</h2>
              <div className="flex items-center gap-3 text-xs">
                <Link href="/admin/members" className="text-[var(--accent-gold)] hover:underline">
                  회원 관리 →
                </Link>
                <Link href="/admin/products" className="text-[var(--accent-gold)] hover:underline">
                  상품 관리 →
                </Link>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <Link
                href="/admin/orders?purchaseType=FIRST"
                className="rounded-2xl bg-white/5 border border-white/10 p-3 hover:border-[var(--accent-gold)]/40 transition-all"
              >
                <span className="text-[#FAF8F3]/55">첫 구매 고객 (운영 유효)</span>
                <p className="text-lg font-bold mt-0.5 text-[#FAF8F3]">
                  {d.catalogAndCustomers.firstPurchaseCustomers.toLocaleString()}명
                </p>
              </Link>
              <Link
                href="/admin/orders?purchaseType=REPEAT"
                className="rounded-2xl bg-white/5 border border-white/10 p-3 hover:border-[var(--accent-gold)]/40 transition-all"
              >
                <span className="text-[#FAF8F3]/55">재구매 고객 (2회 이상)</span>
                <p className="text-lg font-bold mt-0.5 text-[var(--accent-gold)]">
                  {d.catalogAndCustomers.repeatPurchaseCustomers.toLocaleString()}명
                </p>
              </Link>
              <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
                <span className="text-[#FAF8F3]/55">판매 활성 / 비활성 상품</span>
                <p className="text-lg font-bold mt-0.5">
                  {d.catalogAndCustomers.activeProducts} / {d.catalogAndCustomers.inactiveProducts}개
                </p>
              </div>
              <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
                <span className="text-[#FAF8F3]/55">할인 진행 / 예정</span>
                <p className="text-lg font-bold mt-0.5">
                  {d.catalogAndCustomers.saleActiveProducts} / {d.catalogAndCustomers.saleScheduledProducts}개
                </p>
              </div>
              <div className="col-span-2 rounded-2xl bg-white/5 border border-white/10 p-3 flex items-center justify-between">
                <span className="text-[#FAF8F3]/55">PDF 미등록 / 판매 준비 미완료</span>
                <p className="text-base font-bold text-amber-300">
                  {d.catalogAndCustomers.missingPdfEbooks} / {d.catalogAndCustomers.notReadyProducts}개
                </p>
              </div>
            </div>
            <p className="text-[11px] text-[#FAF8F3]/50">
              ※ 첫 구매·재구매 카드는 고유 고객 수(명) 기준이며, 클릭 시 해당 고객의 주문 목록(건)으로 이동합니다. 비회원은 주문 이메일 기준입니다.
            </p>
          </div>

          <div className="lg:col-span-7 rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl space-y-4">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-300" />
              시스템 운영 알림
            </h2>
            <p className="text-[11px] text-[#FAF8F3]/50 -mt-2">
              상단 8개 처리 대기 업무 외 이메일·다운로드·상품 준비 상태를 점검합니다.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {[
                { label: '이메일 발송 실패', count: d.alerts.emailFailed, isError: false, href: `/admin/orders${modeOnlyQuery}` },
                { label: '이메일 재시도 대기', count: d.alerts.emailRetryWaiting, isError: false, href: `/admin/orders${modeOnlyQuery}` },
                { label: '다운로드 링크 발급 오류', count: d.alerts.downloadLinkFailed, isError: false, href: `/admin/orders${modeOnlyQuery}` },
                { label: '판매 준비 미완료 상품', count: d.alerts.notReadyProducts, isError: false, href: '/admin/products' },
              ].map((al) => (
                <Link
                  key={al.label}
                  href={al.href}
                  className={`rounded-2xl border p-3 flex items-center justify-between transition-all ${
                    al.isError
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
                      : al.count > 0
                      ? 'border-amber-400/40 bg-amber-500/10 text-amber-100 hover:bg-amber-500/20'
                      : 'border-white/10 bg-white/5 text-[#FAF8F3]/70 hover:border-white/25'
                  }`}
                >
                  <span>{al.label}</span>
                  <span className="font-bold text-sm">
                    {al.isError ? '조회 오류' : al.count}
                  </span>
                </Link>
              ))}
            </div>
            <div className="flex flex-wrap gap-4 pt-1 text-[11px] text-[#FAF8F3]/55">
              <span className="inline-flex items-center gap-1">
                <Mail className="w-3.5 h-3.5" />
                이메일 발송 서비스 접수 완료: {d.alerts.emailAcceptedByProvider}건 (고객 수신 완료와 구분)
              </span>
              <span className="inline-flex items-center gap-1">
                <Download className="w-3.5 h-3.5" />
                다운로드 링크 발급 기록: {d.alerts.downloadLinkIssued}건 (실제 다운로드 완료 횟수와 구분)
              </span>
            </div>
          </div>
        </section>

        {/* 9. 최근 주문 목록 (10건) */}
        <section className="rounded-3xl border border-[var(--accent-gold)]/20 bg-white/5 p-6 backdrop-blur-xl space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">최근 주문 목록 (최신 10건)</h2>
            <Link href="/admin/orders" className="text-xs text-[var(--accent-gold)] hover:underline inline-flex items-center gap-1">
              전체 주문 보기 <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {d.recentOrders.length === 0 ? (
            <div className="py-12 text-center rounded-2xl border border-dashed border-white/10 text-sm text-[#FAF8F3]/55">
              {mode === 'test'
                ? '표시할 테스트 주문이 없습니다.'
                : '아직 검증된 신규 운영 주문이 없습니다. (미검증 기존 주문은 상단 레거시 안내에서 확인할 수 있습니다.)'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-xs text-[#FAF8F3]/50">
                    <th className="py-2.5 pr-4">주문번호</th>
                    <th className="py-2.5 pr-4">주문 일시 (KST)</th>
                    <th className="py-2.5 pr-4">상품명</th>
                    <th className="py-2.5 pr-4 text-right">주문 금액</th>
                    <th className="py-2.5 pr-4">결제수단</th>
                    <th className="py-2.5 pr-4">결제 상태</th>
                    <th className="py-2.5 pr-4">이행 상태</th>
                    <th className="py-2.5 pr-4">구분</th>
                    <th className="py-2.5 text-right">상세</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {d.recentOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-white/5">
                      <td className="py-3 pr-4 font-mono text-xs text-[var(--accent-gold)]">{o.merchantUid}</td>
                      <td className="py-3 pr-4 text-xs text-[#FAF8F3]/65 whitespace-nowrap">
                        {new Date(o.createdAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}
                      </td>
                      <td className="py-3 pr-4 font-medium">{o.productName}</td>
                      <td className="py-3 pr-4 text-right font-bold">{formatWon(o.totalAmount)}</td>
                      <td className="py-3 pr-4 text-xs">{o.paymentMethodLabel}</td>
                      <td className="py-3 pr-4 text-xs">{o.paymentStatus}</td>
                      <td className="py-3 pr-4 text-xs text-[#FAF8F3]/75">{o.fulfillmentLabel}</td>
                      <td className="py-3 pr-4 text-xs">{o.buyerType}</td>
                      <td className="py-3 text-right">
                        <Link
                          href={`/admin/orders/${o.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-xs hover:border-[var(--accent-gold)]/50"
                        >
                          보기
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* 마케팅 성과 분석 바로가기 (기존 매출 통계와 중복 없이 상세 분석으로 연결) */}
        <section className="rounded-3xl border border-[var(--accent-gold)]/20 bg-[var(--accent-gold)]/[0.04] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold tracking-wider text-[var(--accent-gold)]">
              MARKETING ANALYTICS V1.0
            </p>
            <h2 className="text-base font-bold text-white">마케팅 데이터 및 성과 분석</h2>
            <p className="text-xs text-[#FAF8F3]/65">
              유입 경로(루모라 포함), 비록 콘텐츠 성과, 구매 전환 퍼널, 상품·고객·뉴스레터·추천인 통합 지표를 확인합니다.
            </p>
          </div>
          <Link
            href="/admin/marketing"
            className="inline-flex items-center gap-1.5 rounded-2xl bg-[var(--accent-gold)] text-[#1a0b2e] px-5 py-2.5 text-xs font-bold hover:opacity-90 transition-opacity"
          >
            마케팅 성과 분석 보기
            <ChevronRight className="w-4 h-4" />
          </Link>
        </section>
      </div>
    </main>
  )
}
