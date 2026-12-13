import { createSupabaseAdminClient } from './supabase-admin'
import {
  isLegacyOrder,
  resolveCustomerIdentity,
  resolveValidLivePurchaseTimestampMs,
  type AdminOrderRawRow,
} from './admin-orders-service'
import { toKstDateKey } from './admin-dashboard-service'
import {
  CRM_BRAND,
  CRM_CHANNEL_LABELS,
  CRM_CUSTOMER_TYPE_LABELS,
  CRM_MARKETING_CONSENT_VERSION,
  DEFAULT_CRM_SEGMENTS,
  MARKETING_CONSENT_LABELS,
  normalizeAttributionChannel,
  sanitizeCsvCell,
  sanitizeUtmToken,
  type CrmAttributionChannel,
  type CrmCustomerListItem,
  type CrmCustomerType,
  type CrmDashboardSummary,
  type CrmSegmentDefinition,
  type CrmSegmentFilters,
  type CrmTagColor,
  type CrmTagRecord,
  type MarketingConsentStatus,
} from '../crm'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/crm-service must only be used on the server')
}

export class CrmServiceError extends Error {
  readonly code: string
  readonly status: number
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 86_400_000

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  const msg = (err.message || '').toLowerCase()
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  )
}

export interface CrmProfileInput {
  id: string
  email: string | null
  name: string | null
  role: string | null
  account_status?: string | null
  created_at: string | null
}

export interface CrmOrderInput extends AdminOrderRawRow {
  merchant_uid?: string | null
  product_name?: string | null
  product_title?: string | null
  coupon_id?: string | null
  coupon_snapshot?: Record<string, unknown> | null
}

export interface CrmConsentRow {
  customer_key: string
  user_id?: string | null
  email?: string | null
  channel?: string | null
  status: 'agreed' | 'declined' | 'withdrawn'
  consent_source?: string | null
  consent_version?: string | null
  agreed_at?: string | null
  withdrawn_at?: string | null
  updated_at?: string | null
}

export interface CrmConsentLogRow {
  id?: string
  customer_key: string
  previous_status: string
  new_status: string
  consent_source: string
  consent_version: string
  acted_by: string
  created_at: string
}

export interface CrmAttributionRow {
  customer_key: string
  first_channel: string | null
  last_channel: string | null
  utm_source?: string | null
  utm_medium?: string | null
  utm_campaign?: string | null
  utm_content?: string | null
  utm_term?: string | null
  referral_code?: string | null
  campaign_key?: string | null
  first_seen_at?: string | null
  last_seen_at?: string | null
}

export interface CrmNewsletterSubscriberInput {
  email: string
  subscriber_type: 'member' | 'guest'
  status: string
  source?: string | null
  subscribed_at?: string | null
  confirmed_at?: string | null
  unsubscribed_at?: string | null
  updated_at?: string | null
}

export interface CrmRawDataset {
  profiles: CrmProfileInput[]
  orders: CrmOrderInput[]
  tags: CrmTagRecord[]
  customerTagMap: Map<string, string[]>
  consentsByKey: Map<string, CrmConsentRow>
  consentLogs: CrmConsentLogRow[]
  attributionsByKey: Map<string, CrmAttributionRow>
  customSegments: CrmSegmentDefinition[]
  newsletterSubscribers?: CrmNewsletterSubscriberInput[]
  migrationPending: boolean
}

/**
 * 이메일 마케팅 실제 발송 자격 판별 (향후 STEP 13 뉴스레터·쿠폰 이메일 발송 직전 재검사 공용)
 * - 유효한 수신 동의('agreed') 상태이고
 * - 탈퇴 회원이 아니며('withdrawn' 제외)
 * - 유효한 이메일 주소가 존재하는 경우에만 true
 */
export function isValidEmailMarketingRecipient(customer: Pick<CrmCustomerListItem, 'marketingConsentStatus' | 'accountStatus' | 'email'>): boolean {
  if (customer.marketingConsentStatus !== 'agreed') return false
  if (customer.accountStatus === 'withdrawn') return false
  return Boolean(customer.email && customer.email.includes('@'))
}

function mapCategoryBucket(rawType: string | undefined): 'digital_ebook' | 'digital_report' | 'digital_bundle' | 'physical' {
  if (rawType === 'digital_report') return 'digital_report'
  if (rawType === 'digital_bundle' || rawType === 'bundle') return 'digital_bundle'
  if (rawType === 'physical') return 'physical'
  return 'digital_ebook'
}

/**
 * 순수 집계 함수: 기존 profiles + orders + CRM 보조 데이터를 결합해 통합 고객 목록을 생성한다.
 * - 회원(member:<uuid>)과 비회원(guest:<email>)은 이메일이 같아도 절대 자동 병합하지 않는다.
 * - 기존 STEP 06 유효 구매·고객 식별 및 환불 반영 순매출 기준을 재사용한다.
 */
