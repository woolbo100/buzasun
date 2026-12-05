'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import {
  ClipboardList,
  Search,
  Clock,
  Edit3,
  CheckCircle2,
  Loader2,
  ChevronRight,
  User,
  Calendar,
  AlertCircle,
  FileText,
  FlaskConical,
} from 'lucide-react'

function getCustomerDisplayStatus(report: any) {
  if (report.report_review_status === 'approved' || report.report_status === '발송완료') {
    return { label: '제공완료', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' }
  }
  if (report.report_review_status === 'pending_review') {
    return { label: '최종 검수중', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' }
  }
  if (report.report_review_status === 'rejected') {
    return { label: '검수 반려', cls: 'bg-red-500/15 text-red-300 border-red-500/30' }
  }
  if (report.report_status === '작성중' || report.report_review_status === 'writing') {
    return { label: '제작중', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' }
  }
  return { label: '접수완료', cls: 'bg-white/10 text-white/70 border-white/20' }
}

export default function AdminReportsPage() {
  const [activeTab, setActiveTab] = useState(() => {
    if (typeof window !== 'undefined') {
      const s = new URLSearchParams(window.location.search).get('status')
      if (s && ['all', '접수완료', '작성중', '발송완료'].includes(s)) return s
    }
    return 'all'
  })
  const [testMode, setTestMode] = useState(false)
  const [reports, setReports] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')

  const tabs = [
    { id: 'all', label: '전체', icon: ClipboardList },
    { id: '접수완료', label: '접수완료', icon: Clock },
    { id: '작성중', label: '제작중 · 검수중', icon: Edit3 },
    { id: '발송완료', label: '제공완료', icon: CheckCircle2 },
  ]

  const fetchReports = useCallback(async () => {
    try {
      setLoading(true)
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token
      const res = await fetch(
        `/api/admin/reports?status=${encodeURIComponent(activeTab)}&testMode=${testMode ? 'true' : 'false'}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        }
      )
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json.message || '리포트 목록 로드 실패')
      setReports(json.reports || [])
    } catch (err: any) {
      console.error('리포트 목록 조회 오류:', err.message)
    } finally {
      setLoading(false)
    }
  }, [activeTab, testMode])

  useEffect(() => {
    fetchReports()
  }, [fetchReports])

  const q = searchTerm.trim().toLowerCase()
  const filteredReports = reports.filter((r) => {
    if (!q) return true
    return (
      r.customer_name?.toLowerCase().includes(q) ||
      r.customer_email?.toLowerCase().includes(q) ||
      r.merchant_uid?.toLowerCase().includes(q) ||
      r.product_name?.toLowerCase().includes(q)
    )
  })

  return (
    <main className="p-6 md:p-10 space-y-8 animate-in fade-in duration-700">
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <h1 className="text-3xl font-elegant font-bold text-white flex items-center gap-3">
            <ClipboardList className="text-accent-gold" /> 리포트 제작소
          </h1>
          <p className="text-white/40 mt-2 text-sm">
            실제 결제 검증이 완료된 개인 맞춤형 리포트 주문을 제작하고 PDF를 업로드·검수·승인합니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setTestMode((prev) => !prev)}
            className={`px-4 py-2.5 rounded-2xl text-xs font-bold border flex items-center gap-2 transition-all ${
              testMode
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                : 'bg-white/5 text-white/50 border-white/10 hover:text-white'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            {testMode ? '테스트 주문 보기 (분리됨)' : '실제 주문만 보기'}
          </button>

          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/20" />
            <input
              type="text"
              placeholder="고객명, 이메일, 주문번호, 상품명..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-11 pr-6 py-3 bg-white/5 border border-white/10 rounded-2xl text-sm text-white focus:outline-none focus:border-accent-gold transition-all w-full md:w-72"
            />
          </div>
        </div>
      </section>

      <div className="flex flex-wrap gap-2 p-1 bg-white/5 rounded-2xl w-fit">
        {tabs.map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-5 py-2.5 rounded-xl text-xs md:text-sm font-bold transition-all flex items-center gap-2 ${
                isActive ? 'bg-accent-gold text-[#1a0f2e] shadow-lg' : 'text-white/40 hover:text-white/70'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          )
        })}
      </div>

      <section className="grid grid-cols-1 gap-4">
        {loading ? (
          <div className="py-32 text-center gungjung-glass rounded-3xl border border-white/5">
            <Loader2 className="w-10 h-10 text-accent-gold animate-spin mx-auto mb-4" />
            <p className="text-white/40 text-sm">리포트 목록을 불러오는 중입니다...</p>
          </div>
        ) : filteredReports.length === 0 ? (
          <div className="py-32 text-center gungjung-glass rounded-3xl border border-white/5">
            <AlertCircle className="w-10 h-10 text-white/10 mx-auto mb-4" />
            <p className="text-white/30 text-sm">
              {testMode ? '조회된 테스트 리포트 주문이 없습니다.' : '조회된 실제 결제완료 리포트 신청 내역이 없습니다.'}
            </p>
          </div>
        ) : (
          filteredReports.map((report) => {
            const statusInfo = getCustomerDisplayStatus(report)
            const paidAt = report.payments?.[0]?.verified_at
            const reportItemName = report.order_items?.[0]?.product_name || report.product_name
            const hasPdf = Boolean(report.report_file_path)

            return (
              <Link key={report.id} href={`/admin/reports/${report.id}`} className="group">
                <div className="gungjung-glass p-6 border border-white/5 rounded-[1.75rem] hover:border-accent-gold/30 transition-all flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
                  <div className="flex items-start gap-5">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-accent-gold/20 to-purple-500/20 flex items-center justify-center border border-white/10 shrink-0">
                      <User className="w-5 h-5 text-accent-gold" />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-white">{report.customer_name}</h3>
                        <span className="text-[10px] bg-white/10 text-white/60 px-2 py-0.5 rounded-md font-mono">
                          {report.merchant_uid}
                        </span>
                        <span className="text-[10px] bg-white/5 text-white/50 px-2 py-0.5 rounded-md border border-white/10">
                          {report.buyer_type === 'guest' ? '비회원' : '회원'}
                        </span>
                        <span className={`text-[10px] px-2.5 py-0.5 rounded-full border font-bold ${statusInfo.cls}`}>
                          {statusInfo.label}
                        </span>
                      </div>

                      <p className="text-sm text-accent-gold/80 font-medium">{reportItemName}</p>

                      <div className="flex flex-wrap items-center gap-4 text-[11px] text-white/40 pt-0.5">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3" /> 주문 {new Date(report.created_at).toLocaleDateString('ko-KR')}
                        </span>
                        {paidAt && <span>결제 {new Date(paidAt).toLocaleDateString('ko-KR')}</span>}
                        <span>결제상태: {report.payment_status}</span>
                        <span className="flex items-center gap-1">
                          <FileText className="w-3 h-3" />
                          {hasPdf ? `PDF v${report.report_file_version} 등록됨` : 'PDF 미등록'}
                        </span>
                        {report.report_delivered_at && (
                          <span className="text-emerald-300/80">
                            제공완료 {new Date(report.report_delivered_at).toLocaleString('ko-KR')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end lg:self-center">
                    <span className="text-xs text-accent-gold group-hover:translate-x-1 transition-transform flex items-center gap-1 font-bold">
                      제작 · 검수 관리 <ChevronRight className="w-4 h-4" />
                    </span>
                  </div>
                </div>
              </Link>
            )
          })
        )}
      </section>
    </main>
  )
}
