'use client'

import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { authFetch } from '@/lib/auth-fetch'
import DeliveryAssetsManager from '@/components/admin/DeliveryAssetsManager'
import {
  BookOpen,
  Upload,
  Eye,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  History,
  Layers,
  Loader2,
  FileText,
  Plus,
  Pencil,
} from 'lucide-react'

interface EbookProductItem {
  product: {
    id: string
    slug: string
    product_id: string | null
    name: string
    type: string
    price: number
    is_active: boolean
    main_image?: string | null
  }
  ebook: {
    id: string
    slug: string
    product_id: string | null
    title: string
    version: string
    storage_bucket: string
    storage_path: string | null
    file_size_bytes: number | null
    file_sha256: string | null
    uploaded_at: string | null
  } | null
  hasPdf: boolean
  versions: Array<{
    id: string
    version: string
    storage_path: string
    file_size_bytes: number | null
    file_sha256: string | null
    uploaded_at: string
    note: string | null
  }>
}

interface BundleCatalogItem {
  product: {
    id: string
    slug: string
    name: string
    type: string
    category: string | null
    price: number
    short_description: string | null
    description: string | null
    main_image: string | null
    payment_name: string | null
    is_active: boolean
  }
  ebookIds: string[]
}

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

export default function EbookBundleManager({
  onProductsChanged,
}: {
  onProductsChanged?: () => void
}) {
  const [ebooks, setEbooks] = useState<EbookProductItem[]>([])
  const [bundles, setBundles] = useState<BundleCatalogItem[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedProductId, setSelectedProductId] = useState<string>('')

  // PDF 업로드 상태
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [versionNote, setVersionNote] = useState('')
  const [uploadProgress, setUploadProgress] = useState<number>(0)
  const [uploadStatusText, setUploadStatusText] = useState<string>('')
  const [isUploadingPdf, setIsUploadingPdf] = useState(false)
  const [pdfFeedback, setPdfFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [isPreviewLoading, setIsPreviewLoading] = useState(false)

  // 번들 폼 상태
  const [isBundleFormOpen, setIsBundleFormOpen] = useState(false)
  const [editingBundleId, setEditingBundleId] = useState<string | null>(null)
  const [bundleForm, setBundleForm] = useState({
    name: '',
    slug: '',
    price: 0,
    category: 'SECRET METHOD',
    shortDescription: '',
    description: '',
    mainImage: '',
    paymentName: '',
    isActive: true,
    ebookIds: [] as string[],
  })
  const [isSavingBundle, setIsSavingBundle] = useState(false)
  const [bundleFeedback, setBundleFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const fetchCatalog = useCallback(async (): Promise<EbookProductItem[] | null> => {
    try {
      setLoading(true)
      const res = await authFetch(`/api/admin/ebooks?t=${Date.now()}`, { cache: 'no-store' })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.error || '전자책·번들 목록을 불러오지 못했습니다.')
      }
      const nextEbooks: EbookProductItem[] = data.ebooks || []
      setEbooks(nextEbooks)
      setBundles(data.bundles || [])
      if (nextEbooks.length > 0) {
        setSelectedProductId((prev) => prev || nextEbooks[0].product.id)
      }
      return nextEbooks
    } catch (err: any) {
      setPdfFeedback({ type: 'error', text: err?.message || '목록 조회 실패' })
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchCatalog()
  }, [fetchCatalog])

  const selectedItem = ebooks.find((item) => item.product.id === selectedProductId) || null

  const handleUploadOrReplacePdf = async () => {
    if (!selectedItem || !selectedFile) return

    if (!selectedFile.name.toLowerCase().endsWith('.pdf')) {
      setPdfFeedback({ type: 'error', text: 'PDF 파일(.pdf)만 선택할 수 있습니다.' })
      return
    }

    if (selectedItem.hasPdf) {
      const ok = window.confirm(
        `[${selectedItem.product.name.trim()}]의 기존 PDF(${selectedItem.ebook?.version})를 새 파일로 교체하시겠습니까?\n\n기존 버전은 이력에 보존되며, 기존 구매자도 최신 정상 등록 버전을 이용하게 됩니다.`
      )
      if (!ok) return
    }

    try {
      setIsUploadingPdf(true)
      setPdfFeedback(null)
      setUploadProgress(15)
      setUploadStatusText('1/3. 서버에서 보안 업로드 URL을 발급받는 중...')

      const urlRes = await authFetch('/api/admin/ebooks/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: selectedItem.product.id,
          fileName: selectedFile.name,
          mimeType: selectedFile.type || 'application/pdf',
          fileSizeBytes: selectedFile.size,
          expectedVersion: selectedItem.hasPdf ? selectedItem.ebook?.version || null : null,
        }),
      })
      const urlData = await urlRes.json()
      if (!urlRes.ok) {
        throw new Error(urlData?.error || '업로드 URL 발급에 실패했습니다.')
      }

      setUploadProgress(50)
      setUploadStatusText('2/3. 비공개 Storage(ebooks-private)로 PDF 전송 중...')

      const { error: storageErr } = await supabase.storage
        .from(urlData.bucket)
        .uploadToSignedUrl(urlData.storagePath, urlData.token, selectedFile, {
          contentType: 'application/pdf',
        })

      if (storageErr) {
        throw new Error(`Storage 업로드 실패 (기존 파일은 유지됩니다): ${storageErr.message}`)
      }

      setUploadProgress(85)
      setUploadStatusText('3/3. 서버에서 PDF 시그니처 검증 및 버전 등록 중...')

      const commitRes = await authFetch('/api/admin/ebooks/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: selectedItem.product.id,
          storagePath: urlData.storagePath,
          nextVersionNumber: urlData.nextVersionNumber,
          expectedVersion: urlData.expectedVersion,
          uploadTicket: urlData.uploadTicket,
          note: versionNote.trim() || null,
        }),
      })
      const commitData = await commitRes.json()
      if (!commitRes.ok || !commitData?.verified) {
        throw new Error(commitData?.error || '서버 버전 등록 및 DB 저장 확인에 실패했습니다.')
      }

      setUploadProgress(100)
      setUploadStatusText('완료')
      setSelectedFile(null)
      setVersionNote('')

      const refreshedEbooks = await fetchCatalog()
      const updatedItem = refreshedEbooks?.find((item) => item.product.id === selectedItem.product.id)
      if (!updatedItem || !updatedItem.hasPdf) {
        throw new Error('DB에는 저장되었으나 최신 목록 조회에서 등록 상태를 확인하지 못했습니다. 새로고침해 주세요.')
      }

      setPdfFeedback({
        type: 'success',
        text: `${selectedItem.product.name.trim()} PDF가 ${updatedItem.ebook?.version || commitData.version} 버전으로 안전하게 등록되었습니다.`,
      })
      onProductsChanged?.()
    } catch (err: any) {
      setPdfFeedback({
        type: 'error',
        text: err?.message || 'PDF 업로드 중 오류가 발생했습니다.',
      })
    } finally {
      setIsUploadingPdf(false)
    }
  }

  const handlePreviewPdf = async () => {
    if (!selectedItem || !selectedItem.hasPdf) return
    try {
      setIsPreviewLoading(true)
      const res = await authFetch(`/api/admin/ebooks/preview?productId=${encodeURIComponent(selectedItem.product.id)}`)
      const data = await res.json()
      if (!res.ok || !data?.signedUrl) {
        throw new Error(data?.error || '미리보기 URL을 발급하지 못했습니다.')
      }
      window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
    } catch (err: any) {
      setPdfFeedback({ type: 'error', text: err?.message || 'PDF 미리보기 실패' })
    } finally {
      setIsPreviewLoading(false)
    }
  }

  const openNewBundleForm = () => {
    setEditingBundleId(null)
    setBundleForm({
      name: '',
      slug: '',
      price: 0,
      category: 'SECRET METHOD',
      shortDescription: '',
      description: '',
      mainImage: '',
      paymentName: '',
      isActive: true,
      ebookIds: [],
    })
    setBundleFeedback(null)
    setIsBundleFormOpen(true)
  }

  const openEditBundleForm = (bundle: BundleCatalogItem) => {
    setEditingBundleId(bundle.product.id)
    setBundleForm({
      name: bundle.product.name || '',
      slug: bundle.product.slug || '',
      price: bundle.product.price || 0,
      category: bundle.product.category || 'SECRET METHOD',
      shortDescription: bundle.product.short_description || '',
      description: bundle.product.description || '',
      mainImage: bundle.product.main_image || '',
      paymentName: bundle.product.payment_name || '',
      isActive: Boolean(bundle.product.is_active),
      ebookIds: bundle.ebookIds || [],
    })
    setBundleFeedback(null)
    setIsBundleFormOpen(true)
  }

  const toggleBundleEbook = (ebookId: string) => {
    setBundleForm((prev) => {
      const exists = prev.ebookIds.includes(ebookId)
      return {
        ...prev,
        ebookIds: exists ? prev.ebookIds.filter((id) => id !== ebookId) : [...prev.ebookIds, ebookId],
      }
    })
  }

  const selectedBundleEbooks = ebooks.filter(
    (item) => item.ebook && bundleForm.ebookIds.includes(item.ebook.id)
  )
  const regularTotalPrice = selectedBundleEbooks.reduce((sum, item) => sum + (item.product.price || 0), 0)
  const bundleDiscountAmount = Math.max(0, regularTotalPrice - (bundleForm.price || 0))

  const handleSaveBundle = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      setIsSavingBundle(true)
      setBundleFeedback(null)
      const res = await authFetch('/api/admin/bundles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bundleProductId: editingBundleId,
          ...bundleForm,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.error || '번들 저장에 실패했습니다.')
      }
      setBundleFeedback({
        type: 'success',
        text: `번들 상품 '${bundleForm.name}'이(가) 저장되었습니다. (포함 전자책 ${data?.bundle?.ebook_count ?? bundleForm.ebookIds.length}종)`,
      })
      setIsBundleFormOpen(false)
      await fetchCatalog()
      onProductsChanged?.()
    } catch (err: any) {
      setBundleFeedback({
        type: 'error',
        text: err?.message || '번들 구성 저장 실패 (기존 구성은 유지됩니다)',
      })
    } finally {
      setIsSavingBundle(false)
    }
  }

  return (
    <section className="space-y-8 pt-6 border-t border-white/10">
      {/* 1. 전자책 PDF 등록·교체·버전 관리 */}
      <div className="gungjung-glass p-6 md:p-8 border-white/10 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-xl md:text-2xl font-bold flex items-center gap-2 text-accent-gold">
              <BookOpen className="w-6 h-6" /> 전자책 PDF 등록 · 교체 · 버전 관리
            </h2>
            <p className="text-xs text-white/50 mt-1">
              `digital_ebook` 유형 상품을 자동으로 불러옵니다. 비공개 버킷(`ebooks-private`)에 버전별 고유 경로로 저장되며 최대 50MB까지 업로드됩니다.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchCatalog}
            className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-white/70 flex items-center gap-2 self-start"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> 새로고침
          </button>
        </div>

        {pdfFeedback && (
          <div
            className={`p-4 rounded-xl border text-xs flex items-center gap-2 ${
              pdfFeedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {pdfFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{pdfFeedback.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* 전자책 선택 목록 */}
          <div className="lg:col-span-5 space-y-3">
            <p className="text-[11px] uppercase tracking-widest text-white/40 font-bold">
              전자책 상품 선택 ({ebooks.length}종)
            </p>
            {loading ? (
              <div className="py-10 text-center text-white/40 text-xs">불러오는 중...</div>
            ) : ebooks.length === 0 ? (
              <div className="py-10 text-center text-white/40 text-xs">등록된 digital_ebook 상품이 없습니다.</div>
            ) : (
              ebooks.map((item) => {
                const isSelected = item.product.id === selectedProductId
                return (
                  <button
                    key={item.product.id}
                    type="button"
                    onClick={() => {
                      setSelectedProductId(item.product.id)
                      setSelectedFile(null)
                      setPdfFeedback(null)
                      setUploadProgress(0)
                    }}
                    className={`w-full text-left p-4 rounded-2xl border transition-all ${
                      isSelected
                        ? 'bg-accent-gold/10 border-accent-gold/50'
                        : 'bg-white/[0.02] border-white/10 hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-sm text-white">{item.product.name.trim()}</p>
                        <p className="text-[11px] text-white/40 font-mono mt-0.5">{item.product.slug}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                            item.hasPdf
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          }`}
                        >
                          {item.hasPdf ? `PDF 등록됨 (${item.ebook?.version})` : 'PDF 미등록'}
                        </span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full border ${
                            item.product.is_active
                              ? 'bg-blue-500/10 text-blue-300 border-blue-500/20'
                              : 'bg-white/5 text-white/40 border-white/10'
                          }`}
                        >
                          {item.product.is_active ? '판매 활성화' : '판매 비활성'}
                        </span>
                      </div>
                    </div>
                    {!item.hasPdf && (
                      <p className="text-[11px] text-amber-300/80 mt-2">
                        ※ PDF 미등록 상태에서는 실제 결제가 자동으로 차단됩니다.
                      </p>
                    )}
                  </button>
                )
              })
            )}
          </div>

          {/* 선택된 전자책 상세 및 업로드 */}
          <div className="lg:col-span-7 space-y-5">
            {selectedItem ? (
              <>
              <div className="p-6 rounded-2xl bg-white/[0.03] border border-white/10 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold text-white">{selectedItem.product.name.trim()}</h3>
                    <p className="text-xs text-white/40">
                      판매가 ₩{selectedItem.product.price.toLocaleString()} ·{' '}
                      {selectedItem.product.is_active ? '판매 활성화 상태' : '판매 비활성 상태'}
                    </p>
                  </div>
                  {selectedItem.hasPdf && (
                    <button
                      type="button"
                      onClick={handlePreviewPdf}
                      disabled={isPreviewLoading}
                      className="px-4 py-2 rounded-xl bg-accent-gold/15 hover:bg-accent-gold/25 border border-accent-gold/30 text-accent-gold text-xs font-bold flex items-center gap-2"
                    >
                      {isPreviewLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
                      관리자 PDF 미리보기 (60초)
                    </button>
                  )}
                </div>

                {/* 현재 등록 정보 */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-4 rounded-xl bg-black/30 border border-white/5 text-xs">
                  <div>
                    <p className="text-white/40 text-[10px]">현재 파일명</p>
                    <p className="font-mono text-white truncate mt-0.5">
                      {extractFileName(selectedItem.ebook?.storage_path)}
                    </p>
                  </div>
                  <div>
                    <p className="text-white/40 text-[10px]">용량</p>
                    <p className="font-bold text-white mt-0.5">
                      {formatBytes(selectedItem.ebook?.file_size_bytes)}
                    </p>
                  </div>
                  <div>
                    <p className="text-white/40 text-[10px]">현재 버전</p>
                    <p className="font-bold text-accent-gold mt-0.5">
                      {selectedItem.hasPdf ? selectedItem.ebook?.version : '미등록'}
                    </p>
                  </div>
                  <div>
                    <p className="text-white/40 text-[10px]">등록 일시</p>
                    <p className="text-white/80 mt-0.5">
                      {selectedItem.ebook?.uploaded_at
                        ? new Date(selectedItem.ebook.uploaded_at).toLocaleString('ko-KR')
                        : '-'}
                    </p>
                  </div>
                </div>

                {/* 파일 업로드 / 교체 영역 */}
                <div className="space-y-3 pt-2 border-t border-white/10">
                  <label className="block text-xs font-bold text-white/70">
                    {selectedItem.hasPdf ? '새 PDF 파일로 교체 (기존 파일·구매자 권한 보존)' : '최초 PDF 파일 등록'}
                  </label>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                      className="flex-1 text-xs text-white/70 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-white/10 file:text-white hover:file:bg-white/20"
                    />
                    <input
                      type="text"
                      value={versionNote}
                      onChange={(e) => setVersionNote(e.target.value)}
                      placeholder="버전 메모 (예: 오탈자 수정본)"
                      className="sm:w-56 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs outline-none focus:border-accent-gold/50"
                    />
                  </div>

                  {selectedFile && (
                    <div className="flex items-center justify-between text-xs text-white/60 bg-white/5 px-3 py-2 rounded-lg">
                      <span className="flex items-center gap-2 truncate">
                        <FileText className="w-3.5 h-3.5 text-accent-gold shrink-0" />
                        {selectedFile.name} ({formatBytes(selectedFile.size)})
                      </span>
                    </div>
                  )}

                  {isUploadingPdf && (
                    <div className="space-y-1.5">
                      <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-accent-gold transition-all duration-300"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-accent-gold">{uploadStatusText} ({uploadProgress}%)</p>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={!selectedFile || isUploadingPdf}
                    onClick={handleUploadOrReplacePdf}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-accent-gold to-[#BA8D7E] text-[#2D0A1E] font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-40"
                  >
                    {isUploadingPdf ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    {selectedItem.hasPdf ? 'PDF 교체 업로드 실행' : 'PDF 최초 등록 실행'}
                  </button>
                </div>

                {/* 이전 버전 이력 */}
                <div className="space-y-2 pt-3 border-t border-white/10">
                  <p className="text-xs font-bold text-white/60 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-accent-gold" /> 이전 버전 이력 ({selectedItem.versions.length}건)
                  </p>
                  {selectedItem.versions.length === 0 ? (
                    <p className="text-[11px] text-white/30">아직 등록된 버전 이력이 없습니다.</p>
                  ) : (
                    <div className="max-h-44 overflow-y-auto space-y-2">
                      {selectedItem.versions.map((ver) => (
                        <div
                          key={ver.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-black/25 px-3 py-2 rounded-lg border border-white/5"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-accent-gold">{ver.version}</span>
                            <span className="font-mono text-white/70">{extractFileName(ver.storage_path)}</span>
                            <span className="text-white/40">({formatBytes(ver.file_size_bytes)})</span>
                          </div>
                          <div className="text-white/40 flex items-center gap-3">
                            {ver.note && <span className="text-white/60">{ver.note}</span>}
                            <span>{new Date(ver.uploaded_at).toLocaleString('ko-KR')}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <DeliveryAssetsManager
                ownerType="ebook"
                ownerId={selectedItem.product.id}
                disabled={!selectedItem.hasPdf}
                disabledMessage="전자책 본편 PDF를 먼저 등록한 뒤 부록·증정 자료 등 추가 파일을 등록할 수 있습니다."
                title="전자책 추가 제공 파일 (부록 · 증정 자료)"
                subtitle="PDF · ZIP · PNG · JPG · WEBP 지원 (파일당 최대 50MB). 기존 구매자 및 번들 구매자에게도 자동 제공됩니다."
              />
              </>
            ) : (
              <div className="p-8 rounded-2xl bg-white/[0.02] border border-white/10 text-center text-xs text-white/40">
                왼쪽에서 전자책 상품을 선택해주세요.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. 번들 상품 등록 및 구성 관리 */}
      <div className="gungjung-glass p-6 md:p-8 border-white/10 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-xl md:text-2xl font-bold flex items-center gap-2 text-accent-gold">
              <Layers className="w-6 h-6" /> 전자책 번들 상품 관리
            </h2>
            <p className="text-xs text-white/50 mt-1">
              기존 등록된 전자책을 선택해 독립 번들(`digital_bundle`)을 구성합니다. PDF를 중복 업로드하지 않으며 `replace_product_bundle_items`로 안전하게 저장됩니다.
            </p>
          </div>
          <button
            type="button"
            onClick={openNewBundleForm}
            className="px-5 py-2.5 rounded-xl bg-accent-gold/15 hover:bg-accent-gold/25 border border-accent-gold/40 text-accent-gold text-xs font-bold flex items-center gap-2 self-start"
          >
            <Plus className="w-4 h-4" /> 새 번들 상품 등록
          </button>
        </div>

        {bundleFeedback && (
          <div
            className={`p-4 rounded-xl border text-xs flex items-center gap-2 ${
              bundleFeedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {bundleFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{bundleFeedback.text}</span>
          </div>
        )}

        {bundles.length === 0 ? (
          <div className="p-8 rounded-2xl bg-white/[0.02] border border-white/10 text-center text-xs text-white/40">
            현재 등록된 번들 상품이 없습니다. 필요 시 [새 번들 상품 등록]을 눌러 구성할 수 있습니다.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {bundles.map((b) => (
              <div key={b.product.id} className="p-5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-mono text-accent-gold/70">{b.product.slug}</p>
                    <h3 className="text-base font-bold text-white">{b.product.name}</h3>
                    <p className="text-sm font-bold text-accent-gold mt-1">₩{b.product.price.toLocaleString()}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full border ${
                        b.product.is_active
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : 'bg-white/5 text-white/40 border-white/10'
                      }`}
                    >
                      {b.product.is_active ? '판매 중' : '비활성'}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditBundleForm(b)}
                      className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-white/70"
                      title="번들 수정"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-white/50">
                  포함 전자책 {b.ebookIds.length}종:{' '}
                  {ebooks
                    .filter((item) => item.ebook && b.ebookIds.includes(item.ebook.id))
                    .map((item) => item.product.name.trim())
                    .join(', ') || '구성 없음'}
                </p>
              </div>
            ))}
          </div>
        )}

        {isBundleFormOpen && (
          <form onSubmit={handleSaveBundle} className="p-6 rounded-2xl bg-black/40 border border-accent-gold/30 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-accent-gold">
                {editingBundleId ? '번들 상품 수정' : '새 번들 상품 등록'}
              </h3>
              <button
                type="button"
                onClick={() => setIsBundleFormOpen(false)}
                className="text-xs text-white/50 hover:text-white"
              >
                닫기
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="text-[11px] text-white/40 block mb-1">번들 상품명 *</label>
                <input
                  type="text"
                  required
                  value={bundleForm.name}
                  onChange={(e) => setBundleForm({ ...bundleForm, name: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-xs outline-none focus:border-accent-gold/50"
                  placeholder="예: 연애·재회 비급 세트"
                />
              </div>
              <div>
                <label className="text-[11px] text-white/40 block mb-1">슬러그 (Slug) *</label>
                <input
                  type="text"
                  required
                  value={bundleForm.slug}
                  onChange={(e) => setBundleForm({ ...bundleForm, slug: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-xs outline-none focus:border-accent-gold/50"
                  placeholder="예: love-reunion-bundle"
                />
              </div>
              <div>
                <label className="text-[11px] text-white/40 block mb-1">번들 판매 가격 (₩) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={bundleForm.price}
                  onChange={(e) => setBundleForm({ ...bundleForm, price: parseInt(e.target.value, 10) || 0 })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-xs text-accent-gold font-bold outline-none focus:border-accent-gold/50"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] text-white/40 block mb-1">대표 이미지 URL</label>
                <input
                  type="text"
                  value={bundleForm.mainImage}
                  onChange={(e) => setBundleForm({ ...bundleForm, mainImage: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-xs outline-none focus:border-accent-gold/50"
                  placeholder="https://..."
                />
              </div>
              <div>
                <label className="text-[11px] text-white/40 block mb-1">한 줄 설명</label>
                <input
                  type="text"
                  value={bundleForm.shortDescription}
                  onChange={(e) => setBundleForm({ ...bundleForm, shortDescription: e.target.value })}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-xs outline-none focus:border-accent-gold/50"
                  placeholder="번들 요약 설명"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] text-white/40 block mb-1">상세 설명</label>
              <textarea
                rows={3}
                value={bundleForm.description}
                onChange={(e) => setBundleForm({ ...bundleForm, description: e.target.value })}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-xs outline-none focus:border-accent-gold/50"
              />
            </div>

            {/* 포함할 전자책 복수 선택 */}
            <div className="space-y-2">
              <p className="text-xs font-bold text-white/70">포함할 전자책 선택 (PDF가 등록된 전자책만 선택 가능)</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {ebooks.map((item) => {
                  const ebookId = item.ebook?.id
                  const canSelect = Boolean(ebookId && item.hasPdf)
                  const checked = Boolean(ebookId && bundleForm.ebookIds.includes(ebookId))
                  return (
                    <label
                      key={item.product.id}
                      className={`flex items-center justify-between gap-3 p-3 rounded-xl border text-xs ${
                        canSelect
                          ? 'cursor-pointer bg-white/[0.03] border-white/10 hover:border-accent-gold/40'
                          : 'opacity-50 cursor-not-allowed bg-black/20 border-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          disabled={!canSelect}
                          checked={checked}
                          onChange={() => ebookId && toggleBundleEbook(ebookId)}
                          className="accent-accent-gold w-4 h-4"
                        />
                        <div>
                          <p className="font-bold text-white">{item.product.name.trim()}</p>
                          <p className="text-[10px] text-white/40">
                            단품가 ₩{item.product.price.toLocaleString()} ·{' '}
                            {item.hasPdf ? `PDF 등록됨 (${item.ebook?.version})` : 'PDF 미등록 (포함 불가)'}
                          </p>
                        </div>
                      </div>
                    </label>
                  )
                })}
              </div>
            </div>

            {/* 가격 합계 / 할인 요약 */}
            <div className="grid grid-cols-3 gap-4 p-4 rounded-xl bg-white/[0.04] border border-white/10 text-xs">
              <div>
                <p className="text-white/40 text-[10px]">단품 가격 합계</p>
                <p className="font-bold text-white mt-0.5">₩{regularTotalPrice.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-white/40 text-[10px]">번들 판매 가격</p>
                <p className="font-bold text-accent-gold mt-0.5">₩{(bundleForm.price || 0).toLocaleString()}</p>
              </div>
              <div>
                <p className="text-white/40 text-[10px]">번들 할인 금액</p>
                <p className="font-bold text-emerald-300 mt-0.5">
                  -₩{bundleDiscountAmount.toLocaleString()}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <label className="flex items-center gap-2 text-xs text-white/80 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bundleForm.isActive}
                  onChange={(e) => setBundleForm({ ...bundleForm, isActive: e.target.checked })}
                  className="accent-accent-gold w-4 h-4"
                />
                번들 상품 판매 활성화
              </label>

              <button
                type="submit"
                disabled={isSavingBundle}
                className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-accent-gold to-[#BA8D7E] text-[#2D0A1E] font-bold text-xs flex items-center gap-2 disabled:opacity-40"
              >
                {isSavingBundle && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                번들 구성 저장
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  )
}
