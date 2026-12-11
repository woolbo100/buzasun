'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import Link from 'next/link'
import Script from 'next/script'
import { supabase } from '@/lib/supabase'
import { authFetch } from '@/lib/auth-fetch'
import { translateAuthErrorToKorean } from '@/lib/auth-error-ko'
import {
  User,
  MapPin,
  Mail,
  Lock,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Search,
  Trash2,
  ShieldCheck,
} from 'lucide-react'

declare global {
  interface Window {
    daum?: {
      Postcode: new (options: {
        oncomplete: (data: {
          zonecode: string
          roadAddress?: string
          jibunAddress?: string
          userSelectedType?: string
        }) => void
      }) => { open: () => void }
    }
  }
}

interface ProfileData {
  id: string
  email: string
  name: string
  phone: string
  role: string
  accountStatus: 'active' | 'withdrawn'
  createdAt: string | null
  providers: string[]
  isEmailPasswordUser: boolean
  isSocialOnlyUser: boolean
  hasShippingAddress: boolean
  shippingAddress: {
    receiverName: string
    receiverPhone: string
    zipcode: string
    address: string
    detailAddress: string
    deliveryNote: string
    updatedAt: string | null
  }
  withdrawalEnabled: boolean
}

interface WithdrawalEligibility {
  canWithdraw: boolean
  withdrawalEnabled: boolean
  blockers: Array<{ code: string; label: string; count: number }>
  hasDigitalPurchases: boolean
}

