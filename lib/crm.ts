export const CRM_BRAND = 'baekdohwa' as const
export const CRM_MARKETING_CONSENT_VERSION = 'v1.0-2026-12' as const

export const CRM_MARKETING_CONSENT_NOTICE = {
  title: '[선택] 이메일 마케팅 정보 수신 동의',
  purpose: '신규 콘텐츠, 이벤트, 혜택, 뉴스레터 등 광고성 정보 이메일 안내',
  items: '이메일 주소, 수신 동의·철회 일시 및 경로',
  retention: '수신 동의 철회 또는 회원 탈퇴 시까지 (단, 동의·철회 증빙 이력은 확인 목적 범위 내 보관)',
  withdrawal: '마이페이지 > 회원정보에서 언제든 수신 동의 및 철회 가능',
  refusal: '선택 항목이며, 동의하지 않아도 회원가입 및 모든 상품 구매·서비스 이용에 불이익이 없습니다.',
} as const

export type CrmCustomerType =
  | 'member'
  | 'first_purchase'
  | 'repeat_purchase'
  | 'guest_buyer'
  | 'free_content'
  | 'newsletter_subscriber'

export const CRM_CUSTOMER_TYPE_LABELS: Record<CrmCustomerType, string> = {
  member: '일반 가입 회원',
  first_purchase: '첫 구매 고객',
  repeat_purchase: '재구매 고객',
  guest_buyer: '비회원 구매 고객',
  free_content: '무료 콘텐츠 신청 고객',
  newsletter_subscriber: '뉴스레터 구독 고객',
}

export type MarketingConsentStatus = 'agreed' | 'declined' | 'no_history' | 'withdrawn'

export const MARKETING_CONSENT_LABELS: Record<MarketingConsentStatus, string> = {
  agreed: '수신 동의',
  declined: '수신 미동의',
  no_history: '동의 이력 없음',
  withdrawn: '수신 철회',
}

export type CrmAttributionChannel =
  | 'direct'
  | 'naver'
  | 'google'
  | 'instagram'
  | 'youtube'
  | 'threads'
  | 'tiktok'
  | 'lumora'
  | 'newsletter'
  | 'referral'
  | 'other'
  | 'unknown'

export const CRM_CHANNEL_LABELS: Record<CrmAttributionChannel, string> = {
  direct: '직접 방문',
  naver: '네이버',
  google: '구글',
  instagram: '인스타그램',
  youtube: '유튜브',
  threads: '스레드',
  tiktok: '틱톡',
  lumora: '루모라',
  newsletter: '뉴스레터',
  referral: '추천인',
  other: '기타',
  unknown: '확인 불가',
}

export type CrmTagColor = 'plum' | 'rose' | 'gold' | 'emerald' | 'sky' | 'amber' | 'slate'

