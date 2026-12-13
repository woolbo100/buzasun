'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';

import SocialAuthButtons from '@/components/auth/SocialAuthButtons';
import Navigation from '@/components/Navigation';
import { translateAuthErrorToKorean } from '@/lib/auth-error-ko';
import { CRM_MARKETING_CONSENT_NOTICE, CRM_MARKETING_CONSENT_VERSION } from '@/lib/crm';

export default function SignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [marketingEmailAgreed, setMarketingEmailAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [instantCompletedCoupons, setInstantCompletedCoupons] = useState<
    Array<{ name: string; benefitLabel: string; expiresLabel: string }>
  >([]);

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    if (password !== confirmPassword) {
      setError('비밀번호가 일치하지 않습니다.');
      setLoading(false);
      return;
    }

    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=/mypage`,
        },
      });

      if (error) throw error;

      // 이메일 인증이 비활성화된 경우 즉시 세션이 발급되므로 환영 메일·쿠폰 및 선택 마케팅 동의·UTM 기록
      if (data.session) {
        const sp = new URLSearchParams(window.location.search);
        let savedAttr: Record<string, string | null> = {};
        try {
          const rawSaved = window.sessionStorage.getItem('bdh_utm_attribution');
          if (rawSaved) savedAttr = JSON.parse(rawSaved) as Record<string, string | null>;
        } catch {
          savedAttr = {};
        }
        const attribution = {
          utmSource: sp.get('utm_source') || savedAttr.utmSource || null,
          utmMedium: sp.get('utm_medium') || savedAttr.utmMedium || null,
          utmCampaign: sp.get('utm_campaign') || savedAttr.utmCampaign || null,
          utmContent: sp.get('utm_content') || savedAttr.utmContent || null,
          utmTerm: sp.get('utm_term') || savedAttr.utmTerm || null,
          referralCode: sp.get('ref') || sp.get('referral') || savedAttr.referralCode || null,
          referrerHost: savedAttr.referrerHost || null,
        };
        const welcomeRes = await fetch('/api/auth/welcome', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${data.session.access_token}`,
          },
          body: JSON.stringify({
            marketingEmailAgreed,
            attribution,
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);

        const issuedList = Array.isArray(welcomeRes?.issuedCoupons) ? welcomeRes.issuedCoupons : [];
        if (issuedList.length > 0) {
          setInstantCompletedCoupons(issuedList);
          setSuccess(true);
          return;
        }

        router.push('/mypage');
        router.refresh();
        return;
      }

      setSuccess(true);
    } catch (err: any) {
      setError(translateAuthErrorToKorean(err?.message));
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <main className="min-h-screen bg-[radial-gradient(circle_at_top,_#2A103D,_#160B24,_#0B0612)] flex items-center justify-center p-4 pt-24">
        <Navigation />
        <div className="w-full max-w-md text-center">
          <div className="bg-white/5 backdrop-blur-xl border border-accent-gold/20 rounded-3xl p-8 md:p-10 shadow-2xl">
            <div className="w-20 h-20 bg-accent-gold/20 rounded-full flex items-center justify-center mx-auto mb-6">
              <svg className="w-10 h-10 text-accent-gold" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h2 className="text-2xl font-elegant font-bold text-white mb-4">
              {instantCompletedCoupons.length > 0 ? '회원가입이 완료되었습니다' : '회원가입 신청 완료'}
            </h2>
            {instantCompletedCoupons.length > 0 ? (
              <>
                <p className="text-bd-gray mb-5 text-sm leading-relaxed">
                  백도화의 회원이 되신 것을 환영합니다.<br />
                  신규 회원가입 축하 쿠폰이 발급되었습니다.
                </p>
                <div className="mb-6 rounded-2xl bg-accent-gold/10 border border-accent-gold/30 p-4 text-left space-y-2">
                  {instantCompletedCoupons.map((c, idx) => (
                    <div key={idx} className="text-xs text-[#F5E6C8]">
                      <p className="font-bold text-accent-gold">{c.name}</p>
                      <p className="text-white/80 mt-0.5">{c.benefitLabel} · {c.expiresLabel}</p>
                    </div>
                  ))}
                  <p className="text-[11px] text-white/60 pt-1 border-t border-white/10">
                    결제 페이지의 &lsquo;보유 쿠폰 선택&rsquo;에서 별도 코드 입력 없이 바로 사용하실 수 있습니다.
                  </p>
                </div>
                <Link
                  href="/mypage?tab=coupons"
                  className="inline-block bg-[#2A163A] text-[#F5E6C8] border border-[rgba(212,175,55,0.4)] font-bold py-3 px-8 rounded-xl transition-all hover:border-[rgba(212,175,55,0.7)] shadow-lg hover:shadow-[0_0_20px_rgba(212,175,55,0.15)]"
                >
                  마이페이지 나의 쿠폰 바로가기
                </Link>
              </>
            ) : (
              <>
                <p className="text-bd-gray mb-8">
                  이메일로 전송된 인증 링크를 클릭하여<br />
                  회원가입을 완료해 주세요.
                </p>
                <Link href="/login" className="inline-block bg-[#2A163A] text-[#F5E6C8] border border-[rgba(212,175,55,0.4)] font-bold py-3 px-8 rounded-xl transition-all hover:border-[rgba(212,175,55,0.7)] shadow-lg hover:shadow-[0_0_20px_rgba(212,175,55,0.15)]">
                  로그인 화면으로 이동
                </Link>
              </>
            )}
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_#2A103D,_#160B24,_#0B0612)] flex items-center justify-center p-4 pt-24">
      <Navigation />
      <div className="w-full max-w-md">
        <div className="bg-white/5 backdrop-blur-xl border border-accent-gold/20 rounded-3xl p-8 md:p-10 shadow-2xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-accent-gold/5 rounded-full -mr-16 -mt-16 blur-3xl group-hover:bg-accent-gold/10 transition-colors duration-700" />
          <div className="absolute bottom-0 left-0 w-32 h-32 bg-accent-pink/5 rounded-full -ml-16 -mb-16 blur-3xl group-hover:bg-accent-pink/10 transition-colors duration-700" />

          <div className="relative z-10">
            <div className="text-center mb-8">
              <h1 className="text-3xl font-elegant font-bold text-white mb-2 tracking-tight">백도화 회원가입</h1>
              <p className="text-bd-gray text-sm">백도화의 특별한 혜택을 만나보세요</p>
            </div>

            {error && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-200 text-sm py-3 px-4 rounded-xl mb-6">
                {error}
              </div>
            )}

            <div className="mb-8">
              <SocialAuthButtons mode="signup" onError={setError} />
            </div>

            <div className="relative mb-8">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-white/10"></div>
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-[#160B24] px-2 text-white/40">또는 이메일로 시작하기</span>
              </div>
            </div>

            <form onSubmit={handleSignup} className="customer-rose-inputs space-y-5">
              <div>
                <label className="block text-xs font-medium text-accent-gold/70 mb-1.5 ml-1 uppercase tracking-wider">이메일 주소</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder="example@email.com"
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-5 py-3.5 text-white placeholder:text-white/20 focus:outline-none focus:border-accent-gold/50 focus:ring-1 focus:ring-accent-gold/50 transition-all duration-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-accent-gold/70 mb-1.5 ml-1 uppercase tracking-wider">비밀번호</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="8자 이상의 비밀번호"
                  minLength={8}
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-5 py-3.5 text-white placeholder:text-white/20 focus:outline-none focus:border-accent-gold/50 focus:ring-1 focus:ring-accent-gold/50 transition-all duration-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-accent-gold/70 mb-1.5 ml-1 uppercase tracking-wider">비밀번호 확인</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  placeholder="비밀번호를 다시 입력하세요"
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-5 py-3.5 text-white placeholder:text-white/20 focus:outline-none focus:border-accent-gold/50 focus:ring-1 focus:ring-accent-gold/50 transition-all duration-300"
                />
              </div>

              {/* 선택 마케팅 수신 동의 (기본값 미선택 · 필수 서비스 이용과 분리) */}
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer text-xs text-white/85">
                  <input
                    type="checkbox"
                    checked={marketingEmailAgreed}
                    onChange={(e) => setMarketingEmailAgreed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-[#E5C4BB] shrink-0"
                  />
                  <span className="leading-relaxed">
                    <strong className="text-[#E5C4BB]">{CRM_MARKETING_CONSENT_NOTICE.title}</strong>
                    <span className="block text-[11px] text-white/60 mt-1 space-y-0.5">
                      <span className="block">• 목적: {CRM_MARKETING_CONSENT_NOTICE.purpose}</span>
                      <span className="block">• 항목: {CRM_MARKETING_CONSENT_NOTICE.items}</span>
                      <span className="block">• 보유: {CRM_MARKETING_CONSENT_NOTICE.retention}</span>
                      <span className="block">• 철회: {CRM_MARKETING_CONSENT_NOTICE.withdrawal}</span>
                      <span className="block text-white/75">{CRM_MARKETING_CONSENT_NOTICE.refusal}</span>
                      <span className="block text-[10px] text-white/40 pt-0.5">동의 기준 버전: {CRM_MARKETING_CONSENT_VERSION}</span>
                    </span>
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-[56px] bg-[#2A163A] text-[#F5E6C8] border border-[rgba(212,175,55,0.4)] font-bold rounded-2xl transition-all duration-300 shadow-[0_4px_20px_rgba(0,0,0,0.3)] hover:shadow-[0_0_25px_rgba(212,175,55,0.15)] hover:border-[rgba(212,175,55,0.7)] disabled:opacity-50 transform hover:-translate-y-0.5 mt-4"
              >
                {loading ? '가입 중...' : '회원가입'}
              </button>
            </form>

            <div className="mt-8 text-center space-y-3">
              <p className="text-bd-gray text-sm">
                이미 계정이 있으신가요?{' '}
                <Link href="/login" className="text-accent-gold hover:text-white transition-colors font-medium underline underline-offset-4">
                  로그인하기
                </Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
