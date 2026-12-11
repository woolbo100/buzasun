'use client'

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FileArchive,
  FileImage,
  FileText,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Upload,
} from 'lucide-react'

const MAX_ASSET_BYTES = 50 * 1024 * 1024
const ALLOWED_EXTS = ['pdf', 'zip', 'png', 'jpg', 'jpeg', 'webp']
const PREVIEWABLE_EXTS = new Set(['pdf', 'png', 'jpg', 'jpeg', 'webp'])
const FILE_INPUT_ACCEPT = '.pdf,.zip,.png,.jpg,.jpeg,.webp,application/pdf,application/zip,image/png,image/jpeg,image/webp'

export interface DeliveryAssetVersionItem {
  id: string
  asset_id: string
  version_no: number
  storage_path: string
  file_ext: string
  mime_type: string
  file_size_bytes: number
  uploaded_at: string
  note: string | null
}

export interface DeliveryAssetItem {
  id: string
  owner_type: 'ebook' | 'report'
  display_name: string
  sort_order: number
  is_active: boolean
  current_version_no: number
  storage_path: string | null
  file_ext: string | null
  mime_type: string | null
  file_size_bytes: number | null
  uploaded_at: string | null
  versions?: DeliveryAssetVersionItem[]
}

interface DeliveryAssetsManagerProps {
  ownerType: 'ebook' | 'report'
  ownerId: string // ebook이면 productId, report이면 orderId
  disabled?: boolean
  disabledMessage?: string
  title?: string
  subtitle?: string
}

