'use client';

import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase";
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
  Bell
} from "lucide-react";

export default function AdminSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<any>(null);
  const [hasShippingCols, setHasShippingCols] = useState(false);
  const [hasEmailNotifCols, setHasEmailNotifCols] = useState(false);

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
  }, []);

  // 저장하기
  const handleSave = async () => {
    if (!settings) return;
    
    try {
      setSaving(true);
      const payload: Record<string, any> = {
        ...settings,
        updated_at: new Date().toISOString(),
      };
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
      }

      const { error } = await supabase
        .from('settings')
        .update(payload)
        .eq('id', settings.id);

      if (error) throw error;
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

        {/* 2. 결제/입금 정보 */}
        <section className="rounded-3xl border border-accent-gold/10 bg-white/5 backdrop-blur-xl p-8 space-y-6">
          <h2 className="text-xl font-semibold flex items-center gap-2 text-accent-gold-light">
            <CreditCard className="w-5 h-5 text-accent-gold" /> 결제/입금 정보
          </h2>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs text-white/40 uppercase flex items-center gap-1"><Building2 className="w-3 h-3" /> 은행명</label>
                <input 
                  type="text" 
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50" 
                  value={settings.bank_name}
                  onChange={(e) => setSettings({...settings, bank_name: e.target.value})}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-white/40 uppercase">예금주</label>
                <input 
                  type="text" 
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50" 
                  value={settings.account_holder}
                  onChange={(e) => setSettings({...settings, account_holder: e.target.value})}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-white/40 uppercase">계좌번호</label>
              <input 
                type="text" 
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50" 
                value={settings.bank_account}
                onChange={(e) => setSettings({...settings, bank_account: e.target.value})}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-white/40 uppercase">입금 안내 문구</label>
              <textarea 
                rows={3} 
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-accent-gold/50 resize-none" 
                value={settings.payment_notice}
                onChange={(e) => setSettings({...settings, payment_notice: e.target.value})}
              />
            </div>
          </div>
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
            ※ 전자책·리포트 등 디지털 상품은 항상 배송비 0원이 적용되며 무료배송 기준 합계에 포함되지 않습니다. 설정 변경은 신규 주문부터 반영됩니다.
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
          </div>
          <p className="text-xs text-white/40">
            ※ 입금확인 완료, 리포트 제작·검수, 배송 상태 변경, 재로그인 등 일상 운영 작업에는 관리자 알림을 중복 발송하지 않습니다.
          </p>
        </section>

      </div>
    </main>
  );
}
