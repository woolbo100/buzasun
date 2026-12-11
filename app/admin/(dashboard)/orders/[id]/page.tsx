'use client';

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { ChevronLeft, Save, User, Package, CreditCard, Landmark, ShieldCheck, Loader2, X, RotateCcw, AlertTriangle, History, Mail, Truck, Sparkles } from "lucide-react";
import { extractReportBirthSummary } from "@/lib/report-birth-info";
import AdminOrderClaimPanel from "@/components/admin/AdminOrderClaimPanel";

export default function OrderDetailPage({ params }: { params: { id: string } }) {
  const [order, setOrder] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [memo, setMemo] = useState('');
  const [reportStatus, setReportStatus] = useState('');
  const [downloadLogs, setDownloadLogs] = useState<any[]>([]);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [claims, setClaims] = useState<any[]>([]);
  const [activeClaim, setActiveClaim] = useState<any>(null);
  const [returnRoundTripShippingFee, setReturnRoundTripShippingFee] = useState<number>(6000);
  const [linkedClaimContext, setLinkedClaimContext] = useState<{
    claimId: string;
    approvedRefundAmount: number;
    allowPartial: boolean;
    isFullItemReturn: boolean;
  } | null>(null);
  const [retryingEmailId, setRetryingEmailId] = useState<string | null>(null);
  const [shippingStatusInput, setShippingStatusInput] = useState<'pending' | 'preparing' | 'shipped' | 'delivered'>('pending');
  const [courierInput, setCourierInput] = useState('');
  const [trackingNumberInput, setTrackingNumberInput] = useState('');
  const [shippingNoteInput, setShippingNoteInput] = useState('');
  const [savingShipping, setSavingShipping] = useState(false);
  const [shippingError, setShippingError] = useState<string | null>(null);

  // 입금 확인 모달 상태
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [confirmedAmountInput, setConfirmedAmountInput] = useState('');
  const [confirmedDepositorInput, setConfirmedDepositorInput] = useState('');
  const [confirmMemoInput, setConfirmMemoInput] = useState('');
  const [bankRefInput, setBankRefInput] = useState('');
  const [confirming, setConfirming] = useState(false);

  // 취소·환불 모달 상태
  const [isRefundModalOpen, setIsRefundModalOpen] = useState(false);
  const [refundReasonInput, setRefundReasonInput] = useState('');
  const [refundBankRefInput, setRefundBankRefInput] = useState('');
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [refunding, setRefunding] = useState(false);

  const getAuthHeaders = async (): Promise<Record<string, string>> => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchOrder = useCallback(async () => {
    try {
      setLoading(true);
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/orders/${params.id}`, { headers, cache: 'no-store' });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.message || '주문 조회 실패');
      const data = json.order;
      setOrder(data);
      setAuditLogs(Array.isArray(json.auditLogs) ? json.auditLogs : []);
      setDownloadLogs(Array.isArray(json.downloadLogs) ? json.downloadLogs : []);
      setEmailLogs(Array.isArray(json.emailLogs) ? json.emailLogs : []);
      setClaims(Array.isArray(json.claims) ? json.claims : []);
      setActiveClaim(json.activeClaim || null);
      setReturnRoundTripShippingFee(Number(json.returnRoundTripShippingFee ?? 6000));
      setMemo(data.admin_memo || '');
      setReportStatus(data.report_status || '');
      setShippingStatusInput((data.shipping_status as any) || 'pending');
      setCourierInput(data.courier || '');
      setTrackingNumberInput(data.tracking_number || '');
      setShippingNoteInput('');
      setConfirmedAmountInput(String(data.total_amount ?? data.amount ?? ''));
      setConfirmedDepositorInput(String(data.depositor_name || ''));
      setRefundAmountInput(String(data.total_amount ?? data.amount ?? ''));
    } catch (err: any) {
      console.error("Failed to fetch order:", err);
      setOrder(null);
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    fetchOrder();
  }, [fetchOrder]);

  // 일반 수정: 관리자 메모 및 리포트 진행 상태만 저장 (결제상태 직접 수정 금지)
  const handleSave = async () => {
    try {
      setSaving(true);
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/orders/${params.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          admin_memo: memo,
          ...(reportStatus ? { report_status: reportStatus } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.message || '저장 실패');
      }
      alert("저장되었습니다.");
      await fetchOrder();
    } catch (err: any) {
      alert(err.message || "저장 중 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const handleRetryEmail = async (job: any) => {
    const typeLabels: Record<string, string> = {
      purchase_complete: '구매 완료 안내',
      bank_deposit_guide: '무통장 입금 안내',
      report_ready: '리포트 도착 안내',
      shipping_started: '배송 시작 안내',
      order_cancelled: '주문 취소 안내',
      refund_complete: '환불 완료 안내',
      claim_received: '취소·반품·환불 신청 접수 안내',
      admin_claim_received: '관리자 취소·반품·환불 신청 알림',
      claim_decided: '취소·반품·환불 검토 결과 안내',
      admin_new_order: '관리자 신규 주문 알림',
      admin_order_cancelled_or_refunded: '관리자 외부 취소·환불 알림',
    };
    const label = typeLabels[job.email_type] || job.email_type;
    const extraWarning =
      job.error_code === 'IDEMPOTENCY_WINDOW_EXPIRED_REVIEW' || job.status === 'failed_needs_review'
        ? '\n주의: 이전 발송 시도의 결과 확인이 지연되었거나 24시간 멱등성 유효기간이 지났습니다. 중복 발송 가능성을 확인한 뒤 진행하세요.'
        : '';
    const ok = window.confirm(
      `[${label}] 이메일을 기존 주문 이메일(${job.recipient_email})로 수동 재발송하시겠습니까?${extraWarning}\n(보안상 수신 이메일 주소는 수정할 수 없습니다.)`
    );
    if (!ok) return;

    try {
      setRetryingEmailId(job.id);
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/orders/${params.id}/emails/retry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ jobId: job.id, confirmed: true }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.message || '이메일 재발송에 실패했습니다.');
      }
      alert('이메일 재발송 요청이 처리되었습니다.');
      await fetchOrder();
    } catch (err: any) {
      alert(err.message || '이메일 재발송 중 오류가 발생했습니다.');
    } finally {
      setRetryingEmailId(null);
    }
  };

  // 무통장 입금 전용 최종 확인 API 호출
  const handleConfirmDeposit = async () => {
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
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/orders/${params.id}/confirm-deposit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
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
      setIsConfirmModalOpen(false);
      await fetchOrder();
    } catch (err: any) {
      alert(err.message || "입금 확인 중 오류가 발생했습니다.");
    } finally {
      setConfirming(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-[var(--accent-gold)] animate-spin" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="text-center py-20">
        <p className="text-white/40">주문 정보를 찾을 수 없거나 관리자 권한이 없습니다.</p>
        <Link href="/admin/orders" className="text-[var(--accent-gold)] mt-4 inline-block underline">목록으로 돌아가기</Link>
      </div>
    );
  }

  const canConfirmManualDeposit =
    order.payment_method === 'bank_transfer_manual' &&
    order.payment_status === '결제대기' &&
    order.order_status === 'pending' &&
    !order.is_legacy;

  const canCancelUnpaid =
    !order.is_legacy &&
    (order.payment_status === '결제대기' || order.payment_status === '결제실패') &&
    order.order_status === 'pending';

  const isFulfilledOrPaidStatus =
    order.order_status === 'paid' ||
    order.order_status === 'preparing' ||
    order.order_status === 'shipped' ||
    order.order_status === 'delivered';

  const canRefundPg =
    !order.is_legacy &&
    (order.payment_method === 'card' || order.payment_method === 'easy_pay') &&
    order.payment_status === '결제완료' &&
    isFulfilledOrPaidStatus;

  const canRefundBank =
    !order.is_legacy &&
    order.payment_method === 'bank_transfer_manual' &&
    order.payment_status === '결제완료' &&
    isFulfilledOrPaidStatus;

  const canOpenRefundModal = canCancelUnpaid || canRefundPg || canRefundBank;

  const handleRefundOrCancel = async () => {
    if (!refundReasonInput.trim()) {
      alert('취소·환불 사유를 입력해 주세요.');
      return;
    }

    const action = canCancelUnpaid
      ? 'cancel_unpaid'
      : canRefundPg
      ? 'refund_pg'
      : 'confirm_bank_refund';

    if (action === 'confirm_bank_refund') {
      const amt = Number(refundAmountInput);
      if (!Number.isInteger(amt) || amt <= 0) {
        alert('환불 금액을 올바른 정수로 입력해 주세요.');
        return;
      }
      if (!refundBankRefInput.trim()) {
        alert('실제 은행 송금을 완료한 뒤 거래 참조번호를 입력해 주세요.');
        return;
      }
    }

    try {
      setRefunding(true);
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/admin/orders/${params.id}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          action,
          reason: refundReasonInput.trim(),
          ...(linkedClaimContext
            ? {
                claimId: linkedClaimContext.claimId,
                isFullItemReturn: linkedClaimContext.isFullItemReturn,
                allowPartial: linkedClaimContext.allowPartial,
              }
            : {}),
          ...(action === 'refund_pg' && linkedClaimContext?.allowPartial
            ? { refundAmount: linkedClaimContext.approvedRefundAmount }
            : {}),
          ...(action === 'confirm_bank_refund'
            ? {
                refundAmount: Number(refundAmountInput),
                refundBankReference: refundBankRefInput.trim(),
              }
            : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.message || '취소·환불 처리에 실패했습니다.');
      }
      alert(
        action === 'cancel_unpaid'
          ? '미입금 주문이 취소되었습니다.'
          : '환불 처리 및 구매 권한 회수가 완료되었습니다.'
      );
      setIsRefundModalOpen(false);
      setLinkedClaimContext(null);
      setRefundReasonInput('');
      setRefundBankRefInput('');
      await fetchOrder();
    } catch (err: any) {
      alert(err.message || '취소·환불 처리 중 오류가 발생했습니다.');
      await fetchOrder();
    } finally {
      setRefunding(false);
    }
  };

  const displayAmount = order.total_amount ?? order.amount ?? 0;
  const hasReportItem = Boolean(
    order.order_items?.some((i: any) => i.product_type === 'digital_report') ||
      order.report_status ||
      order.birth_date
  );
  const reportBirthSummary = hasReportItem ? extractReportBirthSummary(order) : null;

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <Link href="/admin/orders" className="p-2 hover:bg-white/10 rounded-full transition-colors">
            <ChevronLeft className="w-6 h-6 text-white/60" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-elegant font-bold text-white">주문 상세 내역</h1>
              {order.is_test === true && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 font-bold">
                  테스트 주문
                </span>
              )}
              {order.is_legacy === true && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-zinc-500/20 text-zinc-300 border border-zinc-500/30 font-bold">
                  기존 레거시 주문
                </span>
              )}
            </div>
            <p className="text-white/40 text-xs mt-1">주문 번호: {order.merchant_uid}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {canConfirmManualDeposit && (
            <button
              type="button"
              onClick={() => setIsConfirmModalOpen(true)}
              className="px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl transition-all flex items-center gap-2 shadow-lg"
            >
              <Landmark className="w-4 h-4" />
              입금 확인
            </button>
          )}
          {canOpenRefundModal && (
            <button
              type="button"
              onClick={() => setIsRefundModalOpen(true)}
              className="px-6 py-3 bg-rose-700 hover:bg-rose-600 text-white font-bold rounded-xl transition-all flex items-center gap-2 shadow-lg"
            >
              <RotateCcw className="w-4 h-4" />
              {canCancelUnpaid ? '주문 취소' : '환불 처리'}
            </button>
          )}
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-8 py-3 bg-[var(--accent-gold)] text-[#1a0f2e] font-bold rounded-xl hover:bg-[#d4b072] transition-all flex items-center gap-2 shadow-lg disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            메모·리포트 상태 저장
          </button>
        </div>
      </div>

      {/* 고객 취소·반품·환불 신청 검토 패널 */}
      {claims.length > 0 && (
        <AdminOrderClaimPanel
          order={order}
          claims={claims}
          downloadLogs={downloadLogs}
          returnRoundTripShippingFee={returnRoundTripShippingFee}
          getAuthHeaders={getAuthHeaders}
          onUpdated={fetchOrder}
          onOpenRefundModalWithClaim={(ctx) => {
            setLinkedClaimContext({
              claimId: ctx.claimId,
              approvedRefundAmount: ctx.approvedRefundAmount,
              allowPartial: ctx.allowPartial,
              isFullItemReturn: ctx.isFullItemReturn,
            });
            setRefundAmountInput(String(ctx.approvedRefundAmount));
            setRefundReasonInput(ctx.defaultReason);
            setIsRefundModalOpen(true);
          }}
        />
      )}

      {activeClaim && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-200 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-300" />
          <span>
            진행 중인 고객 신청({activeClaim.claim_number})이 있어 실물 신규 출고 및 리포트 발송완료 처리가 차단되어 있습니다. 위 검토 패널에서 신청을 먼저 처리해 주세요.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left: Customer, Order Items & Bank Snapshot */}
        <div className="lg:col-span-7 space-y-6">
          <section className="gungjung-glass p-8 space-y-6">
            <div className="flex items-center gap-3 pb-4 border-b border-white/10">
              <User className="w-5 h-5 text-[var(--accent-gold)]" />
              <h2 className="text-lg font-bold text-white">고객 및 입금 정보</h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
              <div>
                <span className="text-[10px] text-white/30 block font-bold tracking-widest mb-1">주문자명 / 구분</span>
                <span className="text-white font-bold">
                  {order.customer_name} ({order.buyer_type === 'member' ? '회원' : '비회원'})
                </span>
              </div>
              <div>
                <span className="text-[10px] text-white/30 block font-bold tracking-widest mb-1">연락처 / 이메일</span>
                <span className="text-white/80">{order.customer_phone} / {order.customer_email}</span>
              </div>
              <div>
                <span className="text-[10px] text-white/30 block font-bold tracking-widest mb-1">결제수단 / 금액</span>
                <span className="text-[var(--accent-gold)] font-bold">
                  {order.payment_method === 'bank_transfer_manual' ? '무통장입금' : order.payment_method} · ₩{displayAmount.toLocaleString()}
                </span>
              </div>
              {order.payment_method === 'bank_transfer_manual' && (
                <div className="md:col-span-2 p-4 rounded-xl bg-white/5 border border-amber-400/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-white/40 font-bold tracking-widest">입금자명 / 안내 계좌 스냅샷</span>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full border font-bold ${
                          order.payment_status === '결제완료'
                            ? 'border-green-500/30 bg-green-500/10 text-green-400'
                            : order.payment_status === '결제대기'
                            ? 'border-amber-400/50 bg-amber-500/20 text-amber-300'
                            : 'border-white/20 bg-white/5 text-white/60'
                        }`}
                      >
                        {canConfirmManualDeposit ? '무통장 입금대기' : order.payment_status}
                      </span>
                    </div>
                    <span className="text-amber-300 font-bold block">{order.depositor_name || '-'}</span>
                    <span className="text-white/60 text-xs block">
                      {order.bank_name} {order.bank_account} ({order.account_holder})
                    </span>
                  </div>
                  {canConfirmManualDeposit && (
                    <button
                      type="button"
                      onClick={() => setIsConfirmModalOpen(true)}
                      className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl transition-all inline-flex items-center justify-center gap-1.5 shadow shrink-0"
                    >
                      <Landmark className="w-4 h-4" />
                      입금 확인 처리
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>

          <section className="gungjung-glass p-8 space-y-6">
            <div className="flex items-center gap-3 pb-4 border-b border-white/10">
              <Package className="w-5 h-5 text-[var(--accent-gold)]" />
              <h2 className="text-lg font-bold text-white">주문 상품 ({order.order_items?.length || 0}건)</h2>
            </div>
            {order.order_items?.length > 0 ? (
              <div className="space-y-3">
                {order.order_items.map((item: any) => (
                  <div key={item.id} className="p-4 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-white font-bold text-sm">{item.product_name}</p>
                      <p className="text-white/40 text-xs mt-1">
                        유형: {item.product_type} · 수량: {item.quantity}{item.option_name ? ` · 옵션: ${item.option_name}` : ''} · 제공상태: {item.fulfillment_status}
                      </p>
                    </div>
                    <p className="text-[var(--accent-gold)] font-bold text-sm">
                      ₩{item.line_total?.toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-white/50 text-sm">{order.product_name} (레거시 단건 주문)</p>
            )}
          </section>

          {reportBirthSummary && (
            <section className="gungjung-glass p-8 space-y-5">
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10">
                <div className="flex items-center gap-3">
                  <Sparkles className="w-5 h-5 text-[var(--accent-gold)]" />
                  <h2 className="text-lg font-bold text-white">리포트 제작 정보</h2>
                </div>
                {order.payment_status === '결제완료' ? (
                  <Link
                    href={`/admin/reports/${order.id}`}
                    className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-[var(--accent-gold)] transition-colors"
                  >
                    리포트 제작소 이동
                  </Link>
                ) : (
                  <span className="text-[11px] px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 font-bold">
                    결제 완료 후 제작 가능
                  </span>
                )}
              </div>

              {order.payment_status !== '결제완료' && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 leading-relaxed">
                  입금 확인 완료(결제완료) 전까지는 실제 리포트 제작 진행 및 PDF 제공이 제한됩니다. 접수된 출생 정보는 미리 확인하실 수 있습니다.
                </div>
              )}

              <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-3">
                <p className="text-[11px] font-bold text-[var(--accent-gold)] uppercase tracking-wider">
                  본인 출생 정보
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-[10px] text-white/40 block mb-0.5">생년월일</span>
                    <span className="text-white font-bold">{reportBirthSummary.self.birthDate}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-white/40 block mb-0.5">양력·음력 / 윤달</span>
                    <span className="text-white font-bold">{reportBirthSummary.self.calendarLabel}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-white/40 block mb-0.5">출생 시간</span>
                    <span className="text-white font-bold">{reportBirthSummary.self.birthTimeLabel}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-white/40 block mb-0.5">성별</span>
                    <span className="text-white font-bold">{reportBirthSummary.self.genderLabel}</span>
                  </div>
                </div>
              </div>

              {reportBirthSummary.partner && (
                <div className="p-4 rounded-xl bg-blue-500/5 border border-blue-500/20 space-y-3">
                  <p className="text-[11px] font-bold text-blue-300 uppercase tracking-wider">
                    상대방 출생 정보 (궁합 리포트)
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                    <div>
                      <span className="text-[10px] text-white/40 block mb-0.5">이름</span>
                      <span className="text-white font-bold">{reportBirthSummary.partner.name || '-'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-white/40 block mb-0.5">생년월일</span>
                      <span className="text-white font-bold">{reportBirthSummary.partner.birthDate}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-white/40 block mb-0.5">양력·음력 / 윤달</span>
                      <span className="text-white font-bold">{reportBirthSummary.partner.calendarLabel}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-white/40 block mb-0.5">출생 시간</span>
                      <span className="text-white font-bold">{reportBirthSummary.partner.birthTimeLabel}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-white/40 block mb-0.5">성별</span>
                      <span className="text-white font-bold">{reportBirthSummary.partner.genderLabel}</span>
                    </div>
                  </div>
                </div>
              )}

              {order.shipping_memo && (
                <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 text-xs">
                  <span className="text-[10px] text-white/40 block font-bold mb-1">고객 요청사항 / 메모</span>
                  <p className="text-white/80 leading-relaxed">{order.shipping_memo}</p>
                </div>
              )}
            </section>
          )}

          {(order.order_items?.some((i: any) => i.product_type === 'physical') || order.address) && (
            <section className="gungjung-glass p-8 space-y-6">
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10">
                <div className="flex flex-wrap items-center gap-3">
                  <Truck className="w-5 h-5 text-[var(--accent-gold)]" />
                  <h2 className="text-lg font-bold text-white">실물 상품 배송지 및 배송 관리</h2>
                </div>
                <span className="text-xs px-3 py-1 rounded-full bg-white/10 text-[var(--accent-gold)] font-bold">
                  배송비: {Number(order.shipping_fee || 0) === 0 ? '무료' : `₩${Number(order.shipping_fee || 0).toLocaleString()}`}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-[10px] text-white/30 block font-bold tracking-widest mb-1">수령인 / 연락처</span>
                  <span className="text-white font-bold">{order.receiver_name || '-'}</span>
                  <span className="text-white/60 text-xs block">{order.receiver_phone || order.customer_phone || '-'}</span>
                </div>
                <div>
                  <span className="text-[10px] text-white/30 block font-bold tracking-widest mb-1">배송지 주소</span>
                  <span className="text-white/90 text-xs block">
                    {order.zipcode ? `(${order.zipcode}) ` : ''}{order.address || '-'} {order.detail_address || ''}
                  </span>
                  {order.delivery_note && (
                    <span className="text-white/50 text-xs block mt-1">요청: {order.delivery_note}</span>
                  )}
                </div>
              </div>

              {order.payment_status !== '결제완료' || order.order_status !== 'paid' || (order.refund_status && order.refund_status !== 'none') ? (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                  결제 완료 및 미환불 주문만 배송 상태와 송장번호를 저장할 수 있습니다.
                </div>
              ) : (
                <div className="space-y-4 pt-2">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[10px] text-white/40 block font-bold mb-1">배송 상태</label>
                      <select
                        value={shippingStatusInput}
                        onChange={(e) => {
                          setShippingStatusInput(e.target.value as any);
                          if (shippingError) setShippingError(null);
                        }}
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[var(--accent-gold)]"
                      >
                        <option value="pending">배송 대기 (pending)</option>
                        <option value="preparing">배송 준비중 (preparing)</option>
                        <option value="shipped">배송중 (shipped)</option>
                        <option value="delivered">배송완료 (delivered)</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] text-white/40 block font-bold mb-1">
                        택배사
                        {(shippingStatusInput === 'shipped' || shippingStatusInput === 'delivered') && (
                          <span className="text-amber-300 ml-1">*</span>
                        )}
                      </label>
                      <input
                        type="text"
                        value={courierInput}
                        onChange={(e) => {
                          setCourierInput(e.target.value);
                          if (shippingError) setShippingError(null);
                        }}
                        placeholder="예: CJ대한통운"
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[var(--accent-gold)]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-white/40 block font-bold mb-1">
                        송장번호
                        {(shippingStatusInput === 'shipped' || shippingStatusInput === 'delivered') && (
                          <span className="text-amber-300 ml-1">*</span>
                        )}
                      </label>
                      <input
                        type="text"
                        value={trackingNumberInput}
                        onChange={(e) => {
                          setTrackingNumberInput(e.target.value);
                          if (shippingError) setShippingError(null);
                        }}
                        placeholder="송장번호 입력"
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[var(--accent-gold)]"
                      />
                    </div>
                  </div>
                  {shippingError && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 font-semibold">
                      {shippingError}
                    </div>
                  )}
                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    <input
                      type="text"
                      value={shippingNoteInput}
                      onChange={(e) => setShippingNoteInput(e.target.value)}
                      placeholder="배송 처리 메모 (선택, 감사 로그 기록)"
                      className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-[var(--accent-gold)]"
                    />
                    <button
                      type="button"
                      disabled={savingShipping}
                      onClick={async () => {
                        const requiresTrackingInfo =
                          shippingStatusInput === 'shipped' || shippingStatusInput === 'delivered';
                        if (requiresTrackingInfo) {
                          if (!courierInput.trim()) {
                            const msg = '택배사를 입력해 주세요.';
                            setShippingError(msg);
                            alert(msg);
                            return;
                          }
                          if (!trackingNumberInput.trim()) {
                            const msg = '송장번호를 입력해 주세요.';
                            setShippingError(msg);
                            alert(msg);
                            return;
                          }
                        }

                        try {
                          setSavingShipping(true);
                          setShippingError(null);
                          const headers = await getAuthHeaders();
                          const res = await fetch(`/api/admin/orders/${order.id}/shipping`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', ...headers },
                            body: JSON.stringify({
                              shippingStatus: shippingStatusInput,
                              courier: courierInput.trim(),
                              trackingNumber: trackingNumberInput.trim(),
                              note: shippingNoteInput,
                            }),
                          });
                          const json = await res.json();
                          if (!res.ok || !json.ok) {
                            throw new Error(json?.message || '배송 상태 저장 실패');
                          }
                          await fetchOrder();
                          alert('배송 정보가 저장되었습니다.');
                        } catch (err: any) {
                          const msg = err?.message || '배송 상태 저장 중 오류가 발생했습니다.';
                          setShippingError(msg);
                          alert(msg);
                        } finally {
                          setSavingShipping(false);
                        }
                      }}
                      className="px-5 py-2.5 rounded-xl bg-[var(--accent-gold)] text-[#1a0b2e] font-bold text-sm hover:opacity-90 disabled:opacity-50"
                    >
                      {savingShipping ? '저장 중...' : '배송 정보 저장'}
                    </button>
                  </div>
                  {(order.shipped_at || order.delivered_at) && (
                    <p className="text-xs text-white/50">
                      {order.shipped_at && `발송일시: ${new Date(order.shipped_at).toLocaleString('ko-KR')}`}
                      {order.shipped_at && order.delivered_at && ' · '}
                      {order.delivered_at && `배송완료: ${new Date(order.delivered_at).toLocaleString('ko-KR')}`}
                    </p>
                  )}
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right: Payment Status (Read-Only) & Admin Memo / Report Status */}
        <div className="lg:col-span-5 space-y-6">
          <section className="gungjung-glass p-8 space-y-6">
            <div className="flex items-center gap-3 pb-4 border-b border-white/10">
              <CreditCard className="w-5 h-5 text-[var(--accent-gold)]" />
              <h2 className="text-lg font-bold text-white">결제 및 진행 상태</h2>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-[10px] text-white/30 block font-bold tracking-widest mb-1">
                  결제 상태 (직접 수정 불가 — 전용 검증·입금확인으로만 변경)
                </label>
                <div className="px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-sm text-white font-bold flex items-center justify-between">
                  <span>{order.payment_status} ({order.order_status})</span>
                  <ShieldCheck className="w-4 h-4 text-[var(--accent-gold)]" />
                </div>
                {order.deposit_confirmed_at && (
                  <p className="text-[11px] text-emerald-400 mt-1.5">
                    입금 확인 완료: {new Date(order.deposit_confirmed_at).toLocaleString('ko-KR')} (₩{order.deposit_confirmed_amount?.toLocaleString()})
                  </p>
                )}
                {order.refund_status && order.refund_status !== 'none' && (
                  <div className="mt-2 p-3 rounded-xl bg-rose-950/40 border border-rose-500/30 text-xs space-y-1">
                    <p className="font-bold text-rose-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      환불·취소 상태: {order.refund_status}
                      {order.refund_status === 'partial_review_required' && ' (부분 취소 — 관리자 확인 필요)'}
                      {order.refund_status === 'failed_needs_review' && ' (PG 응답 불명확 — 관리자 확인 필요)'}
                    </p>
                    {order.refund_amount > 0 && (
                      <p className="text-white/70">환불 금액: ₩{order.refund_amount.toLocaleString()}</p>
                    )}
                    {order.refund_reason && (
                      <p className="text-white/60">사유: {order.refund_reason}</p>
                    )}
                  </div>
                )}
              </div>

              {/* 구매 권한 회수 상태 */}
              <div>
                <label className="text-[10px] text-white/30 block font-bold tracking-widest mb-1">
                  구매 권한 상태 ({order.user_entitlements?.length || 0}건)
                </label>
                {order.user_entitlements?.length > 0 ? (
                  <div className="space-y-1.5">
                    {order.user_entitlements.map((ent: any) => (
                      <div key={ent.id} className="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-xs flex items-center justify-between">
                        <span className="text-white/80">{ent.entitlement_type}</span>
                        <span className={
                          ent.status === 'active'
                            ? 'text-emerald-400 font-bold'
                            : ent.status === 'suspended'
                            ? 'text-amber-300 font-bold'
                            : 'text-rose-400 font-bold'
                        }>
                          {ent.status === 'active' ? '활성' : ent.status === 'suspended' ? '일시 보류' : '회수됨'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-white/40">부여된 구매 권한이 없습니다.</p>
                )}
              </div>

              {order.report_status && (
                <div>
                  <label className="text-[10px] text-white/30 block font-bold tracking-widest mb-1">리포트 진행 상태</label>
                  <select
                    value={reportStatus}
                    onChange={(e) => setReportStatus(e.target.value)}
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-[var(--accent-gold)]"
                  >
                    <option value="접수완료">접수완료</option>
                    <option value="작성중">작성중</option>
                    <option value="발송완료">발송완료</option>
                  </select>
                </div>
              )}

              <div>
                <label className="text-[10px] text-white/30 block font-bold tracking-widest mb-1">관리자 메모</label>
                <textarea
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  rows={4}
                  placeholder="진행 상황이나 참고 내용을 기록하세요."
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-[var(--accent-gold)] resize-none"
                />
              </div>
            </div>
          </section>

          <section className="gungjung-glass p-8 space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-white/10">
              <History className="w-5 h-5 text-[var(--accent-gold)]" />
              <h2 className="text-base font-bold text-white">관리자 처리 이력</h2>
            </div>
            {auditLogs.length > 0 ? (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {auditLogs.map((log: any) => (
                  <div key={log.id} className="p-3 rounded-xl bg-white/5 border border-white/10 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[var(--accent-gold)]">{log.action}</span>
                      <span className="text-white/40">{new Date(log.created_at).toLocaleString('ko-KR')}</span>
                    </div>
                    {log.note && <p className="text-white/70">{log.note}</p>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-white/40">기록된 처리 이력이 없습니다.</p>
            )}
          </section>

          <section className="gungjung-glass p-8 space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-white/10">
              <History className="w-5 h-5 text-[var(--accent-gold)]" />
              <h2 className="text-base font-bold text-white">다운로드 링크 발급 기록 ({downloadLogs.length}건)</h2>
            </div>
            {downloadLogs.length > 0 ? (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {downloadLogs.map((dl: any) => (
                  <div key={dl.id} className="p-3 rounded-xl bg-white/5 border border-white/10 text-xs flex items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-white">
                        {dl.asset_type === 'ebook' ? '전자책' : '리포트'} {dl.file_version || ''} ({dl.actor_type === 'guest' ? '비회원' : '회원'})
                      </span>
                      <p className="text-white/50 text-[11px] mt-0.5">
                        {dl.status === 'issued' ? '링크 발급 성공' : `발급 실패 (${dl.error_code || 'ERROR'})`}
                      </p>
                    </div>
                    <span className="text-white/40 text-[11px]">{new Date(dl.created_at).toLocaleString('ko-KR')}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-white/40">기록된 다운로드 링크 발급 내역이 없습니다.</p>
            )}
          </section>

          <section className="p-6 rounded-2xl bg-[var(--bg-card)] border border-white/10 space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-white/10">
              <Mail className="w-5 h-5 text-[var(--accent-gold)]" />
              <h2 className="text-base font-bold text-white">이메일 발송 기록 ({emailLogs.length}건)</h2>
            </div>
            <p className="text-[11px] text-white/50 leading-relaxed">
              안내: 현재 Vercel Hobby 환경에서는 자동 예약 재시도가 하루 1회로 제한됩니다(1·5·30분은 DB 기록 기준). 실패·대기 건을 즉시 다시 보내려면 아래 <strong>수동 재발송</strong> 버튼을 사용해 주세요.
            </p>
            {emailLogs.length > 0 ? (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {emailLogs.map((em: any) => {
                  const typeLabels: Record<string, string> = {
                    purchase_complete: '구매 완료 안내',
                    bank_deposit_guide: '무통장 입금 안내',
                    report_ready: '리포트 도착 안내',
                    shipping_started: '배송 시작 안내',
                    order_cancelled: '주문 취소 안내',
                    refund_complete: '환불 완료 안내',
                    claim_received: '취소·반품·환불 신청 접수 안내',
                    admin_claim_received: '관리자 취소·반품·환불 신청 알림',
                    claim_decided: '취소·반품·환불 검토 결과 안내',
                    admin_new_order: '관리자 신규 주문 알림',
                    admin_order_cancelled_or_refunded: '관리자 외부 취소·환불 알림',
                  };
                  const statusLabels: Record<string, { text: string; cls: string }> = {
                    accepted_by_provider: { text: '발송 접수 완료', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
                    pending: { text: '발송 대기', cls: 'bg-white/10 text-white/70 border-white/20' },
                    processing: { text: '처리 중', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/30' },
                    retry_waiting: { text: '재시도 대기', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
                    provider_unconfigured: { text: '발송 키 미설정', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
                    failed_permanent: { text: '영구 오류', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
                    failed_needs_review: { text: '재시도 초과(확인필요)', cls: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
                    cancelled: { text: '자동 취소', cls: 'bg-white/10 text-white/40 border-white/10' },
                  };
                  const isMockDelivery =
                    Boolean(em.is_test) ||
                    (typeof em.provider_message_id === 'string' && em.provider_message_id.startsWith('mock_'));
                  const st =
                    em.status === 'accepted_by_provider' && isMockDelivery
                      ? { text: '테스트 모의 발송 (실발송 아님)', cls: 'bg-purple-500/20 text-purple-200 border-purple-500/30' }
                      : statusLabels[em.status] || { text: em.status, cls: 'bg-white/10 text-white/60 border-white/10' };
                  const canRetry = ['retry_waiting', 'provider_unconfigured', 'failed_permanent', 'failed_needs_review', 'pending'].includes(em.status);
                  const displayTime = em.sent_at || em.updated_at || em.created_at;

                  return (
                    <div key={em.id} className="p-3 rounded-xl bg-white/5 border border-white/10 text-xs flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-white">{typeLabels[em.email_type] || em.email_type}</span>
                          {em.report_version_no ? (
                            <span className="text-[11px] text-white/60">(v{em.report_version_no})</span>
                          ) : null}
                          {em.is_test ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-purple-500/20 text-purple-200 border border-purple-500/30">테스트</span>
                          ) : null}
                          <span className={`px-2 py-0.5 rounded-full text-[10px] border ${st.cls}`}>{st.text}</span>
                        </div>
                        <span className="text-white/40 text-[11px]">
                          {displayTime ? new Date(displayTime).toLocaleString('ko-KR') : '-'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-white/60">
                        <span>수신: {em.recipient_email} · 시도 {em.attempt_count}/{em.max_attempts}회</span>
                        {canRetry ? (
                          <button
                            type="button"
                            disabled={retryingEmailId === em.id}
                            onClick={() => handleRetryEmail(em)}
                            className="px-2.5 py-1 rounded-lg bg-[var(--accent-gold)]/20 hover:bg-[var(--accent-gold)]/30 text-[var(--accent-gold)] border border-[var(--accent-gold)]/40 font-semibold transition disabled:opacity-50"
                          >
                            {retryingEmailId === em.id ? '재발송 중...' : '수동 재발송'}
                          </button>
                        ) : null}
                      </div>
                      {em.error_code || em.error_message ? (
                        <p className="text-[11px] text-rose-300/90">
                          오류: {em.error_code || 'ERROR'} {em.error_message ? `- ${em.error_message}` : ''}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-white/40">기록된 이메일 발송 내역이 없습니다.</p>
            )}
          </section>
        </div>
      </div>

      {/* 무통장 입금 최종 확인 모달 */}
      {isConfirmModalOpen && (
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
                onClick={() => setIsConfirmModalOpen(false)}
                className="text-white/40 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 text-sm bg-white/5 p-4 rounded-xl border border-white/10">
              <div className="flex justify-between gap-4">
                <span className="text-white/50 shrink-0">주문번호</span>
                <span className="text-white font-mono font-bold text-right">{order.merchant_uid}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-white/50 shrink-0">상품명</span>
                <span className="text-white font-bold text-right">{order.product_title || order.product_name}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-white/50 shrink-0">주문자명</span>
                <span className="text-white font-bold text-right">{order.customer_name}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-white/50 shrink-0">입금자명</span>
                <span className="text-amber-300 font-bold text-right">{order.depositor_name || '-'}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-white/50 shrink-0">입금 예정 금액</span>
                <span className="text-[var(--accent-gold)] font-bold text-right">₩{displayAmount.toLocaleString()}</span>
              </div>
              <div className="flex justify-between gap-4 pt-1 border-t border-white/10">
                <span className="text-white/50 shrink-0">입금 계좌</span>
                <span className="text-white/80 text-xs text-right">
                  {order.bank_name || '-'} {order.bank_account || ''}
                  {order.account_holder ? ` (${order.account_holder})` : ''}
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
                  placeholder="예: 20261205-KB-001"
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
                onClick={() => setIsConfirmModalOpen(false)}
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
                {confirming && <Loader2 className="w-4 h-4 animate-spin" />}
                최종 입금 확인
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 취소·환불 최종 확인 모달 */}
      {isRefundModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#1a0f2e] border border-rose-500/40 p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <RotateCcw className="w-5 h-5 text-rose-400" />
                {canCancelUnpaid ? '미입금 주문 취소 확인' : canRefundPg ? '카드·간편결제 전액 환불 확인' : '무통장 입금 환불 확인'}
              </h3>
              <button
                type="button"
                disabled={refunding}
                onClick={() => setIsRefundModalOpen(false)}
                className="text-white/40 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 text-sm bg-white/5 p-4 rounded-xl border border-white/10">
              <div className="flex justify-between">
                <span className="text-white/50">주문번호</span>
                <span className="text-white font-mono font-bold">{order.merchant_uid}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/50">결제수단</span>
                <span className="text-white font-bold">{order.payment_method}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/50">환불 예정 금액</span>
                <span className="text-rose-300 font-bold">
                  {canCancelUnpaid
                    ? '₩0 (미입금 취소)'
                    : linkedClaimContext
                    ? `₩${linkedClaimContext.approvedRefundAmount.toLocaleString()}${linkedClaimContext.allowPartial ? ' (배송비 차감 부분 환불)' : ''}`
                    : `₩${displayAmount.toLocaleString()}`}
                </span>
              </div>
            </div>

            {canRefundBank && (
              <p className="text-xs text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-xl p-3">
                실제 은행 계좌에서 고객에게 환불 송금을 완료한 뒤에만 환불 확인을 진행해 주세요.
              </p>
            )}

            <div className="space-y-3">
              {canRefundBank && (
                <>
                  <div>
                    <label className="text-xs text-white/60 block mb-1">실제 환불 금액 (원)</label>
                    <input
                      type="number"
                      value={refundAmountInput}
                      onChange={(e) => setRefundAmountInput(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-white/60 block mb-1">은행 환불 거래 참조번호 (필수)</label>
                    <input
                      type="text"
                      value={refundBankRefInput}
                      onChange={(e) => setRefundBankRefInput(e.target.value)}
                      placeholder="예: REFUND-20261205-001"
                      className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white text-sm"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="text-xs text-white/60 block mb-1">취소·환불 사유 (필수)</label>
                <textarea
                  rows={3}
                  value={refundReasonInput}
                  onChange={(e) => setRefundReasonInput(e.target.value)}
                  placeholder="예: 고객 변심으로 인한 전체 환불 요청"
                  className="w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white text-sm resize-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={refunding}
                onClick={() => setIsRefundModalOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-white/15 text-white/70 text-sm"
              >
                닫기
              </button>
              <button
                type="button"
                disabled={refunding}
                onClick={handleRefundOrCancel}
                className="px-5 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-600 text-white font-bold text-sm flex items-center gap-2 disabled:opacity-50"
              >
                {refunding && <Loader2 className="w-4 h-4 animate-spin" />}
                최종 {canCancelUnpaid ? '취소 확정' : '환불 확정'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
