'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import Navigation from '@/components/Navigation'
import { supabase } from '@/lib/supabase'
import { authFetch } from '@/lib/auth-fetch'

export default function ResetPasswordPage() {
  const router = useRouter()
  const [checking, setChecking] = useState(true)
  const [hasValidRecovery, setHasValidRecovery] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  useEffect(() => {
    let active = true
    async function verifyRecoveryStatus() {
      try {
        // 일반 로그인 세션만으로는 우회 불가: 서버에서 HttpOnly 복구 쿠키를 직접 검증
        const res = await authFetch('/api/mypage/change-password', { cache: 'no-store' })
        const json = await res.json().catch(() => null)
        if (!active) return
        setHasValidRecovery(Boolean(res.ok && json?.ok && json?.recoveryValid))
      } catch {
        if (!active) return
        setHasValidRecovery(false)
      } finally {
        if (active) setChecking(false)
      }
    }
    verifyRecoveryStatus()
    return () => {
      active = false
    }
  }, [])

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (password.length < 8) {
      setError('새 비밀번호는 8자 이상으로 입력해 주세요.')
      return
    }
    if (password !== confirmPassword) {
      setError('비밀번호 확인이 일치하지 않습니다.')
      return
    }

    setLoading(true)
    try {
      const res = await authFetch('/api/mypage/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'recovery',
          newPassword: password,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '비밀번호 재설정에 실패했습니다.')
      }

      // 보안상 복구 세션을 즉시 종료하고 새 비밀번호로 다시 로그인하도록 안내
      await supabase.auth.signOut().catch(() => null)
      setDone(true)
    } catch (err: any) {
      setError(err?.message || '비밀번호 재설정 중 오류가 발생했습니다.')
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
            <h1 className="text-2xl md:text-3xl font-elegant font-bold text-white mb-2">새 비밀번호 설정</h1>
            <p className="text-bd-gray text-sm">안전한 새 비밀번호를 입력해 주세요.</p>
          </div>

          {checking ? (
            <p className="text-center text-sm text-accent-gold animate-pulse py-6">복구 인증 상태를 확인하고 있습니다...</p>
          ) : done ? (
            <div className="space-y-5 text-center">
              <div className="bg-emerald-500/10 border border-emerald-400/30 text-emerald-100 text-sm p-4 rounded-2xl leading-relaxed break-keep">
                <p className="font-bold text-base mb-1.5">비밀번호 변경이 완료되었습니다</p>
                <p>
                  안전한 계정 보호를 위해 기존 로그인 세션이 종료되었습니다.
                  <br />
                  아래 버튼을 눌러 <strong>새로운 비밀번호로 로그인</strong>해 주세요.
                </p>
              </div>
              <button
                type="button"
                onClick={() => router.push('/login')}
                className="w-full py-3.5 rounded-2xl bg-[#2A163A] text-[#F5E6C8] border border-[rgba(212,175,55,0.4)] font-bold text-sm hover:border-[rgba(212,175,55,0.7)] transition-all"
              >
                새 비밀번호로 로그인하기
              </button>
            </div>
          ) : !hasValidRecovery ? (
            <div className="space-y-5 text-center">
              <div className="bg-red-500/10 border border-red-500/30 text-red-200 text-sm p-4 rounded-2xl leading-relaxed">
                유효한 비밀번호 재설정 링크가 아니거나 인증 시간이 만료되었습니다.
                <br />
                로그인 상태에서 비밀번호를 변경하시려면 마이페이지에서 현재 비밀번호 확인 후 변경해 주세요.
              </div>
              <Link
                href="/forgot-password"
                className="inline-block w-full py-3.5 rounded-2xl bg-[#2A163A] text-[#F5E6C8] border border-[rgba(212,175,55,0.4)] font-bold text-sm"
              >
                비밀번호 찾기 다시 요청하기
              </Link>
            </div>
          ) : (
            <form onSubmit={handleReset} className="customer-rose-inputs space-y-4">
              {error && (
                <div className="bg-red-500/10 border border-red-500/30 text-red-200 text-sm py-3 px-4 rounded-xl">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-accent-gold/70 mb-1.5 ml-1">새 비밀번호 (8자 이상)</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="8자 이상의 새 비밀번호"
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-5 py-3.5 text-white placeholder:text-white/20 focus:outline-none focus:border-accent-gold/50"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-accent-gold/70 mb-1.5 ml-1">새 비밀번호 확인</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="새 비밀번호를 다시 입력하세요"
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-5 py-3.5 text-white placeholder:text-white/20 focus:outline-none focus:border-accent-gold/50"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-[54px] bg-[#2A163A] text-[#F5E6C8] border border-[rgba(212,175,55,0.4)] font-bold rounded-2xl transition-all hover:border-[rgba(212,175,55,0.7)] disabled:opacity-50 mt-2"
              >
                {loading ? '변경 중...' : '새 비밀번호 저장'}
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  )
}
