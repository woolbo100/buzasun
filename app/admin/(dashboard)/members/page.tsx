'use client'

import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { authFetch } from '@/lib/auth-fetch'
import { Users, Search, Loader2, X, ExternalLink, RefreshCw } from 'lucide-react'

interface AdminMemberRow {
  id: string
  email: string
  name: string
  phone: string
  role: string
  accountStatus: 'active' | 'withdrawn'
  joinedAt: string | null
  providers: string[]
  validOrderCount: number
  purchaseSegment: 'none' | 'first' | 'repeat'
  totalPaidAmount: number
  cancelRefundCount: number
  lastOrderAt: string | null
}

interface AdminMemberDetail extends AdminMemberRow {
  hasShippingAddress: boolean
  shippingSummary: string | null
  orders: Array<{
    id: string
    merchantUid: string
    createdAt: string
    productName: string
    totalAmount: number
    refundAmount: number
    orderStatus: string
    paymentStatus: string
    refundStatus: string
    isValidPurchase: boolean
    items: Array<{ productName: string; productType: string; quantity: number; lineTotal: number }>
  }>
  claims: Array<{
    id: string
    orderId: string
    claimType: string
    status: string
    reasonCategory: string
    createdAt: string
  }>
}

function formatDate(iso: string | null) {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' })
}

function formatProvider(providers: string[]) {
  if (!providers || providers.length === 0) return '이메일'
  return providers
    .map((p) => (p === 'kakao' ? '카카오' : p === 'google' ? '구글' : '이메일'))
    .join(', ')
}

