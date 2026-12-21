'use client'

import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import Reveal from '@/components/Reveal'
import type { BicheopPostSummary } from '@/lib/bicheop'
import { Calendar, BookOpen, ArrowRight, ChevronDown, Loader2 } from 'lucide-react'

interface BirokPostGridClientProps {
  categoryKey: string
  basePath: string
  initialPosts: BicheopPostSummary[]
  initialPage: number
  pageSize: number
  totalCount: number
  initialHasMore: boolean
}

interface SavedBirokListState {
  posts: BicheopPostSummary[]
  currentPage: number
  hasMore: boolean
  scrollY: number
  shouldRestore: boolean
  savedAt: number
}

const STORAGE_PREFIX = 'birok_list_state_v1:'
const RESTORE_TTL_MS = 30 * 60 * 1000 // 30분

function getStorageKey(categoryKey: string): string {
  return `${STORAGE_PREFIX}${categoryKey}`
}

export function clearBirokListRestoreState(): void {
  if (typeof window === 'undefined') return
  try {
    const keysToRemove: string[] = []
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i)
      if (key && key.startsWith(STORAGE_PREFIX)) {
        keysToRemove.push(key)
      }
    }
    keysToRemove.forEach((key) => window.sessionStorage.removeItem(key))
  } catch {
    // sessionStorage 접근 불가 환경은 조용히 무시
  }
}

function mergeUniquePosts(
  existing: BicheopPostSummary[],
  incoming: BicheopPostSummary[]
): BicheopPostSummary[] {
  const seen = new Set(existing.map((p) => p.slug))
  const merged = [...existing]
  for (const item of incoming) {
    if (!seen.has(item.slug)) {
      seen.add(item.slug)
      merged.push(item)
    }
  }
  return merged
}

