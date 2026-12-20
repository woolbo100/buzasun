import crypto from 'node:crypto'
import { sanitizeUtmToken } from '../crm'
import {
  ALL_FUNNEL_EVENTS,
  MARKETING_FUNNEL_DEFAULT_BRAND,
  buildFunnelDedupKeyPure,
  parseSanitizedAttributionHeaderPure,
  resolveFunnelChannelAndLumoraPure,
  sanitizeFunnelPathPure,
  type MarketingFunnelEventType,
} from '../marketing-funnel'
import { createSupabaseAdminClient } from './supabase-admin'
import { sendMetaCapiPurchaseSafe } from './external-tracking-service'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/marketing-funnel-service must only be used on the server')
}

function isMissingFunnelTableError(
  err: { code?: string; message?: string } | null | undefined
): boolean {
  if (!err) return false
  const msg = (err.message || '').toLowerCase()
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  )
}

export function isMarketingFunnelEnabled(): boolean {
  const flag = (process.env.MARKETING_FUNNEL_ENABLED || '').trim().toLowerCase()
  return flag === 'true' || flag === '1'
}

export function hashFunnelVisitorSeed(seed: string): string {
  return crypto.createHash('sha256').update(`bdh-funnel:${seed}`).digest('hex').slice(0, 48)
}

export interface RecordFunnelEventParams {
  brand?: string
  eventType: MarketingFunnelEventType
  visitorSeed: string
  visitorHashOverride?: string | null
  userId?: string | null
  buyerType?: 'member' | 'guest'
  path?: string | null
  contentSlug?: string | null
  productId?: string | null
  ctaId?: string | null
  ctaType?: string | null
  shareMethod?: string | null
  utmSource?: string | null
  utmMedium?: string | null
  utmCampaign?: string | null
  utmContent?: string | null
  utmTerm?: string | null
  lumoraTestKey?: string | null
  referralCode?: string | null
  referrerHost?: string | null
  orderId?: string | null
  externalOrderId?: string | null
  amount?: number | null
  hasAdConsent?: boolean | null
  isTestOrder?: boolean
  nowMs?: number
}

/**
 * 비차단 퍼널 이벤트 기록 함수.
 * - DB 미적용(034 마이그레이션 전) 또는 일시 오류 시에도 예외를 던지지 않고 기존 흐름을 100% 보호한다.
 * - 개인정보(이메일·전화번호·이름)를 저장하지 않으며, 마케팅 수신 동의를 절대 변경하지 않는다.
 */
export async function recordMarketingFunnelEventSafe(
  params: RecordFunnelEventParams
): Promise<{ recorded: boolean; deduplicated?: boolean; disabled?: boolean }> {
  try {
    if (!ALL_FUNNEL_EVENTS.has(params.eventType)) {
      return { recorded: false }
    }

    // 전역 안전 스위치 OFF 시 DB 조회·쓰기 없이 즉시 종료 (기존 결제·페이지 지연 영향 0)
    if (!isMarketingFunnelEnabled()) {
      return { recorded: false, disabled: true }
    }

    const brand = params.brand || MARKETING_FUNNEL_DEFAULT_BRAND
    const visitorHash =
      params.visitorHashOverride && /^[a-f0-9]{16,64}$/i.test(params.visitorHashOverride)
        ? params.visitorHashOverride
        : hashFunnelVisitorSeed(params.visitorSeed || 'anonymous')
    const safePath = sanitizeFunnelPathPure(params.path)
    const contentSlug = sanitizeUtmToken(params.contentSlug, 100)
    const productId = sanitizeUtmToken(params.productId, 100)
    const ctaId = sanitizeUtmToken(params.ctaId, 120)
    const ctaType = sanitizeUtmToken(params.ctaType, 40)
    const shareMethod = sanitizeUtmToken(params.shareMethod, 30)
    const utmSource = sanitizeUtmToken(params.utmSource, 60)
    const utmMedium = sanitizeUtmToken(params.utmMedium, 60)
    const utmCampaign = sanitizeUtmToken(params.utmCampaign, 80)
    const utmContent = sanitizeUtmToken(params.utmContent, 80)
    const utmTerm = sanitizeUtmToken(params.utmTerm, 80)
    const referralCode = sanitizeUtmToken(params.referralCode, 40)
    const referrerHost = sanitizeUtmToken(params.referrerHost, 80)

    const { sourceChannel, lumoraTestKey } = resolveFunnelChannelAndLumoraPure({
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      referrerHost,
      referralCode,
      lumoraTestKey: params.lumoraTestKey,
    })

    const dedupKey = buildFunnelDedupKeyPure({
      eventType: params.eventType,
      visitorHash,
      orderId: params.orderId,
      contentSlug,
      productId,
      ctaId,
      shareMethod,
      path: safePath,
      nowMs: params.nowMs,
    })

    const admin = createSupabaseAdminClient()
    const { error } = await admin.from('marketing_funnel_events').insert({
      brand,
      event_type: params.eventType,
      visitor_hash: visitorHash,
      user_id: params.userId || null,
      buyer_type: params.buyerType || (params.userId ? 'member' : 'guest'),
      path: safePath,
      content_slug: contentSlug,
      product_id: productId,
      cta_id: ctaId,
      cta_type: ctaType,
      share_method: shareMethod,
      source_channel: sourceChannel,
      utm_source: utmSource,
      utm_medium: utmMedium,
      utm_campaign: utmCampaign,
      utm_content: utmContent,
      utm_term: utmTerm,
      lumora_test_key: lumoraTestKey,
      referral_code: referralCode,
      referrer_host: referrerHost,
      order_id: params.orderId || null,
      amount:
        typeof params.amount === 'number' && Number.isFinite(params.amount) && params.amount >= 0
          ? Math.floor(params.amount)
          : null,
      dedup_key: dedupKey,
    })

    if (error) {
      if (error.code === '23505') {
        return { recorded: false, deduplicated: true }
      }
      if (!isMissingFunnelTableError(error)) {
        console.error('[marketing-funnel] insert error:', error.message)
      }
      return { recorded: false }
    }

    // 영속 DB dedup_key(purchase:<orderId>) 삽입이 최초 1회 성공한 경우에만 서버 CAPI를 await 전송
    // -> 서버리스 재시작·동시 웹훅 호출 시 중복 방지 + 응답 종료로 인한 이벤트 유실 방지
    if (
      params.eventType === 'purchase_complete' &&
      (params.externalOrderId || params.orderId) &&
      typeof params.amount === 'number' &&
      params.amount > 0
    ) {
      await sendMetaCapiPurchaseSafe({
        orderId: String(params.externalOrderId || params.orderId),
        productId: params.productId,
        amount: params.amount,
        isTestOrder: Boolean(params.isTestOrder),
        hasAdConsent: params.hasAdConsent === true,
        eventSourceUrl: params.path ? `https://www.baekdohwa.com${params.path}` : null,
      }).catch(() => null)
    }

    return { recorded: true }
  } catch (err) {
    console.error(
      '[marketing-funnel] unexpected error:',
      err instanceof Error ? err.message : 'unknown'
    )
    return { recorded: false }
  }
}

