import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import {
  buildUnifiedCrmCustomersPure,
  computeCrmDashboardSummary,
  getAllCrmSegmentsWithCounts,
  loadCrmRawDataset,
  matchesCrmSegmentFilters,
} from '@/lib/server/crm-service'
import type { CrmSegmentFilters } from '@/lib/crm'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function GET(request: Request) {
  try {
    await requireAdminUser(request)
    const { searchParams } = new URL(request.url)

    const mode = searchParams.get('mode') === 'test' ? 'test' : 'live'
    const periodParam = searchParams.get('period') || '30d'
    const period = (['7d', '30d', '90d', 'custom'].includes(periodParam) ? periodParam : '30d') as
      | '7d'
      | '30d'
      | '90d'
      | 'custom'
    const startDate = searchParams.get('startDate') || null
    const endDate = searchParams.get('endDate') || null

    const q = (searchParams.get('q') || '').trim().toLowerCase()
    const segmentId = (searchParams.get('segmentId') || '').trim()
    const memberScope = (searchParams.get('memberScope') || 'all') as CrmSegmentFilters['memberScope']
    const customerType = (searchParams.get('customerType') || 'all') as CrmSegmentFilters['customerType']
    const marketingConsent = (searchParams.get('marketingConsent') || 'all') as CrmSegmentFilters['marketingConsent']
    const tagId = (searchParams.get('tagId') || '').trim() || null
    const channel = (searchParams.get('channel') || 'all') as CrmSegmentFilters['channel']
    const productCategory = (searchParams.get('productCategory') || 'all') as CrmSegmentFilters['productCategory']

    const sortBy = searchParams.get('sortBy') || 'recent_activity'
    const sortDir = searchParams.get('sortDir') === 'asc' ? 'asc' : 'desc'
    const page = Math.max(1, Math.trunc(Number(searchParams.get('page') || '1') || 1))
    const pageSize = Math.min(100, Math.max(1, Math.trunc(Number(searchParams.get('pageSize') || '20') || 20)))

    const raw = await loadCrmRawDataset()
    const allCustomers = buildUnifiedCrmCustomersPure(raw, {
      includeTestOrders: mode === 'test',
    })
    const segments = getAllCrmSegmentsWithCounts(allCustomers, raw.customSegments)
    const dashboard = computeCrmDashboardSummary(allCustomers, raw.consentLogs, {
      period,
      startDate,
      endDate,
    })

    const selectedSegment = segmentId ? segments.find((s) => s.id === segmentId) || null : null
    const adHocFilters: CrmSegmentFilters = {
      memberScope,
      customerType,
      marketingConsent,
      tagId,
      channel,
      productCategory,
    }

    let filtered = allCustomers.filter((c) => {
      if (selectedSegment && !matchesCrmSegmentFilters(c, selectedSegment.filters)) return false
      if (!matchesCrmSegmentFilters(c, adHocFilters)) return false
      if (q) {
        const hay = [
          c.displayName,
          c.email,
          c.customerKey,
          ...c.autoTags,
          ...c.customTags.map((t) => t.name),
        ]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    const dir = sortDir === 'asc' ? 1 : -1
    filtered = [...filtered].sort((a, b) => {
      if (sortBy === 'net_paid') return (a.netPaidAmount - b.netPaidAmount) * dir
      if (sortBy === 'purchase_count') return (a.purchaseCount - b.purchaseCount) * dir
      if (sortBy === 'registered_at') {
        const am = a.registeredAt ? Date.parse(a.registeredAt) : 0
        const bm = b.registeredAt ? Date.parse(b.registeredAt) : 0
        return (am - bm) * dir
      }
      if (sortBy === 'last_purchase') {
        const am = a.lastPurchaseAt ? Date.parse(a.lastPurchaseAt) : 0
        const bm = b.lastPurchaseAt ? Date.parse(b.lastPurchaseAt) : 0
        return (am - bm) * dir
      }
      // recent_activity: 최근 구매일 또는 가입일 최신순
      const am = Math.max(
        a.lastPurchaseAt ? Date.parse(a.lastPurchaseAt) : 0,
        a.registeredAt ? Date.parse(a.registeredAt) : 0
      )
      const bm = Math.max(
        b.lastPurchaseAt ? Date.parse(b.lastPurchaseAt) : 0,
        b.registeredAt ? Date.parse(b.registeredAt) : 0
      )
      return (am - bm) * dir
    })

    const totalCount = filtered.length
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
    const safePage = Math.min(page, totalPages)
    const offset = (safePage - 1) * pageSize
    const pagedItems = filtered.slice(offset, offset + pageSize)

    return NextResponse.json(
      {
        ok: true,
        mode,
        migrationPending: raw.migrationPending,
        dashboard,
        tags: raw.tags,
        segments,
        customers: pagedItems,
        pagination: {
          page: safePage,
          pageSize,
          totalCount,
          totalPages,
        },
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json(
        { ok: false, code: err.code, message: err.message },
        { status: err.status, headers: NO_CACHE_HEADERS }
      )
    }
    console.error('[GET /api/admin/crm/customers] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: 'CRM 고객 데이터를 불러오는 중 오류가 발생했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
