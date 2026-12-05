'use client';

import { useState, useEffect } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { Search, ChevronRight, Loader2 } from "lucide-react";

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState(() => {
    if (typeof window !== 'undefined') {
      const f = new URLSearchParams(window.location.search).get('filter');
      if (f) return f;
    }
    return 'ALL';
  });
  const [searchTerm, setSearchTerm] = useState('');

  const filters = [
    { id: 'ALL', label: '전체 주문' },
    { id: 'WAITING_DEPOSIT', label: '입금 대기' },
    { id: 'PAID', label: '결제 완료' },
    { id: 'CANCELLED_REFUNDED', label: '취소·환불' },
    { id: 'EBOOK', label: '전자책' },
    { id: 'REPORT', label: '리포트' },
    { id: 'TEST', label: '테스트 주문' },
    { id: 'LEGACY', label: '기존 레거시 주문' },
  ];

  useEffect(() => {
    async function fetchOrders() {
      try {
        setLoading(true);
        setError(null);
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        const res = await fetch(`/api/admin/orders?filter=${encodeURIComponent(filter)}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          throw new Error(json.message || '주문 목록을 불러오지 못했습니다.');
        }
        setOrders(json.orders || []);
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }

    fetchOrders();
  }, [filter]);

  const filteredOrders = orders.filter((order) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      order.merchant_uid?.toLowerCase().includes(q) ||
      order.customer_name?.toLowerCase().includes(q) ||
      order.customer_email?.toLowerCase().includes(q) ||
      order.depositor_name?.toLowerCase().includes(q) ||
      order.product_name?.toLowerCase().includes(q)
    );
  });

  const getStatusBadge = (status: string, type: 'payment' | 'fulfillment' | 'report') => {
    const baseClasses = "text-[10px] px-2 py-0.5 rounded-full border font-bold tracking-tight ";
    if (type === 'payment') {
      if (status === '결제완료') return baseClasses + "border-green-500/30 bg-green-500/10 text-green-400";
      if (status === '결제대기') return baseClasses + "border-amber-500/30 bg-amber-500/10 text-amber-400";
      if (status === '취소완료' || status === '환불완료' || status === '결제실패') {
        return baseClasses + "border-red-500/30 bg-red-500/10 text-red-400";
      }
      return baseClasses + "border-white/20 bg-white/5 text-white/60";
    }
    if (type === 'fulfillment') {
      if (status === 'ready' || status === 'sent') return baseClasses + "border-green-500/30 bg-green-500/10 text-green-400";
      if (status === 'revoked') return baseClasses + "border-red-500/30 bg-red-500/10 text-red-400";
      return baseClasses + "border-white/20 bg-white/5 text-white/50";
    }
    if (status === '발송완료') return baseClasses + "border-indigo-500/30 bg-indigo-500/10 text-indigo-400";
    if (status === '작성중') return baseClasses + "border-purple-500/30 bg-purple-500/10 text-purple-400";
    if (status === '접수완료') return baseClasses + "border-amber-500/30 bg-amber-500/10 text-amber-400";
    return baseClasses + "border-white/10 bg-white/5 text-white/30";
  };

  const translatePayMethod = (method: string | null) => {
    const map: Record<string, string> = {
      card: '카드결제',
      easy_pay: '간편결제',
      bank_transfer_manual: '무통장입금',
      legacy: '레거시',
    };
    return (method && map[method]) || method || '-';
  };

  const translateFulfillment = (status: string | null) => {
    const map: Record<string, string> = {
      pending: '대기',
      ready: '제공가능',
      writing: '제작중',
      sent: '발송완료',
      revoked: '회수됨',
    };
    return (status && map[status]) || status || '-';
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-700">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <h1 className="text-3xl font-elegant font-bold text-white mb-2">주문 내역 관리</h1>
          <p className="text-white/40 text-sm">결제·무통장 입금 확인·테스트·레거시 주문을 구분해 관리합니다.</p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/20" />
            <input
              type="text"
              placeholder="주문번호, 고객명, 입금자명, 상품명..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-11 pr-6 py-3 bg-white/5 border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:border-[var(--accent-gold)] transition-all w-72"
            />
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2 p-1 bg-white/5 rounded-xl w-fit">
        {filters.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${
              filter === f.id
                ? 'bg-[var(--accent-gold)] text-[#1a0f2e] shadow-lg'
                : 'text-white/40 hover:text-white/70'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-sm">
          {error}
        </div>
      )}

      {/* Table Section */}
      <div className="gungjung-glass overflow-hidden border border-white/5 shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white/5 text-[10px] uppercase tracking-widest text-white/30 border-b border-white/10">
                <th className="px-4 py-4 font-bold">주문번호 / 일시</th>
                <th className="px-4 py-4 font-bold">주문자 / 구분</th>
                <th className="px-4 py-4 font-bold">주문 상품 / 유형</th>
                <th className="px-4 py-4 font-bold">결제수단 / 입금자</th>
                <th className="px-4 py-4 font-bold text-center">결제 / 제공 / 리포트</th>
                <th className="px-4 py-4 font-bold text-right">주문 금액</th>
                <th className="px-4 py-4"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-20 text-center">
                    <Loader2 className="w-8 h-8 text-[var(--accent-gold)] animate-spin mx-auto mb-4" />
                    <p className="text-white/40 text-sm">주문 데이터를 불러오는 중...</p>
                  </td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-20 text-center">
                    <p className="text-white/20">조회된 주문 내역이 없습니다.</p>
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const items = order.order_items || [];
                  const firstFulfillment = items[0]?.fulfillment_status || (order.order_status === 'paid' ? 'ready' : 'pending');
                  const itemTypes = Array.from(new Set(items.map((i: any) => i.product_type).filter(Boolean)));
                  const displayAmount = order.total_amount ?? order.amount ?? 0;

                  return (
                    <tr key={order.id} className="hover:bg-white/[0.02] transition-colors group">
                      <td className="px-4 py-5 text-xs whitespace-nowrap">
                        <p className="text-white/80 font-mono font-bold">{order.merchant_uid}</p>
                        <p className="text-[10px] text-white/40 mt-1">
                          {new Date(order.created_at).toLocaleString('ko-KR', {
                            year: 'numeric', month: '2-digit', day: '2-digit',
                            hour: '2-digit', minute: '2-digit',
                          })}
                        </p>
                        <div className="flex gap-1 mt-1.5">
                          {order.is_test === true && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 font-bold">
                              테스트
                            </span>
                          )}
                          {order.is_legacy === true && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-500/20 text-zinc-300 border border-zinc-500/30 font-bold">
                              레거시
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-5">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-white">{order.customer_name}</p>
                          <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${order.buyer_type === 'member' ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30' : 'bg-white/10 text-white/50 border border-white/10'}`}>
                            {order.buyer_type === 'member' ? '회원' : '비회원'}
                          </span>
                        </div>
                        <p className="text-[10px] text-white/30 mt-0.5">{order.customer_email}</p>
                      </td>
                      <td className="px-4 py-5">
                        <p className="text-sm text-[#EDE6DA] font-bold">{order.product_title || order.product_name}</p>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {itemTypes.map((t: any) => (
                            <span key={t} className="text-[9px] text-white/40 border border-white/10 px-1.5 py-0.5 rounded">
                              {t}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-5 text-xs">
                        <p className="text-white/80 font-bold">{translatePayMethod(order.payment_method)}</p>
                        {order.depositor_name && (
                          <p className="text-[10px] text-amber-300 mt-1">입금자: {order.depositor_name}</p>
                        )}
                      </td>
                      <td className="px-4 py-5 text-center">
                        <div className="flex flex-col items-center gap-1.5">
                          <span className={getStatusBadge(order.payment_status, 'payment')}>
                            {order.payment_status}
                          </span>
                          <span className={getStatusBadge(firstFulfillment, 'fulfillment')}>
                            제공: {translateFulfillment(firstFulfillment)}
                          </span>
                          {order.report_status && (
                            <span className={getStatusBadge(order.report_status, 'report')}>
                              리포트: {order.report_status}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-5 text-right">
                        <p className="text-sm font-bold text-[var(--accent-gold)] font-elegant">
                          ₩{displayAmount.toLocaleString()}
                        </p>
                      </td>
                      <td className="px-4 py-5 text-right">
                        <Link
                          href={`/admin/orders/${order.id}`}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-white/50 hover:text-[var(--accent-gold)] transition-colors"
                        >
                          상세보기 <ChevronRight className="w-3 h-3" />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
