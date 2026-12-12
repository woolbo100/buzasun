'use client'

import { Suspense, useState, useEffect, useCallback } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { authFetch } from '@/lib/auth-fetch'
import { downloadSignedPdf } from '@/lib/client/download-file'
import { copyTextToClipboard } from '@/lib/client/copy-text'
import ShippingTrackingBox from '@/components/shipping/ShippingTrackingBox'
import MemberProfileSection from '@/components/mypage/MemberProfileSection'
import MemberCouponsSection from '@/components/mypage/MemberCouponsSection'
import OrderClaimModal, {
  OrderClaimStatusCard,
  type ClientClaimEligibility,
  type ClientClaimSummary,
} from '@/components/orders/OrderClaimModal'
import type { ReportBirthSummary } from '@/lib/report-birth-info'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'
import {
  BookOpen,
  FileText,
  ShoppingBag,
  Ticket,
  User,
  Headphones,
  LogOut,
  Download,
  Loader2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Copy,
  Landmark,
  Smartphone,
  ExternalLink,
  Mail,
  MessageCircle,
  ChevronRight,
} from 'lucide-react'

type MyPageTab = 'ebooks' | 'reports' | 'orders' | 'coupons' | 'profile' | 'support'

interface LibraryAdditionalFile {
  id: string
  displayName: string
  fileExt: string
  fileSizeBytes: number | null
  versionNo: number
  sortOrder: number
}

interface LibraryEbook {
  entitlementId: string
  orderId: string
  merchantUid: string
  ebookId: string
  title: string
  version: string
  coverImage: string | null
  purchasedAt: string
  isFileReady: boolean
  sourceOrderItemName: string
  additionalFiles?: LibraryAdditionalFile[]
}

interface LibraryReport {
  entitlementId: string
  fulfillmentId?: string | null
  orderId: string
  merchantUid: string
  title: string
  purchasedAt: string
  stage: 'received' | 'writing' | 'reviewing' | 'completed'
  stageLabel: string
  version: string | null
  deliveredAt: string | null
  canDownload: boolean
  additionalFiles?: LibraryAdditionalFile[]
}

interface LibraryOrder {
  id: string
  merchantUid: string
  createdAt: string
  productName: string
  paymentMethod: string | null
  paymentStatus: string
  orderStatus: string
  refundStatus: string
  refundAmount?: number
  shippingFee?: number
  totalAmount: number
  activeClaim?: ClientClaimSummary | null
  latestClaim?: ClientClaimSummary | null
  claims?: ClientClaimSummary[]
  claimEligibility?: ClientClaimEligibility
  returnRoundTripShippingFee?: number
  reportStatus: string | null
  reportReviewStatus: string | null
  reportInput?: ReportBirthSummary | null
  hasPhysical?: boolean
  shipping?: {
    status: string
    courier: string | null
    trackingNumber: string | null
    shippedAt: string | null
    deliveredAt: string | null
    receiverName: string | null
    zipcode: string | null
    address: string | null
    detailAddress: string | null
  } | null
  bankSnapshot: {
    bankName: string | null
    bankAccount: string | null
    accountHolder: string | null
    depositorName: string | null
    notice: string | null
    confirmedAt: string | null
  } | null
  items: Array<{
    id: string
    productName: string
    productType: string
    quantity: number
    lineTotal: number
  }>
}

const REPORT_STEPS = [
  { key: 'received', label: '접수 완료' },
  { key: 'writing', label: '제작 중' },
  { key: 'reviewing', label: '검수 중' },
  { key: 'completed', label: '제작 완료' },
] as const

function MyPageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const initialTab = (searchParams.get('tab') as MyPageTab) || 'ebooks'

  const [user, setUser] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<MyPageTab>(
    ['ebooks', 'reports', 'orders', 'coupons', 'profile', 'support'].includes(initialTab) ? initialTab : 'ebooks'
  )

  const [ebooks, setEbooks] = useState<LibraryEbook[]>([])
  const [reports, setReports] = useState<LibraryReport[]>([])
  const [orders, setOrders] = useState<LibraryOrder[]>([])
  const [availableCouponCount, setAvailableCouponCount] = useState<number>(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null)
  const [claimModalOrder, setClaimModalOrder] = useState<LibraryOrder | null>(null)

  // 다운로드 상태 (중복 클릭 방지 & 항목별 오류/재시도)
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null)
  const [downloadErrors, setDownloadErrors] = useState<Record<string, string>>({})
  const [downloadSuccesses, setDownloadSuccesses] = useState<Record<string, string>>({})
  const [copiedOrderUid, setCopiedOrderUid] = useState<string | null>(null)

  const handleCopyOrderUid = async (merchantUid: string) => {
    const ok = await copyTextToClipboard(merchantUid)
    if (ok) {
      setCopiedOrderUid(merchantUid)
      window.setTimeout(() => {
        setCopiedOrderUid((prev) => (prev === merchantUid ? null : prev))
      }, 2000)
    }
  }

  const fetchLibrary = useCallback(async () => {
    try {
      setLoading(true)
      setLoadError(null)
      const res = await authFetch('/api/mypage/library', { cache: 'no-store' })
      if (res.status === 401) {
        router.push('/login?returnUrl=/mypage')
        return
      }
      const json = await res.json()
      if (!res.ok || !json.ok) {
        throw new Error(json?.message || '비밀서재 정보를 불러오지 못했습니다.')
      }
      setEbooks(json.ebooks || [])
      setReports(json.reports || [])
      setOrders(json.orders || [])

      // 사용 가능한 쿠폰 건수만 별도 집계 (사용 완료·만료·비활성·결제 대기 제외)
      authFetch('/api/mypage/coupons', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((cJson) => {
          if (cJson?.ok && Array.isArray(cJson.coupons)) {
            const usable = cJson.coupons.filter((c: { status?: string }) => c?.status === 'available').length
            setAvailableCouponCount(usable)
          }
        })
        .catch(() => null)
    } catch (err: any) {
      setLoadError(err?.message || '데이터를 불러오는 중 오류가 발생했습니다.')
    } finally {
      setLoading(false)
    }
  }, [router])

  useEffect(() => {
    let mounted = true
    supabase.auth.getUser().then(({ data: { user: currentUser } }) => {
      if (!mounted) return
      if (!currentUser) {
        router.push('/login?returnUrl=/mypage')
        return
      }
      setUser(currentUser)
      fetchLibrary()
    })
    return () => {
      mounted = false
    }
  }, [router, fetchLibrary])

  const handleLogout = async () => {
    await supabase.auth.signOut()
    router.push('/')
    router.refresh()
  }

  const triggerDownload = async (params: {
    key: string
    endpoint: '/api/downloads/ebook' | '/api/downloads/report'
    payload: Record<string, unknown>
  }) => {
    if (downloadingKey) return
    try {
      setDownloadingKey(params.key)
      setDownloadErrors((prev) => {
        const next = { ...prev }
        delete next[params.key]
        return next
      })
      setDownloadSuccesses((prev) => {
        const next = { ...prev }
        delete next[params.key]
        return next
      })

      const res = await authFetch(params.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params.payload),
      })
      const json = await res.json()
      if (res.status === 401) {
        throw new Error('로그인 세션이 만료되었습니다. 다시 로그인해 주세요.')
      }
      if (!res.ok || !json.ok || !json.signedUrl) {
        throw new Error(json?.message || '보안 다운로드 링크 발급에 실패했습니다.')
      }

      await downloadSignedPdf(json.signedUrl, json.fileName || 'baekdohwa-document.pdf')

      setDownloadSuccesses((prev) => ({
        ...prev,
        [params.key]: '다운로드가 시작되었습니다.',
      }))
    } catch (err: any) {
      setDownloadErrors((prev) => ({
        ...prev,
        [params.key]: err?.message || '다운로드 준비 중 오류가 발생했습니다. 다시 시도해 주세요.',
      }))
    } finally {
      setDownloadingKey(null)
    }
  }

  const menuItems: Array<{ id: MyPageTab; label: string; icon: any; count?: number }> = [
    { id: 'ebooks', label: '나의 전자책', icon: BookOpen, count: ebooks.length },
    { id: 'reports', label: '나의 선천코드 리포트', icon: FileText, count: reports.length },
    { id: 'orders', label: '주문 및 결제 내역', icon: ShoppingBag, count: orders.length },
    { id: 'coupons', label: '나의 쿠폰', icon: Ticket, count: availableCouponCount },
    { id: 'profile', label: '회원 정보', icon: User },
    { id: 'support', label: '고객지원', icon: Headphones },
  ]

  return (
    <div className="min-h-screen bg-[#F7F1E5] text-[#2B1D1A] flex flex-col">
      <Navigation />
      <div className="h-[68px] md:h-[72px] w-full bg-[#24131E] border-b border-[#C7A97A]/35" />

      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-20 space-y-8">
        {/* 상단: 나의 비밀서재 / 고객 정보 */}
        <section className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-6 sm:p-8 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold tracking-[0.2em] text-[#9B7847] uppercase">
              BAEKDOHWA PRIVATE LIBRARY
            </p>
            <h1 className="text-2xl sm:text-3xl font-serif font-bold text-[#3B151E]">
              나의 비밀서재
            </h1>
            <p className="text-sm text-[#6B584E]">
              {user?.email ? (
                <>
                  <strong className="text-[#2B1D1A]">{user.email}</strong> 님의 구매 상품과 리포트 진행 현황을 안전하게 확인하세요.
                </>
              ) : (
                '회원 정보를 확인하는 중입니다.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={fetchLibrary}
              disabled={loading}
              className="px-4 py-2.5 rounded-xl bg-[#F3EAD9] hover:bg-[#EADBC2] border border-[#D8C7AE] text-xs font-semibold text-[#4A2E23] flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              새로고침
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-4 py-2.5 rounded-xl border border-[#C9B396] hover:bg-[#F5ECE0] text-xs font-semibold text-[#5C3A31] flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              로그아웃
            </button>
          </div>
        </section>

        {/* 주요 메뉴 탭 */}
        <nav aria-label="마이페이지 메뉴" className="flex flex-wrap gap-2">
          {menuItems.map((tab) => {
            const Icon = tab.icon
            const isActive = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 sm:px-5 py-3 rounded-2xl text-xs sm:text-sm font-semibold border transition-all flex items-center gap-2 ${
                  isActive
                    ? 'bg-[#6B1D2F] text-[#FAF5EC] border-[#6B1D2F] shadow-sm'
                    : 'bg-[#FFFDF8] text-[#5C473D] border-[#D8C7AE] hover:border-[#B8925A] hover:text-[#3B151E]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                      isActive ? 'bg-[#FAF5EC]/20 text-[#FAF5EC]' : 'bg-[#F2E8D7] text-[#6B1D2F]'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        {loadError && (
          <div className="rounded-2xl bg-[#FFF5F5] border border-[#E5B4B4] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-sm text-[#8A2432]">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={fetchLibrary}
              className="px-4 py-2 rounded-xl bg-[#6B1D2F] text-[#FAF5EC] text-xs font-bold self-start sm:self-auto"
            >
              다시 불러오기
            </button>
          </div>
        )}

        {loading ? (
          <div className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] py-24 text-center space-y-3">
            <Loader2 className="w-8 h-8 text-[#6B1D2F] animate-spin mx-auto" />
            <p className="text-sm text-[#6B584E]">나의 비밀서재를 불러오는 중입니다...</p>
          </div>
        ) : (
          <>
            {/* 1. 나의 전자책 */}
            {activeTab === 'ebooks' && (
              <section className="space-y-5">
                <div className="rounded-2xl bg-[#F3EAD9] border border-[#D8C7AE] px-5 py-3.5 flex items-start gap-2.5 text-xs text-[#5C473D]">
                  <Smartphone className="w-4 h-4 text-[#6B1D2F] shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>모바일 PDF 안내:</strong> 다운로드 버튼을 누르면 60초간 유효한 보안 링크가 열립니다. 아이폰(Safari)은 하단 공유 버튼 → &lsquo;파일에 저장&rsquo;, 안드로이드는 상단 알림 또는 &lsquo;내 파일 → 다운로드&rsquo;에서 저장된 PDF를 확인하실 수 있습니다.
                  </p>
                </div>

                {ebooks.length === 0 ? (
                  <div className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] py-20 px-6 text-center space-y-4">
                    <BookOpen className="w-10 h-10 text-[#B8925A] mx-auto" />
                    <div className="space-y-1">
                      <h2 className="text-lg font-bold text-[#3B151E]">보유 중인 전자책이 없습니다</h2>
                      <p className="text-sm text-[#6B584E]">결제 검증이 완료된 전자책·번들 상품이 여기에 표시됩니다.</p>
                    </div>
                    <Link
                      href="/shop"
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#6B1D2F] hover:bg-[#551423] text-[#FAF5EC] text-sm font-bold transition-colors"
                    >
                      전자책 둘러보기 <ChevronRight className="w-4 h-4" />
                    </Link>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {ebooks.map((eb) => {
                      const dlKey = `ebook:${eb.orderId}:${eb.ebookId}`
                      const isDownloading = downloadingKey === dlKey
                      const errMsg = downloadErrors[dlKey]
                      const okMsg = downloadSuccesses[dlKey]

                      return (
                        <article
                          key={eb.entitlementId}
                          className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-6 shadow-sm flex flex-col justify-between gap-5"
                        >
                          <div className="flex gap-4">
                            <div className="w-20 h-28 rounded-xl bg-[#EFE5D3] border border-[#D8C7AE] overflow-hidden shrink-0 flex items-center justify-center">
                              {eb.coverImage ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={eb.coverImage} alt={eb.title} className="w-full h-full object-cover" />
                              ) : (
                                <BookOpen className="w-7 h-7 text-[#9B7847]" />
                              )}
                            </div>

                            <div className="space-y-1.5 min-w-0">
                              <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EBF5EE] text-[#22663D] border border-[#B7DEC4]">
                                이용 가능
                              </span>
                              <h3 className="text-base font-bold text-[#2B1D1A] leading-snug">{eb.title}</h3>
                              <p className="text-xs text-[#6B584E]">
                                구매일 {new Date(eb.purchasedAt).toLocaleDateString('ko-KR')}
                              </p>
                              <p className="text-[11px] font-mono text-[#8C7564] truncate">{eb.merchantUid}</p>
                            </div>
                          </div>

                          <div className="space-y-2.5">
                            <button
                              type="button"
                              disabled={!eb.isFileReady || Boolean(downloadingKey)}
                              onClick={() =>
                                triggerDownload({
                                  key: dlKey,
                                  endpoint: '/api/downloads/ebook',
                                  payload: { orderId: eb.orderId, ebookId: eb.ebookId },
                                })
                              }
                              className="w-full py-3 rounded-xl bg-[#6B1D2F] hover:bg-[#551423] text-[#FAF5EC] text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-40"
                            >
                              {isDownloading ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                  다운로드 준비 중...
                                </>
                              ) : (
                                <>
                                  <Download className="w-4 h-4" />
                                  {eb.isFileReady ? 'PDF 다운로드' : '파일 준비 중'}
                                </>
                              )}
                            </button>

                            {okMsg && (
                              <div className="text-xs text-[#22663D] bg-[#EBF5EE] border border-[#B7DEC4] rounded-xl p-3 space-y-1 leading-relaxed break-keep">
                                <p className="font-bold flex items-center gap-1.5">
                                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[#22663D]" />
                                  <span>다운로드가 시작되었습니다.</span>
                                </p>
                                <p className="font-normal text-[#2D6E47] pl-5.5">
                                  구매하신 콘텐츠는 나의 비밀서재에서 다시 다운로드하실 수 있습니다.
                                </p>
                              </div>
                            )}

                            {errMsg && (
                              <div className="text-xs text-[#8A2432] bg-[#FFF5F5] border border-[#E5B4B4] rounded-xl p-3 space-y-2">
                                <p>{errMsg}</p>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      triggerDownload({
                                        key: dlKey,
                                        endpoint: '/api/downloads/ebook',
                                        payload: { orderId: eb.orderId, ebookId: eb.ebookId },
                                      })
                                    }
                                    className="px-3 py-1.5 rounded-lg bg-[#6B1D2F] text-[#FAF5EC] font-bold"
                                  >
                                    다시 시도
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setActiveTab('support')}
                                    className="px-3 py-1.5 rounded-lg border border-[#D8C7AE] text-[#4A2E23] font-semibold"
                                  >
                                    고객지원 안내
                                  </button>
                                </div>
                              </div>
                            )}

                            {eb.additionalFiles && eb.additionalFiles.length > 0 && (
                              <div className="pt-2.5 border-t border-[#E6DAC6] space-y-2">
                                <p className="text-[11px] font-bold text-[#6B584E]">
                                  함께 제공되는 파일 ({eb.additionalFiles.length}개)
                                </p>
                                {eb.additionalFiles.map((file) => {
                                  const assetKey = `ebook:${eb.orderId}:${eb.ebookId}:asset:${file.id}`
                                  const isAssetDownloading = downloadingKey === assetKey
                                  const assetErr = downloadErrors[assetKey]
                                  const assetOk = downloadSuccesses[assetKey]
                                  const sizeLabel =
                                    file.fileSizeBytes && file.fileSizeBytes > 0
                                      ? file.fileSizeBytes >= 1024 * 1024
                                        ? `${(file.fileSizeBytes / (1024 * 1024)).toFixed(1)}MB`
                                        : `${Math.max(1, Math.round(file.fileSizeBytes / 1024))}KB`
                                      : ''
                                  return (
                                    <div key={file.id} className="space-y-1.5">
                                      <button
                                        type="button"
                                        disabled={Boolean(downloadingKey)}
                                        onClick={() =>
                                          triggerDownload({
                                            key: assetKey,
                                            endpoint: '/api/downloads/ebook',
                                            payload: {
                                              orderId: eb.orderId,
                                              ebookId: eb.ebookId,
                                              assetId: file.id,
                                            },
                                          })
                                        }
                                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#F7F1E5] hover:bg-[#EFE5D3] border border-[#D8C7AE] text-[#3B151E] text-xs font-bold flex items-center justify-between gap-2 transition-colors disabled:opacity-40"
                                      >
                                        <span className="truncate text-left flex items-center gap-1.5">
                                          <span className="px-1.5 py-0.5 rounded bg-[#6B1D2F]/10 text-[#6B1D2F] text-[10px] uppercase shrink-0">
                                            {file.fileExt}
                                          </span>
                                          <span className="truncate">{file.displayName}</span>
                                        </span>
                                        <span className="flex items-center gap-1.5 text-[#6B1D2F] shrink-0">
                                          {sizeLabel && <span className="text-[10px] font-normal text-[#7B685E]">{sizeLabel}</span>}
                                          {isAssetDownloading ? (
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                          ) : (
                                            <Download className="w-3.5 h-3.5" />
                                          )}
                                        </span>
                                      </button>
                                      {assetOk && (
                                        <p className="text-[11px] text-[#22663D] px-1">{assetOk}</p>
                                      )}
                                      {assetErr && (
                                        <p className="text-[11px] text-[#8A2432] px-1">{assetErr}</p>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                            )}
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>
            )}

            {/* 2. 나의 선천코드 리포트 */}
            {activeTab === 'reports' && (
              <section className="space-y-5">
                {reports.length === 0 ? (
                  <div className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] py-20 px-6 text-center space-y-4">
                    <FileText className="w-10 h-10 text-[#B8925A] mx-auto" />
                    <div className="space-y-1">
                      <h2 className="text-lg font-bold text-[#3B151E]">신청하신 맞춤형 리포트가 없습니다</h2>
                      <p className="text-sm text-[#6B584E]">결제가 완료된 개인 맞춤형 리포트의 제작·검수 현황을 이곳에서 확인하실 수 있습니다.</p>
                    </div>
                    <Link
                      href="/reports"
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#6B1D2F] hover:bg-[#551423] text-[#FAF5EC] text-sm font-bold transition-colors"
                    >
                      리포트 살펴보기 <ChevronRight className="w-4 h-4" />
                    </Link>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {reports.map((rep) => {
                      const dlKey = `report:${rep.orderId}`
                      const isDownloading = downloadingKey === dlKey
                      const errMsg = downloadErrors[dlKey]
                      const okMsg = downloadSuccesses[dlKey]
                      const currentStepIdx = REPORT_STEPS.findIndex((s) => s.key === rep.stage)

                      return (
                        <article
                          key={rep.entitlementId}
                          className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-6 sm:p-7 shadow-sm space-y-5"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-xs font-mono text-[#8C7564]">{rep.merchantUid}</p>
                              <h3 className="text-lg font-bold text-[#2B1D1A] mt-0.5">{rep.title}</h3>
                              <p className="text-xs text-[#6B584E] mt-1">
                                주문일 {new Date(rep.purchasedAt).toLocaleDateString('ko-KR')}
                              </p>
                            </div>
                            <span
                              className={`px-3 py-1 rounded-full text-xs font-bold border ${
                                rep.canDownload
                                  ? 'bg-[#EBF5EE] text-[#22663D] border-[#B7DEC4]'
                                  : 'bg-[#F3EAD9] text-[#6B1D2F] border-[#D8C7AE]'
                              }`}
                            >
                              {rep.stageLabel}
                            </span>
                          </div>

                          {/* 4단계 진행 표시 */}
                          <div className="grid grid-cols-4 gap-2">
                            {REPORT_STEPS.map((st, idx) => {
                              const doneOrCurrent = idx <= currentStepIdx
                              return (
                                <div key={st.key} className="space-y-1.5">
                                  <div
                                    className={`h-2 rounded-full ${
                                      doneOrCurrent ? 'bg-[#6B1D2F]' : 'bg-[#EADFD0]'
                                    }`}
                                  />
                                  <p
                                    className={`text-[11px] text-center font-semibold ${
                                      doneOrCurrent ? 'text-[#3B151E]' : 'text-[#A08E7E]'
                                    }`}
                                  >
                                    {st.label}
                                  </p>
                                </div>
                              )
                            })}
                          </div>

                          {rep.canDownload ? (
                            <div className="space-y-2.5">
                              <button
                                type="button"
                                disabled={Boolean(downloadingKey)}
                                onClick={() =>
                                  triggerDownload({
                                    key: dlKey,
                                    endpoint: '/api/downloads/report',
                                    payload: { orderId: rep.orderId, fulfillmentId: rep.fulfillmentId || undefined },
                                  })
                                }
                                className="w-full py-3 rounded-xl bg-[#6B1D2F] hover:bg-[#551423] text-[#FAF5EC] text-sm font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-40"
                              >
                                {isDownloading ? (
                                  <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    다운로드 준비 중...
                                  </>
                                ) : (
                                  <>
                                    <Download className="w-4 h-4" />
                                    완성된 리포트 PDF 다운로드
                                  </>
                                )}
                              </button>

                              {okMsg && (
                                <div className="text-xs text-[#22663D] bg-[#EBF5EE] border border-[#B7DEC4] rounded-xl p-3 space-y-1 leading-relaxed break-keep">
                                  <p className="font-bold flex items-center gap-1.5">
                                    <CheckCircle2 className="w-4 h-4 shrink-0 text-[#22663D]" />
                                    <span>다운로드가 시작되었습니다.</span>
                                  </p>
                                  <p className="font-normal text-[#2D6E47] pl-5.5">
                                    구매하신 콘텐츠는 나의 비밀서재에서 다시 다운로드하실 수 있습니다.
                                  </p>
                                </div>
                              )}

                              {errMsg && (
                                <div className="text-xs text-[#8A2432] bg-[#FFF5F5] border border-[#E5B4B4] rounded-xl p-3 space-y-2">
                                  <p>{errMsg}</p>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      triggerDownload({
                                        key: dlKey,
                                        endpoint: '/api/downloads/report',
                                        payload: { orderId: rep.orderId, fulfillmentId: rep.fulfillmentId || undefined },
                                      })
                                    }
                                    className="px-3 py-1.5 rounded-lg bg-[#6B1D2F] text-[#FAF5EC] font-bold"
                                  >
                                    다시 시도
                                  </button>
                                </div>
                              )}

                              {rep.additionalFiles && rep.additionalFiles.length > 0 && (
                                <div className="pt-2.5 border-t border-[#E6DAC6] space-y-2">
                                  <p className="text-[11px] font-bold text-[#6B584E]">
                                    함께 제공되는 파일 ({rep.additionalFiles.length}개)
                                  </p>
                                  {rep.additionalFiles.map((file) => {
                                    const assetKey = `report:${rep.orderId}:asset:${file.id}`
                                    const isAssetDownloading = downloadingKey === assetKey
                                    const assetErr = downloadErrors[assetKey]
                                    const assetOk = downloadSuccesses[assetKey]
                                    const sizeLabel =
                                      file.fileSizeBytes && file.fileSizeBytes > 0
                                        ? file.fileSizeBytes >= 1024 * 1024
                                          ? `${(file.fileSizeBytes / (1024 * 1024)).toFixed(1)}MB`
                                          : `${Math.max(1, Math.round(file.fileSizeBytes / 1024))}KB`
                                        : ''
                                    return (
                                      <div key={file.id} className="space-y-1.5">
                                        <button
                                          type="button"
                                          disabled={Boolean(downloadingKey)}
                                          onClick={() =>
                                            triggerDownload({
                                              key: assetKey,
                                              endpoint: '/api/downloads/report',
                                              payload: { orderId: rep.orderId, fulfillmentId: rep.fulfillmentId || undefined, assetId: file.id },
                                            })
                                          }
                                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#F7F1E5] hover:bg-[#EFE5D3] border border-[#D8C7AE] text-[#3B151E] text-xs font-bold flex items-center justify-between gap-2 transition-colors disabled:opacity-40"
                                        >
                                          <span className="truncate text-left flex items-center gap-1.5">
                                            <span className="px-1.5 py-0.5 rounded bg-[#6B1D2F]/10 text-[#6B1D2F] text-[10px] uppercase shrink-0">
                                              {file.fileExt}
                                            </span>
                                            <span className="truncate">{file.displayName}</span>
                                          </span>
                                          <span className="flex items-center gap-1.5 text-[#6B1D2F] shrink-0">
                                            {sizeLabel && <span className="text-[10px] font-normal text-[#7B685E]">{sizeLabel}</span>}
                                            {isAssetDownloading ? (
                                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            ) : (
                                              <Download className="w-3.5 h-3.5" />
                                            )}
                                          </span>
                                        </button>
                                        {assetOk && (
                                          <p className="text-[11px] text-[#22663D] px-1">{assetOk}</p>
                                        )}
                                        {assetErr && (
                                          <p className="text-[11px] text-[#8A2432] px-1">{assetErr}</p>
                                        )}
                                      </div>
                                    )
                                  })}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="rounded-xl bg-[#F7F1E5] border border-[#D8C7AE] p-3.5 text-xs text-[#5C473D]">
                              정성껏 제작 및 검수를 진행하고 있습니다. 관리자 최종 검수 승인 후 다운로드 버튼이 활성화됩니다.
                            </div>
                          )}
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>
            )}

            {/* 3. 주문 및 결제 내역 */}
            {activeTab === 'orders' && (
              <section className="space-y-4">
                {orders.length === 0 ? (
                  <div className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] py-20 px-6 text-center space-y-4">
                    <ShoppingBag className="w-10 h-10 text-[#B8925A] mx-auto" />
                    <div className="space-y-1">
                      <h2 className="text-lg font-bold text-[#3B151E]">주문 및 결제 내역이 없습니다</h2>
                      <p className="text-sm text-[#6B584E]">비회원으로 주문하신 내역이 있다면 비회원 주문 조회에서 회원 계정으로 연결하실 수 있습니다.</p>
                    </div>
                    <Link
                      href="/orders/guest"
                      className="inline-flex items-center gap-2 px-6 py-3 rounded-xl border border-[#6B1D2F] text-[#6B1D2F] hover:bg-[#6B1D2F] hover:text-[#FAF5EC] text-sm font-bold transition-colors"
                    >
                      비회원 주문 조회하기
                    </Link>
                  </div>
                ) : (
                  orders.map((o) => {
                    const isExpanded = expandedOrderId === o.id
                    return (
                      <article
                        key={o.id}
                        className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-6 shadow-sm space-y-4"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-mono text-[#8C7564]">{o.merchantUid}</span>
                              <button
                                type="button"
                                onClick={() => handleCopyOrderUid(o.merchantUid)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FAF5EC] border border-[#D8C7AE] text-[#6B1D2F] text-[11px] font-bold hover:bg-[#F3EAD9] transition-colors"
                              >
                                {copiedOrderUid === o.merchantUid ? (
                                  <CheckCircle2 className="w-3 h-3" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{copiedOrderUid === o.merchantUid ? '복사됨' : '주문번호 복사'}</span>
                              </button>
                              {copiedOrderUid === o.merchantUid && (
                                <span className="text-[11px] font-semibold text-[#6B1D2F]">
                                  주문번호가 복사되었습니다.
                                </span>
                              )}
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#F3EAD9] text-[#6B1D2F] border border-[#D8C7AE]">
                                {o.paymentStatus}
                              </span>
                              {o.refundStatus !== 'none' && (
                                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#FFF5F5] text-[#8A2432] border border-[#E5B4B4]">
                                  환불/제한 ({o.refundStatus})
                                </span>
                              )}
                            </div>
                            <h3 className="text-base font-bold text-[#2B1D1A]">{o.productName}</h3>
                            <p className="text-xs text-[#6B584E]">
                              {new Date(o.createdAt).toLocaleString('ko-KR')} ·{' '}
                              {o.paymentMethod === 'bank_transfer_manual'
                                ? '무통장 입금'
                                : o.paymentMethod === 'easy_pay'
                                ? '간편결제'
                                : '카드결제'}
                            </p>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-4">
                            <p className="text-lg font-bold text-[#3B151E]">
                              ₩{Number(o.totalAmount || 0).toLocaleString()}
                            </p>
                            <button
                              type="button"
                              onClick={() => setExpandedOrderId(isExpanded ? null : o.id)}
                              className="px-3.5 py-2 rounded-xl border border-[#D8C7AE] hover:border-[#B8925A] text-xs font-semibold text-[#4A2E23]"
                            >
                              {isExpanded ? '닫기' : '주문 상세보기'}
                            </button>
                          </div>
                        </div>

                        {/* 무통장 입금대기 계좌 스냅샷 */}
                        {o.paymentStatus === '결제대기' && o.bankSnapshot && (
                          <div className="rounded-2xl bg-[#F7F1E5] border border-[#D8C7AE] p-4 space-y-1.5 text-xs text-[#4A2E23]">
                            <p className="font-bold text-[#6B1D2F] flex items-center gap-1.5">
                              <Landmark className="w-4 h-4" />
                              무통장 입금 안내 (입금 확인 전까지 다운로드가 제한됩니다)
                            </p>
                            <p>
                              입금 계좌: <strong>{o.bankSnapshot.bankName} {o.bankSnapshot.bankAccount}</strong> (예금주: {o.bankSnapshot.accountHolder})
                            </p>
                            <p>
                              입금 예정 금액: <strong>₩{Number(o.totalAmount).toLocaleString()}</strong> · 입금자명: <strong>{o.bankSnapshot.depositorName}</strong>
                            </p>
                            {o.bankSnapshot.notice && <p className="text-[#6B584E]">{o.bankSnapshot.notice}</p>}
                          </div>
                        )}

                        {/* 취소·반품·환불 신청 현황 및 버튼 */}
                        {o.latestClaim && (
                          <OrderClaimStatusCard claim={o.latestClaim} orderRefundStatus={o.refundStatus} />
                        )}
                        {o.claimEligibility?.canApply && o.claimEligibility.buttonLabel && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => setClaimModalOrder(o)}
                              className="px-3.5 py-2 rounded-xl border border-[#6B1D2F]/40 bg-[#FAF5EC] hover:bg-[#6B1D2F] hover:text-white text-xs font-bold text-[#6B1D2F] transition-colors"
                            >
                              {o.claimEligibility.buttonLabel}
                            </button>
                          </div>
                        )}

                        {isExpanded && (
                          <div className="pt-4 border-t border-[#EADFD0] space-y-2 text-xs text-[#5C473D]">
                            <p className="font-bold text-[#3B151E]">주문 상품 구성</p>
                            {o.items.map((item) => (
                              <div key={item.id} className="flex items-center justify-between py-1">
                                <span>
                                  {item.productName} × {item.quantity}
                                </span>
                                <span className="font-semibold">₩{Number(item.lineTotal).toLocaleString()}</span>
                              </div>
                            ))}
                            {o.reportInput && (
                              <div className="mt-3 pt-3 border-t border-[#EADFD0]">
                                <div className="p-4 rounded-xl bg-[#F7F1E5] border border-[#D8C7AE] space-y-3 text-xs text-[#4A2E23]">
                                  <p className="font-bold text-[#6B1D2F]">제출한 리포트 출생 정보</p>
                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                    <div>
                                      <span className="text-[11px] text-[#6B584E] block">생년월일</span>
                                      <strong className="text-[#2B1D1A]">{o.reportInput.self.birthDate}</strong>
                                    </div>
                                    <div>
                                      <span className="text-[11px] text-[#6B584E] block">양력·음력 / 윤달</span>
                                      <strong className="text-[#2B1D1A]">{o.reportInput.self.calendarLabel}</strong>
                                    </div>
                                    <div>
                                      <span className="text-[11px] text-[#6B584E] block">출생 시간</span>
                                      <strong className="text-[#2B1D1A]">{o.reportInput.self.birthTimeLabel}</strong>
                                    </div>
                                    <div>
                                      <span className="text-[11px] text-[#6B584E] block">성별</span>
                                      <strong className="text-[#2B1D1A]">{o.reportInput.self.genderLabel}</strong>
                                    </div>
                                  </div>

                                  {o.reportInput.partner && (
                                    <div className="pt-2.5 border-t border-[#D8C7AE] space-y-2">
                                      <p className="font-bold text-[#6B1D2F]">상대방 출생 정보 (궁합 리포트)</p>
                                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                                        <div>
                                          <span className="text-[11px] text-[#6B584E] block">이름</span>
                                          <strong className="text-[#2B1D1A]">{o.reportInput.partner.name || '-'}</strong>
                                        </div>
                                        <div>
                                          <span className="text-[11px] text-[#6B584E] block">생년월일</span>
                                          <strong className="text-[#2B1D1A]">{o.reportInput.partner.birthDate}</strong>
                                        </div>
                                        <div>
                                          <span className="text-[11px] text-[#6B584E] block">양력·음력 / 윤달</span>
                                          <strong className="text-[#2B1D1A]">{o.reportInput.partner.calendarLabel}</strong>
                                        </div>
                                        <div>
                                          <span className="text-[11px] text-[#6B584E] block">출생 시간</span>
                                          <strong className="text-[#2B1D1A]">{o.reportInput.partner.birthTimeLabel}</strong>
                                        </div>
                                        <div>
                                          <span className="text-[11px] text-[#6B584E] block">성별</span>
                                          <strong className="text-[#2B1D1A]">{o.reportInput.partner.genderLabel}</strong>
                                        </div>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                            {o.hasPhysical && (
                              <div className="mt-3 pt-3 border-t border-[#EADFD0]">
                                <ShippingTrackingBox
                                  shippingStatus={o.shipping?.status}
                                  paymentStatus={o.paymentStatus}
                                  shippingFee={o.shippingFee}
                                  courier={o.shipping?.courier}
                                  trackingNumber={o.shipping?.trackingNumber}
                                  receiverName={o.shipping?.receiverName}
                                  zipcode={o.shipping?.zipcode}
                                  address={o.shipping?.address}
                                  detailAddress={o.shipping?.detailAddress}
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    )
                  })
                )}
              </section>
            )}

            {/* 3-2. 나의 쿠폰 */}
            {activeTab === 'coupons' && <MemberCouponsSection />}

            {/* 4. 회원 정보 */}
            {activeTab === 'profile' && (
              <MemberProfileSection
                key={user?.id || 'member-profile'}
                onEmailSynced={(syncedEmail) => {
                  setUser((prev: any) => {
                    if (!prev || prev.email === syncedEmail) return prev
                    return { ...prev, email: syncedEmail }
                  })
                }}
              />
            )}

            {/* 5. 고객지원 */}
            {activeTab === 'support' && (
              <section className="rounded-3xl bg-[#FFFDF8] border border-[#D8C7AE] p-6 sm:p-8 shadow-sm space-y-6">
                <div>
                  <h2 className="text-lg font-bold text-[#3B151E]">백도화 고객지원</h2>
                  <p className="text-sm text-[#6B584E] mt-1">
                    다운로드가 반복적으로 실패하거나 주문 확인이 필요하시면 주문번호와 함께 문의해 주세요.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <a
                    href="https://pf.kakao.com/_CxdfxgG"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-6 rounded-2xl bg-[#F7F1E5] border border-[#D8C7AE] hover:border-[#B8925A] transition-colors flex items-start gap-4"
                  >
                    <div className="w-11 h-11 rounded-xl bg-[#6B1D2F] text-[#FAF5EC] flex items-center justify-center shrink-0">
                      <MessageCircle className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-bold text-[#3B151E] flex items-center gap-1.5">
                        카카오톡 채널 상담 <ExternalLink className="w-3.5 h-3.5" />
                      </p>
                      <p className="text-xs text-[#6B584E]">가장 빠른 실시간 상담이 필요하실 때 이용해 주세요.</p>
                    </div>
                  </a>

                  <a
                    href="mailto:buzasun@naver.com"
                    className="p-6 rounded-2xl bg-[#F7F1E5] border border-[#D8C7AE] hover:border-[#B8925A] transition-colors flex items-start gap-4"
                  >
                    <div className="w-11 h-11 rounded-xl bg-[#6B1D2F] text-[#FAF5EC] flex items-center justify-center shrink-0">
                      <Mail className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-bold text-[#3B151E]">이메일 문의 (buzasun@naver.com)</p>
                      <p className="text-xs text-[#6B584E]">운영시간: 평일 10:00 - 18:00 (점심시간 12:00 - 13:30, 주말·공휴일 휴무)</p>
                    </div>
                  </a>
                </div>
              </section>
            )}
          </>
        )}
      </main>

      <Footer />
      {claimModalOrder && claimModalOrder.claimEligibility && (
        <OrderClaimModal
          open={true}
          onClose={() => setClaimModalOrder(null)}
          onSubmitted={() => {
            setClaimModalOrder(null)
            fetchLibrary()
          }}
          actorType="member"
          order={{
            id: claimModalOrder.id,
            merchantUid: claimModalOrder.merchantUid,
            productName: claimModalOrder.productName,
            totalAmount: claimModalOrder.totalAmount,
            shippingFee: claimModalOrder.shippingFee,
            paymentMethod: claimModalOrder.paymentMethod,
            paymentStatus: claimModalOrder.paymentStatus,
          }}
          eligibility={claimModalOrder.claimEligibility}
          roundTripShippingFee={claimModalOrder.returnRoundTripShippingFee ?? 6000}
        />
      )}
    </div>
  )
}

export default function MyPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F7F1E5] flex items-center justify-center">
          <Loader2 className="w-8 h-8 text-[#6B1D2F] animate-spin" />
        </div>
      }
    >
      <MyPageContent />
    </Suspense>
  )
}