export function buildUnifiedCrmCustomersPure(
  raw: Pick<
    CrmRawDataset,
    'profiles' | 'orders' | 'tags' | 'customerTagMap' | 'consentsByKey' | 'attributionsByKey' | 'newsletterSubscribers'
  >,
  options: { nowMs?: number; includeTestOrders?: boolean } = {}
): CrmCustomerListItem[] {
  const nowMs = options.nowMs ?? Date.now()
  const includeTestOrders = Boolean(options.includeTestOrders)
  const tagById = new Map<string, CrmTagRecord>(raw.tags.map((t) => [t.id, t]))

  type CustomerAccumulator = {
    customerKey: string
    userId: string | null
    isMember: boolean
    accountStatus: 'active' | 'withdrawn' | 'guest'
    displayName: string
    email: string
    registeredAt: string | null
    purchaseDatesMs: number[]
    grossPaidAmount: number
    refundedAmount: number
    categories: Set<'digital_ebook' | 'digital_report' | 'digital_bundle' | 'physical'>
    usedCouponCount: number
  }

  const accMap = new Map<string, CustomerAccumulator>()

  // 1) 일반 가입 회원(관리자 제외) 등록
  for (const p of raw.profiles) {
    if ((p.role || '').toLowerCase() === 'admin') continue
    const key = `member:${p.id}`
    const email = (p.email || '').trim().toLowerCase()
    const displayName = (p.name || '').trim() || (email ? email.split('@')[0] : '회원')
    accMap.set(key, {
      customerKey: key,
      userId: p.id,
      isMember: true,
      accountStatus: p.account_status === 'withdrawn' ? 'withdrawn' : 'active',
      displayName,
      email,
      registeredAt: p.created_at || null,
      purchaseDatesMs: [],
      grossPaidAmount: 0,
      refundedAmount: 0,
      categories: new Set(),
      usedCouponCount: 0,
    })
  }

  // 2) 유효 결제 주문 집계 (레거시 제외, 기본 실제 운영 주문만 집계)
  for (const o of raw.orders) {
    if (isLegacyOrder(o)) continue
    if (!includeTestOrders && Boolean(o.is_test)) continue
    if (includeTestOrders && !Boolean(o.is_test)) continue

    const identity = resolveCustomerIdentity(o)
    if (!identity) continue

    // 실제 운영 모드는 기존 STEP 06 유효 구매 판별 함수 그대로 재사용
    let paidMs: number | null = null
    if (!includeTestOrders) {
      paidMs = resolveValidLivePurchaseTimestampMs(o)
    } else {
      const payStatus = (o.payment_status || '').trim()
      if (payStatus === '결제완료') {
        const ts = Date.parse(o.deposit_confirmed_at || o.created_at || '')
        paidMs = Number.isFinite(ts) ? ts : null
      }
    }

    // 비회원 주문은 유효 구매가 확인된 경우에만 비회원 구매 고객으로 등록 (가상·미결제 제외)
    let acc = accMap.get(identity.key)
    if (!acc) {
      if (identity.basis !== 'guest_email' || paidMs === null) continue
      const email = (o.customer_email || '').trim().toLowerCase()
      acc = {
        customerKey: identity.key,
        userId: null,
        isMember: false,
        accountStatus: 'guest',
        displayName: (o.customer_name || '').trim() || (email ? email.split('@')[0] : '비회원'),
        email,
        registeredAt: o.created_at || null,
        purchaseDatesMs: [],
        grossPaidAmount: 0,
        refundedAmount: 0,
        categories: new Set(),
        usedCouponCount: 0,
      }
      accMap.set(identity.key, acc)
    } else if (!acc.isMember && o.created_at) {
      if (!acc.registeredAt || Date.parse(o.created_at) < Date.parse(acc.registeredAt)) {
        acc.registeredAt = o.created_at
      }
    }

    // 결제 승인 금액 및 환불 금액 집계 (관리자 대시보드 기준 일치)
    const livePays = (o.payments || []).filter(
      (p) => Boolean(p.is_test) === includeTestOrders && ['paid', 'cancelled', 'partial_cancelled'].includes(p.status || '')
    )
    const verifiedPay = livePays[0]
    const isVerifiedPaidRecord =
      Boolean(verifiedPay) ||
      (Boolean(o.deposit_confirmed_at) && ['결제완료', '환불완료', '취소완료'].includes(o.payment_status || ''))

    if (isVerifiedPaidRecord) {
      const paidAmt = verifiedPay
        ? Number(verifiedPay.amount || 0)
        : Number(o.total_amount ?? o.amount ?? 0)
      const hasConfirmedRefundStatus =
        ['환불완료', '취소완료'].includes(o.payment_status || '') ||
        ['completed', 'refunded', 'partial_refunded', 'partial_review_required'].includes(o.refund_status || '')
      const rawCancelled = verifiedPay
        ? Math.max(
            Number(verifiedPay.cancelled_amount || 0),
            hasConfirmedRefundStatus ? Number(o.refund_amount || 0) : 0
          )
        : hasConfirmedRefundStatus
        ? Number(o.refund_amount || 0)
        : 0
      const refundedAmt = Math.min(Math.max(0, paidAmt), Math.max(0, rawCancelled))

      acc.grossPaidAmount += paidAmt
      acc.refundedAmount += refundedAmt
    }

    if (paidMs !== null) {
      acc.purchaseDatesMs.push(paidMs)
      if (o.coupon_id || o.coupon_snapshot) {
        acc.usedCouponCount += 1
      }
      for (const item of o.order_items || []) {
        acc.categories.add(mapCategoryBucket(item.product_type))
      }
    }
  }

  // 2-1) 뉴스레터 구독자 등록 (구매 이력이 없어도 CRM에서 수신 동의·철회 상태를 조회 가능)
  // - 동일 이메일의 기존 회원(member:<uuid>)이 이미 존재하면 guest:<email> 중복 고객을 생성하지 않는다.
  // - pending_confirmation(미확인)은 포함하지 않는다.
  const memberEmailsSet = new Set<string>()
  for (const acc of accMap.values()) {
    if (acc.isMember && acc.email) {
      memberEmailsSet.add(acc.email.toLowerCase())
    }
  }

  for (const sub of raw.newsletterSubscribers || []) {
    if (sub.subscriber_type !== 'guest') continue
    if (sub.status !== 'active' && sub.status !== 'unsubscribed' && sub.status !== 'bounced' && sub.status !== 'complained') {
      continue
    }
    const email = (sub.email || '').trim().toLowerCase()
    if (!email || !email.includes('@')) continue
    if (memberEmailsSet.has(email)) continue
    const key = `guest:${email}`
    if (!accMap.has(key)) {
      accMap.set(key, {
        customerKey: key,
        userId: null,
        isMember: false,
        accountStatus: 'guest',
        displayName: email.split('@')[0] || '비회원',
        email,
        registeredAt: sub.subscribed_at || sub.confirmed_at || null,
        purchaseDatesMs: [],
        grossPaidAmount: 0,
        refundedAmount: 0,
        categories: new Set(),
        usedCouponCount: 0,
      })
    }
  }

  // 3) 통합 고객 뷰 조립
  const items: CrmCustomerListItem[] = []
  const newMemberCutoffMs = nowMs - 30 * DAY_MS

  for (const acc of accMap.values()) {
    acc.purchaseDatesMs.sort((a, b) => a - b)
    const purchaseCount = acc.purchaseDatesMs.length
    const firstPurchaseAt = purchaseCount > 0 ? new Date(acc.purchaseDatesMs[0]).toISOString() : null
    const lastPurchaseAt =
      purchaseCount > 0 ? new Date(acc.purchaseDatesMs[purchaseCount - 1]).toISOString() : null
    const netPaidAmount = Math.max(0, acc.grossPaidAmount - acc.refundedAmount)

    // 다중 고객 유형 부여 (강제 단일 분류 금지)
    const customerTypes: CrmCustomerType[] = []
    if (acc.isMember) {
      customerTypes.push('member')
    } else {
      customerTypes.push('guest_buyer')
    }
    if (purchaseCount === 1) {
      customerTypes.push('first_purchase')
    } else if (purchaseCount >= 2) {
      customerTypes.push('repeat_purchase')
    }

    // 자동 분류 태그 (사실 기반 구매·가입 데이터만 사용, 민감 추론 금지)
    const autoTags: string[] = []
    if (acc.isMember && acc.registeredAt && Date.parse(acc.registeredAt) >= newMemberCutoffMs) {
      autoTags.push('신규 회원')
    }
    if (purchaseCount === 1) autoTags.push('첫 구매 고객')
    if (purchaseCount >= 2) autoTags.push('재구매 고객')
    if (acc.categories.has('digital_ebook') || acc.categories.has('digital_bundle')) {
      autoTags.push('전자책 구매 고객')
    }
    if (acc.categories.has('digital_report')) {
      autoTags.push('리포트 구매 고객')
    }
    if (acc.categories.has('physical')) {
      autoTags.push('실물 상품 구매 고객')
    }

    // 관리자 커스텀 태그
    const assignedTagIds = raw.customerTagMap.get(acc.customerKey) || []
    const customTags = assignedTagIds
      .map((id) => tagById.get(id))
      .filter((t): t is CrmTagRecord => Boolean(t))

    // 마케팅 수신 동의
    // - 기존 회원은 명확한 동의 증빙 없으면 'no_history' 유지 (자동 동의 전환 금지)
    // - 탈퇴 회원은 무조건 'withdrawn' 처리
    // - 회원 이메일이 변경된 경우 이전 이메일의 수신 동의가 새 이메일로 자동 승계되지 않도록 차단
    const consentRow = raw.consentsByKey.get(acc.customerKey)
    const consentedEmail = (consentRow?.email || '').trim().toLowerCase()
    const isEmailChangedAfterAgree =
      consentRow?.status === 'agreed' &&
      Boolean(consentedEmail) &&
      Boolean(acc.email) &&
      consentedEmail !== acc.email.toLowerCase()
    const marketingConsentStatus: MarketingConsentStatus =
      acc.accountStatus === 'withdrawn'
        ? 'withdrawn'
        : isEmailChangedAfterAgree
        ? 'no_history'
        : consentRow?.status || 'no_history'
    const marketingConsentUpdatedAt = isEmailChangedAfterAgree
      ? null
      : consentRow?.updated_at || consentRow?.agreed_at || consentRow?.withdrawn_at || null

    // 유입 경로 (수집되지 않은 과거 데이터는 'unknown' = 확인 불가)
    const attrRow = raw.attributionsByKey.get(acc.customerKey)
    const firstChannel: CrmAttributionChannel = attrRow
      ? normalizeAttributionChannel(attrRow.first_channel)
      : 'unknown'
    const lastChannel: CrmAttributionChannel = attrRow
      ? normalizeAttributionChannel(attrRow.last_channel)
      : 'unknown'

    const record: CrmCustomerListItem = {
      customerKey: acc.customerKey,
      userId: acc.userId,
      isMember: acc.isMember,
      accountStatus: acc.accountStatus,
      displayName: acc.displayName,
      email: acc.email,
      customerTypes,
      autoTags,
      customTags,
      registeredAt: acc.registeredAt,
      firstPurchaseAt,
      lastPurchaseAt,
      purchaseCount,
      grossPaidAmount: acc.grossPaidAmount,
      refundedAmount: acc.refundedAmount,
      netPaidAmount,
      purchasedCategories: Array.from(acc.categories),
      usedCouponCount: acc.usedCouponCount,
      marketingConsentStatus,
      marketingConsentUpdatedAt,
      marketingEmailEligible: false,
      firstChannel,
      lastChannel,
      utmSource: attrRow?.utm_source || null,
      utmMedium: attrRow?.utm_medium || null,
      utmCampaign: attrRow?.utm_campaign || null,
      referralCode: attrRow?.referral_code || null,
    }
    record.marketingEmailEligible = isValidEmailMarketingRecipient(record)
    items.push(record)
  }

  return items
}