export default function MemberProfileSection({ onEmailSynced }: { onEmailSynced?: (email: string) => void }) {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [profile, setProfile] = useState<ProfileData | null>(null)
  const [eligibility, setEligibility] = useState<WithdrawalEligibility | null>(null)

  // 기본 정보 폼
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // 기본 배송지 폼
  const [receiverName, setReceiverName] = useState('')
  const [receiverPhone, setReceiverPhone] = useState('')
  const [zipcode, setZipcode] = useState('')
  const [address, setAddress] = useState('')
  const [detailAddress, setDetailAddress] = useState('')
  const [deliveryNote, setDeliveryNote] = useState('')
  const [savingShipping, setSavingShipping] = useState(false)
  const [deletingShipping, setDeletingShipping] = useState(false)
  const [shippingMsg, setShippingMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // 이메일 변경 폼
  const [emailCurrentPassword, setEmailCurrentPassword] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [changingEmail, setChangingEmail] = useState(false)
  const [emailMsg, setEmailMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // 비밀번호 변경 폼
  const [pwCurrentPassword, setPwCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [changingPw, setChangingPw] = useState(false)
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const onEmailSyncedRef = useRef(onEmailSynced)
  useEffect(() => {
    onEmailSyncedRef.current = onEmailSynced
  }, [onEmailSynced])

  const applyProfile = useCallback((p: ProfileData) => {
    setProfile(p)
    setName(p.name || '')
    setPhone(p.phone || '')
    setReceiverName(p.shippingAddress.receiverName || '')
    setReceiverPhone(p.shippingAddress.receiverPhone || '')
    setZipcode(p.shippingAddress.zipcode || '')
    setAddress(p.shippingAddress.address || '')
    setDetailAddress(p.shippingAddress.detailAddress || '')
    setDeliveryNote(p.shippingAddress.deliveryNote || '')
    if (onEmailSyncedRef.current && p.email) {
      onEmailSyncedRef.current(p.email)
    }
  }, [])

  const loadProfileAndEligibility = useCallback(async () => {
    try {
      setLoading(true)
      setLoadError(null)
      const [profRes, wdRes] = await Promise.all([
        authFetch('/api/mypage/profile', { cache: 'no-store' }),
        authFetch('/api/mypage/withdraw', { cache: 'no-store' }),
      ])
      const profJson = await profRes.json().catch(() => null)
      if (!profRes.ok || !profJson?.ok || !profJson.profile) {
        throw new Error(profJson?.message || '회원 정보를 불러오지 못했습니다.')
      }
      applyProfile(profJson.profile)

      const wdJson = await wdRes.json().catch(() => null)
      if (wdRes.ok && wdJson?.ok && wdJson.eligibility) {
        setEligibility(wdJson.eligibility)
      }
    } catch (err: any) {
      setLoadError(err?.message || '회원 정보를 불러오는 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [applyProfile])

  useEffect(() => {
    loadProfileAndEligibility()
  }, [loadProfileAndEligibility])

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setProfileMsg(null)
    setSavingProfile(true)
    try {
      const res = await authFetch('/api/mypage/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section: 'profile', name: name.trim(), phone: phone.trim() }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '회원 정보를 저장하지 못했습니다.')
      }
      applyProfile(json.profile)
      setProfileMsg({ type: 'ok', text: '회원 정보가 저장되었습니다.' })
    } catch (err: any) {
      setProfileMsg({ type: 'err', text: err?.message || '저장 중 오류가 발생했습니다.' })
    } finally {
      setSavingProfile(false)
    }
  }

  const handleOpenPostcode = () => {
    if (typeof window !== 'undefined' && window.daum?.Postcode) {
      new window.daum.Postcode({
        oncomplete: (data) => {
          const selectedAddr =
            data.userSelectedType === 'R'
              ? data.roadAddress || data.jibunAddress || ''
              : data.jibunAddress || data.roadAddress || ''
          setZipcode(data.zonecode || '')
          setAddress(selectedAddr)
        },
      }).open()
    } else {
      setShippingMsg({
        type: 'err',
        text: '주소 검색 모듈을 불러오는 중입니다. 잠시 후 다시 클릭해 주세요.',
      })
    }
  }

  const handleSaveShipping = async (e: React.FormEvent) => {
    e.preventDefault()
    setShippingMsg(null)
    setSavingShipping(true)
    try {
      const res = await authFetch('/api/mypage/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          section: 'shipping',
          shippingAddress: {
            receiverName: receiverName.trim(),
            receiverPhone: receiverPhone.trim(),
            zipcode: zipcode.trim(),
            address: address.trim(),
            detailAddress: detailAddress.trim(),
            deliveryNote: deliveryNote.trim(),
          },
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '기본 배송지를 저장하지 못했습니다.')
      }
      applyProfile(json.profile)
      setShippingMsg({ type: 'ok', text: '기본 배송지가 저장되었습니다. 다음 실물 상품 주문 시 자동 입력됩니다.' })
    } catch (err: any) {
      setShippingMsg({ type: 'err', text: err?.message || '기본 배송지 저장 중 오류가 발생했습니다.' })
    } finally {
      setSavingShipping(false)
    }
  }

  const handleDeleteShipping = async () => {
    if (!confirm('저장된 기본 배송지를 삭제하시겠습니까? (회원 이름과 일반 연락처는 유지됩니다.)')) {
      return
    }
    setShippingMsg(null)
    setDeletingShipping(true)
    try {
      const res = await authFetch('/api/mypage/profile?section=shipping', {
        method: 'DELETE',
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '기본 배송지를 삭제하지 못했습니다.')
      }
      applyProfile(json.profile)
      setShippingMsg({ type: 'ok', text: '기본 배송지가 삭제되었습니다.' })
    } catch (err: any) {
      setShippingMsg({ type: 'err', text: err?.message || '삭제 중 오류가 발생했습니다.' })
    } finally {
      setDeletingShipping(false)
    }
  }

  const handleRequestEmailChange = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile) return
    setEmailMsg(null)

    const targetEmail = newEmail.trim().toLowerCase()
    if (!targetEmail || !targetEmail.includes('@')) {
      setEmailMsg({ type: 'err', text: '올바른 새 이메일 주소를 입력해 주세요.' })
      return
    }
    if (targetEmail === profile.email.trim().toLowerCase()) {
      setEmailMsg({ type: 'err', text: '현재 사용 중인 이메일과 동일한 주소입니다.' })
      return
    }
    if (!emailCurrentPassword) {
      setEmailMsg({ type: 'err', text: '본인 확인을 위해 현재 비밀번호를 입력해 주세요.' })
      return
    }

    setChangingEmail(true)
    try {
      // 1) 현재 비밀번호 본인 재인증
      const { error: reauthErr } = await supabase.auth.signInWithPassword({
        email: profile.email,
        password: emailCurrentPassword,
      })
      if (reauthErr) {
        throw new Error('현재 비밀번호가 일치하지 않습니다.')
      }

      // 2) Supabase Auth 이메일 변경 인증 요청 (인증 완료 전까지 기존 이메일 및 프로필 유지)
      const { error: updateErr } = await supabase.auth.updateUser(
        { email: targetEmail },
        { emailRedirectTo: `${window.location.origin}/auth/callback?type=email_change&next=/mypage?tab=profile` }
      )
      if (updateErr) {
        throw new Error(translateAuthErrorToKorean(updateErr.message))
      }

      setEmailCurrentPassword('')
      setNewEmail('')
      setEmailMsg({
        type: 'ok',
        text: '이메일 변경 인증 메일을 발송했습니다. 기존 이메일과 새 이메일의 확인 링크를 모두 완료해야 변경이 확정되며, 완료 전까지는 기존 이메일로 로그인할 수 있습니다.',
      })
    } catch (err: any) {
      setEmailMsg({ type: 'err', text: err?.message || '이메일 변경 요청 중 오류가 발생했습니다.' })
    } finally {
      setChangingEmail(false)
    }
  }

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile) return
    setPwMsg(null)

    if (!pwCurrentPassword) {
      setPwMsg({ type: 'err', text: '현재 비밀번호를 입력해 주세요.' })
      return
    }
    if (newPassword.length < 8) {
      setPwMsg({ type: 'err', text: '새 비밀번호는 8자 이상으로 입력해 주세요.' })
      return
    }
    if (newPassword !== confirmNewPassword) {
      setPwMsg({ type: 'err', text: '새 비밀번호 확인이 일치하지 않습니다.' })
      return
    }
    if (newPassword === pwCurrentPassword) {
      setPwMsg({ type: 'err', text: '기존 비밀번호와 다른 새 비밀번호를 입력해 주세요.' })
      return
    }

    setChangingPw(true)
    try {
      const res = await authFetch('/api/mypage/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'change',
          currentPassword: pwCurrentPassword,
          newPassword,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '비밀번호 변경에 실패했습니다.')
      }

      setPwCurrentPassword('')
      setNewPassword('')
      setConfirmNewPassword('')
      setPwMsg({ type: 'ok', text: '비밀번호가 안전하게 변경되었습니다. 보안 안내 메일을 확인해 주세요.' })
    } catch (err: any) {
      setPwMsg({ type: 'err', text: err?.message || '비밀번호 변경 중 오류가 발생했습니다.' })
    } finally {
      setChangingPw(false)
    }
  }

  if (loading) {
    return (
      <section className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-10 text-center">
        <Loader2 className="w-6 h-6 text-[#6B1D2F] animate-spin mx-auto" />
        <p className="text-xs text-[#6B584E] mt-2">회원 정보를 불러오는 중입니다...</p>
      </section>
    )
  }

  if (loadError || !profile) {
    return (
      <section className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-6 sm:p-8 space-y-4">
        <p className="text-sm text-[#8F2438] font-medium">{loadError || '회원 정보를 찾을 수 없습니다.'}</p>
        <button
          type="button"
          onClick={loadProfileAndEligibility}
          className="px-4 py-2 rounded-xl bg-[#6B1D2F] text-[#FAF5EC] text-xs font-bold"
        >
          다시 불러오기
        </button>
      </section>
    )
  }

  const providerBadges = profile.providers.map((p) =>
    p === 'kakao' ? '카카오 로그인' : p === 'google' ? '구글 로그인' : '이메일 계정'
  )

  return (
    <div className="space-y-6">
      <Script src="https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js" strategy="lazyOnload" />

      {/* 1. 기본 회원 정보 */}
      <section className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <User className="w-5 h-5 text-[#6B1D2F]" />
            <h2 className="text-lg font-bold text-[#3B151E]">기본 회원 정보</h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {providerBadges.map((label) => (
              <span
                key={label}
                className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F7F1E5] border border-[#D8C7AE] text-[#5B453C]"
              >
                {label}
              </span>
            ))}
          </div>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div className="p-4 rounded-2xl bg-[#F7F1E5] border border-[#D8C7AE]">
              <p className="text-xs text-[#6B584E]">현재 로그인 이메일</p>
              <p className="font-bold text-[#2B1D1A] mt-1 break-all">{profile.email || '-'}</p>
            </div>
            <div className="p-4 rounded-2xl bg-[#F7F1E5] border border-[#D8C7AE]">
              <p className="text-xs text-[#6B584E]">비회원 주문 연결</p>
              <p className="text-xs text-[#4A2E23] mt-1">
                비회원으로 결제한 주문은{' '}
                <Link href="/orders/guest" className="text-[#6B1D2F] font-bold underline">
                  비회원 주문 조회
                </Link>
                에서 이메일 인증 후 현재 회원 계정으로 연결할 수 있습니다.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5B453C] mb-1.5">이름</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={50}
                placeholder="홍길동"
                className="w-full rounded-xl bg-white border border-[#D8C7AE] px-4 py-2.5 text-sm text-[#2B1D1A] focus:outline-none focus:border-[#6B1D2F]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B453C] mb-1.5">휴대전화 번호</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                maxLength={20}
                placeholder="010-0000-0000"
                className="w-full rounded-xl bg-white border border-[#D8C7AE] px-4 py-2.5 text-sm text-[#2B1D1A] focus:outline-none focus:border-[#6B1D2F]"
              />
            </div>
          </div>

          {profileMsg && (
            <div
              className={`rounded-xl px-4 py-2.5 text-xs font-medium flex items-center gap-2 ${
                profileMsg.type === 'ok'
                  ? 'bg-[#EEF6F0] border border-[#BBD9C2] text-[#235732]'
                  : 'bg-[#FDEFEF] border border-[#E5B8BE] text-[#8F2438]'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{profileMsg.text}</span>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="px-5 py-2.5 rounded-xl bg-[#6B1D2F] hover:bg-[#531523] text-[#FAF5EC] text-sm font-bold transition-colors disabled:opacity-50"
            >
              {savingProfile ? '저장 중...' : '회원 정보 저장'}
            </button>
          </div>
        </form>
      </section>

      {/* 2. 기본 배송지 관리 */}
      <section className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <MapPin className="w-5 h-5 text-[#6B1D2F]" />
              <h2 className="text-lg font-bold text-[#3B151E]">기본 배송지 관리</h2>
            </div>
            <p className="text-xs text-[#6B584E] mt-1">
              실물 상품 구매 시 결제창에 자동으로 입력됩니다. (디지털 상품만 구매 시 입력하지 않습니다.)
            </p>
          </div>
          {profile.hasShippingAddress && (
            <button
              type="button"
              onClick={handleDeleteShipping}
              disabled={deletingShipping}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#D8C7AE] text-xs font-semibold text-[#8F2438] hover:bg-[#FDEFEF] transition-colors disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {deletingShipping ? '삭제 중...' : '기본 배송지 삭제'}
            </button>
          )}
        </div>

        <form onSubmit={handleSaveShipping} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5B453C] mb-1.5">수령인 이름</label>
              <input
                type="text"
                value={receiverName}
                onChange={(e) => setReceiverName(e.target.value)}
                required
                maxLength={50}
                placeholder="수령인 이름"
                className="w-full rounded-xl bg-white border border-[#D8C7AE] px-4 py-2.5 text-sm text-[#2B1D1A] focus:outline-none focus:border-[#6B1D2F]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5B453C] mb-1.5">수령인 연락처</label>
              <input
                type="tel"
                value={receiverPhone}
                onChange={(e) => setReceiverPhone(e.target.value)}
                required
                maxLength={20}
                placeholder="010-0000-0000"
                className="w-full rounded-xl bg-white border border-[#D8C7AE] px-4 py-2.5 text-sm text-[#2B1D1A] focus:outline-none focus:border-[#6B1D2F]"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={zipcode}
                readOnly
                placeholder="우편번호"
                className="w-36 rounded-xl bg-[#F7F1E5] border border-[#D8C7AE] px-4 py-2.5 text-sm text-[#2B1D1A]"
              />
              <button
                type="button"
                onClick={handleOpenPostcode}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#3B151E] hover:bg-[#531523] text-[#FAF5EC] text-xs font-bold transition-colors"
              >
                <Search className="w-3.5 h-3.5" />
                우편번호 검색
              </button>
            </div>
            <input
              type="text"
              value={address}
              readOnly
              placeholder="기본 주소 (우편번호 검색으로 입력)"
              className="w-full rounded-xl bg-[#F7F1E5] border border-[#D8C7AE] px-4 py-2.5 text-sm text-[#2B1D1A]"
            />
            <input
              type="text"
              value={detailAddress}
              onChange={(e) => setDetailAddress(e.target.value)}
              maxLength={200}
              placeholder="상세 주소 (동·호수 등)"
              className="w-full rounded-xl bg-white border border-[#D8C7AE] px-4 py-2.5 text-sm text-[#2B1D1A] focus:outline-none focus:border-[#6B1D2F]"
            />
            <input
              type="text"
              value={deliveryNote}
              onChange={(e) => setDeliveryNote(e.target.value)}
              maxLength={200}
              placeholder="배송 요청사항 (선택, 예: 문 앞에 놓아주세요)"
              className="w-full rounded-xl bg-white border border-[#D8C7AE] px-4 py-2.5 text-sm text-[#2B1D1A] focus:outline-none focus:border-[#6B1D2F]"
            />
          </div>

          {shippingMsg && (
            <div
              className={`rounded-xl px-4 py-2.5 text-xs font-medium ${
                shippingMsg.type === 'ok'
                  ? 'bg-[#EEF6F0] border border-[#BBD9C2] text-[#235732]'
                  : 'bg-[#FDEFEF] border border-[#E5B8BE] text-[#8F2438]'
              }`}
            >
              {shippingMsg.text}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingShipping}
              className="px-5 py-2.5 rounded-xl bg-[#6B1D2F] hover:bg-[#531523] text-[#FAF5EC] text-sm font-bold transition-colors disabled:opacity-50"
            >
              {savingShipping ? '저장 중...' : profile.hasShippingAddress ? '기본 배송지 수정' : '기본 배송지 등록'}
            </button>
          </div>
        </form>
      </section>

      {/* 3. 이메일 주소 변경 & 4. 비밀번호 변경 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-6 sm:p-7 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <Mail className="w-5 h-5 text-[#6B1D2F]" />
            <h2 className="text-base font-bold text-[#3B151E]">이메일 주소 변경</h2>
          </div>

          {profile.isSocialOnlyUser ? (
            <div className="p-4 rounded-2xl bg-[#F7F1E5] border border-[#D8C7AE] text-xs text-[#5B453C] leading-relaxed">
              카카오 또는 구글 소셜 로그인 전용 계정입니다. 로그인 이메일은 연동된 소셜 계정에서 관리되며,
              이메일을 변경해도 기존 주문 내역 및 전자책·리포트 열람 권한은 안전하게 유지됩니다.
            </div>
          ) : (
            <form onSubmit={handleRequestEmailChange} className="space-y-3.5">
              <p className="text-xs text-[#6B584E] leading-relaxed">
                보안을 위해 현재 비밀번호 확인 후 기존 이메일과 새 이메일 양쪽의 인증을 거쳐 변경됩니다.
                인증이 완료되기 전까지는 기존 이메일로 로그인할 수 있으며, 기존 이메일에 접근할 수 없는
                경우 백도화 고객센터로 문의해 주세요.
              </p>
              <div>
                <label className="block text-xs font-semibold text-[#5B453C] mb-1">현재 비밀번호</label>
                <input
                  type="password"
                  value={emailCurrentPassword}
                  onChange={(e) => setEmailCurrentPassword(e.target.value)}
                  required
                  placeholder="현재 비밀번호 입력"
                  className="w-full rounded-xl bg-white border border-[#D8C7AE] px-3.5 py-2.5 text-sm text-[#2B1D1A] focus:outline-none focus:border-[#6B1D2F]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B453C] mb-1">새 이메일 주소</label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  required
                  placeholder="new-email@example.com"
                  className="w-full rounded-xl bg-white border border-[#D8C7AE] px-3.5 py-2.5 text-sm text-[#2B1D1A] focus:outline-none focus:border-[#6B1D2F]"
                />
              </div>
              {emailMsg && (
                <div
                  className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    emailMsg.type === 'ok'
                      ? 'bg-[#EEF6F0] border border-[#BBD9C2] text-[#235732]'
                      : 'bg-[#FDEFEF] border border-[#E5B8BE] text-[#8F2438]'
                  }`}
                >
                  {emailMsg.text}
                </div>
              )}
              <button
                type="submit"
                disabled={changingEmail}
                className="w-full py-2.5 rounded-xl bg-[#3B151E] hover:bg-[#531523] text-[#FAF5EC] text-xs font-bold transition-colors disabled:opacity-50"
              >
                {changingEmail ? '인증 메일 발송 중...' : '이메일 변경 인증 메일 발송'}
              </button>
            </form>
          )}
        </section>

        <section className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-6 sm:p-7 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <Lock className="w-5 h-5 text-[#6B1D2F]" />
            <h2 className="text-base font-bold text-[#3B151E]">비밀번호 변경</h2>
          </div>

          {profile.isSocialOnlyUser ? (
            <div className="p-4 rounded-2xl bg-[#F7F1E5] border border-[#D8C7AE] text-xs text-[#5B453C] leading-relaxed">
              카카오 또는 구글 소셜 로그인 전용 계정은 별도의 백도화 비밀번호를 사용하지 않습니다. 비밀번호
              관리는 연동된 소셜 계정 설정에서 진행해 주세요.
            </div>
          ) : (
            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#5B453C] mb-1">현재 비밀번호</label>
                <input
                  type="password"
                  value={pwCurrentPassword}
                  onChange={(e) => setPwCurrentPassword(e.target.value)}
                  required
                  placeholder="현재 비밀번호"
                  className="w-full rounded-xl bg-white border border-[#D8C7AE] px-3.5 py-2.5 text-sm text-[#2B1D1A] focus:outline-none focus:border-[#6B1D2F]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B453C] mb-1">새 비밀번호 (8자 이상)</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="8자 이상 입력"
                  className="w-full rounded-xl bg-white border border-[#D8C7AE] px-3.5 py-2.5 text-sm text-[#2B1D1A] focus:outline-none focus:border-[#6B1D2F]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5B453C] mb-1">새 비밀번호 확인</label>
                <input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  required
                  minLength={8}
                  placeholder="새 비밀번호 다시 입력"
                  className="w-full rounded-xl bg-white border border-[#D8C7AE] px-3.5 py-2.5 text-sm text-[#2B1D1A] focus:outline-none focus:border-[#6B1D2F]"
                />
              </div>
              {pwMsg && (
                <div
                  className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    pwMsg.type === 'ok'
                      ? 'bg-[#EEF6F0] border border-[#BBD9C2] text-[#235732]'
                      : 'bg-[#FDEFEF] border border-[#E5B8BE] text-[#8F2438]'
                  }`}
                >
                  {pwMsg.text}
                </div>
              )}
              <button
                type="submit"
                disabled={changingPw}
                className="w-full py-2.5 rounded-xl bg-[#6B1D2F] hover:bg-[#531523] text-[#FAF5EC] text-xs font-bold transition-colors disabled:opacity-50"
              >
                {changingPw ? '변경 중...' : '비밀번호 변경하기'}
              </button>
            </form>
          )}
        </section>
      </div>

      {/* 5. 회원 탈퇴 안내 (안전 정책 확정 전까지 자가 탈퇴 실행 비활성화 유지) */}
      <section className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-6 sm:p-8 shadow-sm space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#6B1D2F]" />
          <h2 className="text-base font-bold text-[#3B151E]">회원 탈퇴 안내</h2>
        </div>

        <ul className="text-xs text-[#5B453C] space-y-1.5 list-disc pl-5 leading-relaxed">
          <li>진행 중인 입금 대기·배송·리포트 제작·취소/반품/환불 건이 모두 완료된 후 탈퇴하실 수 있습니다.</li>
          <li>
            이미 구매하신 전자책 및 맞춤형 리포트는 탈퇴 전에 미리 다운로드하여 보관해 주세요. 탈퇴 후에는
            마이페이지 로그인 및 이용이 제한됩니다.
          </li>
          <li>
            전자상거래법 등 관계 법령에 따라 보존이 필요한 주문·결제·환불 기록은 법정 기간 동안 안전하게 분리
            보관됩니다.
          </li>
        </ul>

        {eligibility && eligibility.blockers.length > 0 && (
          <div className="p-4 rounded-2xl bg-[#FDEFEF] border border-[#E5B8BE] space-y-1.5">
            <p className="text-xs font-bold text-[#8F2438] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              현재 진행 중인 거래가 있어 탈퇴할 수 없습니다.
            </p>
            <ul className="text-xs text-[#6B1D2F] list-disc pl-5 space-y-0.5">
              {eligibility.blockers.map((b) => (
                <li key={b.code}>
                  {b.label} ({b.count}건)
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="p-4 rounded-2xl bg-[#F7F1E5] border border-[#D8C7AE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-[#4A2E23] leading-relaxed">
            {profile.withdrawalEnabled
              ? '모든 진행 중 거래가 완료된 경우 고객센터 또는 본인 확인을 통해 안전하게 탈퇴를 진행할 수 있습니다.'
              : '고객님의 구매 상품 및 법정 거래 기록을 안전하게 보호하기 위해, 현재 회원 탈퇴는 백도화 고객센터를 통해 본인 확인 후 처리해 드리고 있습니다.'}
          </p>
          <a
            href="https://pf.kakao.com/_CxdfxgG"
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 inline-flex items-center justify-center px-4 py-2 rounded-xl border border-[#B8925A] text-xs font-bold text-[#3B151E] hover:bg-[#EFE6D7] transition-colors"
          >
            고객센터 탈퇴 문의
          </a>
        </div>
      </section>
    </div>
  )
}
