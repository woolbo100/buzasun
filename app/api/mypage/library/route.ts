import { NextResponse } from 'next/server'
import { createSupabaseAdminClient, getAuthenticatedServerUser } from '@/lib/server/supabase-admin'
import { getServerPaymentTestMode } from '@/lib/server/admin-report-repo'
import { NO_CACHE_HEADERS } from '@/lib/server/customer-download-repo'
import { extractReportBirthSummary } from '@/lib/report-birth-info'
import { isMultiFileEnabled } from '@/lib/server/feature-flags'
import { isAccountWithdrawn } from '@/lib/server/member-profile-service'
import { listReportFulfillmentsByOrderIds } from '@/lib/server/report-fulfillment-service'
import {
  determineCustomerClaimEligibility,
  getReturnRoundTripShippingFee,
  isActiveClaimStatus,
  listClaimsByOrderIds,
  sanitizeClaimForCustomer,
} from '@/lib/server/order-claim-service'

export const dynamic = 'force-dynamic'

function mapCustomerReportStage(order: any): {
  stage: 'received' | 'writing' | 'reviewing' | 'completed'
  label: string
} {
  if (order.report_review_status === 'approved' || order.report_status === '발송완료') {
    return { stage: 'completed', label: '제작 완료' }
  }
  if (order.report_review_status === 'pending_review' || order.report_review_status === 'rejected') {
    return { stage: 'reviewing', label: '검수 중' }
  }
  if (order.report_status === '작성중' || order.report_review_status === 'writing') {
    return { stage: 'writing', label: '제작 중' }
  }
  return { stage: 'received', label: '접수 완료' }
}