/**
 * 동적 세그먼트 조건 평가 (저장된 조건에 따라 실시간 고객 목록 필터링)
 */
export function matchesCrmSegmentFilters(
  c: CrmCustomerListItem,
  filters: CrmSegmentFilters,
  nowMs: number = Date.now()
): boolean {
  if (filters.memberScope === 'member' && !c.isMember) return false
  if (filters.memberScope === 'guest' && c.isMember) return false

  if (filters.customerType && filters.customerType !== 'all') {
    if (!c.customerTypes.includes(filters.customerType)) return false
  }

  if (typeof filters.joinedWithinDays === 'number' && filters.joinedWithinDays > 0) {
    if (!c.registeredAt) return false
    const regMs = Date.parse(c.registeredAt)
    if (!Number.isFinite(regMs) || nowMs - regMs > filters.joinedWithinDays * DAY_MS) return false
  }

  if (filters.purchaseStage === 'no_purchase' && c.purchaseCount !== 0) return false
  if (filters.purchaseStage === 'first_purchase' && c.purchaseCount !== 1) return false
  if (filters.purchaseStage === 'repeat_purchase' && c.purchaseCount < 2) return false

  if (typeof filters.minPurchaseCount === 'number' && filters.minPurchaseCount > 0) {
    if (c.purchaseCount < filters.minPurchaseCount) return false
  }

  if (typeof filters.lastPurchaseOlderThanDays === 'number' && filters.lastPurchaseOlderThanDays > 0) {
    if (!c.lastPurchaseAt) return false
    const lastMs = Date.parse(c.lastPurchaseAt)
    if (!Number.isFinite(lastMs) || nowMs - lastMs < filters.lastPurchaseOlderThanDays * DAY_MS) {
      return false
    }
  }

  if (typeof filters.minNetPaidAmount === 'number' && filters.minNetPaidAmount > 0) {
    if (c.netPaidAmount < filters.minNetPaidAmount) return false
  }

  if (filters.productCategory && filters.productCategory !== 'all') {
    if (filters.productCategory === 'digital_ebook') {
      if (
        !c.purchasedCategories.includes('digital_ebook') &&
        !c.purchasedCategories.includes('digital_bundle')
      ) {
        return false
      }
    } else if (!c.purchasedCategories.includes(filters.productCategory)) {
      return false
    }
  }

  if (filters.usedCouponOnly && c.usedCouponCount <= 0) return false

  if (filters.tagId) {
    if (!c.customTags.some((t) => t.id === filters.tagId)) return false
  }

  if (filters.marketingConsent && filters.marketingConsent !== 'all') {
    if (filters.marketingConsent === 'agreed') {
      if (!c.marketingEmailEligible) return false
    } else if (c.marketingConsentStatus !== filters.marketingConsent) {
      return false
    }
  }

  if (filters.channel && filters.channel !== 'all') {
    if (c.firstChannel !== filters.channel && c.lastChannel !== filters.channel) return false
  }

  return true
}

