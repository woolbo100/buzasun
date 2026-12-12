'use client';

import { useState, useEffect, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import {
  Search,
  ChevronRight,
  Loader2,
  Landmark,
  X,
  FlaskConical,
  Archive,
  Info,
  Clock,
  XCircle,
  RotateCcw,
  Wallet,
} from "lucide-react";

type OrderScopeMode = 'live' | 'test' | 'legacy';
type OrderStatusFilter =
  | 'ALL'
  | 'PAID'
  | 'WAITING_DEPOSIT'
  | 'SHIPPING_PENDING'
  | 'SHIPPING_IN_PROGRESS'
  | 'SHIPPING_DELIVERED'
  | 'CANCELLED_REFUNDED';
type OrderProductTypeFilter = 'ALL' | 'EBOOK' | 'REPORT' | 'PHYSICAL';
type OrderPurchaseTypeFilter = 'ALL' | 'FIRST' | 'REPEAT';
type OrderPendingTaskFilter =
  | 'NONE'
  | 'WAITING_DEPOSIT'
  | 'CANCEL_REQUEST'
  | 'RETURN_REQUEST'
  | 'REFUND_PENDING';

const VALID_STATUS_FILTERS: OrderStatusFilter[] = [
  'ALL',
  'PAID',
  'WAITING_DEPOSIT',
  'SHIPPING_PENDING',
  'SHIPPING_IN_PROGRESS',
  'SHIPPING_DELIVERED',
  'CANCELLED_REFUNDED',
];
const VALID_PRODUCT_TYPES: OrderProductTypeFilter[] = ['ALL', 'EBOOK', 'REPORT', 'PHYSICAL'];
const VALID_PURCHASE_TYPES: OrderPurchaseTypeFilter[] = ['ALL', 'FIRST', 'REPEAT'];
const VALID_TASK_FILTERS: OrderPendingTaskFilter[] = [
  'NONE',
  'WAITING_DEPOSIT',
  'CANCEL_REQUEST',
  'RETURN_REQUEST',
  'REFUND_PENDING',
];

function parseOrdersUrlParams(searchParams: ReturnType<typeof useSearchParams>): {
  mode: OrderScopeMode;
  status: OrderStatusFilter;
  productType: OrderProductTypeFilter;
  purchaseType: OrderPurchaseTypeFilter;
  task: OrderPendingTaskFilter;
  claimOnly: boolean;
} {
  const rawMode = (searchParams.get('mode') || '').trim().toLowerCase();
  const rawFilter = (searchParams.get('filter') || '').trim().toUpperCase();
  const rawStatus = (searchParams.get('status') || '').trim().toUpperCase();
  const rawProductType = (searchParams.get('productType') || '').trim().toUpperCase();
  const rawPurchaseType = (searchParams.get('purchaseType') || '').trim().toUpperCase();
  const rawTask = (searchParams.get('task') || '').trim().toUpperCase();
  const rawClaimStatus = (searchParams.get('claimStatus') || '').trim().toUpperCase();

  let mode: OrderScopeMode =
    rawMode === 'test' ? 'test' : rawMode === 'legacy' ? 'legacy' : 'live';
  let status: OrderStatusFilter = 'ALL';
  let productType: OrderProductTypeFilter = 'ALL';
  let purchaseType: OrderPurchaseTypeFilter = 'ALL';
  let task: OrderPendingTaskFilter = 'NONE';
  const claimOnly = rawClaimStatus === 'PENDING';

  // 기존 대시보드·북마크의 단일 filter 파라미터 하위 호환
  if (rawFilter) {
    if (rawFilter === 'LEGACY') {
      mode = 'legacy';
    } else if (rawFilter === 'TEST') {
      mode = 'test';
    } else if (VALID_PRODUCT_TYPES.includes(rawFilter as OrderProductTypeFilter)) {
      productType = rawFilter as OrderProductTypeFilter;
    } else if (VALID_STATUS_FILTERS.includes(rawFilter as OrderStatusFilter)) {
      status = rawFilter as OrderStatusFilter;
    }
  }

  if (rawStatus && VALID_STATUS_FILTERS.includes(rawStatus as OrderStatusFilter)) {
    status = rawStatus as OrderStatusFilter;
  }
  if (rawProductType && VALID_PRODUCT_TYPES.includes(rawProductType as OrderProductTypeFilter)) {
    productType = rawProductType as OrderProductTypeFilter;
  }
  if (rawPurchaseType && VALID_PURCHASE_TYPES.includes(rawPurchaseType as OrderPurchaseTypeFilter)) {
    purchaseType = rawPurchaseType as OrderPurchaseTypeFilter;
  }
  if (rawTask && VALID_TASK_FILTERS.includes(rawTask as OrderPendingTaskFilter)) {
    task = rawTask as OrderPendingTaskFilter;
  }

  if (mode !== 'live') {
    purchaseType = 'ALL';
  }

  return { mode, status, productType, purchaseType, task, claimOnly };
}

function getPendingTaskBadgeInfo(order: any): { label: string; cls: string } | null {
  const base = "text-[10px] px-2.5 py-0.5 rounded-full border font-bold tracking-tight ";
  if (order.pending_task === 'CANCEL_REQUEST') {
    const isUnpaid = order.active_claim?.request_type === 'cancel_unpaid';
    return {
      label: isUnpaid ? '취소 신청 대기 (미입금)' : '취소 신청 대기',
      cls: base + "border-rose-400/60 bg-[#6E2334]/80 text-rose-100",
    };
  }
  if (order.pending_task === 'RETURN_REQUEST') {
    const isReturnRequested = order.active_claim?.status === 'return_requested';
    return {
      label: isReturnRequested ? '반품 회수 대기' : '반품 신청 대기',
      cls: base + "border-rose-400/60 bg-[#6E2334]/80 text-rose-100",
    };
  }
  if (order.pending_task === 'REFUND_PENDING') {
    return {
      label: '환불 처리 대기',
      cls: base + "border-rose-400/55 bg-rose-500/25 text-rose-100",
    };
  }
  return null;
}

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
  if (order.active_claim) {
    return { label: '배송: 신청 처리중(보류)', cls: base + "border-rose-400/35 bg-rose-500/10 text-rose-200" };
  }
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
  const parsedUrl = parseOrdersUrlParams(searchParams);

  const [orders, setOrders] = useState<any[]>([]);
  const [modeCounts, setModeCounts] = useState<{ live: number; test: number; legacy: number }>({
    live: 0,
    test: 0,
    legacy: 0,
  });
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [productTypeCounts, setProductTypeCounts] = useState<Record<string, number>>({});
  const [purchaseTypeCounts, setPurchaseTypeCounts] = useState<Record<string, number>>({});
  const [pendingTaskCounts, setPendingTaskCounts] = useState<{
    WAITING_DEPOSIT: number;
    CANCEL_REQUEST: number;
    RETURN_REQUEST: number;
    REFUND_PENDING: number;
  }>({
    WAITING_DEPOSIT: 0,
    CANCEL_REQUEST: 0,
    RETURN_REQUEST: 0,
    REFUND_PENDING: 0,
  });
  const [claimLoadError, setClaimLoadError] = useState(false);
  const [taskFilter, setTaskFilter] = useState<OrderPendingTaskFilter>(parsedUrl.task);
  const [claimOnly, setClaimOnly] = useState(parsedUrl.claimOnly);
  const [truncated, setTruncated] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<OrderScopeMode>(parsedUrl.mode);
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>(parsedUrl.status);
  const [productTypeFilter, setProductTypeFilter] = useState<OrderProductTypeFilter>(parsedUrl.productType);
  const [purchaseTypeFilter, setPurchaseTypeFilter] = useState<OrderPurchaseTypeFilter>(parsedUrl.purchaseType);
  const [searchTerm, setSearchTerm] = useState('');

  // 목록 내 입금 확인 모달 상태
  const [confirmTargetOrder, setConfirmTargetOrder] = useState<any | null>(null);
  const [confirmedAmountInput, setConfirmedAmountInput] = useState('');
  const [confirmedDepositorInput, setConfirmedDepositorInput] = useState('');
  const [bankRefInput, setBankRefInput] = useState('');
  const [confirmMemoInput, setConfirmMemoInput] = useState('');
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    setMode(parsedUrl.mode);
    setStatusFilter(parsedUrl.status);
    setProductTypeFilter(parsedUrl.productType);
    setPurchaseTypeFilter(parsedUrl.purchaseType);
    setTaskFilter(parsedUrl.task);
    setClaimOnly(parsedUrl.claimOnly);
  }, [
    parsedUrl.mode,
    parsedUrl.status,
    parsedUrl.productType,
    parsedUrl.purchaseType,
    parsedUrl.task,
    parsedUrl.claimOnly,
  ]);

  const statusFilters: Array<{ id: OrderStatusFilter; label: string }> = [
    { id: 'ALL', label: '전체 주문' },
    { id: 'PAID', label: '결제 완료' },
    { id: 'WAITING_DEPOSIT', label: '무통장 입금 확인 대기' },
    { id: 'SHIPPING_PENDING', label: '배송 처리 대기' },
    { id: 'SHIPPING_IN_PROGRESS', label: '배송 중' },
    { id: 'SHIPPING_DELIVERED', label: '배송 완료' },
    { id: 'CANCELLED_REFUNDED', label: '취소·환불' },
  ];

  const productTypeFilters: Array<{ id: OrderProductTypeFilter; label: string }> = [
    { id: 'ALL', label: '전체' },
    { id: 'EBOOK', label: '전자책' },
    { id: 'REPORT', label: '리포트' },
    { id: 'PHYSICAL', label: '실물 상품' },
  ];

  const purchaseTypeFilters: Array<{ id: OrderPurchaseTypeFilter; label: string }> = [
    { id: 'ALL', label: '전체' },
    { id: 'FIRST', label: '첫 구매' },
    { id: 'REPEAT', label: '재구매' },
  ];

  const fetchOrders = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      const qs = new URLSearchParams({
        mode,
        status: statusFilter,
        productType: productTypeFilter,
        purchaseType: mode === 'live' ? purchaseTypeFilter : 'ALL',
      });
      if (taskFilter !== 'NONE') {
        qs.set('task', taskFilter);
      }
      if (claimOnly) {
        qs.set('claimStatus', 'PENDING');
      }
      const res = await fetch(`/api/admin/orders?${qs.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.message || '주문 목록을 불러오지 못했습니다.');
      }
      setOrders(json.orders || []);
      if (json.modeCounts) setModeCounts(json.modeCounts);
      if (json.statusCounts) setStatusCounts(json.statusCounts);
      if (json.productTypeCounts) setProductTypeCounts(json.productTypeCounts);
      if (json.purchaseTypeCounts) setPurchaseTypeCounts(json.purchaseTypeCounts);
      if (json.pendingTaskCounts) setPendingTaskCounts(json.pendingTaskCounts);
      setClaimLoadError(Boolean(json.claimLoadError));
      setTruncated(Boolean(json.truncated));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [mode, statusFilter, productTypeFilter, purchaseTypeFilter, taskFilter, claimOnly]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const updateUrl = (next: {
    mode: OrderScopeMode;
    status: OrderStatusFilter;
    productType: OrderProductTypeFilter;
    purchaseType: OrderPurchaseTypeFilter;
    task?: OrderPendingTaskFilter;
    claimOnly?: boolean;
  }) => {
    const params = new URLSearchParams();
    if (next.mode !== 'live') params.set('mode', next.mode);
    if (next.status !== 'ALL') params.set('status', next.status);
    if (next.productType !== 'ALL') params.set('productType', next.productType);
    if (next.mode === 'live' && next.purchaseType !== 'ALL') {
      params.set('purchaseType', next.purchaseType);
    }
    if (next.task && next.task !== 'NONE') {
      params.set('task', next.task);
    }
    if (next.claimOnly) {
      params.set('claimStatus', 'PENDING');
    }
    const qs = params.toString();
    router.replace(qs ? `/admin/orders?${qs}` : '/admin/orders');
  };

  const handleSelectMode = (nextMode: OrderScopeMode) => {
    const nextPurchaseType: OrderPurchaseTypeFilter = nextMode === 'live' ? purchaseTypeFilter : 'ALL';
    setMode(nextMode);
    setPurchaseTypeFilter(nextPurchaseType);
    updateUrl({
      mode: nextMode,
      status: statusFilter,
      productType: productTypeFilter,
      purchaseType: nextPurchaseType,
      task: taskFilter,
      claimOnly,
    });
  };

  const handleSelectStatus = (nextStatus: OrderStatusFilter) => {
    setStatusFilter(nextStatus);
    setTaskFilter('NONE');
    setClaimOnly(false);
    updateUrl({
      mode,
      status: nextStatus,
      productType: productTypeFilter,
      purchaseType: purchaseTypeFilter,
      task: 'NONE',
      claimOnly: false,
    });
  };

  const handleSelectPendingTask = (targetTask: Exclude<OrderPendingTaskFilter, 'NONE'>) => {
    if (targetTask === 'WAITING_DEPOSIT') {
      const isAlreadySelected =
        (statusFilter === 'WAITING_DEPOSIT' && taskFilter === 'NONE') ||
        taskFilter === 'WAITING_DEPOSIT';
      const nextStatus: OrderStatusFilter = isAlreadySelected ? 'ALL' : 'WAITING_DEPOSIT';
      setStatusFilter(nextStatus);
      setTaskFilter('NONE');
      setClaimOnly(false);
      updateUrl({
        mode,
        status: nextStatus,
        productType: productTypeFilter,
        purchaseType: purchaseTypeFilter,
        task: 'NONE',
        claimOnly: false,
      });
      return;
    }

    const isAlreadySelected = taskFilter === targetTask;
    const nextTask: OrderPendingTaskFilter = isAlreadySelected ? 'NONE' : targetTask;
    setStatusFilter('ALL');
    setTaskFilter(nextTask);
    setClaimOnly(false);
    updateUrl({
      mode,
      status: 'ALL',
      productType: productTypeFilter,
      purchaseType: purchaseTypeFilter,
      task: nextTask,
      claimOnly: false,
    });
  };

  const handleSelectProductType = (nextType: OrderProductTypeFilter) => {
    setProductTypeFilter(nextType);
    updateUrl({
      mode,
      status: statusFilter,
      productType: nextType,
      purchaseType: purchaseTypeFilter,
      task: taskFilter,
      claimOnly,
    });
  };

  const handleSelectPurchaseType = (nextPurchase: OrderPurchaseTypeFilter) => {
    if (mode !== 'live') return;
    setPurchaseTypeFilter(nextPurchase);
    updateUrl({
      mode,
      status: statusFilter,
      productType: productTypeFilter,
      purchaseType: nextPurchase,
      task: taskFilter,
      claimOnly,
    });
  };

  const handleResetFilters = () => {
    setStatusFilter('ALL');
    setProductTypeFilter('ALL');
    setPurchaseTypeFilter('ALL');
    setTaskFilter('NONE');
    setClaimOnly(false);
    setSearchTerm('');
    updateUrl({
      mode,
      status: 'ALL',
      productType: 'ALL',
      purchaseType: 'ALL',
      task: 'NONE',
      claimOnly: false,
    });
  };

  const hasSubFilterApplied =
    statusFilter !== 'ALL' ||
    productTypeFilter !== 'ALL' ||
    (mode === 'live' && purchaseTypeFilter !== 'ALL') ||
    taskFilter !== 'NONE' ||
    claimOnly ||
    searchTerm.trim().length > 0;

  const canConfirmOrderDeposit = (order: any) =>
    order?.payment_method === 'bank_transfer_manual' &&
    order?.payment_status === '결제대기' &&
    order?.order_status === 'pending' &&
    !order?.is_legacy &&
    !order?.active_claim &&
    order?.pending_task !== 'CANCEL_REQUEST' &&
    order?.pending_task !== 'REFUND_PENDING';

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
          {/* 상단 오른쪽: 주문 운영 구분 (실제 운영 / 테스트 / 기존 레거시) */}
          <div className="inline-flex flex-wrap rounded-xl border border-white/10 bg-white/5 p-1 gap-1">
            <button
              type="button"
              onClick={() => handleSelectMode('live')}
              className={`px-3 py-2 rounded-lg text-xs font-bold transition-all ${
                mode === 'live'
                  ? 'bg-[#6E2334] text-[#FAF8F3] shadow'
                  : 'text-white/55 hover:text-white'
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
                  : 'text-white/55 hover:text-white'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5" />
              테스트 ({modeCounts.test.toLocaleString()})
            </button>
            <button
              type="button"
              onClick={() => handleSelectMode('legacy')}
              className={`px-3 py-2 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 ${
                mode === 'legacy'
                  ? 'bg-zinc-500/35 text-zinc-100 border border-zinc-400/40'
                  : 'text-white/55 hover:text-white'
              }`}
            >
              <Archive className="w-3.5 h-3.5" />
              기존 레거시 ({modeCounts.legacy.toLocaleString()})
            </button>
          </div>

          <div className="relative w-full sm:w-72">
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

      {/* 재구성된 2단 필터 메뉴 */}
      <div className="space-y-3">
        {/* 첫 번째 줄: 주문 상태 필터 */}
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-white/5 rounded-xl border border-white/10">
          {statusFilters.map((f) => {
            const count = statusCounts[f.id];
            const active = statusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => handleSelectStatus(f.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-[var(--accent-gold)] text-[#1a0f2e] shadow-lg'
                    : 'text-white/60 hover:text-white/90 hover:bg-white/5'
                }`}
              >
                <span>{f.label}</span>
                {typeof count === 'number' && (
                  <span
                    className={`text-[11px] font-bold ${
                      active ? 'text-[#1a0f2e]/80' : 'text-[var(--accent-gold)]/80'
                    }`}
                  >
                    ({count.toLocaleString()})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* 두 번째 줄: 왼쪽 상품 유형 필터 / 오른쪽 구매 구분 필터 */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* 왼쪽: 상품 유형 */}
          <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-white/5 rounded-xl border border-white/10 w-full lg:w-auto">
            <span className="px-2 text-[11px] font-bold text-white/40 shrink-0">상품 유형</span>
            {productTypeFilters.map((f) => {
              const count = productTypeCounts[f.id];
              const active = productTypeFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => handleSelectProductType(f.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-[var(--accent-gold)] text-[#1a0f2e] shadow'
                      : 'text-white/60 hover:text-white/90 hover:bg-white/5'
                  }`}
                >
                  <span>{f.label}</span>
                  {typeof count === 'number' && (
                    <span
                      className={`text-[11px] font-bold ${
                        active ? 'text-[#1a0f2e]/80' : 'text-[var(--accent-gold)]/80'
                      }`}
                    >
                      ({count.toLocaleString()})
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* 오른쪽: 구매 구분 (첫 구매 / 재구매) */}
          <div className="flex flex-wrap items-center gap-2 justify-between lg:justify-end">
            <div
              className={`flex flex-wrap items-center gap-1.5 p-1.5 bg-white/5 rounded-xl border border-white/10 ${
                mode !== 'live' ? 'opacity-45' : ''
              }`}
            >
              <span className="px-2 text-[11px] font-bold text-white/40 shrink-0 inline-flex items-center gap-1">
                구매 구분
                <span
                  title="회원은 고유 회원 ID, 비회원은 주문 이메일 기준으로 실제 결제 완료 주문을 집계합니다."
                  className="text-white/35 hover:text-white/70 cursor-help inline-flex"
                >
                  <Info className="w-3.5 h-3.5" />
                </span>
              </span>
              {purchaseTypeFilters.map((f) => {
                const count = purchaseTypeCounts[f.id];
                const active = mode === 'live' && purchaseTypeFilter === f.id;
                const disabled = mode !== 'live';
                return (
                  <button
                    key={f.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleSelectPurchaseType(f.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 ${
                      disabled
                        ? 'text-white/35 cursor-not-allowed'
                        : active
                        ? 'bg-[var(--accent-gold)] text-[#1a0f2e] shadow'
                        : 'text-white/60 hover:text-white/90 hover:bg-white/5'
                    }`}
                  >
                    <span>{f.label}</span>
                    {mode === 'live' && typeof count === 'number' && (
                      <span
                        className={`text-[11px] font-bold ${
                          active ? 'text-[#1a0f2e]/80' : 'text-[var(--accent-gold)]/80'
                        }`}
                      >
                        ({count.toLocaleString()})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 처리 대기 업무 카드 (4열 PC / 2열 모바일) */}
        <section className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="text-xs font-bold tracking-wider text-white/65">처리 대기 업무</h2>
            {claimLoadError && (
              <span className="text-[11px] font-semibold text-rose-300">
                신청 내역 조회 오류 — 새로고침하여 다시 확인해 주세요.
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              {
                id: 'WAITING_DEPOSIT' as const,
                title: '무통장 입금 확인 대기',
                desc: '입금 확인이 필요한 주문',
                count: pendingTaskCounts.WAITING_DEPOSIT,
                tone: 'gold' as const,
                icon: Clock,
                selected:
                  (statusFilter === 'WAITING_DEPOSIT' && taskFilter === 'NONE') ||
                  taskFilter === 'WAITING_DEPOSIT',
                isError: false,
              },
              {
                id: 'CANCEL_REQUEST' as const,
                title: '취소 신청 대기',
                desc: '미처리 고객 취소 신청',
                count: pendingTaskCounts.CANCEL_REQUEST,
                tone: 'rose' as const,
                icon: XCircle,
                selected: taskFilter === 'CANCEL_REQUEST',
                isError: claimLoadError,
              },
              {
                id: 'RETURN_REQUEST' as const,
                title: '반품 신청 대기',
                desc: '미처리 반품·회수 대기',
                count: pendingTaskCounts.RETURN_REQUEST,
                tone: 'rose' as const,
                icon: RotateCcw,
                selected: taskFilter === 'RETURN_REQUEST',
                isError: claimLoadError,
              },
              {
                id: 'REFUND_PENDING' as const,
                title: '환불 처리 대기',
                desc: '실제 환불 완료 필요',
                count: pendingTaskCounts.REFUND_PENDING,
                tone: 'rose' as const,
                icon: Wallet,
                selected: taskFilter === 'REFUND_PENDING',
                isError: claimLoadError,
              },
            ].map((card) => {
              const Icon = card.icon;
              const isHighlighted = !card.isError && card.count > 0;
              const cardStyle = card.isError
                ? 'border-rose-500/45 bg-rose-950/35 text-rose-200'
                : isHighlighted
                ? card.tone === 'gold'
                  ? 'border-amber-400/40 bg-amber-500/12 hover:bg-amber-500/18'
                  : 'border-rose-400/45 bg-[#6E2334]/35 hover:bg-[#6E2334]/45'
                : 'border-white/10 bg-white/5 hover:bg-white/10';
              const selectedRing = card.selected
                ? card.tone === 'gold'
                  ? 'ring-2 ring-[var(--accent-gold)] border-[var(--accent-gold)]/70'
                  : 'ring-2 ring-rose-300 border-rose-300/70'
                : '';
              const numberColor = card.isError
                ? 'text-rose-300'
                : isHighlighted
                ? card.tone === 'gold'
                  ? 'text-amber-200'
                  : 'text-rose-200'
                : 'text-[#FAF8F3]';
              const iconColor = card.isError
                ? 'text-rose-300'
                : card.tone === 'gold'
                ? isHighlighted
                  ? 'text-amber-300'
                  : 'text-[var(--accent-gold)]/70'
                : isHighlighted
                ? 'text-rose-300'
                : 'text-white/45';

              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => handleSelectPendingTask(card.id)}
                  aria-pressed={card.selected}
                  className={`text-left rounded-2xl border p-4 transition-all backdrop-blur-xl ${cardStyle} ${selectedRing}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#FAF8F3]/75 leading-snug">
                      {card.title}
                    </span>
                    <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
                  </div>
                  <div className="mt-2.5 flex items-baseline justify-between gap-2">
                    <span className={`text-2xl font-bold tracking-tight ${numberColor}`}>
                      {card.isError ? '조회 오류' : `${card.count.toLocaleString()}건`}
                    </span>
                    {card.selected && (
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          card.tone === 'gold'
                            ? 'bg-[var(--accent-gold)] text-[#1a0f2e]'
                            : 'bg-rose-300 text-[#260812]'
                        }`}
                      >
                        선택됨
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] text-[#FAF8F3]/50">{card.desc}</p>
                </button>
              );
            })}
          </div>
        </section>

        {/* 현재 조회 결과 요약 + 비회원 이메일 집계 안내 */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-white/50">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              현재 조건 조회 결과{' '}
              <strong className="text-[var(--accent-gold)]">{filteredOrders.length.toLocaleString()}건</strong>
              {searchTerm.trim() && orders.length !== filteredOrders.length && (
                <span className="text-white/35"> (필터 기준 {orders.length.toLocaleString()}건 중 검색 일치)</span>
              )}
            </span>
            {hasSubFilterApplied && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-[11px] px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/10 text-white/70 border border-white/10"
              >
                필터 초기화
              </button>
            )}
          </div>
          <p className="text-[11px] text-white/35">
            {mode === 'live'
              ? '※ 첫 구매·재구매는 실제 결제 완료 주문 기준이며, 비회원은 주문 이메일 기준으로 집계됩니다.'
              : '※ 테스트·레거시 모드에서는 실제 운영 구매 구분 집계가 적용되지 않습니다.'}
          </p>
        </div>

        {truncated && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
            주문 건수가 최대 조회 한도(20,000건)를 초과하여 최근 20,000건 기준으로 표시되었습니다. 한도 초과 시 첫 구매·재구매 및 누적 구매 횟수 집계가 불완전할 수 있습니다.
          </div>
        )}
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
            const pendingTaskBadge = getPendingTaskBadgeInfo(order);
            const reportBadge = hasReport ? getReportBadgeInfo(order) : null;
            const shippingBadge = hasPhysical ? getShippingBadgeInfo(order) : null;

            return (
              <div
                key={order.id}
                className={`gungjung-glass p-5 space-y-3 border ${
                  pendingTaskBadge
                    ? 'border-rose-400/45 bg-rose-500/[0.06]'
                    : isBankWaiting
                    ? 'border-amber-400/35 bg-amber-500/[0.04]'
                    : 'border-white/10'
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
                    {pendingTaskBadge && (
                      <span className={pendingTaskBadge.cls}>{pendingTaskBadge.label}</span>
                    )}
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
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/60 mt-1">
                    <span>
                      {order.customer_name} ({order.buyer_type === 'member' ? '회원' : '비회원'})
                    </span>
                    {order.purchase_kind === 'first' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">
                        첫 구매
                      </span>
                    )}
                    {order.purchase_kind === 'repeat' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent-gold)]/15 text-[var(--accent-gold)] border border-[var(--accent-gold)]/35 font-bold">
                        재구매 · 누적 {order.customer_purchase_count}회
                      </span>
                    )}
                    <span>· {translatePayMethod(order.payment_method)}</span>
                  </div>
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
                  const pendingTaskBadge = getPendingTaskBadgeInfo(order);
                  const reportBadge = hasReport ? getReportBadgeInfo(order) : null;
                  const shippingBadge = hasPhysical ? getShippingBadgeInfo(order) : null;

                  return (
                    <tr
                      key={order.id}
                      className={`transition-colors group ${
                        pendingTaskBadge
                          ? 'bg-rose-500/[0.05] hover:bg-rose-500/[0.09]'
                          : isBankWaiting
                          ? 'bg-amber-500/[0.03] hover:bg-amber-500/[0.06]'
                          : 'hover:bg-white/[0.02]'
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-bold text-white">{order.customer_name}</p>
                          <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${order.buyer_type === 'member' ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30' : 'bg-white/10 text-white/50 border border-white/10'}`}>
                            {order.buyer_type === 'member' ? '회원' : '비회원'}
                          </span>
                          {order.purchase_kind === 'first' && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              첫 구매
                            </span>
                          )}
                          {order.purchase_kind === 'repeat' && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-[var(--accent-gold)]/15 text-[var(--accent-gold)] border border-[var(--accent-gold)]/35">
                              재구매 · 누적 {order.customer_purchase_count}회
                            </span>
                          )}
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
                          {pendingTaskBadge && (
                            <span className={pendingTaskBadge.cls}>{pendingTaskBadge.label}</span>
                          )}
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
