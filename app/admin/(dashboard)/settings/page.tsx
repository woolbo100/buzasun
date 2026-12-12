'use client';

import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";
import { authFetch } from "@/lib/auth-fetch";
import { 
  Settings, 
  Globe, 
  CreditCard, 
  MessageSquare, 
  Layout, 
  Save, 
  Mail, 
  Phone, 
  MessageCircle,
  Building2,
  Loader2,
  AlertCircle,
  Truck,
  Bell,
  Plus,
  Star,
  AlertTriangle
} from "lucide-react";

interface AdminBankAccountItem {
  id: string;
  bankName: string;
  bankAccount: string;
  accountHolder: string;
  isActive: boolean;
  isDefault: boolean;
  sortOrder: number;
}

export default function AdminSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<any>(null);
  const [hasShippingCols, setHasShippingCols] = useState(false);
  const [hasEmailNotifCols, setHasEmailNotifCols] = useState(false);
  const [bankAccounts, setBankAccounts] = useState<AdminBankAccountItem[]>([]);
  const [pendingCountsByAccountKey, setPendingCountsByAccountKey] = useState<Record<string, number>>({});
  const [savingBankAccounts, setSavingBankAccounts] = useState(false);
  const [bankFeedback, setBankFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const fetchBankAccounts = async (): Promise<AdminBankAccountItem[] | null> => {
    try {
      const res = await authFetch('/api/admin/settings/bank-accounts', {
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok || !Array.isArray(json.accounts)) {
        throw new Error(json?.message || '무통장 계좌 정보를 불러오지 못했습니다.');
      }
      setBankAccounts(json.accounts);
      setPendingCountsByAccountKey(json.pendingCountsByAccountKey || {});
      return json.accounts;
    } catch (err: any) {
      console.error('Failed to fetch bank accounts:', err);
      setBankFeedback({
        type: 'error',
        text: err?.message || '무통장 계좌 정보를 불러오는 중 오류가 발생했습니다.',
      });
      return null;
    }
  };

  // 설정 불러오기
  const fetchSettings = async () => {
    try {
      setLoading(true);
      setError(null);
      const { data, error } = await supabase
        .from('settings')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (error) throw error;
      const supportsShipping = Boolean(data && 'physical_sales_enabled' in data);
      const supportsEmailNotif = Boolean(data && 'admin_notification_email' in data);
      setHasShippingCols(supportsShipping);
      setHasEmailNotifCols(supportsEmailNotif);
      setSettings({
        ...data,
        physical_sales_enabled: data?.physical_sales_enabled ?? false,
        shipping_base_fee: data?.shipping_base_fee ?? 3000,
        free_shipping_threshold: data?.free_shipping_threshold ?? 50000,
        free_shipping_enabled: data?.free_shipping_enabled ?? true,
        shipping_notice: data?.shipping_notice ?? '',
        admin_notification_email: data?.admin_notification_email ?? data?.admin_email ?? 'buzasun@naver.com',
        notify_new_member: data?.notify_new_member ?? true,
        notify_new_order: data?.notify_new_order ?? true,
        notify_order_cancel_refund: data?.notify_order_cancel_refund ?? true,
        notify_new_inquiry: data?.notify_new_inquiry ?? true,
      });
    } catch (err: any) {
      console.error(err.message);
      setError("설정 데이터를 불러오는 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
    fetchBankAccounts();
  }, []);

  const handleAddBankAccount = () => {
    const nextSort = bankAccounts.length > 0 ? Math.max(...bankAccounts.map((a) => a.sortOrder)) + 10 : 10;
    const newId = `acct_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const hasDefault = bankAccounts.some((a) => a.isDefault && a.isActive);
    setBankAccounts((prev) => [
      ...prev,
      {
        id: newId,
        bankName: '',
        bankAccount: '',
        accountHolder: '',
        isActive: true,
        isDefault: !hasDefault,
        sortOrder: nextSort,
      },
    ]);
    setBankFeedback(null);
  };

  const handleToggleBankAccountActive = (targetId: string) => {
    const target = bankAccounts.find((a) => a.id === targetId);
    if (!target) return;

    if (target.isActive) {
      const activeOthers = bankAccounts.filter((a) => a.id !== targetId && a.isActive);
      if (activeOthers.length === 0) {
        setBankFeedback({
          type: 'error',
          text: '무통장 입금 결제를 위해 마지막 활성 계좌는 비활성화할 수 없습니다.',
        });
        return;
      }
      const key = `${target.bankName.trim()}|${target.bankAccount.trim()}`;
      const pendingCnt = pendingCountsByAccountKey[key] || 0;
      if (pendingCnt > 0) {
        const ok = confirm(
          `이 계좌로 입금대기 중인 주문이 ${pendingCnt}건 있습니다.\n비활성화하면 신규 주문에는 노출되지 않지만, 기존 주문 고객은 이 계좌로 입금할 수 있습니다.\n계속 비활성화하시겠습니까?`
        );
        if (!ok) return;
      }
      setBankAccounts((prev) => {
        const next = prev.map((a) =>
          a.id === targetId ? { ...a, isActive: false, isDefault: false } : a
        );
        if (!next.some((a) => a.isActive && a.isDefault)) {
          const firstActive = next.find((a) => a.isActive);
          if (firstActive) firstActive.isDefault = true;
        }
        return next;
      });
    } else {
      setBankAccounts((prev) =>
        prev.map((a) => (a.id === targetId ? { ...a, isActive: true } : a))
      );
    }
    setBankFeedback(null);
  };

  const handleSetDefaultBankAccount = (targetId: string) => {
    const target = bankAccounts.find((a) => a.id === targetId);
    if (!target || !target.isActive) {
      setBankFeedback({ type: 'error', text: '활성 상태인 계좌만 기본 계좌로 지정할 수 있습니다.' });
      return;
    }
    setBankAccounts((prev) =>
      prev.map((a) => ({ ...a, isDefault: a.id === targetId }))
    );
    setBankFeedback(null);
  };

  const persistBankAccountsToServer = async (): Promise<AdminBankAccountItem[]> => {
    if (!settings) {
      throw new Error('설정 정보가 로드되지 않았습니다.');
    }
    const res = await authFetch('/api/admin/settings/bank-accounts', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        settingsId: settings.id,
        accounts: bankAccounts,
        paymentNotice: settings.payment_notice ?? '',
      }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok || !Array.isArray(json?.accounts)) {
      throw new Error(json?.message || '무통장 계좌 저장에 실패했습니다.');
    }
    setBankAccounts(json.accounts);
    return json.accounts as AdminBankAccountItem[];
  };

  const handleSaveBankAccounts = async () => {
    if (!settings) return;
    try {
      setSavingBankAccounts(true);
      setBankFeedback(null);
      const savedAccounts = await persistBankAccountsToServer();
      const reloaded = await fetchBankAccounts();
      await fetchSettings();
      if (!reloaded || reloaded.length !== savedAccounts.length) {
        throw new Error('DB 저장 후 최신 계좌 목록 재확인에 실패했습니다. 새로고침 후 다시 확인해 주세요.');
      }
      setBankFeedback({
        type: 'success',
        text: `무통장 계좌 ${reloaded.length}건과 기본 계좌가 DB에 안전하게 저장되었습니다.`,
      });
    } catch (err: any) {
      setBankFeedback({
        type: 'error',
        text: err?.message || '무통장 계좌 저장 중 오류가 발생했습니다.',
      });
    } finally {
      setSavingBankAccounts(false);
    }
  };

  // 저장하기 (상단 대표 버튼: 복수 무통장 계좌 + 일반 설정 함께 저장)
  const handleSave = async () => {
    if (!settings) return;
    
    try {
      setSaving(true);
      setBankFeedback(null);

      // 1) 복수 무통장 계좌가 로드되어 있으면 전용 원자적 API로 먼저 DB 저장
      if (bankAccounts.length > 0) {
        await persistBankAccountsToServer();
      }

      const payload: Record<string, any> = {
        ...settings,
        updated_at: new Date().toISOString(),
      };
      // 계좌 컬럼은 위 원자적 RPC로 이미 저장·동기화되었으므로 일반 update에서는 덮어쓰지 않음
      delete payload.bank_name;
      delete payload.bank_account;
      delete payload.account_holder;
      delete payload.bank_accounts;
      if (!hasShippingCols) {
        delete payload.physical_sales_enabled;
        delete payload.shipping_base_fee;
        delete payload.free_shipping_threshold;
        delete payload.free_shipping_enabled;
        delete payload.shipping_notice;
      } else {
        const baseFee = Number(settings.shipping_base_fee)
        const freeThreshold = Number(settings.free_shipping_threshold)
        if (!Number.isInteger(baseFee) || baseFee < 0 || !Number.isInteger(freeThreshold) || freeThreshold < 0) {
          alert("기본 배송비와 무료배송 기준 금액은 0원 이상의 정수여야 합니다.")
          return
        }
        payload.shipping_base_fee = baseFee
        payload.free_shipping_threshold = freeThreshold
      }
      if (!hasEmailNotifCols) {
        delete payload.admin_notification_email;
        delete payload.notify_new_member;
        delete payload.notify_new_order;
        delete payload.notify_order_cancel_refund;
        delete payload.notify_new_inquiry;
      } else {
        const notifEmail = String(settings.admin_notification_email || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifEmail)) {
          alert("올바른 관리자 알림 수신 이메일 주소를 입력해 주세요.");
          return;
        }
        payload.admin_notification_email = notifEmail;
        payload.notify_new_member = Boolean(settings.notify_new_member);
        payload.notify_new_order = Boolean(settings.notify_new_order);
        payload.notify_order_cancel_refund = Boolean(settings.notify_order_cancel_refund);
        if ('notify_new_inquiry' in settings) {
          payload.notify_new_inquiry = Boolean(settings.notify_new_inquiry);
        }
      }

      const { error } = await supabase
        .from('settings')
        .update(payload)
        .eq('id', settings.id);

      if (error) throw error;
      await Promise.all([fetchSettings(), fetchBankAccounts()]);
      alert("설정이 성공적으로 저장되었습니다. ✨");
    } catch (err: any) {
      alert("저장 실패: " + err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-20 text-center">
        <Loader2 className="w-10 h-10 text-accent-gold animate-spin mx-auto mb-4" />
        <p className="text-accent-gold/60">설정을 불러오는 중입니다...</p>
      </div>
    );
  }

  if (error || !settings) {
    return (
      <div className="p-20 text-center">
        <AlertCircle className="w-10 h-10 text-red-400 mx-auto mb-4" />
        <p className="text-red-400">{error || "설정 데이터가 없습니다. SQL을 먼저 실행해 주세요."}</p>
      </div>
    );
  }

  return (
    <main className="p-6 md:p-10 space-y-8 max-w-5xl">
      {/* Header */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-semibold flex items-center gap-3 text-white">
            <Settings className="text-accent-gold" /> 설정 관리
          </h1>
          <p className="text-white/70 mt-2">
            사이트 전체에 적용되는 운영 정보와 문구를 관리합니다.
          </p>
        </div>
        <button 
          onClick={handleSave}
          disabled={saving}
          className="rounded-2xl bg-accent-gold text-purple-900 px-8 py-4 font-bold hover:bg-accent-gold-deep transition-all shadow-lg flex items-center gap-2 disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
          {saving ? "저장 중..." : "설정 저장하기"}
        </button>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 pb-20">
        
        {/* 1. 기본 정보 */}
        <section className="rounded-3xl border border-accent-gold/10 bg-white/5 backdrop-blur-xl p-8 space-y-6">
          <h2 className="text-xl font-semibold flex items-center gap-2 text-accent-gold-light">
            <Globe className="w-5 h-5 text-accent-gold" /> 기본 정보
          </h2>
          <div className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs text-white/40 uppercase">사이트명</label>
              <input 
                type="text" 
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50" 
                value={settings.site_name}
                onChange={(e) => setSettings({...settings, site_name: e.target.value})}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs text-white/40 uppercase flex items-center gap-1"><Mail className="w-3 h-3" /> 관리자 이메일</label>
                <input 
                  type="email" 
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50" 
                  value={settings.admin_email}
                  onChange={(e) => setSettings({...settings, admin_email: e.target.value})}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-white/40 uppercase flex items-center gap-1"><Mail className="w-3 h-3" /> 고객센터 이메일</label>
                <input 
                  type="email" 
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50" 
                  value={settings.support_email}
                  onChange={(e) => setSettings({...settings, support_email: e.target.value})}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-white/40 uppercase flex items-center gap-1"><MessageCircle className="w-3 h-3" /> 카카오채널 링크</label>
              <input 
                type="text" 
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50" 
                value={settings.kakao_channel_url}
                onChange={(e) => setSettings({...settings, kakao_channel_url: e.target.value})}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-white/40 uppercase flex items-center gap-1"><Phone className="w-3 h-3" /> 대표 연락처</label>
              <input 
                type="text" 
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50" 
                value={settings.contact_phone}
                onChange={(e) => setSettings({...settings, contact_phone: e.target.value})}
              />
            </div>
          </div>
        </section>

        {/* 2. 결제/입금 정보 (복수 무통장 계좌 관리) */}
        <section className="rounded-3xl border border-accent-gold/10 bg-white/5 backdrop-blur-xl p-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold flex items-center gap-2 text-accent-gold-light">
              <CreditCard className="w-5 h-5 text-accent-gold" /> 결제/입금 계좌 관리
            </h2>
            <button
              type="button"
              onClick={handleAddBankAccount}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5 text-accent-gold" /> 계좌 추가
            </button>
          </div>

          <p className="text-[11px] text-white/50 leading-relaxed">
            활성 계좌가 1개이면 결제창에 자동 표시되고, 2개 이상이면 고객이 선택할 수 있습니다. 계좌는 삭제 대신 비활성화로 관리하며, 기존 주문의 입금 안내 계좌는 변경되지 않습니다.
          </p>

          {bankFeedback && (
            <div
              className={`p-3 rounded-xl border text-xs ${
                bankFeedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-300'
              }`}
            >
              {bankFeedback.text}
            </div>
          )}

          <div className="space-y-3">
            {bankAccounts.map((acc, idx) => {
              const pendingKey = `${acc.bankName.trim()}|${acc.bankAccount.trim()}`;
              const pendingCnt = pendingCountsByAccountKey[pendingKey] || 0;
              return (
                <div
                  key={acc.id}
                  className={`p-4 rounded-2xl border space-y-3 ${
                    acc.isActive
                      ? 'bg-black/25 border-white/10'
                      : 'bg-black/15 border-white/5 opacity-65'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-white/80">계좌 #{idx + 1}</span>
                      {acc.isDefault && acc.isActive && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-accent-gold/20 text-accent-gold border border-accent-gold/40 flex items-center gap-1">
                          <Star className="w-3 h-3" /> 기본 계좌
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          acc.isActive
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-white/5 text-white/45 border-white/10'
                        }`}
                      >
                        {acc.isActive ? '활성' : '비활성'}
                      </span>
                      {pendingCnt > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> 입금대기 {pendingCnt}건
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {!acc.isDefault && acc.isActive && (
                        <button
                          type="button"
                          onClick={() => handleSetDefaultBankAccount(acc.id)}
                          className="px-2.5 py-1 rounded-lg bg-accent-gold/15 hover:bg-accent-gold/25 text-accent-gold text-[11px] font-bold"
                        >
                          기본 지정
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleBankAccountActive(acc.id)}
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-white/80 text-[11px] font-bold"
                      >
                        {acc.isActive ? '비활성화' : '활성화'}
                      </button>
                    </div>
                  </div>

                  {pendingCnt > 0 && (
                    <p className="text-[11px] text-amber-200/80">
                      ※ 입금대기 주문({pendingCnt}건)이 남아 있습니다. 이 계좌를 수정·비활성화해도 기존 고객은 안내받은 계좌로 입금할 수 있습니다.
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[10px] text-white/40 uppercase flex items-center gap-1">
                        <Building2 className="w-3 h-3" /> 은행명
                      </label>
                      <input
                        type="text"
                        value={acc.bankName}
                        onChange={(e) =>
                          setBankAccounts((prev) =>
                            prev.map((a) => (a.id === acc.id ? { ...a, bankName: e.target.value } : a))
                          )
                        }
                        placeholder="예: 카카오뱅크"
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-accent-gold/50"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] text-white/40 uppercase">예금주</label>
                      <input
                        type="text"
                        value={acc.accountHolder}
                        onChange={(e) =>
                          setBankAccounts((prev) =>
                            prev.map((a) => (a.id === acc.id ? { ...a, accountHolder: e.target.value } : a))
                          )
                        }
                        placeholder="예: 홍길동"
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-accent-gold/50"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] text-white/40 uppercase">노출 순서</label>
                      <input
                        type="number"
                        min={0}
                        value={acc.sortOrder}
                        onChange={(e) =>
                          setBankAccounts((prev) =>
                            prev.map((a) =>
                              a.id === acc.id ? { ...a, sortOrder: parseInt(e.target.value) || 0 } : a
                            )
                          )
                        }
                        className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-accent-gold/50"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] text-white/40 uppercase">계좌번호</label>
                    <input
                      type="text"
                      value={acc.bankAccount}
                      onChange={(e) =>
                        setBankAccounts((prev) =>
                          prev.map((a) => (a.id === acc.id ? { ...a, bankAccount: e.target.value } : a))
                        )
                      }
                      placeholder="예: 3333-01-1234567"
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-accent-gold/50"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="space-y-1">
            <label className="text-xs text-white/40 uppercase">입금 안내 문구</label>
            <textarea
              rows={3}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50 resize-none"
              value={settings.payment_notice || ''}
              onChange={(e) => setSettings({ ...settings, payment_notice: e.target.value })}
            />
          </div>

          <button
            type="button"
            disabled={savingBankAccounts}
            onClick={handleSaveBankAccounts}
            className="w-full py-3 rounded-xl bg-accent-gold/20 hover:bg-accent-gold/30 border border-accent-gold/40 text-accent-gold font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {savingBankAccounts ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {savingBankAccounts ? '계좌 정보 저장 중...' : '무통장 계좌 및 입금 안내 저장'}
          </button>
        </section>

        {/* 3. 리포트 발송 기본 문구 */}
        <section className="rounded-3xl border border-accent-gold/10 bg-white/5 backdrop-blur-xl p-8 space-y-6 md:col-span-2">
          <h2 className="text-xl font-semibold flex items-center gap-2 text-accent-gold-light">
            <MessageSquare className="w-5 h-5 text-accent-gold" /> 리포트 발송 기본 문구
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="space-y-1">
              <label className="text-xs text-white/40 uppercase">리포트 발송 안내</label>
              <textarea 
                rows={4} 
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50 resize-none" 
                value={settings.report_delivery_message}
                onChange={(e) => setSettings({...settings, report_delivery_message: e.target.value})}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-white/40 uppercase">후기 요청 메시지</label>
              <textarea 
                rows={4} 
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50 resize-none" 
                value={settings.review_request_message}
                onChange={(e) => setSettings({...settings, review_request_message: e.target.value})}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-white/40 uppercase">상담 안내 메시지</label>
              <textarea 
                rows={4} 
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50 resize-none" 
                value={settings.consultation_message}
                onChange={(e) => setSettings({...settings, consultation_message: e.target.value})}
              />
            </div>
          </div>
        </section>

        {/* 4. 사이트 노출 설정 */}
        <section className="rounded-3xl border border-accent-gold/10 bg-white/5 backdrop-blur-xl p-8 space-y-6 md:col-span-2">
          <h2 className="text-xl font-semibold flex items-center gap-2 text-accent-gold-light">
            <Layout className="w-5 h-5 text-accent-gold" /> 사이트 노출 설정
          </h2>
          <div className="flex flex-wrap gap-12">
            <div className="space-y-1 min-w-[150px]">
              <label className="text-xs text-white/40 uppercase">메인 후기 노출 개수</label>
              <input 
                type="number" 
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50" 
                value={settings.main_review_count}
                onChange={(e) => setSettings({...settings, main_review_count: parseInt(e.target.value)})}
              />
            </div>
            <div className="space-y-1 min-w-[150px]">
              <label className="text-xs text-white/40 uppercase">메인 추천 상품 개수</label>
              <input 
                type="number" 
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50" 
                value={settings.main_featured_product_count}
                onChange={(e) => setSettings({...settings, main_featured_product_count: parseInt(e.target.value)})}
              />
            </div>
            <div className="flex items-center gap-4 pt-4">
              <span className="text-sm text-white/80">판매 일시중지</span>
              <button 
                onClick={() => setSettings({...settings, is_sales_paused: !settings.is_sales_paused})}
                className={`w-14 h-7 rounded-full transition-all relative ${settings.is_sales_paused ? 'bg-red-500' : 'bg-white/10'}`}
              >
                <div className={`absolute top-1 w-5 h-5 rounded-full bg-white transition-all ${settings.is_sales_paused ? 'left-8' : 'left-1'}`} />
              </button>
            </div>
          </div>
        </section>

        {/* 5. 실물 상품 배송 정책 설정 */}
        <section className="rounded-3xl border border-accent-gold/10 bg-white/5 backdrop-blur-xl p-8 space-y-6 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold flex items-center gap-2 text-accent-gold-light">
              <Truck className="w-5 h-5 text-accent-gold" /> 실물 상품 배송 정책 설정
            </h2>
            {!hasShippingCols && (
              <span className="text-xs px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-200">
                DB 마이그레이션(012) 적용 후 저장 가능
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/5 border border-white/10 px-4 py-3">
              <div>
                <span className="text-sm text-white/90 font-medium block">실물 상품 판매</span>
                <span className="text-[11px] text-white/40">최종 통합 검증 후 활성화</span>
              </div>
              <button
                type="button"
                onClick={() => setSettings({...settings, physical_sales_enabled: !settings.physical_sales_enabled})}
                className={`w-14 h-7 rounded-full transition-all relative shrink-0 ${settings.physical_sales_enabled ? 'bg-emerald-500' : 'bg-white/10'}`}
              >
                <div className={`absolute top-1 w-5 h-5 rounded-full bg-white transition-all ${settings.physical_sales_enabled ? 'left-8' : 'left-1'}`} />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-white/40 uppercase">기본 배송비 (원)</label>
              <input
                type="number"
                min={0}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50"
                value={settings.shipping_base_fee ?? 3000}
                onChange={(e) => setSettings({...settings, shipping_base_fee: Math.max(0, parseInt(e.target.value || '0', 10) || 0)})}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-white/40 uppercase">무료배송 기준 금액 (원)</label>
              <input
                type="number"
                min={0}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50"
                value={settings.free_shipping_threshold ?? 50000}
                onChange={(e) => setSettings({...settings, free_shipping_threshold: Math.max(0, parseInt(e.target.value || '0', 10) || 0)})}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/5 border border-white/10 px-4 py-3">
              <div>
                <span className="text-sm text-white/90 font-medium block">무료배송 정책</span>
                <span className="text-[11px] text-white/40">실물 소계 기준 적용</span>
              </div>
              <button
                type="button"
                onClick={() => setSettings({...settings, free_shipping_enabled: !settings.free_shipping_enabled})}
                className={`w-14 h-7 rounded-full transition-all relative shrink-0 ${settings.free_shipping_enabled ? 'bg-accent-gold' : 'bg-white/10'}`}
              >
                <div className={`absolute top-1 w-5 h-5 rounded-full bg-white transition-all ${settings.free_shipping_enabled ? 'left-8' : 'left-1'}`} />
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-white/40 uppercase">배송 안내 문구 (결제 화면 노출)</label>
            <textarea
              rows={2}
              placeholder="예: 영업일 기준 1~2일 이내 순차 출고됩니다. (전자책·리포트는 결제 즉시/검수 후 별도 제공)"
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50 resize-none"
              value={settings.shipping_notice || ''}
              onChange={(e) => setSettings({...settings, shipping_notice: e.target.value})}
            />
          </div>
          <p className="text-xs text-white/40">
            ※ 전자책·리포트 등 디지털 상품만 주문 시 배송비는 0원이며, 실물 상품이 포함된 주문은 실물·디지털 전체 상품 합계가 무료배송 기준 이상이면 무료배송이 적용됩니다. 설정 변경은 신규 주문부터 반영됩니다.
          </p>
        </section>

        {/* 6. 관리자 이메일 알림 설정 */}
        <section className="rounded-3xl border border-accent-gold/10 bg-white/5 backdrop-blur-xl p-8 space-y-6 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold flex items-center gap-2 text-accent-gold-light">
              <Bell className="w-5 h-5 text-accent-gold" /> 관리자 이메일 알림 설정
            </h2>
            {!hasEmailNotifCols && (
              <span className="text-xs px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-200">
                DB 마이그레이션(014) 적용 후 저장 가능
              </span>
            )}
          </div>

          <div className="space-y-1">
            <label className="text-xs text-white/40 uppercase flex items-center gap-1">
              <Mail className="w-3 h-3" /> 관리자 알림 수신 이메일
            </label>
            <input
              type="email"
              placeholder="buzasun@naver.com"
              className="w-full max-w-md bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50"
              value={settings.admin_notification_email || ''}
              onChange={(e) => setSettings({ ...settings, admin_notification_email: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/5 border border-white/10 px-4 py-3">
              <div>
                <span className="text-sm text-white/90 font-medium block">신규 회원가입 알림</span>
                <span className="text-[11px] text-white/40">이메일·소셜 최초 가입 시 1회</span>
              </div>
              <button
                type="button"
                onClick={() => setSettings({ ...settings, notify_new_member: !settings.notify_new_member })}
                className={`w-14 h-7 rounded-full transition-all relative shrink-0 ${settings.notify_new_member ? 'bg-emerald-500' : 'bg-white/10'}`}
              >
                <div className={`absolute top-1 w-5 h-5 rounded-full bg-white transition-all ${settings.notify_new_member ? 'left-8' : 'left-1'}`} />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/5 border border-white/10 px-4 py-3">
              <div>
                <span className="text-sm text-white/90 font-medium block">신규 주문 접수 알림</span>
                <span className="text-[11px] text-white/40">결제완료·무통장 접수 시</span>
              </div>
              <button
                type="button"
                onClick={() => setSettings({ ...settings, notify_new_order: !settings.notify_new_order })}
                className={`w-14 h-7 rounded-full transition-all relative shrink-0 ${settings.notify_new_order ? 'bg-emerald-500' : 'bg-white/10'}`}
              >
                <div className={`absolute top-1 w-5 h-5 rounded-full bg-white transition-all ${settings.notify_new_order ? 'left-8' : 'left-1'}`} />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/5 border border-white/10 px-4 py-3">
              <div>
                <span className="text-sm text-white/90 font-medium block">고객 취소·환불 신청 알림</span>
                <span className="text-[11px] text-white/40">추후 고객 신청 기능 연동 예정 (완료 시 발송 중단됨)</span>
              </div>
              <button
                type="button"
                onClick={() => setSettings({ ...settings, notify_order_cancel_refund: !settings.notify_order_cancel_refund })}
                className={`w-14 h-7 rounded-full transition-all relative shrink-0 ${settings.notify_order_cancel_refund ? 'bg-emerald-500' : 'bg-white/10'}`}
              >
                <div className={`absolute top-1 w-5 h-5 rounded-full bg-white transition-all ${settings.notify_order_cancel_refund ? 'left-8' : 'left-1'}`} />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/5 border border-white/10 px-4 py-3">
              <div>
                <span className="text-sm text-white/90 font-medium block">신규 1:1 문의 접수 알림</span>
                <span className="text-[11px] text-white/40">고객센터 비공개 1:1 문의가 새로 접수될 때 알림 발송</span>
              </div>
              <button
                type="button"
                onClick={() => setSettings({ ...settings, notify_new_inquiry: !settings.notify_new_inquiry })}
                className={`w-14 h-7 rounded-full transition-all relative shrink-0 ${settings.notify_new_inquiry ? 'bg-emerald-500' : 'bg-white/10'}`}
              >
                <div className={`absolute top-1 w-5 h-5 rounded-full bg-white transition-all ${settings.notify_new_inquiry ? 'left-8' : 'left-1'}`} />
              </button>
            </div>
          </div>
          <p className="text-xs text-white/40">
            ※ 입금확인 완료, 리포트 제작·검수, 배송 상태 변경, 재로그인 등 일상 운영 작업에는 관리자 알림을 중복 발송하지 않습니다.
          </p>
        </section>

      </div>
    </main>
  );
}