function buildKstDatesBetween(startKey: string, endKey: string): string[] {
  const result: string[] = []
  const startMs = Date.parse(`${startKey}T00:00:00Z`)
  const endMs = Date.parse(`${endKey}T00:00:00Z`)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs > endMs) return result
  const maxDays = 120
  let cur = startMs
  while (cur <= endMs && result.length < maxDays) {
    result.push(new Date(cur).toISOString().slice(0, 10))
    cur += DAY_MS
  }
  return result
}

/**
 * CRM 대시보드 통계 집계 (전체 누적 지표와 선택 기간 지표 명확히 구분)
 */
export function computeCrmDashboardSummary(
  customers: CrmCustomerListItem[],
  consentLogs: CrmConsentLogRow[],
  options: {
    period?: '7d' | '30d' | '90d' | 'custom'
    startDate?: string | null
    endDate?: string | null
    nowMs?: number
  } = {}
): CrmDashboardSummary {
  const nowMs = options.nowMs ?? Date.now()
  const period = options.period ?? '30d'
  const todayKey = toKstDateKey(new Date(nowMs).toISOString())!

  let startDate = todayKey
  let endDate = todayKey
  if (period === 'custom' && options.startDate && options.endDate) {
    startDate = options.startDate
    endDate = options.endDate >= options.startDate ? options.endDate : options.startDate
  } else {
    const days = period === '7d' ? 7 : period === '90d' ? 90 : 30
    const base = new Date(nowMs + KST_OFFSET_MS)
    base.setUTCHours(0, 0, 0, 0)
    startDate = new Date(base.getTime() - (days - 1) * DAY_MS).toISOString().slice(0, 10)
    endDate = todayKey
  }

  const totalCustomers = customers.length
  const totalMembers = customers.filter((c) => c.isMember).length
  const totalGuestBuyers = customers.filter((c) => !c.isMember).length
  const purchasingCustomers = customers.filter((c) => c.purchaseCount >= 1).length
  const firstPurchaseCustomers = customers.filter((c) => c.purchaseCount === 1).length
  const repeatPurchaseCustomers = customers.filter((c) => c.purchaseCount >= 2).length
  const nonPurchasingMembers = customers.filter((c) => c.isMember && c.purchaseCount === 0).length
  const marketingAgreedCustomers = customers.filter((c) => c.marketingEmailEligible).length
  const repeatPurchaseRate =
    purchasingCustomers > 0 ? Math.round((repeatPurchaseCustomers / purchasingCustomers) * 1000) / 10 : 0

  const dateKeys = buildKstDatesBetween(startDate, endDate)
  const signupMap = new Map<string, number>(dateKeys.map((d) => [d, 0]))
  const consentMap = new Map<string, number>(dateKeys.map((d) => [d, 0]))

  let newMembers = 0
  let newPurchasers = 0
  for (const c of customers) {
    if (c.isMember && c.registeredAt) {
      const k = toKstDateKey(c.registeredAt)
      if (k && k >= startDate && k <= endDate) {
        newMembers += 1
        if (signupMap.has(k)) signupMap.set(k, (signupMap.get(k) || 0) + 1)
      }
    }
    if (c.firstPurchaseAt) {
      const fp = toKstDateKey(c.firstPurchaseAt)
      if (fp && fp >= startDate && fp <= endDate) {
        newPurchasers += 1
      }
    }
  }

  let newMarketingAgreed = 0
  for (const log of consentLogs) {
    if (log.new_status !== 'agreed') continue
    const k = toKstDateKey(log.created_at)
    if (k && k >= startDate && k <= endDate) {
      newMarketingAgreed += 1
      if (consentMap.has(k)) consentMap.set(k, (consentMap.get(k) || 0) + 1)
    }
  }

  const categoryDefs: Array<{ category: 'digital_report' | 'digital_ebook' | 'digital_bundle' | 'physical'; label: string }> = [
    { category: 'digital_report', label: '선천코드 리포트' },
    { category: 'digital_ebook', label: '전자책' },
    { category: 'digital_bundle', label: '전자책 번들' },
    { category: 'physical', label: '실물 상품' },
  ]
  const categoryDistribution = categoryDefs.map((d) => ({
    category: d.category,
    label: d.label,
    customerCount: customers.filter((c) => c.purchasedCategories.includes(d.category)).length,
  }))

  const channelCountMap = new Map<CrmAttributionChannel, number>()
  for (const c of customers) {
    const ch = c.firstChannel || 'unknown'
    channelCountMap.set(ch, (channelCountMap.get(ch) || 0) + 1)
  }
  const channelDistribution = Array.from(channelCountMap.entries())
    .map(([channel, customerCount]) => ({
      channel,
      label: CRM_CHANNEL_LABELS[channel] || channel,
      customerCount,
    }))
    .sort((a, b) => b.customerCount - a.customerCount)

  return {
    period,
    startDate,
    endDate,
    cumulative: {
      totalCustomers,
      totalMembers,
      totalGuestBuyers,
      purchasingCustomers,
      firstPurchaseCustomers,
      repeatPurchaseCustomers,
      nonPurchasingMembers,
      marketingAgreedCustomers,
      repeatPurchaseRate,
    },
    inPeriod: {
      newMembers,
      newPurchasers,
      newMarketingAgreed,
    },
    signupTrend: dateKeys.map((d) => ({ date: d, label: `${d.slice(5, 7)}/${d.slice(8, 10)}`, count: signupMap.get(d) || 0 })),
    consentTrend: dateKeys.map((d) => ({ date: d, label: `${d.slice(5, 7)}/${d.slice(8, 10)}`, count: consentMap.get(d) || 0 })),
    categoryDistribution,
    channelDistribution,
  }
}

