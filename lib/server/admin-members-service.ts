import { createSupabaseAdminClient } from './supabase-admin'
import {
  isCancelledOrRefunded,
  resolveValidLivePurchaseTimestampMs,
  type AdminOrderRawRow,
} from './admin-orders-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/admin-members-service must only be used on the server')
}

export interface AdminMemberProfileRaw {
  id: string
  email: string | null
  name: string | null
  phone?: string | null
  role: string | null
  account_status?: string | null
  withdrawn_at?: string | null
  created_at?: string | null
  updated_at?: string | null
  zipcode?: string | null
  address?: string | null
  detail_address?: string | null
}

export interface AdminMemberListItem {
  id: string
  email: string
  name: string
  phone: string
  role: string
  accountStatus: 'active' | 'withdrawn'
  joinedAt: string | null
  providers: string[]
  validOrderCount: number
  purchaseSegment: 'none' | 'first' | 'repeat'
  totalPaidAmount: number
  cancelRefundCount: number
  lastOrderAt: string | null
}

export interface AdminMemberDetail extends AdminMemberListItem {
  hasShippingAddress: boolean
  shippingSummary: string | null
  orders: Array<{
    id: string
    merchantUid: string
    createdAt: string
    productName: string
    totalAmount: number
    refundAmount: number
    orderStatus: string
    paymentStatus: string
    refundStatus: string
    isValidPurchase: boolean
    items: Array<{ productName: string; productType: string; quantity: number; lineTotal: number }>
  }>
  claims: Array<{
    id: string
    orderId: string
    claimType: string
    status: string
    reasonCategory: string
    createdAt: string
  }>
}

/**
 * STEP 06의 resolveValidLivePurchaseTimestampMs / isCancelledOrRefunded 기준을 재사용하여
 * 회원별 유효 구매 건수, 첫 구매/재구매 구분, 누적 결제 금액, 취소·환불 건수를 집계한다.
 */
export function aggregateAdminMembersPure(params: {
  profiles: AdminMemberProfileRaw[]
  orders: AdminOrderRawRow[]
  providerMap?: Map<string, string[]>
  search?: string
  statusFilter?: 'all' | 'active' | 'withdrawn'
}): {
  items: AdminMemberListItem[]
  counts: { all: number; active: number; withdrawn: number; repeatBuyers: number }
} {
  const ordersByUser = new Map<string, AdminOrderRawRow[]>()
  for (const o of params.orders) {
    const uid = typeof o.user_id === 'string' ? o.user_id : ''
    if (!uid) continue
    const list = ordersByUser.get(uid) || []
    list.push(o)
    ordersByUser.set(uid, list)
  }

  const allItems: AdminMemberListItem[] = params.profiles.map((p) => {
    const userOrders = ordersByUser.get(p.id) || []
    let validOrderCount = 0
    let totalPaidAmount = 0
    let cancelRefundCount = 0
    let lastOrderAt: string | null = null

    for (const o of userOrders) {
      if (o.is_test === true || o.is_legacy === true) continue
      const createdAt = typeof o.created_at === 'string' ? o.created_at : null
      if (createdAt && (!lastOrderAt || createdAt > lastOrderAt)) {
        lastOrderAt = createdAt
      }
      if (isCancelledOrRefunded(o)) {
        cancelRefundCount += 1
      }
      const validTs = resolveValidLivePurchaseTimestampMs(o)
      if (validTs !== null) {
        validOrderCount += 1
        const net = Math.max(0, Number(o.total_amount || 0) - Number(o.refund_amount || 0))
        totalPaidAmount += net
      }
    }

    const purchaseSegment: 'none' | 'first' | 'repeat' =
      validOrderCount >= 2 ? 'repeat' : validOrderCount === 1 ? 'first' : 'none'

    const accountStatus: 'active' | 'withdrawn' =
      p.account_status === 'withdrawn' ? 'withdrawn' : 'active'

    return {
      id: p.id,
      email: p.email || '',
      name: p.name || '',
      phone: p.phone || '',
      role: p.role || 'user',
      accountStatus,
      joinedAt: p.created_at || null,
      providers: params.providerMap?.get(p.id) || ['email'],
      validOrderCount,
      purchaseSegment,
      totalPaidAmount,
      cancelRefundCount,
      lastOrderAt,
    }
  })

  const counts = {
    all: allItems.length,
    active: allItems.filter((m) => m.accountStatus === 'active').length,
    withdrawn: allItems.filter((m) => m.accountStatus === 'withdrawn').length,
    repeatBuyers: allItems.filter((m) => m.purchaseSegment === 'repeat').length,
  }

  const q = (params.search || '').trim().toLowerCase()
  const statusFilter = params.statusFilter || 'all'

  const filtered = allItems.filter((m) => {
    if (statusFilter !== 'all' && m.accountStatus !== statusFilter) return false
    if (!q) return true
    return (
      m.name.toLowerCase().includes(q) ||
      m.email.toLowerCase().includes(q) ||
      m.phone.replace(/[^0-9]/g, '').includes(q.replace(/[^0-9]/g, '') || q)
    )
  })

  return { items: filtered, counts }
}