export const CRM_TAG_COLORS: Array<{ id: CrmTagColor; label: string; badgeCls: string }> = [
  { id: 'plum', label: '플럼', badgeCls: 'bg-[#6E2334]/45 text-rose-100 border-rose-300/35' },
  { id: 'rose', label: '로즈', badgeCls: 'bg-rose-500/20 text-rose-200 border-rose-400/35' },
  { id: 'gold', label: '샴페인 골드', badgeCls: 'bg-amber-500/20 text-amber-200 border-amber-400/35' },
  { id: 'emerald', label: '에메랄드', badgeCls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35' },
  { id: 'sky', label: '스카이', badgeCls: 'bg-sky-500/20 text-sky-200 border-sky-400/35' },
  { id: 'amber', label: '앰버', badgeCls: 'bg-orange-500/20 text-orange-200 border-orange-400/35' },
  { id: 'slate', label: '슬레이트', badgeCls: 'bg-white/10 text-white/80 border-white/20' },
]

export interface CrmTagRecord {
  id: string
  name: string
  color: CrmTagColor
  description: string | null
  createdAt: string
}

export interface CrmSegmentFilters {
  memberScope?: 'all' | 'member' | 'guest'
  customerType?: CrmCustomerType | 'all'
  joinedWithinDays?: number | null
  purchaseStage?: 'all' | 'no_purchase' | 'first_purchase' | 'repeat_purchase'
  lastPurchaseOlderThanDays?: number | null
  minPurchaseCount?: number | null
  minNetPaidAmount?: number | null
  productCategory?: 'all' | 'digital_ebook' | 'digital_report' | 'digital_bundle' | 'physical'
  usedCouponOnly?: boolean
  tagId?: string | null
  marketingConsent?: MarketingConsentStatus | 'all'
  channel?: CrmAttributionChannel | 'all'
}

export interface CrmSegmentDefinition {
  id: string
  name: string
  description: string
  filters: CrmSegmentFilters
  isSystem: boolean
  customerCount?: number
  marketingEligibleCount?: number
}

export const DEFAULT_CRM_SEGMENTS: CrmSegmentDefinition[] = [
  {
    id: 'sys_new_members_30d',
    name: '최근 30일 신규 회원',
    description: '최근 30일 이내 가입한 일반 회원',
    filters: { memberScope: 'member', joinedWithinDays: 30 },
    isSystem: true,
  },
  {
    id: 'sys_members_no_purchase',
    name: '가입 후 구매 이력이 없는 회원',
    description: '회원가입 완료 후 아직 유효 구매 이력이 없는 회원',
    filters: { memberScope: 'member', purchaseStage: 'no_purchase' },
    isSystem: true,
  },
  {
    id: 'sys_first_purchase',
    name: '첫 구매 고객',
    description: '유효 구매 1회 완료 고객 (회원·비회원)',
    filters: { purchaseStage: 'first_purchase' },
    isSystem: true,
  },
  {
    id: 'sys_repeat_purchase',
    name: '재구매 고객',
    description: '유효 구매 2회 이상 완료 고객',
    filters: { purchaseStage: 'repeat_purchase' },
    isSystem: true,
  },
  {
    id: 'sys_ebook_buyers',
    name: '전자책 구매 고객',
    description: '전자책 또는 전자책 번들을 구매한 고객',
    filters: { productCategory: 'digital_ebook' },
    isSystem: true,
  },
  {
    id: 'sys_report_buyers',
    name: '리포트 구매 고객',
    description: '선천코드 리포트를 구매한 고객',
    filters: { productCategory: 'digital_report' },
    isSystem: true,
  },
  {
    id: 'sys_dormant_buyers_90d',
    name: '최근 90일 구매 이력이 없는 기존 구매 고객',
    description: '기존 구매 이력이 있으나 최근 90일간 추가 구매가 없는 고객',
    filters: { minPurchaseCount: 1, lastPurchaseOlderThanDays: 90 },
    isSystem: true,
  },
  {
    id: 'sys_marketing_email_agreed',
    name: '이메일 마케팅 수신 동의 고객',
    description: '유효한 이메일 마케팅 수신 동의 상태이며 탈퇴하지 않은 고객',
    filters: { marketingConsent: 'agreed' },
    isSystem: true,
  },
]

export interface CrmCustomerListItem {
  customerKey: string
  userId: string | null
  isMember: boolean
  accountStatus: 'active' | 'withdrawn' | 'guest'
  displayName: string
  email: string
  customerTypes: CrmCustomerType[]
  autoTags: string[]
  customTags: CrmTagRecord[]
  registeredAt: string | null
  firstPurchaseAt: string | null
  lastPurchaseAt: string | null
  purchaseCount: number
  grossPaidAmount: number
  refundedAmount: number
  netPaidAmount: number
  purchasedCategories: Array<'digital_ebook' | 'digital_report' | 'digital_bundle' | 'physical'>
  usedCouponCount: number
  marketingConsentStatus: MarketingConsentStatus
  marketingConsentUpdatedAt: string | null
  marketingEmailEligible: boolean
  firstChannel: CrmAttributionChannel
  lastChannel: CrmAttributionChannel
  utmSource: string | null
  utmMedium: string | null
  utmCampaign: string | null
  referralCode: string | null
}

export interface CrmDashboardSummary {
  period: '7d' | '30d' | '90d' | 'custom'
  startDate: string
  endDate: string
  cumulative: {
    totalCustomers: number
    totalMembers: number
    totalGuestBuyers: number
    purchasingCustomers: number
    firstPurchaseCustomers: number
    repeatPurchaseCustomers: number
    nonPurchasingMembers: number
    marketingAgreedCustomers: number
    repeatPurchaseRate: number
  }
  inPeriod: {
    newMembers: number
    newPurchasers: number
    newMarketingAgreed: number
  }
  signupTrend: Array<{ date: string; label: string; count: number }>
  consentTrend: Array<{ date: string; label: string; count: number }>
  categoryDistribution: Array<{ category: string; label: string; customerCount: number }>
  channelDistribution: Array<{ channel: CrmAttributionChannel; label: string; customerCount: number }>
}

/**
 * UTM source / referrer 문자열을 백도화 표준 유입 채널로 정규화한다.
 * 개인정보나 전체 URL을 저장하지 않고 채널 식별자만 반환한다.
 */
export function normalizeAttributionChannel(raw?: string | null): CrmAttributionChannel {
  const v = (raw || '').trim().toLowerCase()
  if (!v) return 'unknown'
  if (v === 'direct' || v === '(direct)' || v === 'none') return 'direct'
  if (v.includes('naver') || v.includes('blog.naver') || v.includes('cafe.naver')) return 'naver'
  if (v.includes('google') || v.includes('gclid')) return 'google'
  if (v.includes('insta') || v === 'ig') return 'instagram'
  if (v.includes('youtube') || v.includes('youtu.be') || v === 'yt') return 'youtube'
  if (v.includes('thread')) return 'threads'
  if (v.includes('tiktok')) return 'tiktok'
  if (v.includes('lumora') || v.includes('루모라')) return 'lumora'
  if (v.includes('newsletter') || v.includes('email') || v.includes('edm')) return 'newsletter'
  if (v.includes('ref') || v.includes('referral') || v.includes('추천')) return 'referral'
  if (v === 'unknown') return 'unknown'
  return 'other'
}

/**
 * CSV 수식 삽입 공격(Formula Injection) 방지 이스케이프.
 * 셀 값이 =, +, -, @, 탭, 개행으로 시작하면 앞에 작은따옴표(')를 붙여 중화한다.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value)
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
  const escaped = neutralized.replace(/"/g, '""')
  return `"${escaped}"`
}

export function sanitizeUtmToken(raw?: string | null, maxLen = 80): string | null {
  if (typeof raw !== 'string') return null
  const clean = raw.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, maxLen)
  if (!clean) return null
  // 이메일·전화번호·JWT 토큰처럼 보이는 민감 패턴은 저장 차단
  if (
    clean.includes('@') ||
    /^eyJ[A-Za-z0-9_-]{10,}/.test(clean) ||
    /(?:01[016789]|02|0[3-6][1-5])[-.\s]?\d{3,4}[-.\s]?\d{4}/.test(clean)
  ) {
    return null
  }
  return clean
}