/**
 * CRM CSV 내보내기 생성 (개인정보 최소화: 연락처·배송주소·생년월일시·문의·인증정보 제외 + 수식 삽입 공격 방지)
 */
export function buildCrmExportCsv(customers: CrmCustomerListItem[]): string {
  const headers = [
    '고객 식별자',
    '고객명',
    '이메일',
    '고객 유형',
    '구매 횟수',
    '순결제 금액(원)',
    '최근 구매일(KST)',
    '고객 태그',
    '마케팅 수신 동의 상태',
    '최초 유입 경로',
    '최근 유입 경로',
  ]
  const lines = [headers.map((h) => sanitizeCsvCell(h)).join(',')]
  for (const c of customers) {
    const typeText = c.customerTypes.map((t) => CRM_CUSTOMER_TYPE_LABELS[t]).join(' / ')
    const tagText = [...c.autoTags, ...c.customTags.map((t) => t.name)].join(' / ')
    const lastPurchaseDate = toKstDateKey(c.lastPurchaseAt) || '-'
    lines.push(
      [
        sanitizeCsvCell(c.customerKey),
        sanitizeCsvCell(c.displayName),
        sanitizeCsvCell(c.email),
        sanitizeCsvCell(typeText),
        sanitizeCsvCell(c.purchaseCount),
        sanitizeCsvCell(c.netPaidAmount),
        sanitizeCsvCell(lastPurchaseDate),
        sanitizeCsvCell(tagText),
        sanitizeCsvCell(MARKETING_CONSENT_LABELS[c.marketingConsentStatus]),
        sanitizeCsvCell(CRM_CHANNEL_LABELS[c.firstChannel]),
        sanitizeCsvCell(CRM_CHANNEL_LABELS[c.lastChannel]),
      ].join(',')
    )
  }
  return '\uFEFF' + lines.join('\r\n')
}

/**
 * 운영 DB에서 CRM 통합 데이터셋 로드 (031 마이그레이션 전에도 기존 테이블로 안전하게 조회)
 */
