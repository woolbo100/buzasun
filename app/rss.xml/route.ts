import { getIndexableBicheopPosts } from '@/lib/bicheop'
import { SITE_NAME, SITE_URL } from '@/lib/seo'

export const revalidate = 3600

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export async function GET() {
  const posts = getIndexableBicheopPosts()
  const nowRfc = new Date().toUTCString()

  const itemsXml = posts
    .map((post) => {
      const link = `${SITE_URL}/birok/${encodeURIComponent(post.slug)}`
      const pubDate = post.updatedAt || post.date
        ? new Date(post.updatedAt || post.date).toUTCString()
        : nowRfc
      const description = post.seoDescription || post.excerpt || post.title

      return [
        '    <item>',
        `      <title>${escapeXml(post.title)}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
        `      <description>${escapeXml(description)}</description>`,
        `      <category>${escapeXml(post.categoryName)}</category>`,
        `      <pubDate>${pubDate}</pubDate>`,
        '    </item>',
      ].join('\n')
    })
    .join('\n')

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(`${SITE_NAME} 비록`)}</title>`,
    `    <link>${SITE_URL}/birok</link>`,
    `    <description>${escapeXml('백도화 매력학당의 연애·재회·풍요·매력·마음 공식 아카이브 비록입니다.')}</description>`,
    '    <language>ko</language>',
    `    <lastBuildDate>${nowRfc}</lastBuildDate>`,
    `    <atom:link href="${SITE_URL}/rss.xml" rel="self" type="application/rss+xml" />`,
    itemsXml,
    '  </channel>',
    '</rss>',
  ]
    .filter(Boolean)
    .join('\n')

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=600',
    },
  })
}