/**
 * 주문 생성(/api/orders/prepare, /api/orders/bank-transfer) 직후 체크아웃 귀속 스냅샷을
 * order_id가 연결된 begin_checkout 이벤트로 비차단 저장한다.
 * - 회원·비회원 모두 결제 시점의 정확한 visitor_hash와 검증된 UTM·루모라 유입 정보를 고정한다.
 * - 이후 PG 승인·웹훅·무통장 입금확인 어디에서 결제가 완료되어도 동일한 귀속 기준이 일관되게 적용된다.
 * - MARKETING_FUNNEL_ENABLED가 OFF이면 아무것도 기록하지 않으며, 오류가 나도 주문을 방해하지 않는다.
 */
export async function recordPreparedOrderCheckoutFunnelSafe(params: {
  orderId: string
  isTestOrder?: boolean
  userId?: string | null
  buyerType: 'member' | 'guest'
  visitorSeed: string
  productId?: string | null
  amount?: number | null
  rawAttributionHeader?: string | null
  brand?: string
}): Promise<{ recorded: boolean; deduplicated?: boolean; disabled?: boolean }> {
  if (params.isTestOrder || !params.orderId) {
    return { recorded: false }
  }
  if (!isMarketingFunnelEnabled()) {
    return { recorded: false, disabled: true }
  }
  try {
    const attr = parseSanitizedAttributionHeaderPure(params.rawAttributionHeader)
    return await recordMarketingFunnelEventSafe({
      brand: params.brand || MARKETING_FUNNEL_DEFAULT_BRAND,
      eventType: 'begin_checkout',
      visitorSeed: params.visitorSeed,
      userId: params.userId || null,
      buyerType: params.buyerType,
      path: '/checkout',
      productId: params.productId || null,
      utmSource: attr?.utmSource || null,
      utmMedium: attr?.utmMedium || null,
      utmCampaign: attr?.utmCampaign || null,
      utmContent: attr?.utmContent || null,
      utmTerm: attr?.utmTerm || null,
      lumoraTestKey: attr?.lumoraTestKey || null,
      referralCode: attr?.referralCode || null,
      referrerHost: attr?.referrerHost || null,
      orderId: params.orderId,
      amount: typeof params.amount === 'number' ? params.amount : null,
    })
  } catch {
    return { recorded: false }
  }
}