export async function loadCrmRawDataset(): Promise<CrmRawDataset> {
  const admin = createSupabaseAdminClient()

  const [
    profilesRes,
    ordersRes,
    tagsRes,
    customerTagsRes,
    consentsRes,
    consentLogsRes,
    attributionsRes,
    segmentsRes,
    newsletterSubsRes,
  ] = await Promise.all([
    admin.from('profiles').select('id, email, name, role, account_status, created_at').limit(10000),
    admin
      .from('orders')
      .select(
        'id, merchant_uid, created_at, user_id, buyer_type, customer_name, customer_email, payment_method, payment_status, order_status, refund_status, refund_amount, total_amount, amount, deposit_confirmed_at, is_test, is_legacy, coupon_id, coupon_snapshot, order_items ( id, product_name, product_type, quantity, line_total ), payments ( id, status, amount, cancelled_amount, verified_at, created_at, is_test )'
      )
      .order('created_at', { ascending: false })
      .limit(10000),
    admin.from('crm_tags').select('id, name, color, description, created_at').eq('brand', CRM_BRAND).order('created_at', { ascending: true }),
    admin.from('crm_customer_tags').select('customer_key, tag_id').eq('brand', CRM_BRAND).limit(20000),
    admin
      .from('crm_marketing_consents')
      .select('customer_key, user_id, email, channel, status, consent_source, consent_version, agreed_at, withdrawn_at, updated_at')
      .eq('brand', CRM_BRAND)
      .eq('channel', 'email')
      .limit(10000),
    admin
      .from('crm_marketing_consent_logs')
      .select('id, customer_key, previous_status, new_status, consent_source, consent_version, acted_by, created_at')
      .eq('brand', CRM_BRAND)
      .eq('channel', 'email')
      .order('created_at', { ascending: false })
      .limit(10000),
    admin
      .from('crm_attributions')
      .select('customer_key, first_channel, last_channel, utm_source, utm_medium, utm_campaign, utm_content, utm_term, referral_code, campaign_key, first_seen_at, last_seen_at')
      .eq('brand', CRM_BRAND)
      .limit(10000),
    admin
      .from('crm_segments')
      .select('id, name, description, filters, is_system')
      .eq('brand', CRM_BRAND)
      .order('created_at', { ascending: false }),
    admin
      .from('newsletter_subscribers')
      .select('email, subscriber_type, status, source, subscribed_at, confirmed_at, unsubscribed_at, updated_at')
      .eq('brand', CRM_BRAND)
      .limit(10000),
  ])

  if (profilesRes.error) throw new Error(profilesRes.error.message)
  if (ordersRes.error) throw new Error(ordersRes.error.message)

  const crmErrors = [
    tagsRes.error,
    customerTagsRes.error,
    consentsRes.error,
    consentLogsRes.error,
    attributionsRes.error,
    segmentsRes.error,
  ].filter(Boolean)

  const migrationPending = crmErrors.some((e) => isMissingTableError(e))
  const fatalCrmErr = crmErrors.find((e) => !isMissingTableError(e))
  if (fatalCrmErr) {
    throw new Error(fatalCrmErr.message)
  }

  const tags: CrmTagRecord[] = migrationPending
    ? []
    : (tagsRes.data || []).map((t: any) => ({
        id: String(t.id),
        name: String(t.name),
        color: (t.color || 'plum') as CrmTagColor,
        description: t.description ?? null,
        createdAt: String(t.created_at || ''),
      }))

  const customerTagMap = new Map<string, string[]>()
  if (!migrationPending) {
    for (const row of (customerTagsRes.data || []) as Array<{ customer_key: string; tag_id: string }>) {
      const list = customerTagMap.get(row.customer_key) || []
      list.push(row.tag_id)
      customerTagMap.set(row.customer_key, list)
    }
  }

  const consentsByKey = new Map<string, CrmConsentRow>()
  if (!migrationPending) {
    for (const row of (consentsRes.data || []) as CrmConsentRow[]) {
      consentsByKey.set(row.customer_key, row)
    }
  }

  // 뉴스레터 구독자 수신 동의/철회 상태를 CRM consentsByKey에 동기화
  // - 동일 이메일의 기존 회원이 있으면 guest:<email> 중복 대신 해당 member:<id>에 뉴스레터 동의 상태를 반영 (기존 withdrawn 철회 최우선 유지)
  // - 수신 거부/반송/스팸 차단은 최우선으로 'withdrawn' 반영
  // - 명시적으로 활성 구독('active') 완료된 경우만 'agreed' 반영 (pending_confirmation 미동의 유지)
  const memberKeyByEmail = new Map<string, string>()
  for (const p of (profilesRes.data || []) as CrmProfileInput[]) {
    if ((p.role || '').toLowerCase() === 'admin') continue
    const em = (p.email || '').trim().toLowerCase()
    if (em) memberKeyByEmail.set(em, `member:${p.id}`)
  }

  const newsletterSubscribers: CrmNewsletterSubscriberInput[] =
    newsletterSubsRes.error && isMissingTableError(newsletterSubsRes.error)
      ? []
      : ((newsletterSubsRes.data || []) as CrmNewsletterSubscriberInput[])

  for (const sub of newsletterSubscribers) {
    const email = (sub.email || '').trim().toLowerCase()
    if (!email || !email.includes('@')) continue
    const matchedMemberKey = memberKeyByEmail.get(email)
    const key = matchedMemberKey || `guest:${email}`
    const existing = consentsByKey.get(key)

    if (sub.status === 'unsubscribed' || sub.status === 'bounced' || sub.status === 'complained') {
      consentsByKey.set(key, {
        customer_key: key,
        user_id: matchedMemberKey ? matchedMemberKey.slice('member:'.length) : null,
        email,
        channel: 'email',
        status: 'withdrawn',
        consent_source: sub.source || 'newsletter_unsubscribe',
        withdrawn_at: sub.unsubscribed_at || sub.updated_at || null,
        updated_at: sub.updated_at || sub.unsubscribed_at || null,
      })
    } else if (sub.status === 'active' && (!existing || existing.status !== 'withdrawn')) {
      consentsByKey.set(key, {
        customer_key: key,
        user_id: matchedMemberKey ? matchedMemberKey.slice('member:'.length) : null,
        email,
        channel: 'email',
        status: 'agreed',
        consent_source: sub.source || 'newsletter',
        agreed_at: sub.confirmed_at || sub.subscribed_at || null,
        updated_at: sub.updated_at || sub.confirmed_at || sub.subscribed_at || null,
      })
    }
  }

  const attributionsByKey = new Map<string, CrmAttributionRow>()
  if (!migrationPending) {
    for (const row of (attributionsRes.data || []) as CrmAttributionRow[]) {
      attributionsByKey.set(row.customer_key, row)
    }
  }

  const customSegments: CrmSegmentDefinition[] = migrationPending
    ? []
    : (segmentsRes.data || []).map((s: any) => ({
        id: String(s.id),
        name: String(s.name),
        description: String(s.description || ''),
        filters: (s.filters || {}) as CrmSegmentFilters,
        isSystem: Boolean(s.is_system),
      }))

  return {
    profiles: (profilesRes.data || []) as CrmProfileInput[],
    orders: (ordersRes.data || []) as unknown as CrmOrderInput[],
    tags,
    customerTagMap,
    consentsByKey,
    consentLogs: migrationPending ? [] : ((consentLogsRes.data || []) as CrmConsentLogRow[]),
    attributionsByKey,
    customSegments,
    newsletterSubscribers,
    migrationPending,
  }
}

/**
 * 고객 상세 조회 (리포트 원고·생년월일시·상대방 사주·비공개 문의는 절대 복제·포함하지 않음)
 */