export default function BirokPostGridClient({
  categoryKey,
  basePath,
  initialPosts,
  initialPage,
  pageSize,
  totalCount,
  initialHasMore,
}: BirokPostGridClientProps) {
  const [posts, setPosts] = useState<BicheopPostSummary[]>(initialPosts)
  const [currentPage, setCurrentPage] = useState<number>(initialPage)
  const [hasMore, setHasMore] = useState<boolean>(initialHasMore)
  const [loadingMore, setLoadingMore] = useState<boolean>(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // 카테고리나 초기 페이지 props가 바뀌면 상태를 초기화한다
  useEffect(() => {
    setPosts(initialPosts)
    setCurrentPage(initialPage)
    setHasMore(initialHasMore)
    setErrorMessage(null)
  }, [categoryKey, initialPage, initialPosts, initialHasMore])

  // 상세 글을 읽고 목록(1페이지 기본 경로)으로 돌아왔을 때 불러온 목록과 스크롤 위치를 복원한다
  useEffect(() => {
    if (typeof window === 'undefined' || initialPage !== 1) return
    try {
      const raw = window.sessionStorage.getItem(getStorageKey(categoryKey))
      if (!raw) return
      const saved = JSON.parse(raw) as SavedBirokListState
      if (!saved || !saved.shouldRestore) return
      if (Date.now() - saved.savedAt > RESTORE_TTL_MS) {
        window.sessionStorage.removeItem(getStorageKey(categoryKey))
        return
      }

      if (Array.isArray(saved.posts) && saved.posts.length > 0) {
        setPosts((prev) => mergeUniquePosts(prev, saved.posts))
        setCurrentPage(Math.max(1, saved.currentPage || 1))
        setHasMore(Boolean(saved.hasMore))
      }

      // 복원 완료 후 1회성 복원 플래그를 해제
      window.sessionStorage.setItem(
        getStorageKey(categoryKey),
        JSON.stringify({ ...saved, shouldRestore: false })
      )

      if (typeof saved.scrollY === 'number' && saved.scrollY > 0) {
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            window.scrollTo({ top: saved.scrollY, behavior: 'auto' })
          })
        })
      }
    } catch {
      // 파싱 실패 시 기본 초기 목록 유지
    }
  }, [categoryKey, initialPage])

  // 상세 글로 이동하기 직전에 현재 불러온 목록과 스크롤 위치를 저장한다
  const handleSavePositionBeforeDetail = useCallback(() => {
    if (typeof window === 'undefined') return
    try {
      const payload: SavedBirokListState = {
        posts,
        currentPage,
        hasMore,
        scrollY: window.scrollY,
        shouldRestore: true,
        savedAt: Date.now(),
      }
      window.sessionStorage.setItem(getStorageKey(categoryKey), JSON.stringify(payload))
    } catch {
      // sessionStorage 용량 초과 등 예외는 무시
    }
  }, [categoryKey, currentPage, hasMore, posts])

  // '비록 더 보기' 클릭 시 다음 9개를 서버 API에서 불러와 기존 목록 아래에 추가한다
  const handleLoadMore = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault()
    if (loadingMore || !hasMore) return

    const nextPage = currentPage + 1
    setLoadingMore(true)
    setErrorMessage(null)

    try {
      const params = new URLSearchParams({
        category: categoryKey,
        page: String(nextPage),
        limit: String(pageSize),
      })
      const res = await fetch(`/api/birok/posts?${params.toString()}`, {
        method: 'GET',
        cache: 'no-store',
      })
      if (!res.ok) {
        throw new Error('Failed to fetch more birok posts')
      }
      const data = await res.json()
      const incoming: BicheopPostSummary[] = Array.isArray(data?.items) ? data.items : []

      setPosts((prev) => mergeUniquePosts(prev, incoming))
      setCurrentPage(nextPage)
      setHasMore(Boolean(data?.hasMore) && incoming.length > 0)
    } catch {
      setErrorMessage('게시글을 더 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.')
    } finally {
      setLoadingMore(false)
    }
  }

  if (posts.length === 0) {
    return (
      <Reveal delayMs={200}>
        <div className="gungjung-glass p-16 text-center border-white/5 rounded-[24px]">
          <BookOpen className="w-10 h-10 text-[#BA8D7E]/30 mx-auto mb-4" />
          <p className="text-[#EDE6DA] opacity-50 text-sm">등록된 비록 기록이 없습니다.</p>
        </div>
      </Reveal>
    )
  }

  const nextPageHref = `${basePath}?page=${currentPage + 1}`

  return (
    <div>
      {/* 기존 3열(PC) · 2열(태블릿) · 1열(모바일) 카드 그리드 및 카드 디자인 그대로 유지 */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        {posts.map((post, idx) => (
          <Reveal key={post.slug} delayMs={(idx % pageSize) * 60}>
            <article className="gungjung-glass rounded-[24px] border border-white/5 bg-gradient-to-b from-white/[0.03] to-[#2D0A1E]/5 overflow-hidden hover:border-[#BA8D7E]/30 hover:shadow-[0_15px_30px_rgba(186,141,126,0.08)] transition-all duration-500 flex flex-col h-full group">
              {/* 썸네일 영역 */}
              <Link
                href={`/birok/${post.slug}`}
                onClick={handleSavePositionBeforeDetail}
                className="relative aspect-video w-full overflow-hidden block bg-[#0a0514] border-b border-white/5"
              >
                <Image
                  src={post.thumbnail || '/image/product-love-report.png'}
                  alt={post.title}
                  fill
                  sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw"
                  className="object-cover transition-transform duration-[6000ms] group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0a0514]/60 to-transparent" />

                {/* 카테고리 태그 */}
                <span className="absolute top-4 left-4 inline-block px-3 py-1 rounded-full text-[9px] font-bold tracking-widest text-[#BA8D7E] bg-[#2D0A1E]/90 border border-[#BA8D7E]/20 uppercase">
                  {post.categoryName}
                </span>
              </Link>

              {/* 본문 영역 */}
              <div className="p-6 md:p-8 flex-grow flex flex-col justify-between">
                <div className="space-y-4">
                  {/* 날짜 */}
                  <div className="flex items-center gap-1.5 text-[10px] text-white/30 uppercase tracking-widest font-mono">
                    <Calendar className="w-3.5 h-3.5 text-white/20" />
                    {post.date}
                  </div>

                  {/* 제목 */}
                  <h3 className="text-lg md:text-xl font-bold text-white group-hover:text-[#BA8D7E] transition-colors leading-snug break-keep font-elegant">
                    <Link
                      href={`/birok/${post.slug}`}
                      onClick={handleSavePositionBeforeDetail}
                    >
                      {post.title}
                    </Link>
                  </h3>

                  {/* 요약 */}
                  <p className="text-xs md:text-sm text-[#EDE6DA]/60 leading-relaxed font-light break-keep line-clamp-3">
                    {post.excerpt}
                  </p>
                </div>

                {/* 하단 버튼 */}
                <div className="mt-8 pt-4 border-t border-white/5 flex items-center justify-end">
                  <Link
                    href={`/birok/${post.slug}`}
                    onClick={handleSavePositionBeforeDetail}
                    className="inline-flex items-center gap-1.5 text-xs text-[#BA8D7E] hover:text-white transition-colors duration-300 font-bold group/btn tracking-widest"
                  >
                    자세히 보기
                    <ArrowRight className="w-3.5 h-3.5 transition-transform duration-300 group-hover/btn:translate-x-1" />
                  </Link>
                </div>
              </div>
            </article>
          </Reveal>
        ))}
      </div>

      {/* 오류 안내 (네트워크 오류 시에만 노출) */}
      {errorMessage && (
        <p className="mt-6 text-center text-xs sm:text-sm text-rose-200/85" role="alert">
          {errorMessage}
        </p>
      )}

      {/* '비록 더 보기' 버튼: 더 불러올 글이 있을 때만 표시 + 검색엔진 탐색용 href/rel="next" 제공 */}
      {hasMore && (
        <div className="mt-12 md:mt-14 flex flex-col items-center gap-3">
          <a
            href={nextPageHref}
            rel="next"
            onClick={handleLoadMore}
            aria-busy={loadingMore}
            className="inline-flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-full bg-[#24131E]/80 hover:bg-[#331928]/90 text-[#FAF5EC] border border-[#C7A97A]/40 hover:border-[#C7A97A]/70 text-sm font-semibold tracking-wider transition-all duration-300 shadow-[0_10px_28px_rgba(0,0,0,0.32)] backdrop-blur-md"
          >
            {loadingMore ? (
              <>
                <Loader2 className="w-4 h-4 text-[#C7A97A] animate-spin" />
                <span>비록 불러오는 중...</span>
              </>
            ) : (
              <>
                <span>비록 더 보기</span>
                <ChevronDown className="w-4 h-4 text-[#C7A97A]" />
              </>
            )}
          </a>
          <p className="text-[11px] text-[#EDE6DA]/50 font-mono tracking-wider">
            {posts.length} / {totalCount}
          </p>
        </div>
      )}

      {/* 검색엔진 및 ?page=N 직접 접근 사용자를 위한 이전 페이지 이동 링크 */}
      {initialPage > 1 && (
        <nav aria-label="비록 페이지 탐색" className="mt-10 flex justify-center">
          <Link
            href={initialPage === 2 ? basePath : `${basePath}?page=${initialPage - 1}`}
            rel="prev"
            className="inline-flex items-center gap-2 px-5 py-2 rounded-full text-xs text-[#EDE6DA]/75 hover:text-white border border-[#C7A97A]/25 hover:border-[#C7A97A]/50 transition-colors"
          >
            이전 비록 보기
          </Link>
        </nav>
      )}
    </div>
  )
}