function formatBytes(bytes?: number | null) {
  if (!bytes || bytes <= 0) return '-'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function getExtFromName(name: string) {
  const idx = name.lastIndexOf('.')
  if (idx <= 0 || idx === name.length - 1) return ''
  return name.slice(idx + 1).toLowerCase()
}

function renderFileIcon(ext?: string | null) {
  const clean = (ext || '').toLowerCase()
  if (clean === 'zip') return <FileArchive className="w-4 h-4 text-amber-300 shrink-0" />
  if (['png', 'jpg', 'jpeg', 'webp'].includes(clean)) {
    return <FileImage className="w-4 h-4 text-sky-300 shrink-0" />
  }
  return <FileText className="w-4 h-4 text-accent-gold shrink-0" />
}

export default function DeliveryAssetsManager({
  ownerType,
  ownerId,
  disabled = false,
  disabledMessage,
  title = '추가 제공 파일 관리 (부록 · 증정 자료 · 오행카드 등)',
  subtitle = 'PDF · ZIP · PNG · JPG · WEBP 지원 (파일당 최대 50MB). 기존 본편 PDF는 유지되며 추가 파일만 독립적으로 관리합니다.',
}: DeliveryAssetsManagerProps) {
  const [assets, setAssets] = useState<DeliveryAssetItem[]>([])
  const [featureEnabled, setFeatureEnabled] = useState(true)
  const [loading, setLoading] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // 신규 추가 폼
  const [newDisplayName, setNewDisplayName] = useState('')
  const [newSortOrder, setNewSortOrder] = useState('10')
  const [newNote, setNewNote] = useState('')
  const [newFile, setNewFile] = useState<File | null>(null)
  const [isAdding, setIsAdding] = useState(false)
  const [addProgress, setAddProgress] = useState(0)
  const [addStatusText, setAddStatusText] = useState('')

  // 개별 파일 메타 수정 / 교체 / 미리보기 / 이력 펼침
  const [editMap, setEditMap] = useState<Record<string, { displayName: string; sortOrder: string }>>({})
  const [savingMetaId, setSavingMetaId] = useState<string | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [previewingKey, setPreviewingKey] = useState<string | null>(null)
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null)

  // 교체 대상
  const [replacingAssetId, setReplacingAssetId] = useState<string | null>(null)
  const [replaceFile, setReplaceFile] = useState<File | null>(null)
  const [replaceNote, setReplaceNote] = useState('')
  const [isReplacing, setIsReplacing] = useState(false)

  const authFetch = useCallback(async (url: string, init?: RequestInit) => {
    const {
      data: { session },
    } = await supabase.auth.getSession()
    const token = session?.access_token
    return fetch(url, {
      ...init,
      cache: 'no-store',
      headers: {
        ...(init?.headers || {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    })
  }, [])

  const listEndpoint =
    ownerType === 'ebook'
      ? `/api/admin/ebooks/assets?productId=${encodeURIComponent(ownerId)}`
      : `/api/admin/reports/${encodeURIComponent(ownerId)}/assets`

  const patchEndpoint =
    ownerType === 'ebook'
      ? '/api/admin/ebooks/assets'
      : `/api/admin/reports/${encodeURIComponent(ownerId)}/assets`

  const uploadUrlEndpoint =
    ownerType === 'ebook'
      ? '/api/admin/ebooks/assets/upload-url'
      : `/api/admin/reports/${encodeURIComponent(ownerId)}/assets/upload-url`

  const commitEndpoint =
    ownerType === 'ebook'
      ? '/api/admin/ebooks/assets/commit'
      : `/api/admin/reports/${encodeURIComponent(ownerId)}/assets/commit`

  const fetchAssets = useCallback(async () => {
    if (!ownerId || disabled) {
      setAssets([])
      return
    }
    try {
      setLoading(true)
      const res = await authFetch(listEndpoint)
      const data = await res.json()
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || data?.message || '추가 파일 목록을 불러오지 못했습니다.')
      }
      if (data.enabled === false) {
        setFeatureEnabled(false)
        setAssets([])
        return
      }
      setFeatureEnabled(true)
      const list = (data.assets || []) as DeliveryAssetItem[]
      setAssets(list)
      const nextEdit: Record<string, { displayName: string; sortOrder: string }> = {}
      for (const a of list) {
        nextEdit[a.id] = { displayName: a.display_name, sortOrder: String(a.sort_order) }
      }
      setEditMap(nextEdit)
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || '추가 파일 목록 조회 오류' })
    } finally {
      setLoading(false)
    }
  }, [authFetch, disabled, listEndpoint, ownerId])

  useEffect(() => {
    setFeedback(null)
    setReplacingAssetId(null)
    setReplaceFile(null)
    setReplaceNote('')
    fetchAssets()
  }, [fetchAssets])

  const uploadAndCommit = async (params: {
    file: File
    displayName: string
    sortOrder: number
    isActive: boolean
    assetId?: string | null
    expectedVersionNo: number
    note?: string
    onProgress?: (pct: number, text: string) => void
  }) => {
    const ext = getExtFromName(params.file.name)
    if (!ALLOWED_EXTS.includes(ext)) {
      throw new Error('PDF, ZIP, PNG, JPG, JPEG, WEBP 파일만 업로드할 수 있습니다.')
    }
    if (params.file.size <= 0 || params.file.size > MAX_ASSET_BYTES) {
      throw new Error('파일 크기는 1바이트 이상 50MB 이하여야 합니다.')
    }

    params.onProgress?.(15, '1/3 보안 업로드 URL 발급 중...')
    const urlRes = await authFetch(uploadUrlEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(ownerType === 'ebook' ? { productId: ownerId } : {}),
        assetId: params.assetId || null,
        displayName: params.displayName,
        fileName: params.file.name,
        mimeType: params.file.type || '',
        fileSizeBytes: params.file.size,
        expectedVersionNo: params.expectedVersionNo,
      }),
    })
    const urlData = await urlRes.json()
    if (!urlRes.ok || !urlData?.ok) {
      throw new Error(urlData?.error || urlData?.message || '업로드 URL 발급에 실패했습니다.')
    }

    params.onProgress?.(50, '2/3 비공개 저장소로 파일 업로드 중...')
    const { error: uploadErr } = await supabase.storage
      .from(urlData.bucket)
      .uploadToSignedUrl(urlData.storagePath, urlData.token, params.file, {
        contentType: urlData.mimeType,
        upsert: false,
      })
    if (uploadErr) {
      throw new Error(`Storage 업로드 실패: ${uploadErr.message}`)
    }

    params.onProgress?.(82, '3/3 파일 구조·무결성 자동 검증 및 등록 중...')
    const commitRes = await authFetch(commitEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(ownerType === 'ebook' ? { productId: ownerId } : {}),
        assetId: urlData.assetId,
        displayName: params.displayName,
        sortOrder: params.sortOrder,
        isActive: params.isActive,
        storagePath: urlData.storagePath,
        fileExt: urlData.fileExt,
        mimeType: urlData.mimeType,
        nextVersionNumber: urlData.nextVersionNumber,
        expectedVersionNo: urlData.expectedVersionNo,
        uploadTicket: urlData.uploadTicket,
        note: params.note?.trim() || null,
      }),
    })
    const commitData = await commitRes.json()
    if (!commitRes.ok || !commitData?.ok) {
      throw new Error(commitData?.error || commitData?.message || '추가 파일 등록에 실패했습니다.')
    }
    params.onProgress?.(100, '등록 완료!')
    return commitData
  }

  const handleAddAsset = async () => {
    if (!newFile) {
      setFeedback({ type: 'error', text: '업로드할 파일을 선택해주세요.' })
      return
    }
    const cleanName = newDisplayName.trim() || newFile.name.replace(/\.[^.]+$/, '')
    const parsedSort = Number(newSortOrder)
    if (!Number.isInteger(parsedSort) || parsedSort < 0) {
      setFeedback({ type: 'error', text: '노출 순서는 0 이상의 정수로 입력해주세요.' })
      return
    }

    try {
      setIsAdding(true)
      setFeedback(null)
      await uploadAndCommit({
        file: newFile,
        displayName: cleanName,
        sortOrder: parsedSort,
        isActive: true,
        assetId: null,
        expectedVersionNo: 0,
        note: newNote,
        onProgress: (pct, text) => {
          setAddProgress(pct)
          setAddStatusText(text)
        },
      })
      setNewDisplayName('')
      setNewNote('')
      setNewFile(null)
      setNewSortOrder(String((assets.length + 2) * 10))
      setFeedback({ type: 'success', text: `추가 파일 "${cleanName}" 등록이 완료되었습니다.` })
      await fetchAssets()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || '추가 파일 등록 중 오류가 발생했습니다.' })
    } finally {
      setIsAdding(false)
      setAddProgress(0)
      setAddStatusText('')
    }
  }

  const handleReplaceAsset = async (asset: DeliveryAssetItem) => {
    if (!replaceFile) {
      setFeedback({ type: 'error', text: '교체할 새 파일을 선택해주세요.' })
      return
    }
    try {
      setIsReplacing(true)
      setFeedback(null)
      await uploadAndCommit({
        file: replaceFile,
        displayName: editMap[asset.id]?.displayName?.trim() || asset.display_name,
        sortOrder: Number(editMap[asset.id]?.sortOrder ?? asset.sort_order),
        isActive: asset.is_active,
        assetId: asset.id,
        expectedVersionNo: asset.current_version_no,
        note: replaceNote,
      })
      setReplacingAssetId(null)
      setReplaceFile(null)
      setReplaceNote('')
      setFeedback({
        type: 'success',
        text: `"${asset.display_name}" 파일이 v${asset.current_version_no + 1}로 교체되었습니다. (이전 버전 보존)`,
      })
      await fetchAssets()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || '파일 교체 중 오류가 발생했습니다.' })
    } finally {
      setIsReplacing(false)
    }
  }

  const handleSaveMeta = async (asset: DeliveryAssetItem) => {
    const draft = editMap[asset.id]
    if (!draft) return
    const cleanName = draft.displayName.trim()
    const parsedSort = Number(draft.sortOrder)
    if (!cleanName) {
      setFeedback({ type: 'error', text: '표시 이름을 입력해주세요.' })
      return
    }
    if (!Number.isInteger(parsedSort) || parsedSort < 0) {
      setFeedback({ type: 'error', text: '노출 순서는 0 이상의 정수로 입력해주세요.' })
      return
    }
    try {
      setSavingMetaId(asset.id)
      setFeedback(null)
      const res = await authFetch(patchEndpoint, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(ownerType === 'ebook' ? { productId: ownerId } : {}),
          assetId: asset.id,
          displayName: cleanName,
          sortOrder: parsedSort,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || data?.message || '파일 정보 저장에 실패했습니다.')
      }
      setFeedback({ type: 'success', text: `"${cleanName}" 정보가 저장되었습니다.` })
      await fetchAssets()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || '저장 중 오류가 발생했습니다.' })
    } finally {
      setSavingMetaId(null)
    }
  }

  const handleToggleActive = async (asset: DeliveryAssetItem) => {
    try {
      setTogglingId(asset.id)
      setFeedback(null)
      const res = await authFetch(patchEndpoint, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(ownerType === 'ebook' ? { productId: ownerId } : {}),
          assetId: asset.id,
          isActive: !asset.is_active,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || data?.message || '활성 상태 변경에 실패했습니다.')
      }
      setFeedback({
        type: 'success',
        text: `"${asset.display_name}" 파일이 ${!asset.is_active ? '활성화' : '비활성화(고객 숨김)'}되었습니다.`,
      })
      await fetchAssets()
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || '상태 변경 중 오류가 발생했습니다.' })
    } finally {
      setTogglingId(null)
    }
  }

  const handlePreview = async (assetId: string, versionId?: string) => {
    const key = versionId ? `${assetId}:${versionId}` : assetId
    try {
      setPreviewingKey(key)
      setFeedback(null)
      const query = new URLSearchParams()
      if (ownerType === 'ebook') query.set('productId', ownerId)
      query.set('assetId', assetId)
      if (versionId) query.set('versionId', versionId)

      const url =
        ownerType === 'ebook'
          ? `/api/admin/ebooks/preview?${query.toString()}`
          : `/api/admin/reports/${encodeURIComponent(ownerId)}/preview?${query.toString()}`

      const res = await authFetch(url)
      const data = await res.json()
      if (!res.ok || !data?.signedUrl) {
        throw new Error(data?.error || data?.message || '미리보기 링크 발급에 실패했습니다.')
      }
      window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || '미리보기 중 오류가 발생했습니다.' })
    } finally {
      setPreviewingKey(null)
    }
  }

  return (
    <div className="p-6 rounded-2xl bg-white/[0.03] border border-white/10 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-accent-gold" />
            {title} ({assets.length}건)
          </h4>
          <p className="text-[11px] text-white/45 mt-1">{subtitle}</p>
        </div>
        {!disabled && (
          <button
            type="button"
            onClick={fetchAssets}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-white/70 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            새로고침
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {disabled || !featureEnabled ? (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200">
          {!featureEnabled
            ? '현재 복수 파일 기능(MULTI_FILE_ENABLED)이 비활성화되어 있습니다. 기존 본편 PDF만 정상 제공됩니다.'
            : disabledMessage || '본편 PDF를 먼저 등록한 후 추가 파일을 등록할 수 있습니다.'}
        </div>
      ) : (
        <>
          {/* 등록된 추가 파일 목록 */}
          <div className="space-y-3">
            {loading && assets.length === 0 ? (
              <div className="py-6 text-center text-xs text-white/40 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> 추가 파일 목록 불러오는 중...
              </div>
            ) : assets.length === 0 ? (
              <p className="text-xs text-white/35 bg-black/20 rounded-xl p-4 border border-white/5">
                아직 등록된 추가 파일이 없습니다. 아래에서 부록·증정 자료·오행카드 등을 자유롭게 추가할 수 있습니다.
              </p>
            ) : (
              assets.map((asset) => {
                const draft = editMap[asset.id] || {
                  displayName: asset.display_name,
                  sortOrder: String(asset.sort_order),
                }
                const canPreview = PREVIEWABLE_EXTS.has((asset.file_ext || '').toLowerCase())
                const isHistoryOpen = expandedHistoryId === asset.id
                const isReplaceOpen = replacingAssetId === asset.id

                return (
                  <div
                    key={asset.id}
                    className={`p-4 rounded-xl border space-y-3 ${
                      asset.is_active
                        ? 'bg-black/30 border-white/10'
                        : 'bg-black/15 border-white/5 opacity-70'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {renderFileIcon(asset.file_ext)}
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-white/10 text-accent-gold">
                          {asset.file_ext || '-'}
                        </span>
                        <span className="text-[11px] font-bold text-white/80">v{asset.current_version_no}</span>
                        <span className="text-[11px] text-white/45">{formatBytes(asset.file_size_bytes)}</span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                            asset.is_active
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-white/5 text-white/45 border-white/10'
                          }`}
                        >
                          {asset.is_active ? '고객 제공 중' : '비활성(숨김)'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {canPreview && (
                          <button
                            type="button"
                            onClick={() => handlePreview(asset.id)}
                            disabled={previewingKey === asset.id}
                            className="px-2.5 py-1.5 rounded-lg bg-accent-gold/15 hover:bg-accent-gold/25 border border-accent-gold/30 text-accent-gold text-[11px] font-bold flex items-center gap-1"
                          >
                            {previewingKey === asset.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Eye className="w-3 h-3" />
                            )}
                            미리보기
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setReplacingAssetId(isReplaceOpen ? null : asset.id)
                            setReplaceFile(null)
                            setReplaceNote('')
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-[11px] font-bold flex items-center gap-1"
                        >
                          <Upload className="w-3 h-3" />
                          {isReplaceOpen ? '교체 닫기' : '파일 교체'}
                        </button>
                        <button
                          type="button"
                          disabled={togglingId === asset.id}
                          onClick={() => handleToggleActive(asset)}
                          className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white/75 text-[11px] font-bold"
                        >
                          {togglingId === asset.id
                            ? '처리 중...'
                            : asset.is_active
                            ? '비활성화'
                            : '다시 활성화'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpandedHistoryId(isHistoryOpen ? null : asset.id)}
                          className="px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white/60 text-[11px] flex items-center gap-1"
                        >
                          <History className="w-3 h-3" />
                          이력({asset.versions?.length || 0})
                          {isHistoryOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>
                      </div>
                    </div>

                    {/* 이름 및 순서 수정 */}
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={draft.displayName}
                        onChange={(e) =>
                          setEditMap((prev) => ({
                            ...prev,
                            [asset.id]: { ...draft, displayName: e.target.value },
                          }))
                        }
                        placeholder="고객에게 표시될 파일 이름"
                        className="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-accent-gold/50"
                      />
                      <div className="flex items-center gap-2">
                        <label className="text-[11px] text-white/45 shrink-0">순서</label>
                        <input
                          type="number"
                          min={0}
                          value={draft.sortOrder}
                          onChange={(e) =>
                            setEditMap((prev) => ({
                              ...prev,
                              [asset.id]: { ...draft, sortOrder: e.target.value },
                            }))
                          }
                          className="w-20 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-accent-gold/50"
                        />
                        <button
                          type="button"
                          disabled={savingMetaId === asset.id}
                          onClick={() => handleSaveMeta(asset)}
                          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold flex items-center gap-1 shrink-0"
                        >
                          {savingMetaId === asset.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Save className="w-3 h-3" />
                          )}
                          저장
                        </button>
                      </div>
                    </div>

                    {/* 파일 교체 영역 */}
                    {isReplaceOpen && (
                      <div className="p-3 rounded-xl bg-white/[0.04] border border-accent-gold/25 space-y-2.5">
                        <p className="text-[11px] font-bold text-accent-gold">
                          새 파일로 교체 (현재 v{asset.current_version_no} → v{asset.current_version_no + 1}, 이전 파일 보존)
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="file"
                            accept={FILE_INPUT_ACCEPT}
                            onChange={(e) => setReplaceFile(e.target.files?.[0] || null)}
                            className="flex-1 text-[11px] text-white/70 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-white/10 file:text-white"
                          />
                          <input
                            type="text"
                            value={replaceNote}
                            onChange={(e) => setReplaceNote(e.target.value)}
                            placeholder="교체 메모 (선택)"
                            className="sm:w-44 bg-white/5 border border-white/10 rounded-lg px-2.5 py-1.5 text-[11px] outline-none"
                          />
                          <button
                            type="button"
                            disabled={!replaceFile || isReplacing}
                            onClick={() => handleReplaceAsset(asset)}
                            className="px-3.5 py-1.5 rounded-lg bg-accent-gold text-[#2D0A1E] font-bold text-[11px] flex items-center justify-center gap-1 disabled:opacity-40"
                          >
                            {isReplacing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                            교체 실행
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 버전 이력 */}
                    {isHistoryOpen && (
                      <div className="pt-2 border-t border-white/10 space-y-1.5">
                        {(asset.versions || []).length === 0 ? (
                          <p className="text-[11px] text-white/35">버전 이력이 없습니다.</p>
                        ) : (
                          (asset.versions || []).map((ver) => {
                            const verPreviewable = PREVIEWABLE_EXTS.has((ver.file_ext || '').toLowerCase())
                            const verKey = `${asset.id}:${ver.id}`
                            return (
                              <div
                                key={ver.id}
                                className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-black/30 px-3 py-1.5 rounded-lg border border-white/5"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-accent-gold">v{ver.version_no}</span>
                                  <span className="uppercase text-white/60">{ver.file_ext}</span>
                                  <span className="text-white/45">{formatBytes(ver.file_size_bytes)}</span>
                                  {ver.note && <span className="text-white/60">· {ver.note}</span>}
                                </div>
                                <div className="flex items-center gap-2 text-white/45">
                                  <span>{new Date(ver.uploaded_at).toLocaleString('ko-KR')}</span>
                                  {verPreviewable && (
                                    <button
                                      type="button"
                                      disabled={previewingKey === verKey}
                                      onClick={() => handlePreview(asset.id, ver.id)}
                                      className="text-accent-gold hover:underline flex items-center gap-0.5"
                                    >
                                      <Eye className="w-3 h-3" /> 보기
                                    </button>
                                  )}
                                </div>
                              </div>
                            )
                          })
                        )}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>

          {/* 새 추가 파일 등록 폼 */}
          <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-3">
            <p className="text-xs font-bold text-white/80">새 추가 파일 등록</p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="표시 이름 (예: 오행카드 앞면, 부록 워크북 ZIP)"
                className="sm:col-span-6 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-accent-gold/50"
              />
              <input
                type="number"
                min={0}
                value={newSortOrder}
                onChange={(e) => setNewSortOrder(e.target.value)}
                placeholder="순서"
                className="sm:col-span-2 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-accent-gold/50"
              />
              <input
                type="text"
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="메모 (선택)"
                className="sm:col-span-4 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-accent-gold/50"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
              <input
                type="file"
                accept={FILE_INPUT_ACCEPT}
                onChange={(e) => {
                  const f = e.target.files?.[0] || null
                  setNewFile(f)
                  if (f && !newDisplayName.trim()) {
                    setNewDisplayName(f.name.replace(/\.[^.]+$/, ''))
                  }
                }}
                className="flex-1 text-xs text-white/70 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-white/10 file:text-white hover:file:bg-white/20"
              />
              <button
                type="button"
                disabled={!newFile || isAdding}
                onClick={handleAddAsset}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-accent-gold to-[#BA8D7E] text-[#2D0A1E] font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-40 shrink-0"
              >
                {isAdding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                추가 파일 등록
              </button>
            </div>

            {isAdding && (
              <div className="space-y-1">
                <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-accent-gold transition-all duration-300"
                    style={{ width: `${addProgress}%` }}
                  />
                </div>
                <p className="text-[11px] text-accent-gold">
                  {addStatusText} ({addProgress}%)
                </p>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
