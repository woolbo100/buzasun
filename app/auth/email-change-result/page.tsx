'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import { authFetch } from '@/lib/auth-fetch'
import { supabase } from '@/lib/supabase'
import { CheckCircle2, Clock, AlertTriangle, Loader2, LogIn, ArrowRight } from 'lucide-react'

type VerifyState =
  | { kind: 'loading' }
  | { kind: 'pending_second_confirmation'; currentEmail: string; pendingNewEmail: string }
  | { kind: 'completed'; currentEmail: string }
  | { kind: 'expired_or_invalid'; message: string }
  | { kind: 'unauthenticated' }

function EmailChangeResultContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const errorHint = searchParams.get('error')
  const [state, setState] = useState<VerifyState>({ kind: 'loading' })
  const [signingOut, setSigningOut] = useState(false)

  useEffect(() => {
    let active = true

    async function checkServerStatus() {
      // 콜백에서 명시적으로 인증 링크 만료·오류가 전달된 경우 실패 화면 표시 (URL만으로 성공 판정 금지)
      if (errorHint) {
        if (!active) return
        setState({
          kind: 'expired_or_invalid',
          message:
            '인증 링크가 만료되었거나 이미 사용되었습니다. 마이페이지에서 이메일 변경을 다시 요청해 주세요.',
        })
        return
      }

      try {
        const res = await authFetch('/api/auth/email-change-status', { cache: 'no-store' })
        const json = await res.json().catch(() => null)
        if (!active) return

        if (!res.ok || !json?.ok) {
          setState({
            kind: 'expired_or_invalid',
            message: '인증 상태를 확인할 수 없습니다. 로그인 후 마이페이지에서 현재 이메일을 확인해 주세요.',
          })
          return
        }

        if (json.status === 'pending_second_confirmation') {
          setState({
            kind: 'pending_second_confirmation',
            currentEmail: json.currentEmail || '',
            pendingNewEmail: json.pendingNewEmail || '',
          })
          return
        }

        if (json.status === 'completed' && json.currentEmail) {
          setState({
            kind: 'completed',
            currentEmail: json.currentEmail,
          })
          return
        }

        setState({ kind: 'unauthenticated' })
      } catch {
        if (!active) return
        setState({
          kind: 'expired_or_invalid',
          message: '네트워크 오류로 인증 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.',
        })
      }
    }

    checkServerStatus()
    return () => {
      active = false
    }
  }, [errorHint])

  const handleGoLogin = async () => {
    setSigningOut(true)
    try {
      await supabase.auth.signOut().catch(() => null)
      router.push('/login')
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F1E5] text-[#2B1D1A] flex flex-col">
      <Navigation />
      <div className="h-[68px] md:h-[72px] w-full bg-[#24131E] border-b border-[#C7A97A]/35" />

      <main className="flex-1 w-full max-w-xl mx-auto px-4 sm:px-6 py-12 md:py-16 flex items-center justify-center">
        <section className="w-full rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-7 sm:p-10 shadow-sm space-y-6">
          {state.kind === 'loading' && (
            <div className="py-10 text-center space-y-3">
              <Loader2 className="w-8 h-8 text-[#6B1D2F] animate-spin mx-auto" />
              <p className="text-sm font-medium text-[#5B453C]">
                서버에서 이메일 인증 상태를 확인하고 있습니다...
              </p>
            </div>
          )}

          {state.kind === 'pending_second_confirmation' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#F7EEDB] border border-[#D8B982] text-[#8A5A12] flex items-center justify-center shrink-0">
                  <Clock className="w-6 h-6" />
                </div>
                <div>
                  <span className="inline-block text-[11px] font-bold tracking-wider uppercase text-[#8A5A12]">
                    1차 인증 완료 · 추가 확인 필요
                  </span>
                  <h1 className="text-xl font-bold text-[#3B151E]">
                    나머지 이메일 인증을 완료해 주세요
                  </h1>
                </div>
              </div>

              <p className="text-sm text-[#4A2E23] leading-relaxed break-keep">
                첫 번째 이메일 인증이 정상적으로 확인되었습니다. 안전한 계정 보호를 위해{' '}
                <strong className="text-[#6B1D2F]">기존 이메일과 새 이메일 양쪽 모두</strong>의 인증 링크를
                클릭해야 변경이 최종 완료됩니다.
              </p>

              <div className="rounded-2xl bg-[#F7F1E5] border border-[#D8C7AE] p-4 space-y-2 text-xs sm:text-sm">
                <div className="flex justify-between gap-3 flex-wrap">
                  <span className="text-[#6B584E]">현재 로그인 이메일</span>
                  <strong className="text-[#2B1D1A] break-all">{state.currentEmail}</strong>
                </div>
                <div className="flex justify-between gap-3 flex-wrap">
                  <span className="text-[#6B584E]">변경 대기 중인 새 이메일</span>
                  <strong className="text-[#6B1D2F] break-all">{state.pendingNewEmail}</strong>
                </div>
              </div>

              <p className="text-xs text-[#6B584E] leading-relaxed">
                ※ 아직 확인하지 않은 메일함(스팸함 포함)에서 백도화 인증 메일을 열어 링크를 클릭해 주세요.
                양쪽 인증이 끝나기 전까지는 기존 이메일로 로그인할 수 있습니다.
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <Link
                  href="/mypage?tab=profile"
                  className="flex-1 py-3 px-4 rounded-xl bg-[#6B1D2F] hover:bg-[#531523] text-[#FAF5EC] text-sm font-bold text-center transition-colors"
                >
                  마이페이지로 돌아가기
                </Link>
                <Link
                  href="/"
                  className="py-3 px-4 rounded-xl border border-[#D8C7AE] text-[#3B151E] hover:bg-[#F7F1E5] text-sm font-semibold text-center transition-colors"
                >
                  홈으로 이동
                </Link>
              </div>
            </div>
          )}

          {state.kind === 'completed' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#EBF5EE] border border-[#B7DEC4] text-[#22663D] flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <span className="inline-block text-[11px] font-bold tracking-wider uppercase text-[#22663D]">
                    인증 완료
                  </span>
                  <h1 className="text-xl font-bold text-[#3B151E]">
                    이메일 주소 변경이 완료되었습니다
                  </h1>
                </div>
              </div>

              <div className="rounded-2xl bg-[#F7F1E5] border border-[#D8C7AE] p-4 space-y-1.5 text-sm">
                <p className="text-xs text-[#6B584E]">변경된 로그인 이메일</p>
                <p className="text-base font-bold text-[#6B1D2F] break-all">{state.currentEmail}</p>
              </div>

              <div className="rounded-2xl bg-[#FFF3F4] border border-[#E6C9CF] p-4 text-xs sm:text-sm text-[#4A2E23] leading-relaxed space-y-1.5 break-keep">
                <p className="font-bold text-[#6B1D2F]">
                  다음 로그인부터는 변경된 새 이메일 주소로 로그인해 주세요.
                </p>
                <p>
                  기존 주문 내역, 보유 중인 전자책 열람 및 맞춤형 리포트 다운로드 권한은 그대로 안전하게
                  유지됩니다.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleGoLogin}
                  disabled={signingOut}
                  className="flex-1 py-3 px-4 rounded-xl bg-[#6B1D2F] hover:bg-[#531523] text-[#FAF5EC] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                >
                  <LogIn className="w-4 h-4" />
                  {signingOut ? '이동 중...' : '새 이메일로 로그인하기'}
                </button>
                <Link
                  href="/mypage?tab=profile"
                  className="py-3 px-4 rounded-xl border border-[#D8C7AE] text-[#3B151E] hover:bg-[#F7F1E5] text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  마이페이지 확인
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          )}

          {state.kind === 'unauthenticated' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#F7EEDB] border border-[#D8B982] text-[#8A5A12] flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <span className="inline-block text-[11px] font-bold tracking-wider uppercase text-[#8A5A12]">
                    로그인 확인 필요
                  </span>
                  <h1 className="text-xl font-bold text-[#3B151E]">
                    이메일 인증 처리 후 로그인해 주세요
                  </h1>
                </div>
              </div>

              <p className="text-sm text-[#4A2E23] leading-relaxed break-keep">
                다른 브라우저나 기기에서 인증 링크를 여셨거나 로그인 세션이 종료되었습니다.
                <br />
                양쪽 이메일 인증을 모두 마치셨다면 <strong>새 이메일 주소</strong>로, 아직 한쪽만 인증하셨다면{' '}
                <strong>나머지 메일함의 인증 링크</strong>를 먼저 완료한 뒤 로그인해 주세요.
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <Link
                  href="/login"
                  className="flex-1 py-3 px-4 rounded-xl bg-[#6B1D2F] hover:bg-[#531523] text-[#FAF5EC] text-sm font-bold text-center transition-colors"
                >
                  로그인하기
                </Link>
                <Link
                  href="/"
                  className="py-3 px-4 rounded-xl border border-[#D8C7AE] text-[#3B151E] hover:bg-[#F7F1E5] text-sm font-semibold text-center transition-colors"
                >
                  홈으로 이동
                </Link>
              </div>
            </div>
          )}

          {state.kind === 'expired_or_invalid' && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#FDEFEF] border border-[#E5B8BE] text-[#8F2438] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div>
                  <span className="inline-block text-[11px] font-bold tracking-wider uppercase text-[#8F2438]">
                    인증 실패 또는 만료
                  </span>
                  <h1 className="text-xl font-bold text-[#3B151E]">
                    이메일 인증을 완료할 수 없습니다
                  </h1>
                </div>
              </div>

              <p className="text-sm text-[#4A2E23] leading-relaxed break-keep">{state.message}</p>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <Link
                  href="/login"
                  className="flex-1 py-3 px-4 rounded-xl bg-[#6B1D2F] hover:bg-[#531523] text-[#FAF5EC] text-sm font-bold text-center transition-colors"
                >
                  로그인하기
                </Link>
                <Link
                  href="/mypage?tab=profile"
                  className="py-3 px-4 rounded-xl border border-[#D8C7AE] text-[#3B151E] hover:bg-[#F7F1E5] text-sm font-semibold text-center transition-colors"
                >
                  마이페이지로 이동
                </Link>
              </div>
            </div>
          )}
        </section>
      </main>

      <Footer />
    </div>
  )
}

export default function EmailChangeResultPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F7F1E5] flex items-center justify-center">
          <Loader2 className="w-8 h-8 text-[#6B1D2F] animate-spin" />
        </div>
      }
    >
      <EmailChangeResultContent />
    </Suspense>
  )
}