export async function getAdminCrmCustomerDetail(customerKey: string) {
  const cleanKey = decodeURIComponent(customerKey || '').trim()
  if (!cleanKey.startsWith('member:') && !cleanKey.startsWith('guest:')) {
    throw new CrmServiceError(400, 'INVALID_CUSTOMER_KEY', '유효하지 않은 고객 식별자입니다.')
  }

  const raw = await loadCrmRawDataset()
  const allCustomers = buildUnifiedCrmCustomersPure(raw)
  const customer = allCustomers.find((c) => c.customerKey === cleanKey)
  if (!customer) {
    throw new CrmServiceError(404, 'CUSTOMER_NOT_FOUND', '해당 고객 정보를 찾을 수 없습니다.')
  }

  const admin = createSupabaseAdminClient()
  const isMember = cleanKey.startsWith('member:')
  const memberId = isMember ? cleanKey.slice('member:'.length) : null
  const guestEmail = !isMember ? cleanKey.slice('guest:'.length).toLowerCase() : null

  // 고객 주문 이력 (생년월일시·사주·리포트 원고 등 민감 필드 SELECT 제외)
  const customerOrders = raw.orders
    .filter((o) => {
      if (isLegacyOrder(o) || Boolean(o.is_test)) return false
      const id = resolveCustomerIdentity(o)
      return id?.key === cleanKey
    })
    .map((o) => ({
      id: o.id,
      merchantUid: o.merchant_uid || o.id.slice(0, 8),
      createdAt: o.created_at,
      productName: o.product_title || o.product_name || '상품',
      paymentMethod: o.payment_method || '',
      paymentStatus: o.payment_status || '',
      orderStatus: o.order_status || '',
      refundStatus: o.refund_status || 'none',
      totalAmount: Number(o.total_amount ?? o.amount ?? 0),
      refundAmount: Number(o.refund_amount ?? 0),
      couponName:
        o.coupon_snapshot && typeof o.coupon_snapshot === 'object'
          ? String((o.coupon_snapshot as Record<string, unknown>).couponName || (o.coupon_snapshot as Record<string, unknown>).name || '') || null
          : null,
      items: (o.order_items || []).map((i) => ({
        productName: i.product_name || '',
        productType: i.product_type || '',
        quantity: Number(i.quantity || 1),
        lineTotal: Number(i.line_total || 0),
      })),
    }))

  // 전자책·리포트 구매 권한 이력 (회원 기준)
  let entitlements: Array<{ id: string; entitlementType: string; status: string; grantedAt: string | null }> = []
  let authProviders: string[] = []
  if (memberId) {
    const [entRes, authUserRes] = await Promise.all([
      admin
        .from('user_entitlements')
        .select('id, entitlement_type, status, granted_at')
        .eq('user_id', memberId)
        .order('granted_at', { ascending: false })
        .limit(100),
      admin.auth.admin.getUserById(memberId).catch(() => ({ data: { user: null } })),
    ])
    if (!entRes.error && entRes.data) {
      entitlements = (entRes.data as any[]).map((e) => ({
        id: String(e.id),
        entitlementType: String(e.entitlement_type || ''),
        status: String(e.status || ''),
        grantedAt: e.granted_at || null,
      }))
    }
    const authUser = authUserRes?.data?.user
    if (authUser) {
      const providers = new Set<string>()
      const appProv = authUser.app_metadata?.providers
      if (Array.isArray(appProv)) appProv.forEach((p: string) => providers.add(p))
      if (typeof authUser.app_metadata?.provider === 'string') providers.add(authUser.app_metadata.provider)
      authProviders = Array.from(providers)
    }
  }

  // 관리자 메모 조회
  let adminNote = ''
  let adminNoteUpdatedAt: string | null = null
  if (!raw.migrationPending) {
    const noteRes = await admin
      .from('crm_customer_notes')
      .select('note, updated_at')
      .eq('brand', CRM_BRAND)
      .eq('customer_key', cleanKey)
      .maybeSingle()
    if (!noteRes.error && noteRes.data) {
      adminNote = String(noteRes.data.note || '')
      adminNoteUpdatedAt = noteRes.data.updated_at || null
    }
  }

  const consentLogs = raw.consentLogs
    .filter((l) => l.customer_key === cleanKey)
    .slice(0, 30)

  const attribution = raw.attributionsByKey.get(cleanKey) || null

  return {
    migrationPending: raw.migrationPending,
    customer,
    authProviders,
    memberAdminUrl: memberId ? `/admin/members?q=${encodeURIComponent(customer.email || memberId)}` : null,
    guestEmail,
    orders: customerOrders,
    entitlements,
    consentLogs,
    attribution: attribution
      ? {
          firstChannel: normalizeAttributionChannel(attribution.first_channel),
          lastChannel: normalizeAttributionChannel(attribution.last_channel),
          utmSource: attribution.utm_source || null,
          utmMedium: attribution.utm_medium || null,
          utmCampaign: attribution.utm_campaign || null,
          utmContent: attribution.utm_content || null,
          utmTerm: attribution.utm_term || null,
          referralCode: attribution.referral_code || null,
          campaignKey: attribution.campaign_key || null,
          firstSeenAt: attribution.first_seen_at || null,
          lastSeenAt: attribution.last_seen_at || null,
        }
      : null,
    adminNote,
    adminNoteUpdatedAt,
    availableTags: raw.tags,
  }
}

/**
 * 비회원 뉴스레터 구독자의 이메일 마케팅 수신 동의 / 철회 기록 (guest:<email> 독립 키, 기존 RPC 재사용)
 */