/**
 * 서버 검증 완료된 결제(PG 승인·웹훅·무통장 입금확인)에서만 호출되는 구매 완료 퍼널 이벤트.
 * - 테스트 주문(isTestOrder === true)은 제외한다.
 * - dedup_key = purchase:<orderId> 로 웹훅/클라이언트 중복 호출 시 멱등성을 100% 보장한다.
 * - 1순위: 주문 생성 시점에 기록된 해당 order_id의 begin_checkout 스냅샷(정확한 visitor_hash + 검증된 UTM)을 재사용한다.
 *   (비회원 구매 및 이미 로그인된 회원의 최근 루모라 유입을 타 브라우저·타 방문 혼입 없이 일관되게 귀속)
 * - 2순위(폴백): 기존 CRM 유입(crm_attributions) 및 추천인 원장(affiliate_order_commissions)을 보강 참조한다.
 */
export async function recordPurchaseCompleteFunnelEventSafe(params: {
  orderId: string
  isTestOrder?: boolean
  brand?: string
}): Promise<{ recorded: boolean; deduplicated?: boolean; disabled?: boolean }> {
  if (params.isTestOrder || !params.orderId) {
    return { recorded: false }
  }
  if (!isMarketingFunnelEnabled()) {
    return { recorded: false, disabled: true }
  }
  const brand = params.brand || MARKETING_FUNNEL_DEFAULT_BRAND
  try {
    const admin = createSupabaseAdminClient()
    const { data: order, error: ordErr } = await admin
      .from('orders')
      .select('id, merchant_uid, user_id, buyer_type, product_id, total_amount, is_test')
      .eq('id', params.orderId)
      .maybeSingle()

    if (ordErr || !order || order.is_test) {
      return { recorded: false }
    }

    let visitorHashOverride: string | null = null
    let utmSource: string | null = null
    let utmMedium: string | null = null
    let utmCampaign: string | null = null
    let utmContent: string | null = null
    let utmTerm: string | null = null
    let lumoraTestKey: string | null = null
    let referralCode: string | null = null
    let referrerHost: string | null = null

    // 1순위: 동일 order_id의 체크아웃 시점 귀속 스냅샷 우선 사용 (PG 승인·웹훅·무통장 공통)
    const { data: checkoutSnap } = await admin
      .from('marketing_funnel_events')
      .select(
        'visitor_hash, utm_source, utm_medium, utm_campaign, utm_content, utm_term, lumora_test_key, referral_code, referrer_host'
      )
      .eq('brand', brand)
      .eq('order_id', params.orderId)
      .eq('event_type', 'begin_checkout')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (checkoutSnap) {
      visitorHashOverride = checkoutSnap.visitor_hash || null
      utmSource = checkoutSnap.utm_source || null
      utmMedium = checkoutSnap.utm_medium || null
      utmCampaign = checkoutSnap.utm_campaign || null
      utmContent = checkoutSnap.utm_content || null
      utmTerm = checkoutSnap.utm_term || null
      lumoraTestKey = checkoutSnap.lumora_test_key || null
      referralCode = checkoutSnap.referral_code || null
      referrerHost = checkoutSnap.referrer_host || null
    }

    // 2순위(폴백): 체크아웃 스냅샷에 UTM이 없는 회원 주문만 CRM 유입 원장 참조
    if (!utmSource && !referrerHost && order.user_id) {
      const { data: crmAttr } = await admin
        .from('crm_attributions')
        .select('utm_source, utm_medium, utm_campaign, utm_content, utm_term, referral_code')
        .eq('brand', brand)
        .eq('customer_key', `member:${order.user_id}`)
        .maybeSingle()
      if (crmAttr) {
        utmSource = crmAttr.utm_source || null
        utmMedium = crmAttr.utm_medium || null
        utmCampaign = crmAttr.utm_campaign || null
        utmContent = crmAttr.utm_content || null
        utmTerm = crmAttr.utm_term || null
        if (!referralCode) referralCode = crmAttr.referral_code || null
      }
    }

    const { data: affRow } = await admin
      .from('affiliate_order_commissions')
      .select('referral_code_snapshot')
      .eq('brand', brand)
      .eq('order_id', params.orderId)
      .maybeSingle()
    if (affRow?.referral_code_snapshot && !referralCode) {
      referralCode = affRow.referral_code_snapshot
    }

    return await recordMarketingFunnelEventSafe({
      brand,
      eventType: 'purchase_complete',
      visitorSeed: order.user_id ? `user:${order.user_id}` : `order:${order.id}`,
      visitorHashOverride,
      userId: order.user_id || null,
      buyerType: order.buyer_type === 'member' || order.user_id ? 'member' : 'guest',
      path: '/order-success',
      productId: order.product_id || null,
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
      lumoraTestKey,
      referralCode,
      referrerHost,
      orderId: order.id,
      externalOrderId: order.merchant_uid || order.id,
      amount: Number(order.total_amount || 0),
      isTestOrder: Boolean(params.isTestOrder || order.is_test),
    })
  } catch (err) {
    console.error(
      '[marketing-funnel] purchase_complete error:',
      err instanceof Error ? err.message : 'unknown'
    )
    return { recorded: false }
  }
}
