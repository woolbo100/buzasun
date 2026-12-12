'use client'

import { useState } from 'react'
import Link from 'next/link'
import Navigation from '@/components/Navigation'
import { supabase } from '@/lib/supabase'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const trimmed = email.trim().toLowerCase()
    if (!trimmed || !trimmed.includes('@')) {
      setError('올바른 이메일 주소를 입력해 주세요.')
      return
    }

    setLoading(true)
    try {
      await supabase.auth.resetPasswordForEmail(trimmed, {
        redirectTo: `${window.location.origin}/auth/callback?type=recovery&next=/reset-password`,
      })
      // 가입 여부를 외부에 노출하지 않도록 항상 동일한 완료 안내를 표시한다.
      setSubmitted(true)
    } catch {
      setSubmitted(true)
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top,_#2A103D,_#160B24,_#0B0612)] flex items-center justify-center p-4 pt-24">
      <Navigation />
      <div className="w-full max-w-md">
        <div className="bg-white/5 backdrop-blur-xl border border-accent-gold/20 rounded-3xl p-8 md:p-10 shadow-2xl">
          <div className="text-center mb-7">
            <h1 className="text-2xl md:text-3xl font-elegant font-bold text-white mb-2">비밀번호 찾기</h1>
            <p className="text-bd-gray text-sm">
              가입하신 이메일 주소를 입력하시면 재설정 링크를 보내드립니다.
            </p>
          </div>

          {submitted ? (
            <div className="space-y-6 text-center">
              <div className="bg-emerald-500/10 border border-emerald-400/30 text-emerald-100 text-sm p-4 rounded-2xl leading-relaxed break-keep">
                입력하신 이메일이 등록되어 있다면 비밀번호 재설정 안내 메일이 발송되었습니다.
                메일함(스팸함 포함)을 확인해 주세요.
                <br />
                <span className="text-xs text-white/60 block mt-2">
                  ※ 카카오·구글 소셜 로그인으로 가입하신 경우 해당 소셜 계정으로 바로 로그인해 주세요.
                </span>
              </div>
              <Link
                href="/login"
                className="inline-block w-full py-3.5 rounded-2xl bg-[#2A163A] text-[#F5E6C8] border border-[rgba(212,175,55,0.4)] font-bold text-sm hover:border-[rgba(212,175,55,0.7)] transition-all"
              >
                로그인 화면으로 돌아가기
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="customer-rose-inputs space-y-5">
              {error && (
                <div className="bg-red-500/10 border border-red-500/30 text-red-200 text-sm py-3 px-4 rounded-xl">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-accent-gold/70 mb-1.5 ml-1 uppercase tracking-wider">
                  이메일 주소
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder="example@email.com"
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-5 py-3.5 text-white placeholder:text-white/20 focus:outline-none focus:border-accent-gold/50"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-[54px] bg-[#2A163A] text-[#F5E6C8] border border-[rgba(212,175,55,0.4)] font-bold rounded-2xl transition-all hover:border-[rgba(212,175,55,0.7)] disabled:opacity-50"
              >
                {loading ? '발송 중...' : '재설정 메일 보내기'}
              </button>

              <div className="text-center pt-2">
                <Link href="/login" className="text-xs text-white/60 hover:text-accent-gold underline underline-offset-4">
                  로그인 화면으로 돌아가기
                </Link>
              </div>
            </form>
          )}
        </div>
      </div>
    </main>
  )
}