async function fetchAuthProviderMap(): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>()
  try {
    const admin = createSupabaseAdminClient()
    const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
    for (const u of data?.users || []) {
      const providers = Array.isArray(u.app_metadata?.providers)
        ? (u.app_metadata.providers as string[])
        : u.app_metadata?.provider
        ? [String(u.app_metadata.provider)]
        : ['email']
      map.set(u.id, providers)
    }
  } catch {
    // non-fatal fallback
  }
  return map
}

export async function listAdminMembers(params: {
  search?: string
  statusFilter?: 'all' | 'active' | 'withdrawn'
}) {
  const admin = createSupabaseAdminClient()
  const [{ data: profiles, error: profErr }, { data: orders, error: ordErr }, providerMap] =
    await Promise.all([
      admin
        .from('profiles')
        .select('id, email, name, phone, role, account_status, withdrawn_at, created_at, updated_at')
        .order('created_at', { ascending: false })
        .limit(1000),
      admin
        .from('orders')
        .select(
          'id, user_id, customer_email, created_at, total_amount, refund_amount, order_status, payment_status, refund_status, payment_method, is_test, is_legacy, deposit_confirmed_at, payments(status, verified_at)'
        )
        .eq('is_legacy', false)
        .eq('is_test', false)
        .not('user_id', 'is', null)
        .limit(5000),
      fetchAuthProviderMap(),
    ])

  if (profErr) throw new Error(`Failed to fetch profiles: ${profErr.message}`)
  if (ordErr) throw new Error(`Failed to fetch member orders: ${ordErr.message}`)

  return aggregateAdminMembersPure({
    profiles: (profiles || []) as AdminMemberProfileRaw[],
    orders: (orders || []) as AdminOrderRawRow[],
    providerMap,
    search: params.search,
    statusFilter: params.statusFilter,
  })
}

export async function getAdminMemberDetail(memberId: string): Promise<AdminMemberDetail | null> {
  const admin = createSupabaseAdminClient()
  const [{ data: profile, error: profErr }, { data: orders, error: ordErr }, { data: claims }, authRes] =
    await Promise.all([
      admin
        .from('profiles')
        .select(
          'id, email, name, phone, role, account_status, withdrawn_at, created_at, updated_at, zipcode, address, detail_address'
        )
        .eq('id', memberId)
        .maybeSingle(),
      admin
        .from('orders')
        .select(
          'id, merchant_uid, user_id, customer_email, created_at, product_name, product_title, total_amount, refund_amount, order_status, payment_status, refund_status, payment_method, is_test, is_legacy, deposit_confirmed_at, payments(status, verified_at), order_items(product_name, product_type, quantity, line_total)'
        )
        .eq('user_id', memberId)
        .eq('is_legacy', false)
        .eq('is_test', false)
        .order('created_at', { ascending: false })
        .limit(200),
      admin
        .from('order_claim_requests')
        .select('id, order_id, claim_type, status, reason_category, created_at')
        .eq('requester_user_id', memberId)
        .order('created_at', { ascending: false })
        .limit(100),
      admin.auth.admin.getUserById(memberId).catch(() => ({ data: null })),
    ])

  if (profErr) throw new Error(`Failed to fetch member profile: ${profErr.message}`)
  if (ordErr) throw new Error(`Failed to fetch member orders: ${ordErr.message}`)
  if (!profile) return null

  const authUser = (authRes as any)?.data?.user
  const providers = Array.isArray(authUser?.app_metadata?.providers)
    ? (authUser.app_metadata.providers as string[])
    : authUser?.app_metadata?.provider
    ? [String(authUser.app_metadata.provider)]
    : ['email']

  const providerMap = new Map<string, string[]>([[memberId, providers]])
  const aggregated = aggregateAdminMembersPure({
    profiles: [profile as AdminMemberProfileRaw],
    orders: (orders || []) as AdminOrderRawRow[],
    providerMap,
  })
  const base = aggregated.items[0]

  const hasShippingAddress = Boolean(profile.zipcode && profile.address)
  const shippingSummary = hasShippingAddress
    ? `(${profile.zipcode}) ${profile.address}${profile.detail_address ? ' ***' : ''}`
    : null

  return {
    ...base,
    hasShippingAddress,
    shippingSummary,
    orders: (orders || []).map((o: any) => ({
      id: String(o.id),
      merchantUid: String(o.merchant_uid || ''),
      createdAt: String(o.created_at || ''),
      productName: String(o.product_title || o.product_name || '상품'),
      totalAmount: Number(o.total_amount || 0),
      refundAmount: Number(o.refund_amount || 0),
      orderStatus: String(o.order_status || ''),
      paymentStatus: String(o.payment_status || ''),
      refundStatus: String(o.refund_status || 'none'),
      isValidPurchase: resolveValidLivePurchaseTimestampMs(o as AdminOrderRawRow) !== null,
      items: Array.isArray(o.order_items)
        ? o.order_items.map((it: any) => ({
            productName: String(it.product_name || ''),
            productType: String(it.product_type || ''),
            quantity: Number(it.quantity || 1),
            lineTotal: Number(it.line_total || 0),
          }))
        : [],
    })),
    claims: (claims || []).map((c: any) => ({
      id: String(c.id),
      orderId: String(c.order_id || ''),
      claimType: String(c.claim_type || ''),
      status: String(c.status || ''),
      reasonCategory: String(c.reason_category || ''),
      createdAt: String(c.created_at || ''),
    })),
  }
}
