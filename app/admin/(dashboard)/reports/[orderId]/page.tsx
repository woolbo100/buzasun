'use client'

import { useState, useEffect, useCallback } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { authFetch } from '@/lib/auth-fetch'
import DeliveryAssetsManager from '@/components/admin/DeliveryAssetsManager'
import { calculateSaju } from '@fullstackfamily/manseryeok'
import { extractReportBirthSummary, formatBirthDateDisplay, parsePartnerInfoJson } from '@/lib/report-birth-info'
import {
  ChevronLeft,
  User,
  Calendar,
  Sparkles,
  FileUp,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Info,
  Copy,
  Eye,
  History,
  Play,
  XCircle,
  ShieldCheck,
} from 'lucide-react'

function formatBytes(bytes?: number | null) {
  if (!bytes || bytes <= 0) return '-'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function extractFileName(storagePath?: string | null) {
  if (!storagePath) return '-'
  const parts = storagePath.split('/')
  return parts[parts.length - 1] || storagePath
}

function getStatusBadge(order: any) {
  if (!order) return { label: '-', cls: 'bg-white/10 text-white/60 border-white/10' }
  if (order.report_review_status === 'approved' || order.report_status === '발송완료') {
    return { label: '제공완료 (승인됨)', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' }
  }
  if (order.report_review_status === 'pending_review') {
    return { label: '최종 검수중', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' }
  }
  if (order.report_review_status === 'rejected') {
    return { label: '검수 반려', cls: 'bg-red-500/15 text-red-300 border-red-500/30' }
  }
  if (order.report_status === '작성중' || order.report_review_status === 'writing') {
    return { label: '제작중', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' }
  }
  return { label: '접수완료', cls: 'bg-white/10 text-white/70 border-white/20' }
}

export default function ReportDetailPage() {
  const params = useParams()
  const searchParams = useSearchParams()
  const orderId = String(params?.orderId || '')
  const router = useRouter()
  const [selectedFulfillmentId, setSelectedFulfillmentId] = useState<string | null>(
    () => searchParams.get('fulfillmentId') || null
  )
  const [fulfillments, setFulfillments] = useState<any[]>([])

  const [order, setOrder] = useState<any>(null)
  const [orderItems, setOrderItems] = useState<any[]>([])
  const [versions, setVersions] = useState<any[]>([])
  const [activeClaim, setActiveClaim] = useState<any>(null)
  const [manseryeok, setManseryeok] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [starting, setStarting] = useState(false)

  // PDF 업로드 상태
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadStatusText, setUploadStatusText] = useState('')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)

  // 검수 승인/반려 상태
  const [isApproveModalOpen, setIsApproveModalOpen] = useState(false)
  const [rejectedReason, setRejectedReason] = useState('')
  const [reviewSubmitting, setReviewSubmitting] = useState(false)

  const calculateManseryeok = useCallback((data: any) => {
    try {
      if (!data?.birth_date) return
      const formatted = formatBirthDateDisplay(data.birth_date)
      const parts = formatted.split('-')
      if (parts.length < 3) return
      const year = Number(parts[0])
      const month = Number(parts[1])
      const day = Number(parts[2])
      const hour = Number(String(data.birth_time || '12:00').split(':')[0] || 12)
      const result = calculateSaju(year, month, day, hour, 0)
      setManseryeok({
        nyeonju: { gan: { hangeul: result.yearPillar[0] }, ji: { hangeul: result.yearPillar[1] } },
        wolju: { gan: { hangeul: result.monthPillar[0] }, ji: { hangeul: result.monthPillar[1] } },
        ilju: { gan: { hangeul: result.dayPillar[0] }, ji: { hangeul: result.dayPillar[1] } },
        siju: result.hourPillar
          ? { gan: { hangeul: result.hourPillar[0] }, ji: { hangeul: result.hourPillar[1] } }
          : { gan: { hangeul: '?' }, ji: { hangeul: '?' } },
      })
    } catch {
      // ignore invalid birth_date format
    }
  }, [])

  const fetchDetail = useCallback(async () => {
    try {
      setLoading(true)
      const q = selectedFulfillmentId ? `?fulfillmentId=${encodeURIComponent(selectedFulfillmentId)}` : ''
      const res = await authFetch(`/api/admin/reports/${encodeURIComponent(orderId)}${q}`, { cache: 'no-store' })
      const json = await res.json()
      if (!res.ok || !json.ok) {
        throw new Error(json?.message || '리포트 주문 정보를 불러오지 못했습니다.')
      }
      setOrder(json.order)
      setOrderItems(json.orderItems || [])
      setFulfillments(json.fulfillments || [])
      if (json.activeFulfillment?.id && !selectedFulfillmentId) {
        setSelectedFulfillmentId(json.activeFulfillment.id)
      }
      setVersions(json.versions || [])
      setActiveClaim(json.activeClaim || null)

      if (json.reportData?.raw_result) {
        setManseryeok(json.reportData.raw_result)
      } else if (json.order?.birth_date) {
        calculateManseryeok(json.order)
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || '데이터 조회 실패' })
    } finally {
      setLoading(false)
    }
  }, [orderId, selectedFulfillmentId, calculateManseryeok])

  useEffect(() => {
    if (orderId) fetchDetail()
  }, [orderId, fetchDetail])

  const getInterpretationSummary = (m: any) => {
    if (!m) return null
    const dayMaster = m.ilju?.gan?.hangeul
    const dayJi = m.ilju?.ji?.hangeul
    const summaries: Record<string, string> = {
      甲: '당당하고 진취적인 리더십, 새로운 시작을 두려워하지 않는 성향',
      乙: '부드럽고 유연한 적응력, 외유내강의 기질과 끈기',
      丙: '열정적이고 화려한 자기표현, 솔직하고 명랑한 에너지',
      丁: '섬세하고 따뜻한 배려심, 내면의 강한 집중력과 열기',
      戊: '믿음직하고 듬직한 중재자, 포용력 있는 대범한 성격',
      己: '꼼꼼하고 실리적인 관리자, 타인을 챙기는 기질',
      庚: '결단력 있고 강직한 정의감, 원칙을 중요시하는 카리스마',
      辛: '예민하고 섬세한 완벽주의, 세련된 감각과 자존심',
      壬: '지혜롭고 유연한 사고방식, 거침없는 추진력과 넓은 포용력',
      癸: '차분하고 지적인 탐구심, 유연한 지혜',
    }
    return {
      core: summaries[dayMaster] || '데이터 분석 중',
      dayMaster,
      pillar: `${dayMaster}${dayJi}`,
    }
  }

  const interpretation = getInterpretationSummary(manseryeok)
  const partnerInfo = parsePartnerInfoJson(order?.partner_info)
  const birthSummary = extractReportBirthSummary(order)
  const reportItem = orderItems.find((i) => i.product_type === 'digital_report') || orderItems[0]

  const handleCopyCustomerInfo = async () => {
    if (!order) return
    const lines = [
      `주문번호: ${order.merchant_uid}`,
      `고객명: ${order.customer_name} (${order.buyer_type === 'guest' ? '비회원' : '회원'})`,
      `이메일: ${order.customer_email}`,
      `상품명: ${reportItem?.product_name || order.product_name}`,
      `본인 생년월일: ${birthSummary?.self.birthDate || '-'} (${birthSummary?.self.calendarLabel || '-'}) / 출생시간: ${birthSummary?.self.birthTimeLabel || '-'} / 성별: ${birthSummary?.self.genderLabel || '-'}`,
    ]
    if (birthSummary?.partner) {
      lines.push(
        `상대방: ${birthSummary.partner.name || '-'} / ${birthSummary.partner.birthDate} (${birthSummary.partner.calendarLabel}) / 출생시간: ${birthSummary.partner.birthTimeLabel} / 성별: ${birthSummary.partner.genderLabel}`
      )
    }
    if (order.shipping_memo) lines.push(`요청사항: ${order.shipping_memo}`)

    await navigator.clipboard.writeText(lines.join('\n'))
    setFeedback({ type: 'success', text: '고객 주문 및 분석 정보를 클립보드에 복사했습니다.' })
  }

  const handleStartWriting = async () => {
    try {
      setStarting(true)
      setFeedback(null)
      const res = await authFetch(`/api/admin/reports/${encodeURIComponent(orderId)}/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fulfillmentId: selectedFulfillmentId }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json?.message || '제작 시작 처리 실패')
      setFeedback({ type: 'success', text: '제작중 상태로 전환되었습니다.' })
      await fetchDetail()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || '제작 시작 실패' })
    } finally {
      setStarting(false)
    }
  }

  const handleSaveReportData = async () => {
    if (!manseryeok) return
    try {
      setSaving(true)
      setFeedback(null)
      const res = await authFetch(`/api/admin/reports/${encodeURIComponent(orderId)}/report-data`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fulfillmentId: selectedFulfillmentId,
          raw_result: manseryeok,
          year_pillar: `${manseryeok.nyeonju.gan.hangeul}${manseryeok.nyeonju.ji.hangeul}`,
          month_pillar: `${manseryeok.wolju.gan.hangeul}${manseryeok.wolju.ji.hangeul}`,
          day_pillar: `${manseryeok.ilju.gan.hangeul}${manseryeok.ilju.ji.hangeul}`,
          hour_pillar: `${manseryeok.siju.gan.hangeul}${manseryeok.siju.ji.hangeul}`,
          day_master: manseryeok.ilju.gan.hangeul,
          summary: interpretation,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) throw new Error(json?.message || '분석 데이터 저장 실패')
      setFeedback({ type: 'success', text: '만세력 분석 데이터가 안전하게 저장되었습니다.' })
      await fetchDetail()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || '저장 실패' })
    } finally {
      setSaving(false)
    }
  }

  const handleUploadPdf = async () => {
    if (!order || !selectedFile) return
    if (!selectedFile.name.toLowerCase().endsWith('.pdf')) {
      setFeedback({ type: 'error', text: 'PDF 파일(.pdf)만 업로드할 수 있습니다.' })
      return
    }

    if (order.report_file_path) {
      const ok = window.confirm(
        `기존 리포트 PDF(v${order.report_file_version})를 새 파일로 교체하시겠습니까?\n\n교체 시 기존 승인·제공 완료 상태는 즉시 초기화되며, 새 버전을 다시 검수 및 승인해야 고객에게 제공됩니다.`
      )
      if (!ok) return
    }

    try {
      setUploading(true)
      setFeedback(null)
      setUploadProgress(15)
      setUploadStatusText('1/3. 서버에서 리포트 보안 업로드 URL을 발급받는 중...')

      const urlRes = await authFetch(`/api/admin/reports/${encodeURIComponent(orderId)}/upload-url`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fulfillmentId: selectedFulfillmentId,
          fileName: selectedFile.name,
          mimeType: selectedFile.type || 'application/pdf',
          fileSizeBytes: selectedFile.size,
          expectedVersionNo: order.report_file_version || 0,
        }),
      })
      const urlData = await urlRes.json()
      if (!urlRes.ok || !urlData.ok) {
        throw new Error(urlData?.message || '업로드 URL 발급에 실패했습니다.')
      }

      setUploadProgress(50)
      setUploadStatusText('2/3. 비공개 Storage(report-files)로 PDF 전송 중...')

      const { error: storageErr } = await supabase.storage
        .from(urlData.bucket)
        .uploadToSignedUrl(urlData.storagePath, urlData.token, selectedFile, {
          contentType: 'application/pdf',
        })
      if (storageErr) {
        throw new Error(`Storage 업로드 실패 (기존 파일과 승인 상태는 유지됩니다): ${storageErr.message}`)
      }

      setUploadProgress(85)
      setUploadStatusText('3/3. 서버에서 PDF 구조 검증 및 검수 대기 등록 중...')

      const commitRes = await authFetch(`/api/admin/reports/${encodeURIComponent(orderId)}/commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fulfillmentId: selectedFulfillmentId,
          storagePath: urlData.storagePath,
          nextVersionNumber: urlData.nextVersionNumber,
          expectedVersionNo: urlData.expectedVersionNo,
          uploadTicket: urlData.uploadTicket,
        }),
      })
      const commitData = await commitRes.json()
      if (!commitRes.ok || !commitData.ok) {
        throw new Error(commitData?.message || '리포트 PDF 등록에 실패했습니다.')
      }

      setUploadProgress(100)
      setUploadStatusText('완료')
      setSelectedFile(null)
      setFeedback({
        type: 'success',
        text: `v${commitData.version_no} 리포트 PDF가 업로드되었습니다. 미리보기 확인 후 최종 승인해주세요.`,
      })
      await fetchDetail()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'PDF 업로드 실패' })
    } finally {
      setUploading(false)
    }
  }

  const handlePreviewPdf = async (storagePath?: string) => {
    try {
      setPreviewLoading(true)
      const q = storagePath ? `?storagePath=${encodeURIComponent(storagePath)}` : ''
      const res = await authFetch(`/api/admin/reports/${encodeURIComponent(orderId)}/preview${q}`)
      const json = await res.json()
      if (!res.ok || !json.ok || !json.signedUrl) {
        throw new Error(json?.message || '미리보기 URL을 발급하지 못했습니다.')
      }
      window.open(json.signedUrl, '_blank', 'noopener,noreferrer')
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'PDF 미리보기 실패' })
    } finally {
      setPreviewLoading(false)
    }
  }

  const handleReviewDecision = async (decision: 'approve' | 'reject') => {
    if (!order) return
    if (decision === 'reject' && !rejectedReason.trim()) {
      setFeedback({ type: 'error', text: '반려 사유를 반드시 입력해주세요.' })
      return
    }

    try {
      setReviewSubmitting(true)
      setFeedback(null)
      const res = await authFetch(`/api/admin/reports/${encodeURIComponent(orderId)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fulfillmentId: selectedFulfillmentId,
          decision,
          expectedVersion: order.report_file_version,
          rejectedReason: decision === 'reject' ? rejectedReason.trim() : null,
        }),
      })
      const json = await res.json()
      if (!res.ok || !json.ok) {
        throw new Error(json?.message || '검수 처리에 실패했습니다.')
      }
      setIsApproveModalOpen(false)
      setRejectedReason('')
      setFeedback({
        type: 'success',
        text:
          decision === 'approve'
            ? `v${json.version_no} 리포트가 최종 승인되어 고객에게 제공 가능한 상태가 되었습니다.`
            : `v${json.version_no} 리포트가 반려되었습니다. 수정 후 새 버전을 업로드해주세요.`,
      })
      await fetchDetail()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || '검수 처리 실패' })
    } finally {
      setReviewSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="h-[80vh] flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-10 h-10 text-accent-gold animate-spin" />
        <p className="text-white/40">리포트 데이터를 불러오는 중...</p>
      </div>
    )
  }

  const badge = getStatusBadge(order)

  return (
    <main className="p-6 md:p-10 space-y-8 animate-in fade-in duration-500">
      <nav className="flex flex-wrap items-center justify-between gap-4">
        <button
          onClick={() => router.back()}
          className="flex items-center gap-2 text-white/40 hover:text-white transition-colors group"
        >
          <ChevronLeft className="w-5 h-5 group-hover:-translate-x-1 transition-transform" />
          목록으로 돌아가기
        </button>

        <div className="flex items-center gap-3">
          <span className={`text-xs px-3 py-1 rounded-full border font-bold ${badge.cls}`}>{badge.label}</span>
          {order?.report_status === '접수완료' && (
            <button
              type="button"
              onClick={handleStartWriting}
              disabled={starting}
              className="px-4 py-2 rounded-xl bg-blue-500/20 hover:bg-blue-500/30 border border-blue-500/40 text-blue-300 text-xs font-bold flex items-center gap-1.5"
            >
              {starting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              제작 시작
            </button>
          )}
        </div>
      </nav>

      {fulfillments.length > 1 && (
        <div className="p-4 rounded-2xl border border-purple-500/30 bg-purple-950/20 space-y-2">
          <p className="text-[11px] font-bold text-purple-200/80 tracking-wider">
            동일 주문 내 복수 리포트 ({fulfillments.length}종) — 각 리포트를 독립적으로 제작·검수·승인할 수 있습니다.
          </p>
          <div className="flex flex-wrap gap-2">
            {fulfillments.map((f: any) => {
              const isSelected = f.id === selectedFulfillmentId
              const fBadge = getStatusBadge({ report_status: f.report_status, report_review_status: f.review_status })
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setFeedback(null)
                    setSelectedFulfillmentId(f.id)
                  }}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition-all flex items-center gap-2 ${
                    isSelected
                      ? 'bg-accent-gold/20 border-accent-gold text-accent-gold'
                      : 'bg-white/[0.03] border-white/10 text-white/70 hover:border-white/25'
                  }`}
                >
                  <span>{f.product_name}</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full border ${fBadge.cls}`}>{fBadge.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {activeClaim && (
        <div className="p-4 rounded-2xl border border-red-500/50 bg-red-500/15 text-red-200 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 shrink-0 text-red-300" />
            <span>
              <strong>[환불 신청 진행 중]</strong> 고객 취소·환불 신청({activeClaim.claim_number})이 접수되어 있습니다.
              신청이 거절·종료되기 전까지 최종 승인, 고객 전달, 신규 파일 전달 및 발송 이메일이 서버에서 차단됩니다.
            </span>
          </div>
          <button
            type="button"
            onClick={() => router.push(`/admin/orders/${orderId}`)}
            className="px-3 py-1.5 rounded-lg bg-red-500/30 hover:bg-red-500/40 border border-red-400/50 text-white font-bold shrink-0"
          >
            주문 상세에서 신청 확인
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`p-4 rounded-2xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Left Column: Customer & Order Info */}
        <div className="lg:col-span-1 space-y-6">
          <section className="gungjung-glass p-7 border border-white/5 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Info className="w-5 h-5 text-accent-gold" /> 고객 · 주문 정보
              </h2>
              <button
                type="button"
                onClick={handleCopyCustomerInfo}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-white/70 flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" /> 정보 복사
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <p className="text-[10px] text-white/40 uppercase font-bold">주문번호</p>
                <p className="text-white font-mono mt-0.5">{order?.merchant_uid}</p>
              </div>
              <div>
                <p className="text-[10px] text-white/40 uppercase font-bold">리포트 상품명</p>
                <p className="text-accent-gold font-bold mt-0.5">{reportItem?.product_name || order?.product_name}</p>
              </div>
              <div>
                <p className="text-[10px] text-white/40 uppercase font-bold">고객명 · 구분</p>
                <p className="text-white mt-0.5">
                  {order?.customer_name} ({order?.buyer_type === 'guest' ? '비회원' : '회원'})
                </p>
              </div>
              <div>
                <p className="text-[10px] text-white/40 uppercase font-bold">이메일</p>
                <p className="text-white/80 mt-0.5">{order?.customer_email}</p>
              </div>
              <div>
                <p className="text-[10px] text-white/40 uppercase font-bold">결제 확인 상태</p>
                <p className="text-emerald-300 font-bold mt-0.5">
                  {order?.payment_status} ({order?.order_status})
                </p>
              </div>
            </div>
          </section>

          <section className="gungjung-glass p-7 border border-white/5 space-y-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <User className="w-5 h-5 text-accent-gold" /> 신청 분석 데이터
            </h2>

            <div className="p-4 bg-white/5 rounded-2xl border border-white/5 space-y-1.5">
              <p className="text-[10px] text-white/40 font-bold uppercase">본인 정보</p>
              <div className="flex items-center gap-2 text-xs text-white font-bold">
                <Calendar className="w-4 h-4 text-accent-gold/70 shrink-0" />
                <span>
                  {birthSummary?.self.birthDate || '-'} · {birthSummary?.self.genderLabel || '-'}
                </span>
              </div>
              <p className="text-[11px] text-white/60">
                양력·음력: {birthSummary?.self.calendarLabel || '-'} · 출생시간: {birthSummary?.self.birthTimeLabel || '-'}
              </p>
            </div>

            {birthSummary?.partner && (
              <div className="p-4 bg-blue-500/5 rounded-2xl border border-blue-500/20 space-y-1.5">
                <p className="text-[10px] text-blue-300 font-bold uppercase">궁합 상대방 정보</p>
                <p className="text-xs text-white font-bold">
                  {birthSummary.partner.name || '상대방'} · {birthSummary.partner.birthDate} · {birthSummary.partner.genderLabel}
                </p>
                <p className="text-[11px] text-white/60">
                  양력·음력: {birthSummary.partner.calendarLabel} · 출생시간: {birthSummary.partner.birthTimeLabel}
                </p>
              </div>
            )}

            {order?.shipping_memo && (
              <div className="p-4 bg-white/5 rounded-2xl border border-white/10">
                <p className="text-[10px] text-white/40 font-bold uppercase mb-1">고객 요청사항</p>
                <p className="text-xs text-white/70 leading-relaxed">{order.shipping_memo}</p>
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Manseryeok + PDF Upload/Review/Approve */}
        <div className="lg:col-span-2 space-y-8">
          <section className="gungjung-glass p-7 border border-white/5">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-accent-gold" /> 만세력 자동 계산 결과
              </h2>
              <button
                onClick={handleSaveReportData}
                disabled={saving || !manseryeok}
                className="px-4 py-2 bg-accent-gold/20 text-accent-gold hover:bg-accent-gold hover:text-[#1a0f2e] rounded-xl text-xs font-bold transition-all flex items-center gap-2 disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                분석 데이터 저장
              </button>
            </div>

            {manseryeok ? (
              <div className="space-y-6">
                <div className="grid grid-cols-4 gap-3">
                  {[
                    { label: '시주', gan: manseryeok.siju.gan.hangeul, ji: manseryeok.siju.ji.hangeul },
                    { label: '일주', gan: manseryeok.ilju.gan.hangeul, ji: manseryeok.ilju.ji.hangeul },
                    { label: '월주', gan: manseryeok.wolju.gan.hangeul, ji: manseryeok.wolju.ji.hangeul },
                    { label: '년주', gan: manseryeok.nyeonju.gan.hangeul, ji: manseryeok.nyeonju.ji.hangeul },
                  ].map((item, idx) => (
                    <div key={idx} className="bg-white/5 rounded-2xl p-4 text-center border border-white/5">
                      <p className="text-[10px] text-white/30 font-bold mb-2">{item.label}</p>
                      <div className="text-2xl font-bold text-accent-gold">{item.gan}</div>
                      <div className="text-2xl font-bold text-[#EDE6DA]">{item.ji}</div>
                    </div>
                  ))}
                </div>
                <div className="p-4 bg-accent-gold/5 rounded-2xl border border-accent-gold/10 text-xs text-white/70">
                  <span className="text-accent-gold font-bold">기질 요약 ({interpretation?.pillar}):</span>{' '}
                  {interpretation?.core}
                </div>
              </div>
            ) : (
              <p className="text-xs text-white/30 py-8 text-center">생년월일 정보가 없어 만세력을 계산할 수 없습니다.</p>
            )}
          </section>

          {/* PDF 업로드 · 검수 · 승인 */}
          <section className="gungjung-glass p-7 border border-white/5 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <FileUp className="w-5 h-5 text-accent-gold" /> 리포트 PDF 업로드 · 검수 · 승인
              </h2>
              {order?.report_file_path && (
                <button
                  type="button"
                  onClick={() => handlePreviewPdf()}
                  disabled={previewLoading}
                  className="px-4 py-2 rounded-xl bg-accent-gold/15 hover:bg-accent-gold/25 border border-accent-gold/30 text-accent-gold text-xs font-bold flex items-center gap-1.5"
                >
                  {previewLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
                  현재 PDF 미리보기 (v{order.report_file_version})
                </button>
              )}
            </div>

            {order?.report_review_status === 'rejected' && order?.report_rejected_reason && (
              <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                <p className="font-bold">이전 버전 반려 사유:</p>
                <p className="mt-1">{order.report_rejected_reason}</p>
              </div>
            )}

            <div className="space-y-3 p-5 rounded-2xl bg-black/30 border border-white/10">
              <label className="block text-xs font-bold text-white/80">
                {order?.report_file_path
                  ? `새 PDF로 교체 업로드 (현재 v${order.report_file_version} · 교체 시 기존 승인 초기화)`
                  : '완성된 리포트 PDF 업로드 (최대 50MB)'}
              </label>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  className="flex-1 text-xs text-white/70 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-white/10 file:text-white hover:file:bg-white/20"
                />
                <button
                  type="button"
                  disabled={!selectedFile || uploading}
                  onClick={handleUploadPdf}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-accent-gold to-[#BA8D7E] text-[#2D0A1E] font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-40"
                >
                  {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
                  {order?.report_file_path ? 'PDF 교체 업로드' : 'PDF 업로드'}
                </button>
              </div>

              {uploading && (
                <div className="space-y-1.5 pt-2">
                  <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
                    <div className="h-full bg-accent-gold transition-all duration-300" style={{ width: `${uploadProgress}%` }} />
                  </div>
                  <p className="text-[11px] text-accent-gold">
                    {uploadStatusText} ({uploadProgress}%)
                  </p>
                </div>
              )}
            </div>

            {/* 검수 승인 / 반려 컨트롤 */}
            {order?.report_file_path && order?.report_review_status !== 'approved' && (
              <div className="p-5 rounded-2xl bg-white/[0.03] border border-accent-gold/20 space-y-4">
                <p className="text-xs font-bold text-accent-gold">
                  검수 대상: v{order.report_file_version} ({extractFileName(order.report_file_path)})
                </p>
                <div className="flex flex-col md:flex-row gap-3">
                  <input
                    type="text"
                    value={rejectedReason}
                    onChange={(e) => setRejectedReason(e.target.value)}
                    placeholder="반려 시 사유 입력 (예: 3페이지 오탈자 수정 필요)"
                    className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs outline-none focus:border-red-400/50"
                  />
                  <button
                    type="button"
                    disabled={reviewSubmitting}
                    onClick={() => handleReviewDecision('reject')}
                    className="px-4 py-2.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <XCircle className="w-4 h-4" /> 검수 반려
                  </button>
                  <button
                    type="button"
                    disabled={reviewSubmitting || Boolean(activeClaim)}
                    onClick={() => setIsApproveModalOpen(true)}
                    className="px-5 py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ShieldCheck className="w-4 h-4" /> {activeClaim ? '환불 신청 중 (승인 차단)' : '최종 승인'}
                  </button>
                </div>
              </div>
            )}

            {/* 버전 이력 */}
            <div className="space-y-2 pt-2 border-t border-white/10">
              <p className="text-xs font-bold text-white/60 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-accent-gold" /> 리포트 버전 이력 ({versions.length}건)
              </p>
              {versions.length === 0 ? (
                <p className="text-[11px] text-white/30">아직 업로드된 리포트 버전이 없습니다.</p>
              ) : (
                <div className="space-y-2">
                  {versions.map((ver) => (
                    <div
                      key={ver.id}
                      className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-black/25 px-3 py-2.5 rounded-xl border border-white/5"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-accent-gold">v{ver.version_no}</span>
                        <span className="font-mono text-white/70">{extractFileName(ver.storage_path)}</span>
                        <span className="text-white/40">({formatBytes(ver.file_size_bytes)})</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] ${
                            ver.review_status === 'approved'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : ver.review_status === 'rejected'
                              ? 'bg-red-500/15 text-red-300'
                              : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {ver.review_status === 'approved'
                            ? '승인됨'
                            : ver.review_status === 'rejected'
                            ? '반려됨'
                            : '검수대기'}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-white/40">{new Date(ver.uploaded_at).toLocaleString('ko-KR')}</span>
                        <button
                          type="button"
                          onClick={() => handlePreviewPdf(ver.storage_path)}
                          className="text-accent-gold hover:underline font-bold"
                        >
                          미리보기
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 리포트 추가 파일 관리 (오행카드·증정 자료 등) */}
          {orderId && (
            <DeliveryAssetsManager
              ownerType="report"
              ownerId={String(orderId)}
              title="리포트 추가 제공 파일 (오행카드 · 부록 자료 등)"
              subtitle="PDF · ZIP · PNG · JPG · WEBP 지원 (파일당 최대 50MB). 승인 전에는 고객에게 숨겨지며, 승인 완료 리포트는 정상 검증 후 바로 제공됩니다."
            />
          )}
        </div>
      </div>

      {/* 최종 승인 확인 팝업 */}
      {isApproveModalOpen && order && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-[#120922] border border-accent-gold/30 p-7 space-y-5 shadow-2xl">
            <h3 className="text-lg font-bold text-accent-gold flex items-center gap-2">
              <ShieldCheck className="w-5 h-5" /> 리포트 최종 승인 확인
            </h3>
            <div className="space-y-2 text-xs bg-white/5 p-4 rounded-2xl border border-white/10">
              <p>
                <span className="text-white/40">고객명:</span> <strong className="text-white">{order.customer_name}</strong>
              </p>
              <p>
                <span className="text-white/40">주문번호:</span>{' '}
                <strong className="text-white font-mono">{order.merchant_uid}</strong>
              </p>
              <p>
                <span className="text-white/40">리포트 상품:</span>{' '}
                <strong className="text-accent-gold">{reportItem?.product_name || order.product_name}</strong>
              </p>
              <p>
                <span className="text-white/40">승인 버전:</span> <strong className="text-white">v{order.report_file_version}</strong>
              </p>
              <p>
                <span className="text-white/40">파일명:</span>{' '}
                <strong className="text-white font-mono">{extractFileName(order.report_file_path)}</strong>
              </p>
            </div>
            <p className="text-xs text-amber-300/90 leading-relaxed">
              최종 승인 시 고객에게 제공 가능한 상태(`제공완료`)로 전환됩니다. (이번 단계에서는 실제 이메일을 발송하지 않습니다.)
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setIsApproveModalOpen(false)}
                className="flex-1 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-white/70"
              >
                취소
              </button>
              <button
                type="button"
                disabled={reviewSubmitting}
                onClick={() => handleReviewDecision('approve')}
                className="flex-1 py-3 rounded-xl bg-gradient-to-r from-accent-gold to-[#BA8D7E] text-[#2D0A1E] text-xs font-bold flex items-center justify-center gap-1.5"
              >
                {reviewSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                최종 승인 확정
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