export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedServerUser(request)
    if (!user) {
      return NextResponse.json(
        { ok: false, code: 'UNAUTHORIZED', message: '로그인이 필요합니다.' },
        { status: 401, headers: NO_CACHE_HEADERS }
      )
    }
    if (await isAccountWithdrawn(user.id)) {
      return NextResponse.json(
        { ok: false, code: 'ACCOUNT_WITHDRAWN', message: '탈퇴 처리된 계정입니다.' },
        { status: 403, headers: NO_CACHE_HEADERS }
      )
    }

    const admin = createSupabaseAdminClient()
    const serverIsTest = getServerPaymentTestMode()

    const baseOrderSelect = `
        id, merchant_uid, created_at, product_name, product_title,
        payment_method, payment_status, order_status, refund_status, refund_amount,
        subtotal_amount, shipping_fee, discount_amount, total_amount,
        depositor_name, bank_name, bank_account, account_holder, bank_payment_notice, deposit_confirmed_at,
        report_status, report_review_status, report_file_version, report_delivered_at,
        birth_date, birth_time, gender, partner_info,
        order_items ( id, product_id, product_slug, product_name, product_type, quantity, line_total, fulfillment_status ),
        payments ( id, status, verified_at, is_test, pay_method ),
        user_entitlements ( id, order_item_id, ebook_id, entitlement_type, status, granted_at )
      `
    const shippingOrderSelect = `
        id, merchant_uid, created_at, product_name, product_title,
        payment_method, payment_status, order_status, refund_status, refund_amount,
        subtotal_amount, shipping_fee, discount_amount, total_amount,
        depositor_name, bank_name, bank_account, account_holder, bank_payment_notice, deposit_confirmed_at,
        report_status, report_review_status, report_file_version, report_delivered_at,
        birth_date, birth_time, gender, partner_info,
        shipping_status, courier, tracking_number, shipped_at, delivered_at,
        receiver_name, zipcode, address, detail_address,
        order_items ( id, product_id, product_slug, product_name, product_type, quantity, line_total, fulfillment_status ),
        payments ( id, status, verified_at, is_test, pay_method ),
        user_entitlements ( id, order_item_id, ebook_id, entitlement_type, status, granted_at )
      `

    // 회원 본인(user_id 일치) + 검증된 주문(is_legacy=false) + 현재 운영/테스트 모드 일치만 조회 (이메일 일치 조회 금지)
    let { data: ordersData, error: ordersErr } = await admin
      .from('orders')
      .select(shippingOrderSelect)
      .eq('user_id', user.id)
      .eq('is_legacy', false)
      .eq('is_test', serverIsTest)
      .order('created_at', { ascending: false })

    if (ordersErr && ordersErr.message.includes('does not exist')) {
      const fallbackRes = await admin
        .from('orders')
        .select(baseOrderSelect)
        .eq('user_id', user.id)
        .eq('is_legacy', false)
        .eq('is_test', serverIsTest)
        .order('created_at', { ascending: false })
      ordersData = fallbackRes.data as typeof ordersData
      ordersErr = fallbackRes.error
    }

    if (ordersErr) {
      throw new Error(ordersErr.message)
    }

    const orders = ordersData || []
    const ebookIds = new Set<string>()
    const productIds = new Set<string>()
    const approvedReportOrderIds = new Set<string>()
    for (const o of orders) {
      for (const ent of o.user_entitlements || []) {
        if (ent.ebook_id) ebookIds.add(ent.ebook_id)
      }
      for (const item of o.order_items || []) {
        if (item.product_id) productIds.add(item.product_id)
      }
      if (o.report_review_status === 'approved' && (o.report_file_version || 0) > 0) {
        approvedReportOrderIds.add(o.id)
      }
    }

    const multiFileOn = isMultiFileEnabled()
    const orderIds = orders.map((o: any) => String(o.id))
    const [
      { data: ebooksRows },
      { data: productsRows },
      ebookAssetsRes,
      reportAssetsRes,
      claimsByOrderMap,
      downloadLogsRes,
      returnRoundTripShippingFee,
      fulfillmentsByOrderMap,
    ] = await Promise.all([
      ebookIds.size > 0
        ? admin
            .from('ebooks')
            .select('id, product_id, title, version, is_active, storage_path')
            .in('id', Array.from(ebookIds))
        : Promise.resolve({ data: [] as any[] }),
      productIds.size > 0
        ? admin
            .from('products')
            .select('id, name, slug, main_image')
            .in('id', Array.from(productIds))
        : Promise.resolve({ data: [] as any[] }),
      multiFileOn && ebookIds.size > 0
        ? admin
            .from('delivery_assets')
            .select('id, ebook_id, display_name, file_ext, file_size_bytes, current_version_no, sort_order')
            .eq('owner_type', 'ebook')
            .eq('is_active', true)
            .in('ebook_id', Array.from(ebookIds))
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: true })
        : Promise.resolve({ data: [] as any[], error: null }),
      multiFileOn && approvedReportOrderIds.size > 0
        ? admin
            .from('delivery_assets')
            .select('id, order_id, display_name, file_ext, file_size_bytes, current_version_no, sort_order')
            .eq('owner_type', 'report')
            .eq('is_active', true)
            .in('order_id', Array.from(approvedReportOrderIds))
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: true })
        : Promise.resolve({ data: [] as any[], error: null }),
      listClaimsByOrderIds(orderIds),
      orderIds.length > 0
        ? admin
            .from('download_link_logs')
            .select('order_id')
            .in('order_id', orderIds)
            .eq('status', 'issued')
        : Promise.resolve({ data: [] as any[], error: null }),
      getReturnRoundTripShippingFee(),
      listReportFulfillmentsByOrderIds(orderIds),
    ])

    const downloadCountByOrder = new Map<string, number>()
    if (!downloadLogsRes.error) {
      for (const row of downloadLogsRes.data || []) {
        const oid = String((row as any).order_id)
        downloadCountByOrder.set(oid, (downloadCountByOrder.get(oid) || 0) + 1)
      }
    }

    const ebookMap = new Map<string, any>()
    for (const eb of ebooksRows || []) ebookMap.set(eb.id, eb)

    const productMap = new Map<string, any>()
    for (const p of productsRows || []) productMap.set(p.id, p)

    const ebookAssetsMap = new Map<string, any[]>()
    if (!ebookAssetsRes.error) {
      for (const a of ebookAssetsRes.data || []) {
        if (!a.ebook_id) continue
        const list = ebookAssetsMap.get(a.ebook_id) || []
        list.push({
          id: a.id,
          displayName: a.display_name,
          fileExt: a.file_ext,
          fileSizeBytes: a.file_size_bytes,
          versionNo: a.current_version_no,
          sortOrder: a.sort_order,
        })
        ebookAssetsMap.set(a.ebook_id, list)
      }
    }

    const reportAssetsMap = new Map<string, any[]>()
    if (!reportAssetsRes.error) {
      for (const a of reportAssetsRes.data || []) {
        if (!a.order_id) continue
        const list = reportAssetsMap.get(a.order_id) || []
        list.push({
          id: a.id,
          displayName: a.display_name,
          fileExt: a.file_ext,
          fileSizeBytes: a.file_size_bytes,
          versionNo: a.current_version_no,
          sortOrder: a.sort_order,
        })
        reportAssetsMap.set(a.order_id, list)
      }
    }

    const libraryEbooks: any[] = []
    const libraryReports: any[] = []
    const orderSummaries: any[] = []

    for (const o of orders) {
      const hasPaidPayment = (o.payments || []).some((p: any) => p.status === 'paid' && p.is_test === serverIsTest)
      const isEligiblePaid =
        o.payment_status === '결제완료' &&
        ['paid', 'preparing', 'shipped', 'delivered'].includes(o.order_status) &&
        o.refund_status === 'none' &&
        hasPaidPayment

      if (isEligiblePaid) {
        for (const ent of o.user_entitlements || []) {
          if (ent.status !== 'active') continue

          if (ent.entitlement_type === 'ebook' && ent.ebook_id) {
            const eb = ebookMap.get(ent.ebook_id)
            const orderItem = (o.order_items || []).find((i: any) => i.id === ent.order_item_id)
            const prod = eb?.product_id
              ? productMap.get(eb.product_id)
              : orderItem?.product_id
              ? productMap.get(orderItem.product_id)
              : null

            libraryEbooks.push({
              entitlementId: ent.id,
              orderId: o.id,
              merchantUid: o.merchant_uid,
              ebookId: ent.ebook_id,
              title: eb?.title || orderItem?.product_name || o.product_name,
              version: eb?.version || 'v1',
              coverImage: prod?.main_image || null,
              purchasedAt: o.created_at,
              isFileReady: Boolean(eb?.is_active && eb?.storage_path),
              sourceOrderItemName: orderItem?.product_name || o.product_name,
              additionalFiles: ebookAssetsMap.get(ent.ebook_id) || [],
            })
          } else if (ent.entitlement_type === 'report') {
            const orderItem = (o.order_items || []).find((i: any) => i.id === ent.order_item_id)
            const orderFulfillments = fulfillmentsByOrderMap.get(String(o.id)) || []
            const matchedFulfillment =
              orderFulfillments.find((f) => f.order_item_id === ent.order_item_id) ||
              (orderFulfillments.length === 1 ? orderFulfillments[0] : null)

            const stageSource = matchedFulfillment
              ? {
                  report_status: matchedFulfillment.report_status,
                  report_review_status: matchedFulfillment.review_status,
                }
              : o
            const stageInfo = mapCustomerReportStage(stageSource)
            const effVersion = matchedFulfillment ? matchedFulfillment.file_version : o.report_file_version
            const effApproved = matchedFulfillment
              ? matchedFulfillment.review_status === 'approved'
              : o.report_review_status === 'approved'
            const effDeliveredAt = matchedFulfillment ? matchedFulfillment.delivered_at : o.report_delivered_at
            const canDownload = Boolean(effApproved && (effVersion || 0) > 0)

            const allOrderAssets = reportAssetsMap.get(o.id) || []
            const scopedAssets = matchedFulfillment
              ? allOrderAssets.filter((a: any) => !a.fulfillmentId || a.fulfillmentId === matchedFulfillment.id)
              : allOrderAssets

            libraryReports.push({
              entitlementId: ent.id,
              fulfillmentId: matchedFulfillment?.id || null,
              orderItemId: ent.order_item_id || null,
              orderId: o.id,
              merchantUid: o.merchant_uid,
              title: matchedFulfillment?.product_name || orderItem?.product_name || o.product_name,
              purchasedAt: o.created_at,
              stage: stageInfo.stage,
              stageLabel: stageInfo.label,
              version: effVersion ? `v${effVersion}` : null,
              deliveredAt: effDeliveredAt,
              canDownload,
              additionalFiles: canDownload ? scopedAssets : [],
            })
          }
        }
      }

      const hasPhysical = (o.order_items || []).some((i: any) => i.product_type === 'physical')
      const hasReport =
        (o.order_items || []).some((i: any) => i.product_type === 'digital_report') ||
        Boolean(o.report_status)

      const orderClaimsRaw = claimsByOrderMap.get(String(o.id)) || []
      const orderClaims = orderClaimsRaw.map(sanitizeClaimForCustomer)
      const activeClaim = orderClaims.find((c) => isActiveClaimStatus(c.status)) || null
      const latestClaim = orderClaims[0] || null
      const claimEligibility = determineCustomerClaimEligibility(
        {
          ...(o as any),
          id: String(o.id),
          download_link_issued_count: downloadCountByOrder.get(String(o.id)) || 0,
        },
        activeClaim ? { id: activeClaim.id, status: activeClaim.status } : null
      )

      // 안전한 주문 요약만 반환 (storage_path, token, admin_memo 제외; 본인 리포트 출생 정보는 본인 주문에만 포함)
      orderSummaries.push({
        id: o.id,
        merchantUid: o.merchant_uid,
        createdAt: o.created_at,
        productName: o.product_name,
        paymentMethod: o.payment_method,
        paymentStatus: o.payment_status,
        orderStatus: o.order_status,
        refundStatus: o.refund_status,
        refundAmount: (o as any).refund_amount ?? 0,
        shippingFee: o.shipping_fee ?? 0,
        totalAmount: o.total_amount,
        reportStatus: o.report_status,
        reportReviewStatus: o.report_review_status,
        reportInput: hasReport ? extractReportBirthSummary(o) : null,
        hasPhysical,
        activeClaim,
        latestClaim,
        claims: orderClaims,
        claimEligibility,
        returnRoundTripShippingFee,
        shipping: hasPhysical
          ? {
              status: (o as any).shipping_status || 'pending',
              courier: (o as any).courier || null,
              trackingNumber: (o as any).tracking_number || null,
              shippedAt: (o as any).shipped_at || null,
              deliveredAt: (o as any).delivered_at || null,
              receiverName: (o as any).receiver_name || null,
              zipcode: (o as any).zipcode || null,
              address: (o as any).address || null,
              detailAddress: (o as any).detail_address || null,
            }
          : null,
        bankSnapshot:
          o.payment_method === 'bank_transfer_manual'
            ? {
                bankName: o.bank_name,
                bankAccount: o.bank_account,
                accountHolder: o.account_holder,
                depositorName: o.depositor_name,
                notice: o.bank_payment_notice,
                confirmedAt: o.deposit_confirmed_at,
              }
            : null,
        items: (o.order_items || []).map((i: any) => ({
          id: i.id,
          productName: i.product_name,
          productType: i.product_type,
          quantity: i.quantity,
          lineTotal: i.line_total,
        })),
      })
    }

    return NextResponse.json(
      {
        ok: true,
        ebooks: libraryEbooks,
        reports: libraryReports,
        orders: orderSummaries,
      },
      { status: 200, headers: NO_CACHE_HEADERS }
    )
  } catch {
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '마이페이지 정보를 불러오지 못했습니다.' },
      { status: 500, headers: NO_CACHE_HEADERS }
    )
  }
}
