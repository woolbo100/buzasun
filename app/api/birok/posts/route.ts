import { NextRequest, NextResponse } from 'next/server'
import { BIROK_PAGE_SIZE, getBicheopPostsPage } from '@/lib/bicheop'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const category = searchParams.get('category') || 'all'
  const page = Number(searchParams.get('page') || '1')
  const limit = Number(searchParams.get('limit') || String(BIROK_PAGE_SIZE))

  const result = getBicheopPostsPage({
    category,
    page,
    limit,
  })

  return NextResponse.json(result, {
    headers: {
      'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
    },
  })
}
