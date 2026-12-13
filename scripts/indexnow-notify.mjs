import { execSync } from 'node:child_process'

const SITE_URL = 'https://www.baekdohwa.com'
const SITE_HOST = 'www.baekdohwa.com'
const CONTENT_PREFIX = 'content/bicheop/'

function parseFrontmatter(source) {
  if (!source) return null
  const trimmed = source.trim()
  if (!trimmed.startsWith('---')) return null
  const parts = trimmed.split('---')
  if (parts.length < 3) return null
  const meta = {}
  for (const line of parts[1].split('\n')) {
    const idx = line.indexOf(':')
    if (idx === -1) continue
    const k = line.slice(0, idx).trim()
    const v = line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '')
    meta[k] = v
  }
  const status = String(meta.status || 'draft').toLowerCase()
  const seoIndexable =
    String(meta.seoIndexable || '').toLowerCase() === 'false' ||
    String(meta.noindex || '').toLowerCase() === 'true'
      ? false
      : true
  return {
    slug: meta.slug || '',
    isPublic: status === 'published' && seoIndexable,
  }
}

function readGitFile(ref, filePath) {
  try {
    return execSync(`git show "${ref}:${filePath}"`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return null
  }
}

function collectChangedPublicUrls(baseRef, headRef) {
  let diffOutput = ''
  try {
    diffOutput = execSync(
      `git diff --name-status "${baseRef}" "${headRef}" -- "${CONTENT_PREFIX}"`,
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
  } catch {
    return []
  }

  const urls = new Set()
  for (const line of diffOutput.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const [statusCode, filePath] = trimmed.split(/\s+/)
    if (!filePath || !filePath.endsWith('.md')) continue

    const prev = statusCode === 'A' ? null : parseFrontmatter(readGitFile(baseRef, filePath))
    const curr = statusCode === 'D' ? null : parseFrontmatter(readGitFile(headRef, filePath))

    const wasPublic = Boolean(prev?.isPublic && prev?.slug)
    const isNowPublic = Boolean(curr?.isPublic && curr?.slug)

    if (isNowPublic) {
      urls.add(`${SITE_URL}/birok/${encodeURIComponent(curr.slug)}`)
    }
    if (wasPublic && (!isNowPublic || prev.slug !== curr?.slug)) {
      urls.add(`${SITE_URL}/birok/${encodeURIComponent(prev.slug)}`)
    }
  }
  return Array.from(urls)
}

async function main() {
  const baseRef = process.env.BASE_REF || 'HEAD~1'
  const headRef = process.env.HEAD_REF || 'HEAD'
  const urls = collectChangedPublicUrls(baseRef, headRef)

  if (urls.length === 0) {
    console.log('[IndexNow][Baekdohwa] 변경된 공개 비록 URL 없음. 통지 생략.')
    return
  }

  const enabled = process.env.INDEXNOW_ENABLED === 'true'
  const key = String(process.env.INDEXNOW_KEY || '').trim()
  const dryRun = process.argv.includes('--dry-run') || !enabled

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          mode: 'dry-run',
          enabled,
          host: SITE_HOST,
          urlCount: urls.length,
          urlList: urls,
        },
        null,
        2,
      ),
    )
    return
  }

  if (!/^[a-zA-Z0-9-]{8,128}$/.test(key)) {
    console.error('[IndexNow][Baekdohwa] 유효한 INDEXNOW_KEY가 설정되지 않았습니다.')
    process.exitCode = 1
    return
  }

  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: SITE_HOST,
      key,
      keyLocation: `${SITE_URL}/indexnow-key.txt`,
      urlList: urls,
    }),
  })
  console.log(`[IndexNow][Baekdohwa] HTTP ${res.status} (${urls.length} URLs)`)
}

main().catch((err) => {
  console.error('[IndexNow][Baekdohwa] Error:', err)
})
