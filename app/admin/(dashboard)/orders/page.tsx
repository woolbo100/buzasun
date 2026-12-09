'use client';

import { useState, useEffect, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { Search, ChevronRight, Loader2, Landmark, X, FlaskConical } from "lucide-react";

const VALID_FILTERS = [
  'ALL',
  'PAID',
  'WAITING_DEPOSIT',
  'SHIPPING_PENDING',
  'SHIPPING_IN_PROGRESS',
  'SHIPPING_DELIVERED',
  'CANCELLED_REFUNDED',
  'EBOOK',
  'REPORT',
  'TEST',
  'LEGACY',
];

function getReportBadgeInfo(order: any): { label: string; cls: string } {
  const base = "text-[10px] px-2 py-0.5 rounded-full border font-bold tracking-tight ";
  if (order.report_review_status === 'delivered' || order.report_status === '발송완료' || order.report_delivered_at) {
    return { label: '리포트: 전달완료', cls: base + "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" };
  }
  if (order.report_review_status === 'approved') {
    return { label: '리포트: 승인완료', cls: base + "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" };
  }
  if (order.report_review_status === 'rejected') {
    return { label: '리포트: 반려·수정필요', cls: base + "border-red-500/30 bg-red-500/10 text-red-300" };
  }
  if (order.report_review_status === 'pending_review') {
    return { label: '리포트: 검수대기', cls: base + "border-amber-400/40 bg-amber-500/15 text-amber-300" };
  }
  if (order.report_review_status === 'writing' || order.report_status === '작성중') {
    return { label: '리포트: 제작중', cls: base + "border-purple-500/30 bg-purple-500/10 text-purple-300" };
  }
  return { label: '리포트: 제작대기', cls: base + "border-amber-500/30 bg-amber-500/10 text-amber-300" };
}

function getShippingBadgeInfo(order: any): { label: string; cls: string } {
  const base = "text-[10px] px-2 py-0.5 rounded-full border font-bold tracking-tight ";
  if (order.payment_status !== '결제완료' || (order.refund_status && order.refund_status !== 'none')) {
    return { label: '배송: 발송불가', cls: base + "border-white/15 bg-white/5 text-white/40" };
  }
  const s = order.shipping_status || 'pending';
  if (s === 'delivered') return { label: '배송: 배송완료', cls: base + "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" };
  if (s === 'shipped') return { label: '배송: 배송중', cls: base + "border-sky-500/30 bg-sky-500/10 text-sky-300" };
  if (s === 'preparing') return { label: '배송: 배송준비중', cls: base + "border-amber-400/40 bg-amber-500/15 text-amber-300" };
  return { label: '배송: 배송대기', cls: base + "border-amber-500/30 bg-amber-500/10 text-amber-300" };
}

function AdminOrdersContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlFilter = searchParams.get('filter') || 'ALL';
  const normalizedUrlFilter = VALID_FILTERS.includes(urlFilter) ? urlFilter : 'ALL';
  const urlMode = searchParams.get('mode') === 'test' ? 'test' : 'live';

  const [orders, setOrders] = useState<any[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState(normalizedUrlFilter);
  const [mode, setMode] = useState<'live' | 'test'>(urlMode);
  const [searchTerm, setSearchTerm] = useState('');

  // 목록 내 입금 확인 모달 상태
  const [confirmTargetOrder, setConfirmTargetOrder] = useState<any | null>(null);
  const [confirmedAmountInput, setConfirmedAmountInput] = useState('');
  const [confirmedDepositorInput, setConfirmedDepositorInput] = useState('');
  const [bankRefInput, setBankRefInput] = useState('');
  const [confirmMemoInput, setConfirmMemoInput] = useState('');
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setFilter(normalizedUrlFilter);
  }, [normalizedUrlFilter]);

  useEffect(() => {
    setMode(urlMode);
  }, [urlMode]);

  const filters = [
    { id: 'ALL', label: '전체 주문' },
    { id: 'PAID', label: '결제 완료' },
    { id: 'WAITING_DEPOSIT', label: '무통장 입금 확인 대기' },
    { id: 'SHIPPING_PENDING', label: '배송 처리 대기' },
    { id: 'SHIPPING_IN_PROGRESS', label: '배송 중' },
    { id: 'SHIPPING_DELIVERED', label: '배송 완료' },
    { id: 'CANCELLED_REFUNDED', label: '취소·환불' },
    { id: 'EBOOK', label: '전자책' },
    { id: 'REPORT', label: '리포트' },
    { id: 'TEST', label: '테스트 주문' },
    { id: 'LEGACY', label: '기존 레거시 주문' },
  ];

  const fetchOrders = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const res = await fetch(
        `/api/admin/orders?filter=${encodeURIComponent(filter)}&mode=${encodeURIComponent(mode)}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
        }
      );
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.message || '주문 목록을 불러오지 못했습니다.');
      }
      setOrders(json.orders || []);
      if (json.counts) setCounts(json.counts);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [filter, mode]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const updateUrl = (nextFilter: string, nextMode: 'live' | 'test') => {
    const params = new URLSearchParams();
    if (nextFilter !== 'ALL') params.set('filter', nextFilter);
    if (nextMode === 'test') params.set('mode', 'test');
    const qs = params.toString();
    router.replace(qs ? `/admin/orders?${qs}` : '/admin/orders');
  };

  const handleSelectFilter = (nextFilter: string) => {
    setFilter(nextFilter);
    updateUrl(nextFilter, mode);
  };

  const handleSelectMode = (nextMode: 'live' | 'test') => {
    setMode(nextMode);
    const nextFilter = filter === 'TEST' && nextMode === 'live' ? 'ALL' : filter;
    setFilter(nextFilter);
    updateUrl(nextFilter, nextMode);
  };

  const canConfirmOrderDeposit = (order: any) =>
    order?.payment_method === 'bank_transfer_manual' &&
    order?.payment_status === '결제대기' &&
    order?.order_status === 'pending' &&
    !order?.is_legacy;

  const openConfirmModal = (order: any) => {
    const displayAmount = order.total_amount ?? order.amount ?? 0;
    setConfirmTargetOrder(order);
    setConfirmedAmountInput(String(displayAmount));
    setConfirmedDepositorInput(String(order.depositor_name || ''));
    setBankRefInput('');
    setConfirmMemoInput('');
  };

  const closeConfirmModal = () => {
    if (confirming) return;
    setConfirmTargetOrder(null);
  };

  const handleConfirmDeposit = async () => {
    if (!confirmTargetOrder) return;
    const parsedAmount = Number(confirmedAmountInput);
    if (!Number.isInteger(parsedAmount) || parsedAmount <= 0) {
      alert("확인된 입금 금액을 올바른 정수로 입력해 주세요.");
      return;
    }
    if (!confirmedDepositorInput.trim()) {
      alert("실제 확인한 입금자명을 입력해 주세요.");
      return;
    }

    try {
      setConfirming(true);
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const res = await fetch(`/api/admin/orders/${confirmTargetOrder.id}/confirm-deposit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          confirmedAmount: parsedAmount,
          confirmedDepositorName: confirmedDepositorInput.trim(),
          confirmMemo: confirmMemoInput,
          bankReference: bankRefInput || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.message || '입금 확인 처리에 실패했습니다.');
      }
      alert("무통장 입금이 확인되어 결제완료 처리되었습니다.");
      setConfirmTargetOrder(null);
      await fetchOrders();
    } catch (err: any) {
      alert(err.message || "입금 확인 중 오류가 발생했습니다.");
    } finally {
      setConfirming(false);
    }
  };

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

  const getStatusBadge = (status: string, type: 'payment' | 'fulfillment' | 'report', isBankWaiting?: boolean) => {
    const baseClasses = "text-[10px] px-2 py-0.5 rounded-full border font-bold tracking-tight ";
    if (type === 'payment') {
      if (status === '결제완료') return baseClasses + "border-green-500/30 bg-green-500/10 text-green-400";
      if (status === '결제대기') {
        return isBankWaiting
          ? baseClasses + "border-amber-400/50 bg-amber-500/20 text-amber-300"
          : baseClasses + "border-amber-500/30 bg-amber-500/10 text-amber-400";
      }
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

        <div className="flex flex-wrap items-center gap-3">
          {/* 실제 운영 / 테스트 모드 구분 */}
          <div className="inline-flex rounded-xl border border-white/10 bg-white/5 p-1">
            <button
              type="button"
              onClick={() => handleSelectMode('live')}
              className={`px-3 py-2 rounded-lg text-xs font-bold transition-all ${
                mode === 'live'
                  ? 'bg-[#6E2334] text-[#FAF8F3] shadow'
                  : 'text-white/50 hover:text-white'
              }`}
            >
              실제 운영
            </button>
            <button
              type="button"
              onClick={() => handleSelectMode('test')}
              className={`px-3 py-2 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 ${
                mode === 'test'
                  ? 'bg-amber-500/30 text-amber-200 border border-amber-400/40'
                  : 'text-white/50 hover:text-white'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5" />
              테스트 ({counts.TEST ?? 0})
            </button>
          </div>

          <div className="relative w-full md:w-72">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/20" />
            <input
              type="text"
              placeholder="주문번호, 고객명, 입금자명, 상품명..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-11 pr-6 py-3 bg-white/5 border border-white/10 rounded-xl text-sm text-white focus:outline-none focus:border-[var(--accent-gold)] transition-all w-full"
            />
          </div>
        </div>
      </div>

      {/* Filter Tabs (실제 전체 건수 표시) */}
      <div className="flex flex-wrap gap-2 p-1.5 bg-white/5 rounded-xl w-fit border border-white/10">
        {filters.map((f) => {
          const count = counts[f.id];
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => handleSelectFilter(f.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 ${
                filter === f.id
                  ? 'bg-[var(--accent-gold)] text-[#1a0f2e] shadow-lg'
                  : 'text-white/55 hover:text-white/85'
              }`}
            >
              <span>{f.label}</span>
              {typeof count === 'number' && (
                <span
                  className={`text-[11px] font-bold ${
                    filter === f.id ? 'text-[#1a0f2e]/80' : 'text-[var(--accent-gold)]/80'
                  }`}
                >
                  ({count.toLocaleString()})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-sm">
          {error}
        </div>
      )}

      {/* Mobile Cards (< md) */}
      <div className="md:hidden space-y-4">
        {loading ? (
          <div className="gungjung-glass py-16 text-center">
            <Loader2 className="w-8 h-8 text-[var(--accent-gold)] animate-spin mx-auto mb-3" />
            <p className="text-white/40 text-sm">주문 데이터를 불러오는 중...</p>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="gungjung-glass py-16 text-center">
            <p className="text-white/30 text-sm">조회된 주문 내역이 없습니다.</p>
          </div>
        ) : (
          filteredOrders.map((order) => {
            const items = order.order_items || [];
            const hasReport = items.some((i: any) => i.product_type === 'digital_report');
            const hasPhysical = items.some((i: any) => i.product_type === 'physical');
            const hasEbook = items.some((i: any) => ['digital_ebook', 'bundle', 'digital_bundle'].includes(i.product_type));
            const ebookItem = items.find((i: any) => ['digital_ebook', 'bundle', 'digital_bundle'].includes(i.product_type));
            const ebookFulfillment = ebookItem?.fulfillment_status || (order.order_status === 'paid' ? 'ready' : 'pending');
            const displayAmount = order.total_amount ?? order.amount ?? 0;
            const isBankWaiting = canConfirmOrderDeposit(order);
            const reportBadge = hasReport ? getReportBadgeInfo(order) : null;
            const shippingBadge = hasPhysical ? getShippingBadgeInfo(order) : null;

            return (
              <div
                key={order.id}
                className={`gungjung-glass p-5 space-y-3 border ${
                  isBankWaiting ? 'border-amber-400/35 bg-amber-500/[0.04]' : 'border-white/10'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-mono font-bold text-white/85">{order.merchant_uid}</p>
                    <p className="text-[11px] text-white/40 mt-0.5">
                      {new Date(order.created_at).toLocaleString('ko-KR', {
                        year: 'numeric', month: '2-digit', day: '2-digit',
                        hour: '2-digit', minute: '2-digit',
                      })}
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1">
                    <span className={getStatusBadge(order.payment_status, 'payment', isBankWaiting)}>
                      {isBankWaiting ? '입금대기' : order.payment_status}
                    </span>
                    {(hasEbook || (!hasReport && !hasPhysical)) && (
                      <span className={getStatusBadge(ebookFulfillment, 'fulfillment')}>
                        전자책: {translateFulfillment(ebookFulfillment)}
                      </span>
                    )}
                    {reportBadge && (
                      <span className={reportBadge.cls}>{reportBadge.label}</span>
                    )}
                    {shippingBadge && (
                      <span className={shippingBadge.cls}>{shippingBadge.label}</span>
                    )}
                  </div>
                </div>

                <div>
                  <p className="text-sm font-bold text-[#EDE6DA]">{order.product_title || order.product_name}</p>
                  <p className="text-xs text-white/60 mt-1">
                    {order.customer_name} ({order.buyer_type === 'member' ? '회원' : '비회원'}) · {translatePayMethod(order.payment_method)}
                  </p>
                  {order.depositor_name && (
                    <p className="text-xs text-amber-300 font-semibold mt-1">
                      입금자명: {order.depositor_name}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-white/10 gap-2">
                  <p className="text-base font-bold text-[var(--accent-gold)] font-elegant">
                    ₩{displayAmount.toLocaleString()}
                  </p>
                  <div className="flex items-center gap-2">
                    {isBankWaiting && (
                      <button
                        type="button"
                        onClick={() => openConfirmModal(order)}
                        className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow"
                      >
                        <Landmark className="w-3.5 h-3.5" />
                        입금 확인
                      </button>
                    )}
                    <Link
                      href={`/admin/orders/${order.id}`}
                      className="px-3 py-2 rounded-lg border border-white/15 text-xs font-bold text-white/80 hover:text-[var(--accent-gold)] hover:border-[var(--accent-gold)]/50 inline-flex items-center gap-1"
                    >
                      상세보기 <ChevronRight className="w-3 h-3" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table (>= md) */}
      <div className="hidden md:block gungjung-glass overflow-hidden border border-white/5 shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white/5 text-[10px] uppercase tracking-widest text-white/30 border-b border-white/10">
                <th className="px-4 py-4 font-bold">주문번호 / 일시</th>
                <th className="px-4 py-4 font-bold">주문자 / 구분</th>
                <th className="px-4 py-4 font-bold">주문 상품 / 유형</th>
                <th className="px-4 py-4 font-bold">결제수단 / 입금자</th>
                <th className="px-4 py-4 font-bold text-center">결제 / 이행 상태</th>
                <th className="px-4 py-4 font-bold text-right">주문 금액</th>
                <th className="px-4 py-4 text-right font-bold">관리</th>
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
                  const hasReport = items.some((i: any) => i.product_type === 'digital_report');
                  const hasPhysical = items.some((i: any) => i.product_type === 'physical');
                  const hasEbook = items.some((i: any) => ['digital_ebook', 'bundle', 'digital_bundle'].includes(i.product_type));
                  const ebookItem = items.find((i: any) => ['digital_ebook', 'bundle', 'digital_bundle'].includes(i.product_type));
                  const ebookFulfillment = ebookItem?.fulfillment_status || (order.order_status === 'paid' ? 'ready' : 'pending');
                  const itemTypes = Array.from(new Set(items.map((i: any) => i.product_type).filter(Boolean)));
                  const displayAmount = order.total_amount ?? order.amount ?? 0;
                  const isBankWaiting = canConfirmOrderDeposit(order);
                  const reportBadge = hasReport ? getReportBadgeInfo(order) : null;
                  const shippingBadge = hasPhysical ? getShippingBadgeInfo(order) : null;

                  return (
                    <tr
                      key={order.id}
                      className={`transition-colors group ${
                        isBankWaiting ? 'bg-amber-500/[0.03] hover:bg-amber-500/[0.06]' : 'hover:bg-white/[0.02]'
                      }`}
                    >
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
                          <p className="text-[11px] text-amber-300 font-semibold mt-1">입금자: {order.depositor_name}</p>
                        )}
                      </td>
                      <td className="px-4 py-5 text-center">
                        <div className="flex flex-col items-center gap-1.5">
                          <span className={getStatusBadge(order.payment_status, 'payment', isBankWaiting)}>
                            {isBankWaiting ? '무통장 입금대기' : order.payment_status}
                          </span>
                          {(hasEbook || (!hasReport && !hasPhysical)) && (
                            <span className={getStatusBadge(ebookFulfillment, 'fulfillment')}>
                              전자책: {translateFulfillment(ebookFulfillment)}
                            </span>
                          )}
                          {reportBadge && (
                            <span className={reportBadge.cls}>{reportBadge.label}</span>
                          )}
                          {shippingBadge && (
                            <span className={shippingBadge.cls}>{shippingBadge.label}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-5 text-right">
                        <p className="text-sm font-bold text-[var(--accent-gold)] font-elegant">
                          ₩{displayAmount.toLocaleString()}
                        </p>
                      </td>
                      <td className="px-4 py-5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {isBankWaiting && (
                            <button
                              type="button"
                              onClick={() => openConfirmModal(order)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1 shadow transition-colors"
                            >
                              <Landmark className="w-3.5 h-3.5" />
                              입금 확인
                            </button>
                          )}
                          <Link
                            href={`/admin/orders/${order.id}`}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-white/60 hover:text-[var(--accent-gold)] transition-colors px-2 py-1.5"
                          >
                            상세보기 <ChevronRight className="w-3 h-3" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 무통장 입금 최종 확인 모달 */}
      {confirmTargetOrder && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#1a0f2e] border border-[var(--accent-gold)]/40 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Landmark className="w-5 h-5 text-emerald-400" />
                무통장 입금 최종 확인
              </h3>
              <button
                type="button"
                disabled={confirming}
                onClick={closeConfirmModal}
                className="text-white/40 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 text-sm bg-white/5 p-4 rounded-xl border border-white/10">
              <div className="flex justify-between gap-4">
                <span className="text-white/50 shrink-0">주문번호</span>
                <span className="text-white font-mono font-bold text-right">{confirmTargetOrder.merchant_uid}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-white/50 shrink-0">상품명</span>
                <span className="text-white font-bold text-right">
                  {confirmTargetOrder.product_title || confirmTargetOrder.product_name}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-white/50 shrink-0">입금자명</span>
                <span className="text-amber-300 font-bold text-right">{confirmTargetOrder.depositor_name || '-'}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-white/50 shrink-0">입금 예정 금액</span>
                <span className="text-[var(--accent-gold)] font-bold text-right">
                  ₩{(confirmTargetOrder.total_amount ?? confirmTargetOrder.amount ?? 0).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between gap-4 pt-1 border-t border-white/10">
                <span className="text-white/50 shrink-0">입금 계좌</span>
                <span className="text-white/80 text-xs text-right">
                  {confirmTargetOrder.bank_name || '-'} {confirmTargetOrder.bank_account || ''}
                  {confirmTargetOrder.account_holder ? ` (${confirmTargetOrder.account_holder})` : ''}
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-white/60 block mb-1">실제 확인한 입금 금액 (원)</label>
                <input
                  type="number"
                  value={confirmedAmountInput}
                  onChange={(e) => setConfirmedAmountInput(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-white/60 block mb-1">실제 확인한 입금자명</label>
                <input
                  type="text"
                  value={confirmedDepositorInput}
                  onChange={(e) => setConfirmedDepositorInput(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-white/60 block mb-1">은행 거래 참조번호 (선택, 중복 방지용)</label>
                <input
                  type="text"
                  value={bankRefInput}
                  onChange={(e) => setBankRefInput(e.target.value)}
                  placeholder="예: 20261208-KB-001"
                  className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white text-sm"
                />
                {!bankRefInput.trim() && (
                  <p className="text-[11px] text-amber-300/90 mt-1.5 leading-relaxed">
                    ⚠️ 거래 참조번호 미입력 시 동일 입금의 중복 매칭을 시스템이 막을 수 없으므로, 반드시 실제 통장 거래 내역과 입금자명·금액을 직접 대조해 주세요.
                  </p>
                )}
              </div>
              <div>
                <label className="text-xs text-white/60 block mb-1">입금 확인 메모 (선택)</label>
                <input
                  type="text"
                  value={confirmMemoInput}
                  onChange={(e) => setConfirmMemoInput(e.target.value)}
                  placeholder="예: 국민은행 통장 내역 일치 확인"
                  className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={confirming}
                onClick={closeConfirmModal}
                className="px-4 py-2.5 rounded-xl border border-white/15 text-white/70 text-sm"
              >
                취소
              </button>
              <button
                type="button"
                disabled={confirming}
                onClick={handleConfirmDeposit}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm flex items-center gap-2 disabled:opacity-50"
              >
                {confirming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Landmark className="w-4 h-4" />}
                실제 입금 확인 및 결제완료 처리
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminOrdersPage() {
  return (
    <Suspense
      fallback={
        <div className="py-20 text-center">
          <Loader2 className="w-8 h-8 text-[var(--accent-gold)] animate-spin mx-auto mb-4" />
          <p className="text-white/40 text-sm">주문 목록을 불러오는 중...</p>
        </div>
      }
    >
      <AdminOrdersContent />
    </Suspense>
  );
}
