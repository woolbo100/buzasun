import { createSupabaseAdminClient } from './supabase-admin'
import { ResendEmailSender } from './email-sender'
import { escapeHtml } from './email-templates'
import {
  COUPON_PRODUCT_TYPE_OPTIONS,
  formatCouponBenefit,
  formatKstDateShort,
  type CouponApplyScope,
  type CouponDiscountType,
} from '../coupon'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/coupon-emails must only be used on the server')
}

const OFFICIAL_SITE_URL = 'https://www.baekdohwa.com'
const PRODUCT_TYPE_LABEL_MAP = new Map<string, string>(
  COUPON_PRODUCT_TYPE_OPTIONS.map((o) => [o.value, o.label])
)

function getSiteBaseUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '')
  if (
    !raw ||
    raw.includes('vercel.app') ||
    raw.includes('localhost') ||
    raw === 'https://baekdohwa.com' ||
    raw === 'http://baekdohwa.com' ||
    raw === 'http://www.baekdohwa.com'
  ) {
    return OFFICIAL_SITE_URL
  }
  return raw
}

export interface CouponIssuedEmailRenderParams {
  customerName: string
  couponName: string
  discountType: CouponDiscountType
  discountValue: number
  maxDiscountAmount: number | null
  minOrderAmount: number
  applicableSummary: string
  periodSummary: string
}

