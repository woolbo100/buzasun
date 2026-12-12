import { NextResponse } from 'next/server'
import { requireAdminUser, AdminAuthError } from '@/lib/server/admin-auth'
import { createSupabaseAdminClient } from '@/lib/server/supabase-admin'
import {
  buildCrmExportCsv,
  buildUnifiedCrmCustomersPure,
  getAllCrmSegmentsWithCounts,
  loadCrmRawDataset,
  matchesCrmSegmentFilters,
} from '@/lib/server/crm-service'
import { CRM_BRAND, type CrmSegmentFilters } from '@/lib/crm'

export const dynamic = 'force-dynamic'

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
}

export async function POST(request: Request) {
  try {
    const adminUser = await requireAdminUser(request)
    const body = await request.json().catch(() => null)
    const exportType = (
      ['filtered', 'segment', 'marketing_agreed'].includes(String(body?.exportType))
        ? String(body.exportType)
        : 'filtered'
    ) as 'filtered' | 'segment' | 'marketing_agreed'

    const segmentId = typeof body?.segmentId === 'string' ? body.segmentId.trim() : ''
    const q = typeof body?.q === 'string' ? body.q.trim().toLowerCase() : ''
    const filters = (body?.filters && typeof body.filters === 'object' ? body.filters : {}) as CrmSegmentFilters

    const raw = await loadCrmRawDataset()
    const allCustomers = buildUnifiedCrmCustomersPure(raw, { includeTestOrders: false })
    const allSegments = getAllCrmSegmentsWithCounts(allCustomers, raw.customSegments)
    const targetSegment = segmentId ? allSegments.find((s) => s.id === segmentId) || null : null

    let rows = allCustomers
    if (exportType === 'marketing_agreed') {
      // 마케팅용 CSV는 유효한 수신 동의 고객만 엄격히 포함
      rows = allCustomers.filter((c) => c.marketingEmailEligible)
    } else if (exportType === 'segment' && targetSegment) {
      rows = allCustomers.filter((c) => matchesCrmSegmentFilters(c, targetSegment.filters))
    } else {
      rows = allCustomers.filter((c) => {
        if (targetSegment && !matchesCrmSegmentFilters(c, targetSegment.filters)) return false
        if (!matchesCrmSegmentFilters(c, filters)) return false
        if (q) {
          const hay = [c.displayName, c.email, c.customerKey, ...c.autoTags, ...c.customTags.map((t) => t.name)]
            .join(' ')
            .toLowerCase()
          if (!hay.includes(q)) return false
        }
        return true
      })
    }

    const csv = buildCrmExportCsv(rows)

    // 다운로드 감사 이력 기록 (031 적용 전에는 비차단)
    if (!raw.migrationPending) {
      const admin = createSupabaseAdminClient()
      await admin
        .from('crm_export_logs')
        .insert({
          brand: CRM_BRAND,
          admin_user_id: adminUser.id,
          export_type: exportType,
          segment_id: targetSegment && !targetSegment.isSystem ? targetSegment.id : null,
          filter_summary: {
            segmentId: targetSegment?.id || null,
            q: q ? '[filtered]' : null,
            filters,
          },
          row_count: rows.length,
        })
        .then(() => null, () => null)
    }

    const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10).replace(/-/g, '')
    const filename = `baekdohwa_crm_${exportType}_${today}.csv`

    return new NextResponse(csv, {
      status: 200,
      headers: {
        ...NO_CACHE_HEADERS,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status, headers: NO_CACHE_HEADERS })
    }
    console.error('[POST /api/admin/crm/export] Error:', err instanceof Error ? err.message : 'unknown')
    return NextResponse.json({ ok: false, code: 'INTERNAL_ERROR', message: 'CSV 내보내기 중 오류가 발생했습니다.' }, { status: 500, headers: NO_CACHE_HEADERS })
  }
}