export default function AdminMembersPage() {
  const [members, setMembers] = useState<AdminMemberRow[]>([])
  const [counts, setCounts] = useState({ all: 0, active: 0, withdrawn: 0, repeatBuyers: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'withdrawn'>('all')

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<AdminMemberDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  const fetchMembers = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const params = new URLSearchParams()
      if (search.trim()) params.set('search', search.trim())
      if (statusFilter !== 'all') params.set('status', statusFilter)
      const res = await authFetch(`/api/admin/members?${params.toString()}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '회원 목록을 불러오지 못했습니다.')
      }
      setMembers(json.items || [])
      setCounts(json.counts || { all: 0, active: 0, withdrawn: 0, repeatBuyers: 0 })
    } catch (err: any) {
      setError(err?.message || '오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [search, statusFilter])

  useEffect(() => {
    fetchMembers()
  }, [fetchMembers])

  const openDetail = async (id: string) => {
    setSelectedId(id)
    setDetail(null)
    setDetailLoading(true)
    try {
      const res = await authFetch(`/api/admin/members/${encodeURIComponent(id)}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.ok && json.member) {
        setDetail(json.member)
      }
    } finally {
      setDetailLoading(false)
    }
  }

  return (
    <div className="p-6 md:p-10 space-y-6 text-white">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-accent-gold/70 mb-1">Members</p>
          <h1 className="text-2xl md:text-3xl font-bold flex items-center gap-2.5">
            <Users className="w-7 h-7 text-accent-gold" />
            회원 관리
          </h1>
          <p className="text-xs text-white/50 mt-1">
            주문 관리(STEP 06)와 동일한 유효 구매 기준으로 첫 구매·재구매·누적 결제 금액을 집계합니다.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchMembers}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 hover:border-accent-gold/40 text-xs font-semibold"
        >
          <RefreshCw className="w-4 h-4" />
          새로고침
        </button>
      </div>

      {/* 요약 카드 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: '전체 회원', value: counts.all },
          { label: '정상 회원', value: counts.active },
          { label: '재구매 회원', value: counts.repeatBuyers },
          { label: '탈퇴 회원', value: counts.withdrawn },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl bg-white/5 border border-white/10 p-4"
          >
            <p className="text-xs text-white/50">{card.label}</p>
            <p className="text-2xl font-bold text-accent-gold mt-1">{card.value.toLocaleString()}명</p>
          </div>
        ))}
      </div>

      {/* 필터 및 검색 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex gap-2">
          {([
            { key: 'all', label: `전체 (${counts.all})` },
            { key: 'active', label: `정상 (${counts.active})` },
            { key: 'withdrawn', label: `탈퇴 (${counts.withdrawn})` },
          ] as const).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
                statusFilter === tab.key
                  ? 'bg-accent-gold/20 text-accent-gold border border-accent-gold/40'
                  : 'bg-white/5 text-white/60 border border-white/10 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="이름·이메일·연락처 검색"
            className="w-full pl-10 pr-4 py-2 rounded-xl bg-white/5 border border-white/10 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-accent-gold/50"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-2xl bg-red-500/10 border border-red-500/30 p-4 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* 회원 테이블 */}
      <div className="rounded-2xl bg-white/5 border border-white/10 overflow-x-auto">
        {loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-white/50 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-accent-gold" />
            회원 목록을 불러오는 중...
          </div>
        ) : members.length === 0 ? (
          <div className="py-16 text-center text-sm text-white/40">조건에 맞는 회원이 없습니다.</div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-white/10 text-xs text-white/50">
              <tr>
                <th className="py-3.5 px-4">회원 (이름 / 이메일)</th>
                <th className="py-3.5 px-4">연락처</th>
                <th className="py-3.5 px-4">가입방식 / 가입일</th>
                <th className="py-3.5 px-4">상태</th>
                <th className="py-3.5 px-4">구매 구분</th>
                <th className="py-3.5 px-4 text-right">누적 결제액</th>
                <th className="py-3.5 px-4 text-right">취소·환불</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {members.map((m) => (
                <tr
                  key={m.id}
                  onClick={() => openDetail(m.id)}
                  className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                >
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-white">
                      {m.name || '(이름 미등록)'}
                      {m.role === 'admin' && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 text-[10px]">
                          관리자
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-white/50">{m.email || '-'}</div>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-white/70">{m.phone || '-'}</td>
                  <td className="py-3.5 px-4 text-xs text-white/70">
                    <div>{formatProvider(m.providers)}</div>
                    <div className="text-white/40">{formatDate(m.joinedAt)}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        m.accountStatus === 'withdrawn'
                          ? 'bg-red-500/20 text-red-200'
                          : 'bg-emerald-500/20 text-emerald-200'
                      }`}
                    >
                      {m.accountStatus === 'withdrawn' ? '탈퇴' : '정상'}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    {m.purchaseSegment === 'repeat' ? (
                      <span className="text-accent-gold font-semibold">재구매 · {m.validOrderCount}회</span>
                    ) : m.purchaseSegment === 'first' ? (
                      <span className="text-white/80">첫 구매 · 1회</span>
                    ) : (
                      <span className="text-white/35">미구매</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-right font-semibold text-white">
                    {m.totalPaidAmount.toLocaleString()}원
                  </td>
                  <td className="py-3.5 px-4 text-right text-xs text-white/60">
                    {m.cancelRefundCount > 0 ? `${m.cancelRefundCount}건` : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* 회원 상세 모달 */}
      {selectedId && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedId(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-3xl bg-[#1A0B2E] border border-accent-gold/25 p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h2 className="text-lg font-bold text-white">회원 상세 정보</h2>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white/60"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading || !detail ? (
              <div className="py-12 flex items-center justify-center gap-2 text-white/50 text-sm">
                <Loader2 className="w-5 h-5 animate-spin text-accent-gold" />
                불러오는 중...
              </div>
            ) : (
              <div className="space-y-5 text-sm">
                <div className="grid grid-cols-2 gap-3 bg-white/5 rounded-2xl p-4 text-xs">
                  <div>
                    <span className="text-white/40 block">이름</span>
                    <strong className="text-white">{detail.name || '-'}</strong>
                  </div>
                  <div>
                    <span className="text-white/40 block">이메일</span>
                    <strong className="text-white break-all">{detail.email || '-'}</strong>
                  </div>
                  <div>
                    <span className="text-white/40 block">연락처</span>
                    <strong className="text-white">{detail.phone || '-'}</strong>
                  </div>
                  <div>
                    <span className="text-white/40 block">가입방식 / 가입일</span>
                    <strong className="text-white">
                      {formatProvider(detail.providers)} · {formatDate(detail.joinedAt)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-white/40 block">구매 구분 / 누적 결제액</span>
                    <strong className="text-accent-gold">
                      {detail.purchaseSegment === 'repeat'
                        ? `재구매 (${detail.validOrderCount}회)`
                        : detail.purchaseSegment === 'first'
                        ? '첫 구매 (1회)'
                        : '미구매'}{' '}
                      / {detail.totalPaidAmount.toLocaleString()}원
                    </strong>
                  </div>
                  <div>
                    <span className="text-white/40 block">기본 배송지</span>
                    <strong className="text-white">
                      {detail.hasShippingAddress ? detail.shippingSummary : '미등록'}
                    </strong>
                  </div>
                </div>

                {/* 주문 내역 */}
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-accent-gold/80">
                    주문 내역 ({detail.orders.length}건)
                  </h3>
                  {detail.orders.length === 0 ? (
                    <p className="text-xs text-white/40 py-2">실제 운영 주문 내역이 없습니다.</p>
                  ) : (
                    <div className="space-y-2">
                      {detail.orders.map((o) => (
                        <Link
                          key={o.id}
                          href={`/admin/orders/${o.id}`}
                          className="block rounded-xl bg-white/5 border border-white/10 hover:border-accent-gold/40 p-3 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-white text-xs flex items-center gap-1.5">
                              {o.productName}
                              <ExternalLink className="w-3 h-3 text-accent-gold" />
                            </span>
                            <span className="text-xs font-bold text-accent-gold">
                              {o.totalAmount.toLocaleString()}원
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-white/50 mt-1">
                            <span>
                              {o.merchantUid} · {formatDate(o.createdAt)}
                            </span>
                            <span>
                              {o.paymentStatus}
                              {o.refundAmount > 0 ? ` (환불 ${o.refundAmount.toLocaleString()}원)` : ''}
                            </span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>

                {/* 취소·반품·환불 신청 내역 */}
                {detail.claims.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-red-300/80">
                      취소·반품·환불 신청 ({detail.claims.length}건)
                    </h3>
                    <div className="space-y-1.5">
                      {detail.claims.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-xl bg-white/5 border border-white/10 p-2.5 text-xs flex items-center justify-between"
                        >
                          <span>
                            {c.claimType} · {c.reasonCategory}
                          </span>
                          <span className="text-white/60">
                            {c.status} · {formatDate(c.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
