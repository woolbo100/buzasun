'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { authFetch } from '@/lib/auth-fetch'
import {
  DEFAULT_NEWSLETTER_PRESETS,
  NEWSLETTER_BRAND,
  NEWSLETTER_CAMPAIGN_STATUS_LABELS,
  NEWSLETTER_SUBSCRIBER_STATUS_LABELS,
  ROYAL_REVERIE_DEFAULT_THEME,
  renderNewsletterEmail,
  type NewsletterBlock,
  type NewsletterBlockType,
  type NewsletterCampaignStatus,
  type NewsletterSubscriberStatus,
  type NewsletterTheme,
} from '@/lib/newsletter'
import {
  Mail,
  Users,
  Edit3,
  LayoutTemplate,
  Clock,
  BarChart3,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Monitor,
  Smartphone,
  Upload,
  Image as ImageIcon,
  Send,
  Save,
  Copy,
  ShieldAlert,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react'

type TabId = 'dashboard' | 'subscribers' | 'editor' | 'templates' | 'scheduled' | 'history'

interface AdminNewsletterOverview {
  adminEmail: string
  migrationPending: boolean
  switches: {
    liveSendingEnabled: boolean
    schedulerEnabled: boolean
    promotionalCouponEmailEnabled: boolean
    resendConfigured: boolean
    webhookConfigured: boolean
  }
  dashboard: {
    totalSubscribers: number
    activeSubscribers: number
    newSubscribers30d: number
    unsubscribedCount: number
    deliverableCount: number
    sentCampaignCount: number
    totalSentCount: number
    totalFailedCount: number
    totalBouncedCount: number
    totalComplainedCount: number
  }
  subscribers: Array<{
    email: string
    subscriberType: 'member' | 'guest'
    subscribedAt: string | null
    confirmedAt: string | null
    consentStatus: string
    unsubscribedAt: string | null
    source: string
    deliverable: boolean
    blockReason: string | null
    nextReconfirmDueAt: string | null
  }>
  campaigns: Array<{
    id: string
    internal_title: string
    subject: string
    preheader: string
    sender_name: string
    template_key: string
    theme: Partial<NewsletterTheme>
    blocks: NewsletterBlock[]
    target_config: {
      type: 'all_active' | 'crm_segment' | 'tag' | 'product'
      segmentId?: string | null
      tagId?: string | null
      productCategory?: string | null
    }
    utm_campaign: string
    status: NewsletterCampaignStatus
    scheduled_at: string | null
    send_requested_at: string | null
    sent_at: string | null
    target_total_count: number
    eligible_count: number
    excluded_count: number
    sent_count: number
    delivered_count: number
    failed_count: number
    bounced_count: number
    complained_count: number
    opened_count: number
    clicked_count: number
    unsubscribed_count: number
    created_at: string
    updated_at?: string
  }>
  customTemplates: Array<{
    id: string
    base_preset_key: string
    name: string
    description: string | null
    theme: Partial<NewsletterTheme>
    blocks: NewsletterBlock[]
    created_at: string
  }>
  segments: Array<{ id: string; name: string; isSystem: boolean }>
  tags: Array<{ id: string; name: string }>
  products: Array<{
    id: string
    name: string
    slug: string
    price: number
    thumbnailUrl: string
    productType: string
  }>
}

function formatKst(iso?: string | null): string {
  if (!iso) return '-'
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return '-'
  return new Date(ms).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function makeBlock(type: NewsletterBlockType): NewsletterBlock {
  const id = `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  switch (type) {
    case 'heading':
      return { id, type, eyebrow: 'BAEKDOHWA LETTER', title: '새 섹션 제목을 입력하세요', subtitle: '' }
    case 'paragraph':
      return { id, type, text: '여기에 감성적인 편지 본문을 작성해 주세요.' }
    case 'image':
      return { id, type, imageUrl: '', imageAlt: '백도화 아트워크 이미지', imageLink: '', imageCaption: '' }
    case 'quote':
      return { id, type, quoteText: '마음의 방향을 고요히 비추는 한 문장', quoteAuthor: '백도화' }
    case 'cta':
      return { id, type, ctaLabel: '자세히 보기', ctaUrl: 'https://www.baekdohwa.com/shop' }
    case 'product':
      return {
        id,
        type,
        productName: '추천 상품을 아래에서 선택하세요',
        productPriceText: '',
        productSummary: '',
        productImageUrl: '',
        productImageAlt: '추천 상품 이미지',
        productUrl: 'https://www.baekdohwa.com/shop',
        productCtaLabel: '상품 보러가기',
      }
    case 'divider':
      return { id, type, dividerSpacing: 'md' }
  }
}

export default function AdminNewsletterPage() {
  const [tab, setTab] = useState<TabId>('dashboard')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<AdminNewsletterOverview | null>(null)
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // 구독자 검색/필터
  const [subQuery, setSubQuery] = useState('')
  const [subStatusFilter, setSubStatusFilter] = useState('all')

  // 편집기 상태
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null)
  const [internalTitle, setInternalTitle] = useState('비밀편지 1호 초안')
  const [subject, setSubject] = useState(DEFAULT_NEWSLETTER_PRESETS[0].defaultSubject)
  const [preheader, setPreheader] = useState(DEFAULT_NEWSLETTER_PRESETS[0].defaultPreheader)
  const [senderName, setSenderName] = useState<string>(NEWSLETTER_BRAND.senderNameDefault)
  const [templateKey, setTemplateKey] = useState<string>('secret_letter')
  const [utmCampaign, setUtmCampaign] = useState(`letter_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`)
  const [theme, setTheme] = useState<NewsletterTheme>({ ...ROYAL_REVERIE_DEFAULT_THEME })
  const [blocks, setBlocks] = useState<NewsletterBlock[]>([...DEFAULT_NEWSLETTER_PRESETS[0].blocks])
  const [scheduledAtInput, setScheduledAtInput] = useState('')
  const [targetType, setTargetType] = useState<'all_active' | 'crm_segment' | 'tag' | 'product'>('all_active')
  const [targetSegmentId, setTargetSegmentId] = useState('')
  const [targetTagId, setTargetTagId] = useState('')
  const [targetProductCategory, setTargetProductCategory] = useState('digital_report')

  // 실시간 미리보기 & 대상 검증
  const [previewDevice, setPreviewDevice] = useState<'pc' | 'mobile'>('pc')
  const [audiencePreview, setAudiencePreview] = useState<{
    totalCandidates: number
    eligibleCount: number
    excludedCount: number
    exclusionBreakdown: Record<string, number>
  } | null>(null)
  const [evaluatingAudience, setEvaluatingAudience] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testEmail, setTestEmail] = useState('')
  const [sendingTest, setSendingTest] = useState(false)
  const [testSendResult, setTestSendResult] = useState<{
    type: 'ok' | 'err'
    text: string
    providerMessageId?: string | null
  } | null>(null)

  // 이미지 업로드 / 재사용 라이브러리
  const [uploadedImages, setUploadedImages] = useState<Array<{ name: string; url: string }>>([])
  const [uploadingImage, setUploadingImage] = useState(false)
  const [imagePickerTarget, setImagePickerTarget] = useState<
    | { kind: 'banner' }
    | { kind: 'hero' }
    | { kind: 'block_image'; blockId: string }
    | { kind: 'block_product'; blockId: string }
    | null
  >(null)

  // 사용자 지정 템플릿 저장 모달
  const [newTemplateName, setNewTemplateName] = useState('')
  const [deletingCampaignId, setDeletingCampaignId] = useState<string | null>(null)
  const restoredDraftRef = useRef(false)
  const DRAFT_STORAGE_KEY = 'bdh_newsletter_active_draft_id'

  const loadOverview = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await authFetch('/api/admin/newsletter/overview', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '뉴스레터 데이터를 불러오지 못했습니다.')
      }
      setData(json)
      if (!testEmail && json.adminEmail) {
        setTestEmail(json.adminEmail)
      }
    } catch (err: any) {
      setError(err?.message || '데이터 로드 오류')
    } finally {
      setLoading(false)
    }
  }, [testEmail])

  const loadUploadedImages = useCallback(async () => {
    try {
      const res = await authFetch('/api/admin/newsletter/images', { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.ok && Array.isArray(json.images)) {
        setUploadedImages(json.images)
      }
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    loadOverview()
    loadUploadedImages()
  }, [loadOverview, loadUploadedImages])

  const renderedPreview = useMemo(() => {
    return renderNewsletterEmail({
      subject,
      preheader,
      senderName,
      theme,
      blocks,
      utmCampaign,
      unsubscribeUrl: 'https://www.baekdohwa.com/newsletter/unsubscribe?preview=1',
      isAdvertisement: true,
    })
  }, [subject, preheader, senderName, theme, blocks, utmCampaign])

  const buildTargetConfig = () => ({
    type: targetType,
    segmentId: targetType === 'crm_segment' ? targetSegmentId || null : null,
    tagId: targetType === 'tag' ? targetTagId || null : null,
    productCategory: targetType === 'product' ? targetProductCategory || null : null,
  })

  const handleEvaluateAudience = async () => {
    setEvaluatingAudience(true)
    try {
      const res = await authFetch('/api/admin/newsletter/overview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetConfig: buildTargetConfig() }),
      })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.ok && json.audience) {
        setAudiencePreview(json.audience)
      }
    } finally {
      setEvaluatingAudience(false)
    }
  }

  const applyPresetToEditor = (preset: {
    key: string
    name: string
    defaultSubject?: string
    defaultPreheader?: string
    theme: Partial<NewsletterTheme>
    blocks: NewsletterBlock[]
  }) => {
    setEditingCampaignId(null)
    setTemplateKey(preset.key)
    setInternalTitle(`${preset.name} 초안`)
    if (preset.defaultSubject) setSubject(preset.defaultSubject)
    if (preset.defaultPreheader) setPreheader(preset.defaultPreheader)
    setTheme({ ...ROYAL_REVERIE_DEFAULT_THEME, ...preset.theme })
    setBlocks(preset.blocks.map((b) => ({ ...b, id: `${b.id}_${Math.random().toString(36).slice(2, 5)}` })))
    setScheduledAtInput('')
    setTab('editor')
    setToast({ type: 'ok', text: `'${preset.name}' 디자인 프리셋을 편집기에 불러왔습니다.` })
  }

  const loadCampaignToEditor = useCallback(
    (c: AdminNewsletterOverview['campaigns'][number], asDuplicate = false, silent = false) => {
      setEditingCampaignId(asDuplicate ? null : c.id)
      setInternalTitle(asDuplicate ? `${c.internal_title} (복제)` : c.internal_title)
      setSubject(c.subject)
      setPreheader(c.preheader || '')
      setSenderName(c.sender_name || NEWSLETTER_BRAND.senderNameDefault)
      setTemplateKey(c.template_key || 'secret_letter')
      setTheme({ ...ROYAL_REVERIE_DEFAULT_THEME, ...(c.theme || {}) })
      setBlocks(Array.isArray(c.blocks) ? c.blocks.map((b) => ({ ...b })) : [])
      setUtmCampaign(asDuplicate ? `${c.utm_campaign || 'letter'}_copy` : c.utm_campaign || '')
      setTargetType(c.target_config?.type || 'all_active')
      setTargetSegmentId(c.target_config?.segmentId || '')
      setTargetTagId(c.target_config?.tagId || '')
      setTargetProductCategory(c.target_config?.productCategory || 'digital_report')
      setScheduledAtInput(
        !asDuplicate && c.scheduled_at
          ? new Date(Date.parse(c.scheduled_at) + 9 * 3600 * 1000).toISOString().slice(0, 16)
          : ''
      )
      setTab('editor')
      if (typeof window !== 'undefined') {
        if (asDuplicate) {
          window.sessionStorage.removeItem(DRAFT_STORAGE_KEY)
        } else {
          window.sessionStorage.setItem(DRAFT_STORAGE_KEY, c.id)
        }
      }
      if (!silent) {
        setToast({
          type: 'ok',
          text: asDuplicate
            ? `'${c.internal_title}' 초안을 복제해 새 작성 화면으로 불러왔습니다.`
            : `'${c.internal_title}' 임시 저장본을 편집기에 불러왔습니다.`,
        })
      }
    },
    []
  )

  const resetEditorToNewDraft = () => {
    setEditingCampaignId(null)
    setInternalTitle('비밀편지 새 초안')
    setSubject(DEFAULT_NEWSLETTER_PRESETS[0].defaultSubject)
    setPreheader(DEFAULT_NEWSLETTER_PRESETS[0].defaultPreheader)
    setSenderName(NEWSLETTER_BRAND.senderNameDefault)
    setTemplateKey('secret_letter')
    setUtmCampaign(`letter_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`)
    setTheme({ ...ROYAL_REVERIE_DEFAULT_THEME })
    setBlocks(DEFAULT_NEWSLETTER_PRESETS[0].blocks.map((b) => ({ ...b })))
    setTargetType('all_active')
    setTargetSegmentId('')
    setTargetTagId('')
    setTargetProductCategory('digital_report')
    setScheduledAtInput('')
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(DRAFT_STORAGE_KEY)
    }
    setToast({ type: 'ok', text: '새 뉴스레터 작성 화면으로 초기화했습니다.' })
  }

  const handleDeleteCampaign = async (c: AdminNewsletterOverview['campaigns'][number]) => {
    if (!confirm(`'${c.internal_title}' 임시 저장 초안을 삭제하시겠습니까?\n삭제된 초안은 복구할 수 없습니다.`)) {
      return
    }
    setDeletingCampaignId(c.id)
    setToast(null)
    try {
      const res = await authFetch(`/api/admin/newsletter/campaigns/${c.id}`, {
        method: 'DELETE',
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '삭제에 실패했습니다.')
      }
      if (editingCampaignId === c.id) {
        setEditingCampaignId(null)
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(DRAFT_STORAGE_KEY)
        }
      }
      setToast({ type: 'ok', text: `'${c.internal_title}' 초안을 삭제했습니다.` })
      await loadOverview()
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || '초안 삭제 중 오류가 발생했습니다.' })
    } finally {
      setDeletingCampaignId(null)
    }
  }

  useEffect(() => {
    if (!data || restoredDraftRef.current) return
    restoredDraftRef.current = true
    if (typeof window === 'undefined') return
    const savedId = window.sessionStorage.getItem(DRAFT_STORAGE_KEY)
    if (!savedId) return
    const matched = data.campaigns.find(
      (c) => c.id === savedId && c.status !== 'sent' && c.status !== 'sending'
    )
    if (matched) {
      loadCampaignToEditor(matched, false, true)
    } else {
      window.sessionStorage.removeItem(DRAFT_STORAGE_KEY)
    }
  }, [data, loadCampaignToEditor])

  const handleSaveCampaign = async (mode: 'draft' | 'schedule') => {
    setToast(null)
    if (!internalTitle.trim() || !subject.trim()) {
      setToast({ type: 'err', text: '내부 관리용 제목과 이메일 발송 제목을 입력해 주세요.' })
      return
    }
    let scheduledIso: string | null = null
    if (mode === 'schedule') {
      if (!scheduledAtInput) {
        setToast({ type: 'err', text: '예약 발송할 날짜와 시간(KST)을 선택해 주세요.' })
        return
      }
      scheduledIso = new Date(`${scheduledAtInput}:00+09:00`).toISOString()
    }

    setSaving(true)
    try {
      const payload = {
        internalTitle: internalTitle.trim(),
        subject: subject.trim(),
        preheader: preheader.trim(),
        senderName: senderName.trim() || NEWSLETTER_BRAND.senderNameDefault,
        templateKey,
        theme,
        blocks,
        targetConfig: buildTargetConfig(),
        utmCampaign: utmCampaign.trim(),
        scheduledAt: scheduledIso,
      }
      const url = editingCampaignId
        ? `/api/admin/newsletter/campaigns/${editingCampaignId}`
        : '/api/admin/newsletter/campaigns'
      const method = editingCampaignId ? 'PATCH' : 'POST'
      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) {
        throw new Error(json?.message || '저장에 실패했습니다.')
      }
      setEditingCampaignId(json.campaign.id)
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(DRAFT_STORAGE_KEY, json.campaign.id)
      }
      setToast({
        type: 'ok',
        text: mode === 'schedule' ? '예약 발송으로 저장되었습니다. (실행기 OFF 대기)' : '뉴스레터 초안이 DB에 임시 저장되었습니다. 상단 임시 저장 목록에서 언제든 이어서 편집할 수 있습니다.',
      })
      await loadOverview()
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || '저장 중 오류가 발생했습니다.' })
    } finally {
      setSaving(false)
    }
  }

  const handleSaveAsCustomTemplate = async () => {
    if (!newTemplateName.trim()) {
      setToast({ type: 'err', text: '저장할 사용자 지정 템플릿 이름을 입력해 주세요.' })
      return
    }
    try {
      const res = await authFetch('/api/admin/newsletter/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newTemplateName.trim(),
          basePresetKey: templateKey,
          theme,
          blocks,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) throw new Error(json?.message || '템플릿 저장 실패')
      setNewTemplateName('')
      setToast({ type: 'ok', text: '현재 디자인·블록 구성을 사용자 지정 템플릿으로 저장했습니다.' })
      await loadOverview()
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || '템플릿 저장 오류' })
    }
  }

  const handleSendTest = async () => {
    setToast(null)
    setTestSendResult(null)
    if (!editingCampaignId) {
      const msg = '먼저 [임시 저장]을 눌러 캠페인을 저장한 뒤 테스트 발송을 진행해 주세요.'
      setToast({ type: 'err', text: msg })
      setTestSendResult({ type: 'err', text: msg })
      return
    }
    setSendingTest(true)
    try {
      const res = await authFetch(`/api/admin/newsletter/campaigns/${editingCampaignId}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'test', testEmail: testEmail.trim() }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) throw new Error(json?.message || `테스트 발송 실패 (HTTP ${res.status})`)
      setToast({ type: 'ok', text: json.message })
      setTestSendResult({
        type: 'ok',
        text: json.message,
        providerMessageId: json.providerMessageId || null,
      })
    } catch (err: any) {
      const msg = err?.message || '테스트 발송 오류'
      setToast({ type: 'err', text: msg })
      setTestSendResult({ type: 'err', text: msg })
    } finally {
      setSendingTest(false)
    }
  }

  const handleUploadImageFile = async (file: File) => {
    if (!imagePickerTarget) return
    setUploadingImage(true)
    setToast(null)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await authFetch('/api/admin/newsletter/images', {
        method: 'POST',
        body: fd,
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok || !json.image?.url) {
        throw new Error(json?.message || '이미지 업로드 실패')
      }
      applyImageUrlToTarget(json.image.url)
      await loadUploadedImages()
      setToast({ type: 'ok', text: '이미지를 업로드하고 매거진에 적용했습니다.' })
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || '이미지 업로드 오류' })
    } finally {
      setUploadingImage(false)
    }
  }

  const applyImageUrlToTarget = (url: string) => {
    if (!imagePickerTarget) return
    if (imagePickerTarget.kind === 'banner') {
      setTheme((t) => ({ ...t, bannerImageUrl: url }))
    } else if (imagePickerTarget.kind === 'hero') {
      setTheme((t) => ({ ...t, heroImageUrl: url }))
    } else if (imagePickerTarget.kind === 'block_image') {
      setBlocks((prev) =>
        prev.map((b) => (b.id === imagePickerTarget.blockId ? { ...b, imageUrl: url } : b))
      )
    } else if (imagePickerTarget.kind === 'block_product') {
      setBlocks((prev) =>
        prev.map((b) => (b.id === imagePickerTarget.blockId ? { ...b, productImageUrl: url } : b))
      )
    }
    setImagePickerTarget(null)
  }

  const updateBlock = (id: string, patch: Partial<NewsletterBlock>) => {
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)))
  }

  const moveBlock = (idx: number, dir: -1 | 1) => {
    setBlocks((prev) => {
      const next = [...prev]
      const target = idx + dir
      if (target < 0 || target >= next.length) return prev
      const [moved] = next.splice(idx, 1)
      next.splice(target, 0, moved)
      return next
    })
  }

  const filteredSubscribers = useMemo(() => {
    if (!data) return []
    return data.subscribers.filter((s) => {
      if (subStatusFilter !== 'all' && s.consentStatus !== subStatusFilter) return false
      if (subQuery.trim()) {
        const q = subQuery.trim().toLowerCase()
        if (!s.email.toLowerCase().includes(q) && !(s.source || '').toLowerCase().includes(q)) {
          return false
        }
      }
      return true
    })
  }, [data, subQuery, subStatusFilter])

  const scheduledCampaigns = useMemo(
    () => (data?.campaigns || []).filter((c) => c.status === 'scheduled'),
    [data]
  )

  const draftCampaigns = useMemo(
    () => (data?.campaigns || []).filter((c) => c.status === 'draft' || c.status === 'cancelled'),
    [data]
  )

  return (
    <div className="space-y-6 text-white">
      {/* 상단 헤더 */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold tracking-[0.26em] text-[#DFC295] uppercase">
            {NEWSLETTER_BRAND.enBadge} · ROYAL REVERIE STUDIO
          </p>
          <h1 className="text-2xl font-bold text-white mt-1">뉴스레터 관리 ({NEWSLETTER_BRAND.koName})</h1>
          <p className="text-xs text-white/60 mt-1">
            CRM 수신 동의·동적 세그먼트와 연동된 백도화 감성 아트 매거진 이메일 스튜디오입니다.
          </p>
        </div>
        <button
          type="button"
          onClick={loadOverview}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          새로고침
        </button>
      </div>

      {/* 전역 안전 스위치 배너 */}
      {data && (
        <div className="rounded-2xl bg-[#271222] border border-[#C7A97A]/35 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#DFC295] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-[#FAF3E8]">
                발송 안전 제어 상태 — 실제 고객 발송:{' '}
                <span className={data.switches.liveSendingEnabled ? 'text-emerald-300' : 'text-amber-300'}>
                  {data.switches.liveSendingEnabled ? 'ON' : 'OFF (작성·미리보기·승인 주소 테스트 발송만 허용)'}
                </span>
              </p>
              <p className="text-white/65">
                예약 발송 실행기: <strong>{data.switches.schedulerEnabled ? 'ON' : 'OFF (미활성)'}</strong> · 광고성 쿠폰 이메일:{' '}
                <strong>OFF</strong> · Resend 웹훅:{' '}
                <strong>{data.switches.webhookConfigured ? '연동됨' : '미연동 (열람·전달 지표 연동 필요)'}</strong>
              </p>
            </div>
          </div>
          {data.migrationPending && (
            <span className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 font-semibold">
              032번 DB 적용 대기 중
            </span>
          )}
        </div>
      )}

      {toast && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs flex items-center gap-2 border ${
            toast.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-400/40 text-emerald-100'
              : 'bg-rose-950/70 border-rose-400/40 text-rose-100'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast.text}</span>
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-rose-950/60 border border-rose-400/40 p-4 text-sm text-rose-100">
          {error}
        </div>
      )}

      {/* 6개 탭 네비게이션 */}
      <div className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
        {[
          { id: 'dashboard' as TabId, label: '대시보드', icon: BarChart3 },
          { id: 'subscribers' as TabId, label: '구독자 관리', icon: Users },
          { id: 'editor' as TabId, label: '뉴스레터 작성', icon: Edit3 },
          { id: 'templates' as TabId, label: '템플릿 관리', icon: LayoutTemplate },
          { id: 'scheduled' as TabId, label: `예약 발송 (${scheduledCampaigns.length})`, icon: Clock },
          { id: 'history' as TabId, label: '발송 이력', icon: Mail },
        ].map((item) => {
          const Icon = item.icon
          const active = tab === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition ${
                active
                  ? 'bg-[#6E2334] text-[#FAF5EC] border border-[#C7A97A]/60'
                  : 'bg-white/5 text-white/70 hover:bg-white/10 border border-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          )
        })}
      </div>

      {loading && !data ? (
        <div className="py-16 text-center text-sm text-white/60">뉴스레터 스튜디오를 불러오는 중입니다...</div>
      ) : null}

      {/* TAB 1: 대시보드 */}
      {data && tab === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: '전체 구독자', value: `${data.dashboard.totalSubscribers}명` },
              { label: '활성 구독자', value: `${data.dashboard.activeSubscribers}명` },
              { label: '실제 발송 가능 인원', value: `${data.dashboard.deliverableCount}명`, highlight: true },
              { label: '최근 30일 신규 구독', value: `${data.dashboard.newSubscribers30d}명` },
              { label: '구독 해지 / 철회', value: `${data.dashboard.unsubscribedCount}명` },
              { label: '발송 완료 뉴스레터', value: `${data.dashboard.sentCampaignCount}건` },
              { label: '누적 발송 성공 / 실패', value: `${data.dashboard.totalSentCount} / ${data.dashboard.totalFailedCount}` },
              { label: '반송 / 스팸 신고 차단', value: `${data.dashboard.totalBouncedCount} / ${data.dashboard.totalComplainedCount}` },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className={`rounded-2xl p-4 border ${
                  kpi.highlight
                    ? 'bg-[#36162A] border-[#C7A97A]/50'
                    : 'bg-white/[0.04] border-white/10'
                }`}
              >
                <p className="text-[11px] text-white/60">{kpi.label}</p>
                <p className="text-xl font-bold text-white mt-1.5">{kpi.value}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold">새 백도화의 비밀편지 작성하기</h2>
              <p className="text-xs text-white/60 mt-1">
                ROYAL REVERIE 기본 템플릿 5종 중 하나를 선택해 아트워크 이미지·색상·블록을 자유롭게 편집할 수 있습니다.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTab('editor')}
              className="px-5 py-2.5 rounded-xl bg-[#6E2334] hover:bg-[#5A1B29] text-xs font-bold border border-[#C7A97A]/60"
            >
              매거진 편집기 열기
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: 구독자 관리 */}
      {data && tab === 'subscribers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <input
              type="text"
              value={subQuery}
              onChange={(e) => setSubQuery(e.target.value)}
              placeholder="이메일 또는 유입 경로 검색"
              className="flex-1 min-w-[220px] rounded-xl bg-white/5 border border-white/15 px-4 py-2.5 text-xs text-white"
            />
            <select
              value={subStatusFilter}
              onChange={(e) => setSubStatusFilter(e.target.value)}
              className="rounded-xl bg-[#1A0D22] border border-white/15 px-3 py-2.5 text-xs text-white"
            >
              <option value="all">전체 상태</option>
              <option value="active">활성 구독</option>
              <option value="pending_confirmation">이메일 확인 대기</option>
              <option value="unsubscribed">수신 철회</option>
              <option value="bounced">반송 차단</option>
              <option value="complained">스팸 신고 차단</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.03]">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/[0.05] text-white/65 border-b border-white/10">
                <tr>
                  <th className="p-3">이메일</th>
                  <th className="p-3">구분</th>
                  <th className="p-3">상태</th>
                  <th className="p-3">발송 가능</th>
                  <th className="p-3">차단 사유</th>
                  <th className="p-3">유입 경로</th>
                  <th className="p-3">신청일 / 확인일</th>
                  <th className="p-3">정기 재확인 예정</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {filteredSubscribers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-white/50">
                      조건에 해당하는 구독자가 없습니다.
                    </td>
                  </tr>
                ) : (
                  filteredSubscribers.map((s) => (
                    <tr key={`${s.subscriberType}:${s.email}`} className="hover:bg-white/[0.02]">
                      <td className="p-3 font-medium">{s.email}</td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full bg-white/10 text-[11px]">
                          {s.subscriberType === 'member' ? '회원' : '비회원'}
                        </span>
                      </td>
                      <td className="p-3">
                        {NEWSLETTER_SUBSCRIBER_STATUS_LABELS[s.consentStatus as NewsletterSubscriberStatus] ||
                          s.consentStatus}
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            s.deliverable
                              ? 'bg-emerald-500/20 text-emerald-200'
                              : 'bg-rose-500/20 text-rose-200'
                          }`}
                        >
                          {s.deliverable ? '발송 가능' : '발송 차단'}
                        </span>
                      </td>
                      <td className="p-3 text-white/65">{s.blockReason || '-'}</td>
                      <td className="p-3 text-white/65">{s.source || '-'}</td>
                      <td className="p-3 text-white/65">
                        {formatKst(s.subscribedAt)}
                        {s.confirmedAt ? ` / ${formatKst(s.confirmedAt)}` : ''}
                      </td>
                      <td className="p-3 text-white/65">{formatKst(s.nextReconfirmDueAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: ROYAL REVERIE 매거진 편집기 + 실시간 PC/모바일 미리보기 */}
      {data && tab === 'editor' && (
        <div className="space-y-5">
          {/* 임시 저장 초안 목록 (불러오기 · 이어서 편집 · 삭제) */}
          <section className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#DFC295]">
                  임시 저장 목록 ({draftCampaigns.length}건)
                </h2>
                <p className="text-[11px] text-white/60 mt-0.5">
                  임시 저장한 뉴스레터는 DB에 보관되며, 아래 목록에서 언제든 본문·이미지·색상·링크를 그대로 불러와 이어서 편집할 수 있습니다.
                </p>
              </div>
              <button
                type="button"
                onClick={resetEditorToNewDraft}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white"
              >
                <Plus className="w-3.5 h-3.5" />
                새 뉴스레터 작성
              </button>
            </div>

            {draftCampaigns.length === 0 ? (
              <div className="rounded-xl bg-black/20 border border-white/10 px-4 py-3 text-xs text-white/50">
                아직 임시 저장된 초안이 없습니다. 아래에서 작성 후 <strong>[임시 저장]</strong>을 누르면 이곳에 자동 표시됩니다.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {draftCampaigns.map((c) => {
                  const isEditing = editingCampaignId === c.id
                  return (
                    <div
                      key={c.id}
                      className={`rounded-xl p-3.5 border flex flex-col justify-between gap-2.5 transition ${
                        isEditing
                          ? 'bg-[#36162A]/80 border-[#C7A97A]/70'
                          : 'bg-black/25 border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-white truncate">{c.internal_title}</p>
                          {isEditing && (
                            <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#C7A97A]/20 text-[#DFC295] text-[10px] font-bold">
                              편집 중
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-white/65 truncate">{c.subject}</p>
                        <p className="text-[10px] text-white/45">
                          저장 시각: {formatKst(c.updated_at || c.created_at)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => loadCampaignToEditor(c, false)}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#6E2334] hover:bg-[#5A1B29] text-white text-[11px] font-bold border border-[#C7A97A]/40"
                        >
                          <Edit3 className="w-3 h-3" />
                          이어서 편집
                        </button>
                        <button
                          type="button"
                          disabled={deletingCampaignId === c.id}
                          onClick={() => handleDeleteCampaign(c)}
                          className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-[11px] font-bold border border-rose-400/25 disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          삭제
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* 왼쪽: 편집 패널 */}
          <div className="xl:col-span-6 space-y-5">
            {/* 기본 정보 */}
            <section className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#DFC295]">1. 뉴스레터 기본 정보</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-white/65 mb-1">내부 관리용 제목 *</label>
                  <input
                    value={internalTitle}
                    onChange={(e) => setInternalTitle(e.target.value)}
                    className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-white/65 mb-1">발신자 이름</label>
                  <input
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-white/65 mb-1">
                  이메일 발송 제목 * <span className="text-[#DFC295]">(광고성 발송 시 ‘(광고)’ 자동 표기)</span>
                </label>
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-white/65 mb-1">프리헤더 문구</label>
                  <input
                    value={preheader}
                    onChange={(e) => setPreheader(e.target.value)}
                    className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-white/65 mb-1">UTM 캠페인 식별자 (영문/숫자)</label>
                  <input
                    value={utmCampaign}
                    onChange={(e) => setUtmCampaign(e.target.value)}
                    className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs"
                  />
                </div>
              </div>
            </section>

            {/* ROYAL REVERIE 아트워크 이미지 & 색상 테마 */}
            <section className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#DFC295]">2. ROYAL REVERIE 아트워크 & 색상 테마</h2>
                <button
                  type="button"
                  onClick={() => setTheme({ ...ROYAL_REVERIE_DEFAULT_THEME })}
                  className="text-[11px] text-white/60 hover:text-white underline"
                >
                  기본 색상 복원
                </button>
              </div>

              {/* 상단 브랜드 배너 & 대표 이미지 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-black/20 border border-white/10 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold">상단 브랜드 배너 이미지</span>
                    <button
                      type="button"
                      onClick={() => setImagePickerTarget({ kind: 'banner' })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#6E2334] text-[11px] font-bold"
                    >
                      <ImageIcon className="w-3 h-3" />
                      업로드/선택
                    </button>
                  </div>
                  <input
                    value={theme.bannerImageUrl}
                    onChange={(e) => setTheme({ ...theme, bannerImageUrl: e.target.value })}
                    placeholder="비워두면 기본 플럼·골드 텍스트 헤더 표시"
                    className="w-full rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5 text-[11px]"
                  />
                  <input
                    value={theme.bannerImageAlt}
                    onChange={(e) => setTheme({ ...theme, bannerImageAlt: e.target.value })}
                    placeholder="배너 대체 텍스트"
                    className="w-full rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5 text-[11px]"
                  />
                </div>

                <div className="rounded-xl bg-black/20 border border-white/10 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold">매거진 메인 대표 이미지</span>
                    <button
                      type="button"
                      onClick={() => setImagePickerTarget({ kind: 'hero' })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#6E2334] text-[11px] font-bold"
                    >
                      <ImageIcon className="w-3 h-3" />
                      업로드/선택
                    </button>
                  </div>
                  <input
                    value={theme.heroImageUrl}
                    onChange={(e) => setTheme({ ...theme, heroImageUrl: e.target.value })}
                    placeholder="대표 작품 이미지 URL"
                    className="w-full rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5 text-[11px]"
                  />
                  <input
                    value={theme.heroImageLink}
                    onChange={(e) => setTheme({ ...theme, heroImageLink: e.target.value })}
                    placeholder="클릭 시 연결 링크 (선택)"
                    className="w-full rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5 text-[11px]"
                  />
                </div>
              </div>

              {/* 색상 피커 8종 + 여백 */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px]">
                {[
                  { key: 'outerBgColor' as const, label: '바깥 배경' },
                  { key: 'cardBgColor' as const, label: '본문 배경' },
                  { key: 'headerBgColor' as const, label: '헤더 배경' },
                  { key: 'titleColor' as const, label: '제목 색상' },
                  { key: 'bodyColor' as const, label: '본문 색상' },
                  { key: 'ctaBgColor' as const, label: 'CTA 배경' },
                  { key: 'ctaTextColor' as const, label: 'CTA 글자' },
                  { key: 'accentGoldColor' as const, label: '골드 포인트' },
                ].map((c) => (
                  <label key={c.key} className="flex items-center gap-2 bg-black/20 border border-white/10 rounded-lg px-2 py-1.5">
                    <input
                      type="color"
                      value={theme[c.key]}
                      onChange={(e) => setTheme({ ...theme, [c.key]: e.target.value })}
                      className="w-5 h-5 rounded cursor-pointer bg-transparent border-0"
                    />
                    <span className="truncate">{c.label}</span>
                  </label>
                ))}
              </div>

              <div className="flex items-center gap-3 text-xs">
                <span className="text-white/65">여백 밀도:</span>
                {(['compact', 'normal', 'spacious'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setTheme({ ...theme, contentPadding: p })}
                    className={`px-3 py-1 rounded-lg border text-[11px] ${
                      theme.contentPadding === p
                        ? 'bg-[#6E2334] border-[#C7A97A]'
                        : 'bg-white/5 border-white/10 text-white/70'
                    }`}
                  >
                    {p === 'compact' ? '조밀' : p === 'normal' ? '기본' : '여유롭게'}
                  </button>
                ))}
              </div>
            </section>

            {/* 블록 편집기 */}
            <section className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#DFC295]">3. 본문 블록 편집 ({blocks.length}개)</h2>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['heading', '제목'],
                      ['paragraph', '본문'],
                      ['image', '이미지'],
                      ['quote', '인용문'],
                      ['cta', 'CTA'],
                      ['product', '상품카드'],
                      ['divider', '구분선'],
                    ] as Array<[NewsletterBlockType, string]>
                  ).map(([t, label]) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setBlocks((prev) => [...prev, makeBlock(t)])}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold"
                    >
                      <Plus className="w-3 h-3" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                {blocks.map((block, idx) => (
                  <div key={block.id} className="rounded-xl bg-black/25 border border-white/10 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-[#DFC295] uppercase">
                        #{idx + 1} {block.type}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveBlock(idx, -1)}
                          className="p-1 rounded bg-white/5 hover:bg-white/15"
                          title="위로 이동"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveBlock(idx, 1)}
                          className="p-1 rounded bg-white/5 hover:bg-white/15"
                          title="아래로 이동"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setBlocks((prev) => prev.filter((b) => b.id !== block.id))}
                          className="p-1 rounded bg-rose-500/20 hover:bg-rose-500/35 text-rose-200"
                          title="블록 삭제"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {block.type === 'heading' && (
                      <div className="space-y-2">
                        <input
                          value={block.eyebrow || ''}
                          onChange={(e) => updateBlock(block.id, { eyebrow: e.target.value })}
                          placeholder="상단 영문 배지 (선택)"
                          className="w-full rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                        />
                        <input
                          value={block.title || ''}
                          onChange={(e) => updateBlock(block.id, { title: e.target.value })}
                          placeholder="메인 제목"
                          className="w-full rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                        />
                        <input
                          value={block.subtitle || ''}
                          onChange={(e) => updateBlock(block.id, { subtitle: e.target.value })}
                          placeholder="부제 (선택)"
                          className="w-full rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                        />
                      </div>
                    )}

                    {block.type === 'paragraph' && (
                      <textarea
                        rows={4}
                        value={block.text || ''}
                        onChange={(e) => updateBlock(block.id, { text: e.target.value })}
                        placeholder="본문 내용을 입력하세요"
                        className="w-full rounded-lg bg-white/5 border border-white/10 px-3 py-2 text-xs leading-relaxed"
                      />
                    )}

                    {block.type === 'image' && (
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <input
                            value={block.imageUrl || ''}
                            onChange={(e) => updateBlock(block.id, { imageUrl: e.target.value })}
                            placeholder="이미지 URL"
                            className="flex-1 rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => setImagePickerTarget({ kind: 'block_image', blockId: block.id })}
                            className="px-3 py-1.5 rounded-lg bg-[#6E2334] text-[11px] font-bold shrink-0"
                          >
                            업로드/선택
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            value={block.imageAlt || ''}
                            onChange={(e) => updateBlock(block.id, { imageAlt: e.target.value })}
                            placeholder="대체 텍스트 (필수 권장)"
                            className="rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                          />
                          <input
                            value={block.imageLink || ''}
                            onChange={(e) => updateBlock(block.id, { imageLink: e.target.value })}
                            placeholder="클릭 링크 (선택)"
                            className="rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                          />
                        </div>
                        <input
                          value={block.imageCaption || ''}
                          onChange={(e) => updateBlock(block.id, { imageCaption: e.target.value })}
                          placeholder="이미지 설명 캡션 (선택)"
                          className="w-full rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                        />
                      </div>
                    )}

                    {block.type === 'quote' && (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={block.quoteText || ''}
                          onChange={(e) => updateBlock(block.id, { quoteText: e.target.value })}
                          placeholder="인용문"
                          className="w-full rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                        />
                        <input
                          value={block.quoteAuthor || ''}
                          onChange={(e) => updateBlock(block.id, { quoteAuthor: e.target.value })}
                          placeholder="출처 / 저자 (선택)"
                          className="w-full rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                        />
                      </div>
                    )}

                    {block.type === 'cta' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          value={block.ctaLabel || ''}
                          onChange={(e) => updateBlock(block.id, { ctaLabel: e.target.value })}
                          placeholder="버튼 문구"
                          className="rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                        />
                        <input
                          value={block.ctaUrl || ''}
                          onChange={(e) => updateBlock(block.id, { ctaUrl: e.target.value })}
                          placeholder="연결 URL"
                          className="rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                        />
                      </div>
                    )}

                    {block.type === 'product' && (
                      <div className="space-y-2">
                        <select
                          value={block.productId || ''}
                          onChange={(e) => {
                            const prod = data.products.find((p) => p.id === e.target.value)
                            if (!prod) return
                            const pathPrefix = prod.productType === 'digital_report' ? '/reports/' : '/shop/'
                            updateBlock(block.id, {
                              productId: prod.id,
                              productName: prod.name,
                              productPriceText: `${prod.price.toLocaleString('ko-KR')}원`,
                              productImageUrl: prod.thumbnailUrl,
                              productImageAlt: prod.name,
                              productUrl: `https://www.baekdohwa.com${pathPrefix}${prod.slug}`,
                            })
                          }}
                          className="w-full rounded-lg bg-[#1A0D22] border border-white/15 px-3 py-1.5 text-xs"
                        >
                          <option value="">등록된 상품에서 자동 불러오기...</option>
                          {data.products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.price.toLocaleString('ko-KR')}원)
                            </option>
                          ))}
                        </select>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            value={block.productName || ''}
                            onChange={(e) => updateBlock(block.id, { productName: e.target.value })}
                            placeholder="상품명"
                            className="rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                          />
                          <input
                            value={block.productPriceText || ''}
                            onChange={(e) => updateBlock(block.id, { productPriceText: e.target.value })}
                            placeholder="가격 표시"
                            className="rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                          />
                        </div>
                        <div className="flex gap-2">
                          <input
                            value={block.productImageUrl || ''}
                            onChange={(e) => updateBlock(block.id, { productImageUrl: e.target.value })}
                            placeholder="상품 이미지 URL (수동 교체 가능)"
                            className="flex-1 rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => setImagePickerTarget({ kind: 'block_product', blockId: block.id })}
                            className="px-3 py-1.5 rounded-lg bg-[#6E2334] text-[11px] font-bold shrink-0"
                          >
                            이미지 교체
                          </button>
                        </div>
                        <input
                          value={block.productSummary || ''}
                          onChange={(e) => updateBlock(block.id, { productSummary: e.target.value })}
                          placeholder="상품 소개 문구"
                          className="w-full rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs"
                        />
                      </div>
                    )}

                    {block.type === 'divider' && (
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-white/60">구분선 여백:</span>
                        {(['sm', 'md', 'lg'] as const).map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            onClick={() => updateBlock(block.id, { dividerSpacing: sp })}
                            className={`px-2.5 py-1 rounded border text-[11px] ${
                              block.dividerSpacing === sp
                                ? 'bg-[#6E2334] border-[#C7A97A]'
                                : 'bg-white/5 border-white/10'
                            }`}
                          >
                            {sp.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* 발송 대상 설정 & 실시간 검증 */}
            <section className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#DFC295]">4. 발송 대상 세그먼트 & 동의 검증</h2>
                <button
                  type="button"
                  disabled={evaluatingAudience}
                  onClick={handleEvaluateAudience}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold"
                >
                  {evaluatingAudience ? '계산 중...' : '실제 발송 가능 인원 검증'}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={targetType}
                  onChange={(e) => setTargetType(e.target.value as any)}
                  className="rounded-xl bg-[#1A0D22] border border-white/15 px-3 py-2 text-xs"
                >
                  <option value="all_active">전체 유효 구독자 (회원+비회원)</option>
                  <option value="crm_segment">CRM 동적 세그먼트 선택</option>
                  <option value="tag">특정 고객 태그</option>
                  <option value="product">특정 상품 유형 구매 고객</option>
                </select>

                {targetType === 'crm_segment' && (
                  <select
                    value={targetSegmentId}
                    onChange={(e) => setTargetSegmentId(e.target.value)}
                    className="rounded-xl bg-[#1A0D22] border border-white/15 px-3 py-2 text-xs"
                  >
                    <option value="">세그먼트 선택...</option>
                    {data.segments.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
                {targetType === 'tag' && (
                  <select
                    value={targetTagId}
                    onChange={(e) => setTargetTagId(e.target.value)}
                    className="rounded-xl bg-[#1A0D22] border border-white/15 px-3 py-2 text-xs"
                  >
                    <option value="">태그 선택...</option>
                    {data.tags.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                )}
                {targetType === 'product' && (
                  <select
                    value={targetProductCategory}
                    onChange={(e) => setTargetProductCategory(e.target.value)}
                    className="rounded-xl bg-[#1A0D22] border border-white/15 px-3 py-2 text-xs"
                  >
                    <option value="digital_report">선천코드 리포트 구매 고객</option>
                    <option value="digital_ebook">전자책·번들 구매 고객</option>
                    <option value="physical">실물 상품 구매 고객</option>
                  </select>
                )}
              </div>

              {audiencePreview && (
                <div className="rounded-xl bg-black/25 border border-[#C7A97A]/30 p-3 text-xs space-y-1.5">
                  <p>
                    후보 <strong>{audiencePreview.totalCandidates}명</strong> → 실제 발송 가능{' '}
                    <strong className="text-emerald-300">{audiencePreview.eligibleCount}명</strong> · 제외{' '}
                    <strong className="text-amber-300">{audiencePreview.excludedCount}명</strong>
                  </p>
                  {Object.keys(audiencePreview.exclusionBreakdown).length > 0 && (
                    <p className="text-[11px] text-white/65">
                      제외 사유:{' '}
                      {Object.entries(audiencePreview.exclusionBreakdown)
                        .map(([k, v]) => `${k} ${v}건`)
                        .join(' · ')}
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* 저장 · 예약 · 테스트 발송 */}
            <section className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-4">
              <h2 className="text-sm font-bold text-[#DFC295]">5. 저장 · 예약 · 승인 주소 테스트 발송</h2>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSaveCampaign('draft')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#6E2334] hover:bg-[#5A1B29] text-xs font-bold border border-[#C7A97A]/60"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? '저장 중...' : '임시 저장'}
                </button>
                <div className="flex items-center gap-2">
                  <input
                    type="datetime-local"
                    value={scheduledAtInput}
                    onChange={(e) => setScheduledAtInput(e.target.value)}
                    className="rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveCampaign('schedule')}
                    className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold"
                  >
                    예약 저장 (KST)
                  </button>
                </div>
              </div>

              {/* 테스트 발송 */}
              <div className="pt-3 border-t border-white/10 space-y-2">
                <p className="text-[11px] text-white/65">
                  테스트 발송 (승인된 관리자 본인 이메일:{' '}
                  <strong className="text-[#DFC295]">{data.adminEmail || '로그인 계정 확인 필요'}</strong>)
                </p>
                <div className="flex gap-2">
                  <input
                    type="email"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    placeholder="승인된 관리자 이메일"
                    className="flex-1 rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={sendingTest}
                    onClick={handleSendTest}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 text-xs font-bold disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {sendingTest ? '발송 중...' : '테스트 발송'}
                  </button>
                </div>
                {!editingCampaignId && (
                  <p className="text-[11px] text-amber-200/80">
                    ※ 테스트 발송 전에 위 [임시 저장]을 먼저 누르거나 상단 [임시 저장 목록]에서 초안을 불러와 주세요.
                  </p>
                )}
                {testSendResult && (
                  <div
                    className={`rounded-xl px-3.5 py-2.5 text-xs border space-y-1 ${
                      testSendResult.type === 'ok'
                        ? 'bg-emerald-950/60 border-emerald-400/40 text-emerald-100'
                        : 'bg-rose-950/70 border-rose-400/40 text-rose-100'
                    }`}
                  >
                    <p className="font-semibold">{testSendResult.text}</p>
                    {testSendResult.providerMessageId && (
                      <p className="text-[11px] text-emerald-200/80 font-mono">
                        Resend 발송 ID: {testSendResult.providerMessageId}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* 사용자 지정 템플릿 저장 */}
              <div className="pt-3 border-t border-white/10 flex gap-2">
                <input
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                  placeholder="현재 디자인을 새 템플릿 이름으로 저장"
                  className="flex-1 rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={handleSaveAsCustomTemplate}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold"
                >
                  템플릿으로 저장
                </button>
              </div>
            </section>
          </div>

          {/* 오른쪽: PC / 모바일 실시간 이메일 미리보기 */}
          <div className="xl:col-span-6 sticky top-6 space-y-3">
            <div className="flex items-center justify-between rounded-2xl bg-white/[0.04] border border-white/10 px-4 py-3">
              <div>
                <p className="text-xs font-bold text-[#DFC295]">실시간 이메일 미리보기</p>
                <p className="text-[11px] text-white/60 mt-0.5 truncate max-w-md">
                  제목: {renderedPreview.subject}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('pc')}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold ${
                    previewDevice === 'pc' ? 'bg-[#6E2334] text-white' : 'bg-white/5 text-white/60'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" /> PC
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold ${
                    previewDevice === 'mobile' ? 'bg-[#6E2334] text-white' : 'bg-white/5 text-white/60'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" /> 모바일
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-[#1A0F1D] border border-white/10 p-4 flex justify-center overflow-x-auto">
              <iframe
                title="뉴스레터 미리보기"
                srcDoc={renderedPreview.html}
                sandbox="allow-same-origin"
                style={{
                  width: previewDevice === 'mobile' ? '375px' : '100%',
                  minHeight: '780px',
                  borderRadius: '14px',
                  background: '#F3ECE2',
                  border: '1px solid rgba(199,169,122,0.3)',
                }}
              />
            </div>
          </div>
        </div>
        </div>
      )}

      {/* TAB 4: 템플릿 관리 */}
      {data && tab === 'templates' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-sm font-bold text-[#DFC295] mb-3">ROYAL REVERIE 기본 제공 프리셋 5종 (수정·복제 가능)</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {DEFAULT_NEWSLETTER_PRESETS.map((p) => (
                <div key={p.key} className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#6E2334]/60 border border-[#C7A97A]/40 text-[11px] font-bold text-[#FAF3E8]">
                      {p.badge}
                    </span>
                    <h3 className="text-base font-bold">{p.name}</h3>
                    <p className="text-xs text-white/65 leading-relaxed">{p.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => applyPresetToEditor(p)}
                    className="w-full py-2.5 rounded-xl bg-[#6E2334] hover:bg-[#5A1B29] text-xs font-bold border border-[#C7A97A]/50"
                  >
                    이 프리셋으로 작성하기
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h2 className="text-sm font-bold text-[#DFC295] mb-3">
              사용자 지정 템플릿 ({data.customTemplates.length}개)
            </h2>
            {data.customTemplates.length === 0 ? (
              <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-8 text-center text-xs text-white/50">
                저장된 사용자 지정 템플릿이 없습니다. 편집기에서 원하는 디자인을 만든 뒤 [템플릿으로 저장]을 눌러 보세요.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {data.customTemplates.map((t) => (
                  <div key={t.id} className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold">{t.name}</h3>
                        <p className="text-[11px] text-white/50 mt-0.5">{formatKst(t.created_at)}</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await authFetch(`/api/admin/newsletter/templates/${t.id}`, { method: 'DELETE' })
                          loadOverview()
                        }}
                        className="p-1.5 rounded-lg bg-rose-500/20 text-rose-200 hover:bg-rose-500/35"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        applyPresetToEditor({
                          key: t.base_preset_key,
                          name: t.name,
                          theme: t.theme,
                          blocks: t.blocks,
                        })
                      }
                      className="w-full py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold"
                    >
                      편집기에 불러오기
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: 예약 발송 */}
      {data && tab === 'scheduled' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-amber-500/10 border border-amber-400/30 p-4 text-xs text-amber-100">
            현재 예약 발송 자동 실행기 스위치는 <strong>OFF</strong> 상태입니다. 예약 일정은 KST 기준으로 안전하게 보관·수정·취소할 수 있으며, 실제 고객 자동 발송은 대표자 승인 후 활성화됩니다.
          </div>
          {scheduledCampaigns.length === 0 ? (
            <div className="rounded-2xl bg-white/[0.03] border border-white/10 p-10 text-center text-xs text-white/50">
              예약 대기 중인 뉴스레터가 없습니다.
            </div>
          ) : (
            <div className="space-y-3">
              {scheduledCampaigns.map((c) => (
                <div key={c.id} className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold">{c.internal_title}</p>
                    <p className="text-xs text-white/65 mt-0.5">제목: {c.subject}</p>
                    <p className="text-[11px] text-[#DFC295] mt-1">예약 일시(KST): {formatKst(c.scheduled_at)}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => loadCampaignToEditor(c, false)}
                      className="px-3 py-1.5 rounded-lg bg-white/10 text-xs font-bold"
                    >
                      수정
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await authFetch(`/api/admin/newsletter/campaigns/${c.id}`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ action: 'cancel_schedule' }),
                        })
                        loadOverview()
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-200 text-xs font-bold"
                    >
                      예약 취소
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: 발송 이력 및 성과 */}
      {data && tab === 'history' && (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.03]">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/[0.05] text-white/65 border-b border-white/10">
                <tr>
                  <th className="p-3">관리 제목 / 이메일 제목</th>
                  <th className="p-3">상태</th>
                  <th className="p-3">발송 / 전달 / 실패</th>
                  <th className="p-3">반송 / 열람(참고) / 클릭</th>
                  <th className="p-3">수신 거부</th>
                  <th className="p-3">작성일</th>
                  <th className="p-3">작업</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {data.campaigns.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-white/50">
                      아직 작성된 뉴스레터가 없습니다.
                    </td>
                  </tr>
                ) : (
                  data.campaigns.map((c) => (
                    <tr key={c.id} className="hover:bg-white/[0.02]">
                      <td className="p-3">
                        <p className="font-bold">{c.internal_title}</p>
                        <p className="text-[11px] text-white/55">{c.subject}</p>
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full bg-white/10 text-[11px]">
                          {NEWSLETTER_CAMPAIGN_STATUS_LABELS[c.status] || c.status}
                        </span>
                      </td>
                      <td className="p-3">
                        {c.sent_count} / {data.switches.webhookConfigured ? c.delivered_count : '연동 필요'} / {c.failed_count}
                      </td>
                      <td className="p-3 text-white/70">
                        {data.switches.webhookConfigured
                          ? `${c.bounced_count} / ${c.opened_count} / ${c.clicked_count}`
                          : '웹훅 연동 필요'}
                      </td>
                      <td className="p-3">{c.unsubscribed_count}</td>
                      <td className="p-3 text-white/60">{formatKst(c.created_at)}</td>
                      <td className="p-3">
                        <div className="flex gap-1.5">
                          {c.status !== 'sent' && c.status !== 'sending' && (
                            <button
                              type="button"
                              onClick={() => loadCampaignToEditor(c, false)}
                              className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px]"
                            >
                              편집
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => loadCampaignToEditor(c, true)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px]"
                          >
                            <Copy className="w-3 h-3" /> 복제
                          </button>
                          {c.status !== 'sent' && c.status !== 'sending' && (
                            <button
                              type="button"
                              disabled={deletingCampaignId === c.id}
                              onClick={() => handleDeleteCampaign(c)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-[11px] disabled:opacity-50"
                            >
                              <Trash2 className="w-3 h-3" /> 삭제
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-white/50">
            ※ 이메일 열람 지표는 Apple Mail Privacy Protection 등 이메일 클라이언트의 개인정보 보호 기능으로 인해 실제와 다를 수 있으므로 참고 지표로만 활용하세요.
          </p>
        </div>
      )}

      {/* 이미지 업로드 / 기존 이미지 재사용 모달 */}
      {imagePickerTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-3xl bg-[#1E1026] border border-[#C7A97A]/40 p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#FAF3E8]">아트워크 이미지 업로드 및 재사용</h3>
              <button
                type="button"
                onClick={() => setImagePickerTarget(null)}
                className="text-xs text-white/60 hover:text-white"
              >
                닫기 ✕
              </button>
            </div>

            <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#C7A97A]/40 bg-white/[0.03] p-6 cursor-pointer hover:bg-white/[0.06]">
              <Upload className="w-6 h-6 text-[#DFC295]" />
              <span className="text-xs font-bold">
                {uploadingImage ? '업로드 중...' : '새 이미지 파일 선택 (JPG, PNG, WebP · 최대 2MB)'}
              </span>
              <span className="text-[11px] text-white/55">원본 비율을 유지하여 이메일 폭(620px)에 맞춰 표시됩니다.</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                disabled={uploadingImage}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handleUploadImageFile(f)
                }}
              />
            </label>

            <div className="space-y-2">
              <p className="text-xs font-bold text-[#DFC295]">기존 업로드된 아트워크 재사용 ({uploadedImages.length}개)</p>
              {uploadedImages.length === 0 ? (
                <p className="text-xs text-white/50 py-4 text-center">아직 업로드된 뉴스레터 이미지가 없습니다.</p>
              ) : (
                <div className="grid grid-cols-3 gap-2.5">
                  {uploadedImages.map((img) => (
                    <button
                      key={img.url}
                      type="button"
                      onClick={() => applyImageUrlToTarget(img.url)}
                      className="group rounded-xl overflow-hidden border border-white/15 hover:border-[#C7A97A] bg-black/30 text-left"
                    >
                      <img src={img.url} alt={img.name} className="w-full h-24 object-cover" />
                      <p className="p-1.5 text-[10px] truncate text-white/70">{img.name}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