export function renderCouponIssuedEmail(params: CouponIssuedEmailRenderParams): {
  subject: string
  html: string
  text: string
} {
  const baseUrl = getSiteBaseUrl()
  const myCouponsUrl = `${baseUrl}/mypage?tab=coupons`
  const benefitLabel = formatCouponBenefit(
    params.discountType,
    params.discountValue,
    params.maxDiscountAmount
  )

  const safeName = escapeHtml(params.customerName || '회원')
  const safeCouponName = escapeHtml(params.couponName)
  const safeBenefit = escapeHtml(benefitLabel)
  const safeScope = escapeHtml(params.applicableSummary)
  const safePeriod = escapeHtml(params.periodSummary)
  const safeMinOrder =
    params.minOrderAmount > 0 ? `${params.minOrderAmount.toLocaleString()}원 이상 구매 시` : '제한 없음'
  const maxDiscountRowHtml =
    params.discountType === 'percent' && params.maxDiscountAmount && params.maxDiscountAmount > 0
      ? `<tr><td style="padding:4px 0;"><strong>최대 할인 금액:</strong> ${params.maxDiscountAmount.toLocaleString()}원</td></tr>`
      : ''

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />백도화에서 사용하실 수 있는 특별 할인 쿠폰이 발급되었습니다.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:18px;font-size:13px;line-height:1.8;">
      <tr><td style="padding:4px 0;"><strong>쿠폰 이름:</strong> ${safeCouponName}</td></tr>
      <tr><td style="padding:4px 0;"><strong>할인 혜택:</strong> <span style="color:#6B1D2F;font-weight:700;">${safeBenefit}</span></td></tr>
      ${maxDiscountRowHtml}
      <tr><td style="padding:4px 0;"><strong>최소 구매 금액:</strong> ${escapeHtml(safeMinOrder)}</td></tr>
      <tr><td style="padding:4px 0;"><strong>적용 가능 상품:</strong> ${safeScope}</td></tr>
      <tr><td style="padding:4px 0;"><strong>사용 가능 기간:</strong> ${safePeriod}</td></tr>
    </table>
    <div style="margin:18px 0 0 0;padding:14px 16px;background-color:#FAF5EC;border:1px solid #EADFD0;border-radius:10px;font-size:13px;line-height:1.75;color:#4A362F;">
      <p style="margin:0 0 6px 0;font-weight:700;color:#3B151E;">쿠폰 사용 방법</p>
      <p style="margin:0;">회원님 계정으로 직접 발급된 쿠폰이므로 <strong>별도의 쿠폰 코드를 입력하실 필요 없이</strong>, 결제 페이지의 <strong>‘보유 쿠폰 선택’</strong>에서 바로 선택하여 할인 혜택을 적용하실 수 있습니다.</p>
    </div>
    <p style="margin:16px 0 0 0;font-size:11px;line-height:1.6;color:#7D695B;">
      ※ 본 메일은 백도화 매력학당(buzasun@naver.com)에서 발송된 쿠폰 발급 안내입니다. 혜택 안내 메일 수신을 원치 않으시면 고객센터(buzasun@naver.com)로 수신 거부를 요청해 주세요.
    </p>
  `

  const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>쿠폰 발급 안내</title>
</head>
<body style="margin:0;padding:0;background-color:#F7F1E5;font-family:'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif;color:#2B1D1A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#FFFDF8;border:1px solid #D8C7AE;border-radius:18px;overflow:hidden;">
          <tr>
            <td style="padding:28px 28px 20px 28px;border-bottom:1px solid #EADFD0;text-align:center;background-color:#FAF5EC;">
              <p style="margin:0 0 6px 0;font-size:11px;letter-spacing:3px;color:#9B7847;font-weight:700;">BAEKDOHWA</p>
              <h1 style="margin:0;font-size:22px;line-height:1.4;color:#3B151E;font-weight:700;">쿠폰이 발급되었습니다</h1>
              <p style="margin:8px 0 0 0;font-size:13px;color:#6B584E;">회원님께 드리는 백도화의 특별한 혜택입니다.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              ${bodyHtml}
              <div style="margin:26px 0 8px 0;text-align:center;">
                <a href="${escapeHtml(myCouponsUrl)}" style="display:inline-block;padding:14px 28px;background-color:#6B1D2F;color:#FAF5EC;text-decoration:none;border-radius:12px;font-size:14px;font-weight:700;">
                  마이페이지 나의 쿠폰 바로가기
                </a>
              </div>
              <p style="margin:24px 0 0 0;padding-top:18px;border-top:1px solid #EADFD0;font-size:13px;color:#7A5E48;font-style:italic;text-align:center;">&ldquo;숙명은 주어지지만, 운명은 선택하는 것이다.&rdquo;</p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 28px;background-color:#F3EAD9;border-top:1px solid #D8C7AE;font-size:12px;line-height:1.7;color:#5C473D;">
              <p style="margin:0 0 4px 0;font-weight:700;color:#3B151E;">백도화 매력학당</p>
              <p style="margin:0;">홈페이지: <a href="${escapeHtml(baseUrl)}" style="color:#6B1D2F;text-decoration:underline;">${escapeHtml(baseUrl)}</a></p>
              <p style="margin:0;">고객지원 이메일: buzasun@naver.com · 카카오톡 채널: https://pf.kakao.com/_CxdfxgG</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

  const textLines = [
    `안녕하세요, ${params.customerName || '회원'}님.`,
    '백도화에서 사용하실 수 있는 할인 쿠폰이 발급되었습니다.',
    '',
    `- 쿠폰 이름: ${params.couponName}`,
    `- 할인 혜택: ${benefitLabel}`,
    ...(params.discountType === 'percent' && params.maxDiscountAmount && params.maxDiscountAmount > 0
      ? [`- 최대 할인 금액: ${params.maxDiscountAmount.toLocaleString()}원`]
      : []),
    `- 최소 구매 금액: ${safeMinOrder}`,
    `- 적용 가능 상품: ${params.applicableSummary}`,
    `- 사용 가능 기간: ${params.periodSummary}`,
    '',
    '사용 방법: 별도 쿠폰 코드 입력 없이 결제 페이지의 [보유 쿠폰 선택]에서 바로 적용하실 수 있습니다.',
    `나의 쿠폰 확인: ${myCouponsUrl}`,
    '',
    '수신 거부 문의: buzasun@naver.com',
  ]

  return {
    subject: `[백도화] ${params.couponName} 쿠폰이 발급되었습니다`,
    html,
    text: textLines.join('\n'),
  }
}

export const PROMOTIONAL_COUPON_EMAIL_ENABLED = false

export async function sendCouponIssuedEmailsSafe(params: {
  coupon: {
    id: string
    name: string
    discount_type: CouponDiscountType
    discount_value: number
    max_discount_amount: number | null
    min_order_amount: number
    apply_scope: CouponApplyScope
    applicable_product_ids: string[]
    applicable_product_types: string[]
    validity_type: 'fixed_period' | 'days_after_issue'
    starts_at: string | null
    ends_at: string | null
  }
  issuedRows: Array<{
    userCouponId: string
    userId: string
    expiresAt: string | null
  }>
}): Promise<{
  sentCount: number
  failedCount: number
  skippedCount: number
  blockedReason?: string
}> {
  if (!params.issuedRows || params.issuedRows.length === 0) {
    return { sentCount: 0, failedCount: 0, skippedCount: 0 }
  }

  // 광고성 정보 수신 동의 관리 기능(STEP 12 CRM / STEP 13 뉴스레터) 연동 전까지 서버에서 프로모션 쿠폰 이메일 발송 차단
  if (!PROMOTIONAL_COUPON_EMAIL_ENABLED) {
    return {
      sentCount: 0,
      failedCount: 0,
      skippedCount: params.issuedRows.length,
      blockedReason: 'MARKETING_CONSENT_REQUIRED',
    }
  }

  const admin = createSupabaseAdminClient()
  const sender = new ResendEmailSender()

  // 적용 상품명 요약 준비
  let applicableSummary = '전체 상품'
  if (params.coupon.apply_scope === 'products' && params.coupon.applicable_product_ids.length > 0) {
    const { data: prods } = await admin
      .from('products')
      .select('name')
      .in('id', params.coupon.applicable_product_ids)
    const names = ((prods || []) as Array<{ name: string }>).map((p) => p.name).filter(Boolean)
    applicableSummary = names.length > 0 ? names.join(', ') : '지정 상품'
  } else if (params.coupon.apply_scope === 'product_types' && params.coupon.applicable_product_types.length > 0) {
    applicableSummary = params.coupon.applicable_product_types
      .map((t) => PRODUCT_TYPE_LABEL_MAP.get(t) || t)
      .join(', ')
  }

  const userIds = Array.from(new Set(params.issuedRows.map((r) => r.userId)))
  const { data: profiles } = await admin
    .from('profiles')
    .select('id, name, email')
    .in('id', userIds)
  const profileMap = new Map<string, { name: string | null; email: string | null }>()
  for (const p of (profiles || []) as Array<{ id: string; name: string | null; email: string | null }>) {
    profileMap.set(p.id, { name: p.name, email: p.email })
  }

  let sentCount = 0
  let failedCount = 0
  let skippedCount = 0

  for (const row of params.issuedRows) {
    try {
      const prof = profileMap.get(row.userId)
      const recipientEmail = (prof?.email || '').trim()
      if (!recipientEmail || !recipientEmail.includes('@')) {
        skippedCount++
        continue
      }

      const idempotencyKey = `coupon_issued:${row.userCouponId}`
      const { data: existingJob } = await admin
        .from('email_outbox')
        .select('id, status')
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle()

      if (existingJob) {
        skippedCount++
        continue
      }

      const periodSummary = row.expiresAt
        ? `${params.coupon.validity_type === 'fixed_period' && params.coupon.starts_at ? `${formatKstDateShort(params.coupon.starts_at)} ~ ` : ''}${formatKstDateShort(row.expiresAt)} 까지`
        : '기한 제한 없음'

      const rendered = renderCouponIssuedEmail({
        customerName: prof?.name || recipientEmail.split('@')[0] || '회원',
        couponName: params.coupon.name,
        discountType: params.coupon.discount_type,
        discountValue: params.coupon.discount_value,
        maxDiscountAmount: params.coupon.max_discount_amount,
        minOrderAmount: params.coupon.min_order_amount,
        applicableSummary,
        periodSummary,
      })

      const { data: inserted, error: insErr } = await admin
        .from('email_outbox')
        .insert({
          order_id: null,
          user_id: row.userId,
          email_type: 'coupon_issued',
          recipient_email: recipientEmail,
          is_test: false,
          status: 'pending',
          idempotency_key: idempotencyKey,
        })
        .select('id')
        .single()

      if (insErr) {
        console.error('[sendCouponIssuedEmailsSafe] outbox insert error:', insErr.message)
        failedCount++
        continue
      }

      const sendRes = await sender.sendTransactionalEmail({
        toEmail: recipientEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey,
      })

      if (sendRes.sent) {
        await admin
          .from('email_outbox')
          .update({
            status: 'accepted_by_provider',
            provider_message_id: sendRes.providerMessageId || null,
            sent_at: new Date().toISOString(),
            attempt_count: 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id', inserted.id)
        sentCount++
      } else {
        await admin
          .from('email_outbox')
          .update({
            status: 'failed',
            last_error: (sendRes.errorMessage || 'send failed').slice(0, 500),
            attempt_count: 1,
            updated_at: new Date().toISOString(),
          })
          .eq('id', inserted.id)
        failedCount++
      }
    } catch (err) {
      console.error('[sendCouponIssuedEmailsSafe] unexpected error:', err instanceof Error ? err.message : 'unknown')
      failedCount++
    }
  }

  return { sentCount, failedCount, skippedCount }
}