export async function upsertGuestMarketingConsent(params: {
  email: string
  agreed: boolean
  source: string
  consentVersion?: string
}): Promise<{
  status: 'agreed' | 'declined' | 'withdrawn'
  updatedAt: string
  migrationPending?: boolean
}> {
  const admin = createSupabaseAdminClient()
  const cleanEmail = params.email.trim().toLowerCase()
  const customerKey = `guest:${cleanEmail}`
  const version = params.consentVersion || CRM_MARKETING_CONSENT_VERSION
  const nowIso = new Date().toISOString()

  const { data: rpcData, error: rpcErr } = await admin.rpc('record_crm_marketing_consent', {
    p_brand: CRM_BRAND,
    p_customer_key: customerKey,
    p_user_id: null,
    p_email: cleanEmail,
    p_agreed: params.agreed,
    p_source: params.source,
    p_version: version,
  })

  if (rpcErr) {
    const msg = (rpcErr.message || '').toLowerCase()
    if (
      isMissingTableError(rpcErr) ||
      rpcErr.code === '42883' ||
      rpcErr.code === 'PGRST202' ||
      msg.includes('could not find the function')
    ) {
      return { status: params.agreed ? 'agreed' : 'declined', updatedAt: nowIso, migrationPending: true }
    }
    throw new Error(rpcErr.message)
  }

  const row = Array.isArray(rpcData) ? rpcData[0] : rpcData
  return {
    status: (row?.status || (params.agreed ? 'agreed' : 'withdrawn')) as 'agreed' | 'declined' | 'withdrawn',
    updatedAt: row?.updated_at || nowIso,
  }
}

/**
 * 고객 본인의 이메일 마케팅 수신 동의 / 철회 기록 (관리자 임의 생성·덮어쓰기 불가)
 */
export async function upsertCustomerMarketingConsent(params: {
  userId: string
  email: string
  agreed: boolean
  source: string
  consentVersion?: string
}): Promise<{
  status: 'agreed' | 'declined' | 'withdrawn'
  updatedAt: string
  migrationPending?: boolean
}> {
  const admin = createSupabaseAdminClient()
  const customerKey = `member:${params.userId}`
  const cleanEmail = params.email.trim().toLowerCase()
  const version = params.consentVersion || CRM_MARKETING_CONSENT_VERSION
  const nowIso = new Date().toISOString()

  // 단일 DB 트랜잭션 RPC로 동의 상태 + 증빙 로그를 원자적으로 저장한다.
  const { data: rpcData, error: rpcErr } = await admin.rpc('record_crm_marketing_consent', {
    p_brand: CRM_BRAND,
    p_customer_key: customerKey,
    p_user_id: params.userId,
    p_email: cleanEmail,
    p_agreed: params.agreed,
    p_source: params.source,
    p_version: version,
  })

  if (rpcErr) {
    const msg = (rpcErr.message || '').toLowerCase()
    if (
      isMissingTableError(rpcErr) ||
      rpcErr.code === '42883' ||
      rpcErr.code === 'PGRST202' ||
      msg.includes('could not find the function')
    ) {
      return { status: params.agreed ? 'agreed' : 'declined', updatedAt: nowIso, migrationPending: true }
    }
    throw new Error(rpcErr.message)
  }

  const row = Array.isArray(rpcData) ? rpcData[0] : rpcData
  const nextStatus = (row?.status as 'agreed' | 'declined' | 'withdrawn') || (params.agreed ? 'agreed' : 'declined')
  const updatedAt = (row?.updated_at as string) || nowIso

  return { status: nextStatus, updatedAt }
}

/**
 * 고객 유입 경로 및 UTM / 추천인 코드 안전 기록 (최초 유입 보존 + 최근 유입 갱신)
 */
export async function recordMemberAttributionSafe(params: {
  userId: string
  utmSource?: string | null
  utmMedium?: string | null
  utmCampaign?: string | null
  utmContent?: string | null
  utmTerm?: string | null
  referralCode?: string | null
  referrerHost?: string | null
}): Promise<{ recorded: boolean }> {
  try {
    const utmSource = sanitizeUtmToken(params.utmSource, 60)
    const utmMedium = sanitizeUtmToken(params.utmMedium, 60)
    const utmCampaign = sanitizeUtmToken(params.utmCampaign, 80)
    const utmContent = sanitizeUtmToken(params.utmContent, 80)
    const utmTerm = sanitizeUtmToken(params.utmTerm, 80)
    const referralCode = sanitizeUtmToken(params.referralCode, 40)
    const referrerHost = sanitizeUtmToken(params.referrerHost, 80)

    const detectedChannel: CrmAttributionChannel = referralCode
      ? 'referral'
      : normalizeAttributionChannel(utmSource || referrerHost || (utmMedium ? 'other' : 'direct'))

    const admin = createSupabaseAdminClient()
    const customerKey = `member:${params.userId}`
    const nowIso = new Date().toISOString()

    const existing = await admin
      .from('crm_attributions')
      .select('id, first_channel, first_seen_at')
      .eq('brand', CRM_BRAND)
      .eq('customer_key', customerKey)
      .maybeSingle()

    if (existing.error) {
      if (isMissingTableError(existing.error)) return { recorded: false }
      return { recorded: false }
    }

    const firstChannel =
      existing.data?.first_channel && existing.data.first_channel !== 'unknown'
        ? existing.data.first_channel
        : detectedChannel

    await admin.from('crm_attributions').upsert(
      {
        brand: CRM_BRAND,
        customer_key: customerKey,
        user_id: params.userId,
        first_channel: firstChannel,
        last_channel: detectedChannel,
        utm_source: utmSource,
        utm_medium: utmMedium,
        utm_campaign: utmCampaign,
        utm_content: utmContent,
        utm_term: utmTerm,
        referral_code: referralCode,
        campaign_key: utmCampaign,
        first_seen_at: existing.data?.first_seen_at || nowIso,
        last_seen_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: 'brand,customer_key' }
    )
    return { recorded: true }
  } catch {
    return { recorded: false }
  }
}

export function getAllCrmSegmentsWithCounts(
  customers: CrmCustomerListItem[],
  customSegments: CrmSegmentDefinition[],
  nowMs: number = Date.now()
): CrmSegmentDefinition[] {
  const combined = [...DEFAULT_CRM_SEGMENTS, ...customSegments]
  return combined.map((seg) => {
    const matched = customers.filter((c) => matchesCrmSegmentFilters(c, seg.filters, nowMs))
    return {
      ...seg,
      customerCount: matched.length,
      marketingEligibleCount: matched.filter((c) => c.marketingEmailEligible).length,
    }
  })
}
