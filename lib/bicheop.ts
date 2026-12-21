import fs from 'fs'
import path from 'path'
import type { ContentCtaInput, ContentCtaType } from './marketing-cta'

export interface BicheopPost {
  title: string;
  slug: string;
  category: string;
  categoryName: string;
  tags: string[];
  excerpt: string;
  thumbnail: string;
  date: string;
  updatedAt?: string;
  status: string;
  seoIndexable: boolean;
  seoTitle: string;
  seoDescription: string;
  cta?: ContentCtaInput | null;
  content: string;
}

export interface BicheopPostSummary {
  title: string;
  slug: string;
  category: string;
  categoryName: string;
  excerpt: string;
  thumbnail: string;
  date: string;
}

export interface BicheopPostsPageResult {
  items: BicheopPostSummary[];
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
  hasMore: boolean;
}

export const BIROK_PAGE_SIZE = 9

const CONTENT_DIR = path.join(process.cwd(), 'content/bicheop')

// 안전하게 디렉토리를 보장하고 파일들을 불러옵니다
export function getBicheopPosts(): BicheopPost[] {
  try {
    // 만약 폴더가 없으면 에러를 내지 않고 알아서 새로 만들어줍니다
    if (!fs.existsSync(CONTENT_DIR)) {
      fs.mkdirSync(CONTENT_DIR, { recursive: true })
      return []
    }

    const files = fs.readdirSync(CONTENT_DIR)
    const posts: BicheopPost[] = []

    files.forEach(file => {
      if (file.endsWith('.md') || file.endsWith('.mdx')) {
        const filePath = path.join(CONTENT_DIR, file)
        const fileContent = fs.readFileSync(filePath, 'utf8')
        
        const parsed = parseMarkdown(fileContent)
        // 공개된 글(published)만 노출합니다
        if (parsed && parsed.status === 'published') {
          posts.push(parsed)
        }
      }
    })

    // 날짜 최신순(역순) + 동일 날짜 시 slug 오름차순으로 고정 정렬하여 페이지네이션 중복·누락 방지
    return posts.sort((a, b) => {
      const timeDiff = new Date(b.date).getTime() - new Date(a.date).getTime()
      if (timeDiff !== 0) return timeDiff
      return a.slug.localeCompare(b.slug)
    })
  } catch (e) {
    console.error('Failed to load bicheop posts', e)
    return []
  }
}

export function normalizeBicheopCategory(category?: string | null): string {
  const raw = String(category || '').trim().toLowerCase()
  if (!raw || raw === 'all') return 'all'
  if (raw === 'mind-study') return 'mind'
  return raw
}

// 목록 표시용 경량 페이지네이션 조회 (본문 content 제외, 9개 단위 분할)
export function getBicheopPostsPage(options?: {
  category?: string | null;
  page?: number;
  limit?: number;
}): BicheopPostsPageResult {
  const normalizedCategory = normalizeBicheopCategory(options?.category)
  const rawPage = Number(options?.page ?? 1)
  const rawLimit = Number(options?.limit ?? BIROK_PAGE_SIZE)
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1
      ? Math.min(Math.floor(rawLimit), 36)
      : BIROK_PAGE_SIZE

  const allPosts = getBicheopPosts()
  const filtered =
    normalizedCategory === 'all'
      ? allPosts
      : allPosts.filter(
          (post) => normalizeBicheopCategory(post.category) === normalizedCategory
        )

  const totalCount = filtered.length
  const totalPages = Math.max(1, Math.ceil(totalCount / limit))
  const startIndex = (page - 1) * limit
  const items: BicheopPostSummary[] = filtered
    .slice(startIndex, startIndex + limit)
    .map((post) => ({
      title: post.title,
      slug: post.slug,
      category: post.category,
      categoryName: post.categoryName,
      excerpt: post.excerpt,
      thumbnail: post.thumbnail,
      date: post.date,
    }))

  return {
    items,
    page,
    limit,
    totalCount,
    totalPages,
    hasMore: startIndex + items.length < totalCount,
  }
}

// 주소창의 slug를 대조하여 해당하는 단 하나의 글을 가져옵니다
export function getBicheopPostBySlug(slug: string): BicheopPost | null {
  const posts = getBicheopPosts()
  return posts.find(post => post.slug === slug) || null
}

// 검색엔진 노출이 허용된 공개 글만 반환합니다 (사이트맵·RSS용)
export function getIndexableBicheopPosts(): BicheopPost[] {
  return getBicheopPosts().filter(post => post.seoIndexable !== false)
}

function parseTags(raw: string | undefined): string[] {
  if (!raw) return []
  const cleaned = raw.trim().replace(/^\[|\]$/g, '')
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of cleaned.split(',')) {
    const tag = part.trim().replace(/^['"]|['"]$/g, '').trim()
    if (!tag) continue
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(tag)
    if (result.length >= 10) break
  }
  return result
}

// 마크다운 파일 내용 중 머리말(Frontmatter)과 본문을 갈라냅니다
function parseMarkdown(fileContent: string): BicheopPost | null {
  try {
    const trimmed = fileContent.trim()
    if (!trimmed.startsWith('---')) return null
    
    // 두 번째 '---' 로 앞뒤를 자릅니다
    const parts = trimmed.split('---')
    if (parts.length < 3) return null
    
    const frontmatterText = parts[1]
    const content = parts.slice(2).join('---').trim()
    
    const metadata: any = {}
    frontmatterText.split('\n').forEach(line => {
      const colonIdx = line.indexOf(':')
      if (colonIdx > -1) {
        const key = line.slice(0, colonIdx).trim()
        let val = line.slice(colonIdx + 1).trim()
        
        // 앞뒤 따옴표(" 또는 ')를 이쁘게 떼어냅니다
        val = val.replace(/^['"]|['"]$/g, '')
        metadata[key] = val
      }
    })
    
    const rawIndexable = String(metadata.seoIndexable ?? '').toLowerCase()
    const rawNoindex = String(metadata.noindex ?? '').toLowerCase()
    const seoIndexable = rawIndexable === 'false' || rawNoindex === 'true' ? false : true

    // 선택적 게시글별 CTA 메타데이터 파싱 (미지정 시 null -> 카테고리 기본값 또는 미표시)
    const rawCtaEnabled = String(metadata.ctaEnabled ?? '').toLowerCase()
    const rawCtaType = String(metadata.ctaType ?? '').trim() as ContentCtaType | ''
    let cta: ContentCtaInput | null = null
    if (rawCtaEnabled === 'false' || rawCtaType === 'none') {
      cta = { enabled: false, type: 'none' }
    } else if (rawCtaType || metadata.ctaTarget || metadata.ctaTitle) {
      cta = {
        enabled: rawCtaEnabled === 'false' ? false : true,
        type: rawCtaType || undefined,
        title: metadata.ctaTitle || undefined,
        description: metadata.ctaDescription || undefined,
        buttonLabel: metadata.ctaButtonLabel || undefined,
        target: metadata.ctaTarget || undefined,
        trackingId: metadata.ctaTrackingId || undefined,
      }
    }

    return {
      title: metadata.title || '제목 없음',
      slug: metadata.slug || '',
      category: metadata.category || 'general',
      categoryName: metadata.categoryName || '기타',
      tags: parseTags(metadata.tags),
      excerpt: metadata.excerpt || '',
      thumbnail: metadata.thumbnail || '',
      date: metadata.date || '',
      updatedAt: metadata.updatedAt || undefined,
      status: metadata.status || 'draft',
      seoIndexable,
      seoTitle: metadata.seoTitle || metadata.title,
      seoDescription: metadata.seoDescription || metadata.excerpt,
      cta,
      content: content
    }
  } catch (e) {
    console.error('Markdown frontmatter parsing error', e)
    return null
  }
}
