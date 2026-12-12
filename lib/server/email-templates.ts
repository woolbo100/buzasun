if (typeof window !== 'undefined') {
  throw new Error('lib/server/email-templates must only be used on the server')
}

import { resolveCarrierTrackingInfo } from '@/lib/shipping-tracking'

export type OrderEmailType =
  | 'purchase_complete'
  | 'bank_deposit_guide'
  | 'report_ready'
  | 'order_cancelled'
  | 'refund_complete'
  | 'shipping_started'
  | 'member_welcome'
  | 'admin_new_member'
  | 'admin_new_order'
  | 'admin_order_cancelled_or_refunded'
  | 'claim_received'
  | 'admin_claim_received'
  | 'claim_decided'

export interface RenderedEmailContent {
  subject: string
  html: string
  text: string
}

export function escapeHtml(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const OFFICIAL_SITE_URL = 'https://www.baekdohwa.com'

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

function formatKstDateTime(raw: string | null | undefined): string {
  if (!raw) return '-'
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
}

function buildActionUrl(buyerType: string | null | undefined): { label: string; url: string } {
  const base = getSiteBaseUrl()
  if (buyerType === 'guest') {
    return {
      label: '비회원 주문 조회 · 인증하기',
      url: `${base}/orders/guest`,
    }
  }
  return {
    label: '나의 비밀서재(마이페이지) 바로가기',
    url: `${base}/mypage`,
  }
}

function wrapBaekdohwaLayout(params: {
  title: string
  subtitle: string
  bodyHtml: string
  ctaLabel: string
  ctaUrl: string
  includeBrandQuote: boolean
}): string {
  const baseUrl = escapeHtml(getSiteBaseUrl())
  const quoteHtml = params.includeBrandQuote
    ? `<p style="margin:24px 0 0 0;padding-top:18px;border-top:1px solid #EADFD0;font-size:13px;color:#7A5E48;font-style:italic;text-align:center;">&ldquo;숙명은 주어지지만, 운명은 선택하는 것이다.&rdquo;</p>`
    : ''

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(params.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F7F1E5;font-family:'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif;color:#2B1D1A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#FFFDF8;border:1px solid #D8C7AE;border-radius:18px;overflow:hidden;">
          <tr>
            <td style="padding:28px 28px 20px 28px;border-bottom:1px solid #EADFD0;text-align:center;background-color:#FAF5EC;">
              <p style="margin:0 0 6px 0;font-size:11px;letter-spacing:3px;color:#9B7847;font-weight:700;">BAEKDOHWA</p>
              <h1 style="margin:0;font-size:22px;line-height:1.4;color:#3B151E;font-weight:700;">${escapeHtml(params.title)}</h1>
              <p style="margin:8px 0 0 0;font-size:13px;color:#6B584E;">${escapeHtml(params.subtitle)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              ${params.bodyHtml}
              <div style="margin:28px 0 8px 0;text-align:center;">
                <a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;padding:14px 28px;background-color:#6B1D2F;color:#FAF5EC;text-decoration:none;border-radius:12px;font-size:14px;font-weight:700;">
                  ${escapeHtml(params.ctaLabel)}
                </a>
              </div>
              ${quoteHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 28px;background-color:#F3EAD9;border-top:1px solid #D8C7AE;font-size:12px;line-height:1.7;color:#5C473D;">
              <p style="margin:0 0 4px 0;font-weight:700;color:#3B151E;">백도화 매력학당</p>
              <p style="margin:0;">홈페이지: <a href="${baseUrl}" style="color:#6B1D2F;text-decoration:underline;">${baseUrl}</a></p>
              <p style="margin:0;">고객지원 이메일: buzasun@naver.com · 카카오톡 채널: https://pf.kakao.com/_CxdfxgG</p>
              <p style="margin:4px 0 0 0;color:#7D695B;">운영시간: 평일 10:00 - 18:00 (점심시간 12:00 - 13:30, 주말·공휴일 휴무)</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export function renderOrderEmail(params: {
  emailType: OrderEmailType
  orderId?: string | null
  buyerType: string | null
  customerName: string
  merchantUid: string
  productName: string
  quantity?: number | null
  bundleEbookTitles?: string[]
  totalAmount: number
  paymentMethod: string | null
  orderStatus?: string | null
  refundStatus?: string | null
  purchasedAt?: string | null
  hasEbook: boolean
  hasReport: boolean
  hasPhysical?: boolean
  subtotalAmount?: number
  shippingFee?: number
  shippingAddress?: {
    receiverName?: string | null
    receiverPhone?: string | null
    zipcode?: string | null
    address?: string | null
    detailAddress?: string | null
    deliveryNote?: string | null
  }
  shippingCarrier?: string | null
  shippingTrackingNumber?: string | null
  shippedAt?: string | null
  bankSnapshot?: {
    bankName?: string | null
    bankAccount?: string | null
    accountHolder?: string | null
    depositorName?: string | null
    paymentNotice?: string | null
  }
  reportVersionNo?: number | null
  cancelOrRefundReason?: string | null
  refundAmount?: number | null
  refundProcessedAt?: string | null
  claimInfo?: {
    claimId?: string | null
    claimNumber?: string | null
    requestType?: string | null
    status?: string | null
    reasonLabel?: string | null
    reasonDetail?: string | null
    rejectReason?: string | null
    expectedRefundAmount?: number | null
    actualRefundedAmount?: number | null
    deductedShippingFee?: number | null
    targetProductSummary?: string | null
    targetQuantity?: number | null
    targetProductAmount?: number | null
    createdAt?: string | null
  } | null
}): RenderedEmailContent {
  const action = buildActionUrl(params.buyerType)
  const safeName = escapeHtml(params.customerName || '고객')
  const safeUid = escapeHtml(params.merchantUid)
  const qtySuffix = params.quantity && params.quantity > 1 ? ` (${params.quantity}개)` : ''
  const displayProductName = `${params.productName}${qtySuffix}`
  const safeProd = escapeHtml(displayProductName)
  const amountText = `₩${Number(params.totalAmount || 0).toLocaleString('ko-KR')}`
  const methodLabel =
    params.paymentMethod === 'bank_transfer_manual'
      ? '무통장 입금'
      : params.paymentMethod === 'easy_pay'
      ? '간편결제'
      : '카드결제'

  if (params.emailType === 'purchase_complete') {
    const guides: string[] = []
    const textGuides: string[] = []
    if (params.hasEbook) {
      guides.push('<li><strong>전자책 안내:</strong> 구매하신 전자책은 마이페이지(비회원은 주문 조회 인증)에서 즉시 PDF를 다운로드하실 수 있습니다.</li>')
      textGuides.push('- 전자책 안내: 구매하신 전자책은 마이페이지(비회원은 주문 조회 인증)에서 즉시 PDF를 다운로드하실 수 있습니다.')
    }
    if (params.hasPhysical) {
      guides.push('<li><strong>실물 상품 배송 안내:</strong> 주문 내역 및 배송 정보 확인 후 상품이 준비되는 대로 입력하신 배송지로 순차 발송됩니다.</li>')
      textGuides.push('- 실물 상품 배송 안내: 주문 내역 및 배송 정보 확인 후 상품이 준비되는 대로 입력하신 배송지로 순차 발송됩니다.')
    }
    if (params.hasReport) {
      guides.push('<li><strong>선천코드 리포트 안내:</strong> 주문 접수 및 입력하신 정보를 바탕으로 제작이 진행되며, 완성 시 별도 안내 메일을 보내드립니다.</li>')
      textGuides.push('- 선천코드 리포트 안내: 주문 접수 및 입력하신 정보를 바탕으로 제작이 진행되며, 완성 시 별도 안내 메일을 보내드립니다.')
    }
    const when = formatKstDateTime(params.purchasedAt)
    const shippingFeeVal = Number(params.shippingFee ?? 0)
    const subtotalVal =
      typeof params.subtotalAmount === 'number'
        ? params.subtotalAmount
        : Math.max(0, Number(params.totalAmount || 0) - shippingFeeVal)
    const subtotalText = `₩${subtotalVal.toLocaleString('ko-KR')}`
    const shippingFeeText = shippingFeeVal > 0 ? `₩${shippingFeeVal.toLocaleString('ko-KR')}` : '무료'

    const amountRowsHtml = params.hasPhysical
      ? `
        <tr><td><strong>상품 금액:</strong> ${escapeHtml(subtotalText)}</td></tr>
        <tr><td><strong>배송비:</strong> ${escapeHtml(shippingFeeText)}</td></tr>
        <tr><td><strong>총 결제금액:</strong> ${escapeHtml(amountText)} (${escapeHtml(methodLabel)})</td></tr>
      `
      : `<tr><td><strong>결제 금액:</strong> ${escapeHtml(amountText)} (${escapeHtml(methodLabel)})</td></tr>`

    const addr = params.shippingAddress
    const fullAddr = [
      addr?.zipcode ? `(${addr.zipcode})` : '',
      addr?.address || '',
      addr?.detailAddress || '',
    ]
      .filter(Boolean)
      .join(' ')
    const shippingBoxHtml =
      params.hasPhysical && (addr?.receiverName || fullAddr)
        ? `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:14px;background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td style="padding-bottom:4px;color:#6B1D2F;"><strong>배송 정보</strong></td></tr>
        ${addr?.receiverName ? `<tr><td><strong>수령인:</strong> ${escapeHtml(addr.receiverName)}</td></tr>` : ''}
        ${addr?.receiverPhone ? `<tr><td><strong>연락처:</strong> ${escapeHtml(addr.receiverPhone)}</td></tr>` : ''}
        ${fullAddr ? `<tr><td><strong>배송지:</strong> ${escapeHtml(fullAddr)}</td></tr>` : ''}
        ${addr?.deliveryNote ? `<tr><td><strong>배송 메모:</strong> ${escapeHtml(addr.deliveryNote)}</td></tr>` : ''}
      </table>
      `
        : ''

    const bundleListHtml =
      params.bundleEbookTitles && params.bundleEbookTitles.length > 0
        ? `<tr><td><strong>구성 전자책:</strong> ${params.bundleEbookTitles.map((t) => escapeHtml(t)).join(', ')}</td></tr>`
        : ''

    const ctaLabel =
      params.hasPhysical && !params.hasEbook && !params.hasReport && params.buyerType !== 'guest'
        ? '주문 및 배송 확인하기'
        : action.label

    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />백도화 주문 결제가 정상적으로 확인되었습니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
        <tr><td><strong>구매 상품:</strong> ${safeProd}</td></tr>
        ${bundleListHtml}
        ${amountRowsHtml}
        <tr><td><strong>구매 일시:</strong> ${escapeHtml(when)} (KST)</td></tr>
      </table>
      ${shippingBoxHtml}
      ${guides.length > 0 ? `<ul style="margin:18px 0 0 0;padding-left:18px;font-size:13px;line-height:1.8;color:#4A2E23;">${guides.join('')}</ul>` : ''}
    `
    return {
      subject: `[백도화] 결제가 완료되었습니다 (${params.merchantUid})`,
      html: wrapBaekdohwaLayout({
        title: '구매가 완료되었습니다',
        subtitle: '백도화 비밀서재에서 구매하신 콘텐츠와 주문 내역을 확인하실 수 있습니다.',
        bodyHtml,
        ctaLabel,
        ctaUrl: action.url,
        includeBrandQuote: true,
      }),
      text: [
        `안녕하세요, ${params.customerName}님. 백도화 주문 결제가 확인되었습니다.`,
        `주문번호: ${params.merchantUid}`,
        `구매 상품: ${displayProductName}`,
        ...(params.bundleEbookTitles && params.bundleEbookTitles.length > 0
          ? [`구성 전자책: ${params.bundleEbookTitles.join(', ')}`]
          : []),
        ...(params.hasPhysical
          ? [`상품 금액: ${subtotalText}`, `배송비: ${shippingFeeText}`, `총 결제금액: ${amountText} (${methodLabel})`]
          : [`결제 금액: ${amountText} (${methodLabel})`]),
        `구매 일시: ${when} (KST)`,
        ...(params.hasPhysical && (addr?.receiverName || fullAddr)
          ? [
              '--- 배송 정보 ---',
              addr?.receiverName ? `수령인: ${addr.receiverName}` : '',
              addr?.receiverPhone ? `연락처: ${addr.receiverPhone}` : '',
              fullAddr ? `배송지: ${fullAddr}` : '',
              addr?.deliveryNote ? `배송 메모: ${addr.deliveryNote}` : '',
            ].filter(Boolean)
          : []),
        ...textGuides,
        `확인 링크: ${action.url}`,
      ].join('\n'),
    }
  }

  if (params.emailType === 'bank_deposit_guide') {
    const bank = params.bankSnapshot || {}
    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />무통장 입금 주문이 정상 접수되었습니다. 아래 계좌로 입금해 주시면 확인 후 이용 권한이 활성화됩니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
        <tr><td><strong>주문 상품:</strong> ${safeProd}</td></tr>
        <tr><td><strong>입금 예정 금액:</strong> ${escapeHtml(amountText)}</td></tr>
        <tr><td><strong>입금 계좌:</strong> ${escapeHtml(bank.bankName)} ${escapeHtml(bank.bankAccount)} (예금주: ${escapeHtml(bank.accountHolder)})</td></tr>
        <tr><td><strong>입금자명:</strong> ${escapeHtml(bank.depositorName)}</td></tr>
      </table>
      ${bank.paymentNotice ? `<p style="margin:14px 0 0 0;font-size:13px;color:#5C473D;">안내: ${escapeHtml(bank.paymentNotice)}</p>` : ''}
      <p style="margin:14px 0 0 0;font-size:12px;color:#8A2432;">※ 입금 확인 완료 전까지는 전자책 및 리포트 다운로드가 제한됩니다.</p>
    `
    return {
      subject: `[백도화] 무통장 입금 안내 (${params.merchantUid})`,
      html: wrapBaekdohwaLayout({
        title: '무통장 입금 안내',
        subtitle: '주문 당시 안내된 계좌 정보입니다.',
        bodyHtml,
        ctaLabel: action.label,
        ctaUrl: action.url,
        includeBrandQuote: true,
      }),
      text: [
        `안녕하세요, ${params.customerName}님. 무통장 입금 주문이 접수되었습니다.`,
        `주문번호: ${params.merchantUid}`,
        `주문 상품: ${params.productName}`,
        `입금 예정 금액: ${amountText}`,
        `입금 계좌: ${bank.bankName || ''} ${bank.bankAccount || ''} (예금주: ${bank.accountHolder || ''})`,
        `입금자명: ${bank.depositorName || ''}`,
        bank.paymentNotice ? `안내: ${bank.paymentNotice}` : '',
        `※ 입금 확인 전까지는 상품 다운로드가 불가능합니다.`,
        `주문 확인 링크: ${action.url}`,
      ].filter(Boolean).join('\n'),
    }
  }

  if (params.emailType === 'report_ready') {
    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />신청하신 개인 맞춤형 리포트 제작 및 최종 검수가 완료되었습니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
        <tr><td><strong>리포트 상품:</strong> ${safeProd}</td></tr>
        <tr><td><strong>이용 방법:</strong> 아래 버튼을 눌러 본인 확인 후 PDF 파일을 다운로드하실 수 있습니다.</td></tr>
      </table>
    `
    return {
      subject: `[백도화] 맞춤형 리포트 제작이 완료되었습니다 (${params.merchantUid})`,
      html: wrapBaekdohwaLayout({
        title: '리포트 제작 완료',
        subtitle: '비밀서재에서 완성된 PDF를 안전하게 다운로드하세요.',
        bodyHtml,
        ctaLabel: action.label,
        ctaUrl: action.url,
        includeBrandQuote: true,
      }),
      text: [
        `안녕하세요, ${params.customerName}님. 맞춤형 리포트 제작 및 최종 검수가 완료되었습니다.`,
        `주문번호: ${params.merchantUid}`,
        `리포트 상품: ${displayProductName}`,
        `확인 및 다운로드: ${action.url}`,
      ].join('\n'),
    }
  }

  if (params.emailType === 'shipping_started') {
    const tracking = resolveCarrierTrackingInfo(params.shippingCarrier, params.shippingTrackingNumber)
    const shippedWhen = formatKstDateTime(params.shippedAt)
    const ctaLabel = params.buyerType === 'guest' ? action.label : '주문 및 배송 확인하기'
    const trackingBtnHtml = tracking.trackingUrl
      ? `<p style="margin:14px 0 0 0;"><a href="${escapeHtml(tracking.trackingUrl)}" style="display:inline-block;padding:10px 18px;background-color:#FAF5EC;border:1px solid #9B7847;color:#3B151E;text-decoration:none;border-radius:10px;font-size:13px;font-weight:700;">택배사 배송조회 바로가기</a></p>`
      : ''
    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />주문하신 실물 상품이 발송되었습니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
        <tr><td><strong>발송 상품:</strong> ${safeProd}</td></tr>
        <tr><td><strong>택배사:</strong> ${escapeHtml(tracking.carrierName || params.shippingCarrier || '-')}</td></tr>
        <tr><td><strong>송장번호:</strong> ${escapeHtml(tracking.trackingNumber || params.shippingTrackingNumber || '-')}</td></tr>
        <tr><td><strong>발송 일시:</strong> ${escapeHtml(shippedWhen)} (KST)</td></tr>
      </table>
      ${trackingBtnHtml}
      <p style="margin:14px 0 0 0;font-size:12px;color:#5C473D;">※ 택배사 집하 상황에 따라 배송조회 반영까지 시간이 소요될 수 있습니다.</p>
    `
    return {
      subject: '[백도화] 주문하신 상품이 발송되었습니다.',
      html: wrapBaekdohwaLayout({
        title: '상품이 발송되었습니다',
        subtitle: '택배사 및 송장번호를 통해 배송 현황을 확인하실 수 있습니다.',
        bodyHtml,
        ctaLabel,
        ctaUrl: action.url,
        includeBrandQuote: true,
      }),
      text: [
        `안녕하세요, ${params.customerName}님. 주문하신 상품이 발송되었습니다.`,
        `주문번호: ${params.merchantUid}`,
        `발송 상품: ${displayProductName}`,
        `택배사: ${tracking.carrierName || params.shippingCarrier || '-'}`,
        `송장번호: ${tracking.trackingNumber || params.shippingTrackingNumber || '-'}`,
        `발송 일시: ${shippedWhen} (KST)`,
        tracking.trackingUrl ? `배송조회: ${tracking.trackingUrl}` : '',
        `주문 확인: ${action.url}`,
      ].filter(Boolean).join('\n'),
    }
  }

  if (params.emailType === 'admin_new_order') {
    const baseUrl = getSiteBaseUrl()
    const adminOrdersUrl = `${baseUrl}/admin/orders`
    const buyerLabel = params.buyerType === 'guest' ? '비회원' : '회원'
    const isBankAwaiting =
      params.paymentMethod === 'bank_transfer_manual' &&
      (params.orderStatus === 'awaiting_deposit' || params.orderStatus === 'pending')
    const statusLabel = isBankAwaiting ? '입금 대기' : '결제 완료'
    const actionGuides: string[] = []
    if (isBankAwaiting) {
      actionGuides.push('<li><strong>무통장 입금 확인 필요:</strong> 고객 입금 내역 확인 후 관리자 주문 관리에서 입금 확인 처리를 진행해 주세요.</li>')
    } else {
      if (params.hasReport) {
        actionGuides.push('<li><strong>선천코드 리포트 주문:</strong> 출생 정보를 확인하고 리포트 제작 및 검수 승인을 진행해 주세요.</li>')
      }
      if (params.hasPhysical) {
        actionGuides.push('<li><strong>실물 상품 주문:</strong> 배송 준비 후 택배사와 송장번호를 입력해 발송 처리를 진행해 주세요.</li>')
      }
      if (params.hasEbook) {
        actionGuides.push('<li><strong>전자책/세트 주문:</strong> 결제 완료와 함께 고객 비밀서재 다운로드 권한이 자동 부여되었습니다.</li>')
      }
    }
    const when = formatKstDateTime(params.purchasedAt)
    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">백도화에 새로운 주문이 접수되었습니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
        <tr><td><strong>주문자:</strong> ${safeName} (${escapeHtml(buyerLabel)})</td></tr>
        <tr><td><strong>주문 상품:</strong> ${safeProd}</td></tr>
        <tr><td><strong>결제 수단:</strong> ${escapeHtml(methodLabel)}</td></tr>
        <tr><td><strong>주문 상태:</strong> ${escapeHtml(statusLabel)}</td></tr>
        <tr><td><strong>주문 금액:</strong> ${escapeHtml(amountText)}</td></tr>
        <tr><td><strong>접수 일시:</strong> ${escapeHtml(when)} (KST)</td></tr>
      </table>
      ${actionGuides.length > 0 ? `<ul style="margin:18px 0 0 0;padding-left:18px;font-size:13px;line-height:1.8;color:#4A2E23;">${actionGuides.join('')}</ul>` : ''}
    `
    return {
      subject: '[백도화] 신규 주문이 접수되었습니다.',
      html: wrapBaekdohwaLayout({
        title: '신규 주문 접수 알림',
        subtitle: '관리자 주문 관리 화면에서 주문 상세를 확인해 주세요.',
        bodyHtml,
        ctaLabel: '관리자 주문 관리 바로가기',
        ctaUrl: adminOrdersUrl,
        includeBrandQuote: false,
      }),
      text: [
        `[백도화] 신규 주문이 접수되었습니다.`,
        `주문번호: ${params.merchantUid}`,
        `주문자: ${params.customerName || '고객'} (${buyerLabel})`,
        `주문 상품: ${displayProductName}`,
        `결제 수단: ${methodLabel} / 상태: ${statusLabel}`,
        `주문 금액: ${amountText}`,
        `접수 일시: ${when} (KST)`,
        `관리자 확인: ${adminOrdersUrl}`,
      ].join('\n'),
    }
  }

  if (params.emailType === 'admin_order_cancelled_or_refunded') {
    const baseUrl = getSiteBaseUrl()
    const adminOrderDetailUrl = params.orderId
      ? `${baseUrl}/admin/orders/${encodeURIComponent(params.orderId)}`
      : `${baseUrl}/admin/orders`
    const isPartialRefund =
      params.refundStatus === 'partial_refunded' ||
      (typeof params.refundAmount === 'number' &&
        params.refundAmount > 0 &&
        params.totalAmount > 0 &&
        params.refundAmount < params.totalAmount)
    const isRefunded =
      params.orderStatus === 'refunded' ||
      params.refundStatus === 'completed' ||
      params.refundStatus === 'partial_refunded' ||
      Boolean(params.refundProcessedAt)
    const kindLabel = isPartialRefund
      ? '외부 부분 환불 처리'
      : isRefunded
      ? '외부 환불 완료'
      : '결제 전 주문 취소'
    const amtText = isRefunded
      ? `₩${Number(params.refundAmount ?? params.totalAmount ?? 0).toLocaleString('ko-KR')}`
      : amountText
    const when = formatKstDateTime(params.refundProcessedAt ?? params.purchasedAt)
    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">외부 결제사 또는 자동 처리로 인해 주문 취소·환불이 반영되어 안내드립니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
        <tr><td><strong>처리 구분:</strong> ${escapeHtml(kindLabel)}</td></tr>
        <tr><td><strong>주문 상품:</strong> ${safeProd}</td></tr>
        <tr><td><strong>결제 수단:</strong> ${escapeHtml(methodLabel)}</td></tr>
        <tr><td><strong>처리 금액:</strong> ${escapeHtml(amtText)}${isPartialRefund ? ` (총 주문금액 ${escapeHtml(amountText)} 중 일부)` : ''}</td></tr>
        ${params.cancelOrRefundReason ? `<tr><td><strong>사유:</strong> ${escapeHtml(params.cancelOrRefundReason)}</td></tr>` : ''}
        <tr><td><strong>처리 일시:</strong> ${escapeHtml(when)} (KST)</td></tr>
      </table>
    `
    return {
      subject: `[백도화 관리자] ${kindLabel} 알림 (${params.merchantUid})`,
      html: wrapBaekdohwaLayout({
        title: '주문 취소·환불 알림',
        subtitle: '관리자 주문 상세 화면에서 처리 내역을 확인하실 수 있습니다.',
        bodyHtml,
        ctaLabel: '해당 주문 상세 확인하기',
        ctaUrl: adminOrderDetailUrl,
        includeBrandQuote: false,
      }),
      text: [
        `[백도화 관리자] ${kindLabel} 알림`,
        `주문번호: ${params.merchantUid}`,
        `처리 구분: ${kindLabel}`,
        `주문 상품: ${displayProductName}`,
        `결제 수단: ${methodLabel}`,
        `처리 금액: ${amtText}${isPartialRefund ? ` (총 주문금액 ${amountText} 중 일부)` : ''}`,
        params.cancelOrRefundReason ? `사유: ${params.cancelOrRefundReason}` : '',
        `처리 일시: ${when} (KST)`,
        `관리자 확인: ${adminOrderDetailUrl}`,
      ].filter(Boolean).join('\n'),
    }
  }

  if (params.emailType === 'claim_received') {
    const claimNo = escapeHtml(params.claimInfo?.claimNumber || '-')
    const reqTypeMap: Record<string, string> = {
      cancel_unpaid: '주문 취소 신청',
      cancel: '주문 취소 신청',
      return_refund: '반품·환불 신청',
      refund: '환불 신청',
    }
    const reqLabel = reqTypeMap[params.claimInfo?.requestType || ''] || '취소·반품·환불 신청'
    const reasonText = escapeHtml(params.claimInfo?.reasonLabel || params.cancelOrRefundReason || '고객 요청')
    const createdWhen = formatKstDateTime(params.claimInfo?.createdAt)
    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />접수하신 <strong>${escapeHtml(reqLabel)}</strong>이 정상적으로 등록되었습니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>신청번호:</strong> ${claimNo}</td></tr>
        <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
        <tr><td><strong>상품명:</strong> ${safeProd}</td></tr>
        <tr><td><strong>신청 유형:</strong> ${escapeHtml(reqLabel)}</td></tr>
        <tr><td><strong>신청 사유:</strong> ${reasonText}</td></tr>
        <tr><td><strong>접수 일시:</strong> ${escapeHtml(createdWhen)} (KST)</td></tr>
      </table>
      <p style="margin:14px 0 0 0;font-size:13px;line-height:1.7;color:#5C473D;">관리자가 신청 내용을 확인한 뒤 승인 또는 처리 결과를 별도 이메일로 안내해 드립니다. 신청 접수만으로 즉시 취소나 환불이 완료되지 않습니다.</p>
    `
    return {
      subject: `[백도화] ${reqLabel} 접수 안내 (${params.merchantUid})`,
      html: wrapBaekdohwaLayout({
        title: `${reqLabel} 접수 완료`,
        subtitle: '접수된 신청 내역을 안내드립니다.',
        bodyHtml,
        ctaLabel: action.label,
        ctaUrl: action.url,
        includeBrandQuote: false,
      }),
      text: [
        `안녕하세요, ${params.customerName}님. ${reqLabel}이 정상적으로 접수되었습니다.`,
        `신청번호: ${params.claimInfo?.claimNumber || '-'}`,
        `주문번호: ${params.merchantUid}`,
        `상품명: ${params.productName}`,
        `신청 사유: ${params.claimInfo?.reasonLabel || params.cancelOrRefundReason || '고객 요청'}`,
        `접수 일시: ${createdWhen} (KST)`,
        `주문 확인: ${action.url}`,
      ].join('\n'),
    }
  }

  if (params.emailType === 'admin_claim_received') {
    const baseUrl = getSiteBaseUrl()
    const adminOrderDetailUrl = params.orderId
      ? `${baseUrl}/admin/orders/${encodeURIComponent(params.orderId)}`
      : `${baseUrl}/admin/orders`
    const claimNo = escapeHtml(params.claimInfo?.claimNumber || '-')
    const reqTypeMap: Record<string, string> = {
      cancel_unpaid: '미입금 주문 취소 신청',
      cancel: '배송 전 주문 취소 신청',
      return_refund: '실물 반품·환불 신청',
      refund: '디지털 환불 신청',
    }
    const statusLabelMap: Record<string, string> = {
      requested: '접수 완료 (관리자 검토 대기)',
      reviewing: '검토 중',
      approved: '승인 (처리 대기)',
      return_requested: '반품 회수 대기',
      return_received: '반품 수령·검수 중',
      completed: '처리 완료',
      rejected: '거절',
      withdrawn: '철회',
    }
    const reqLabel = reqTypeMap[params.claimInfo?.requestType || ''] || '취소·반품·환불 신청'
    const currentStatusLabel =
      statusLabelMap[params.claimInfo?.status || 'requested'] || '접수 완료 (관리자 검토 대기)'
    const targetProductText =
      params.claimInfo?.targetProductSummary?.trim() || displayProductName
    const targetQty =
      typeof params.claimInfo?.targetQuantity === 'number' && params.claimInfo.targetQuantity > 0
        ? params.claimInfo.targetQuantity
        : params.quantity && params.quantity > 0
        ? params.quantity
        : 1
    const targetProductAmountVal =
      typeof params.claimInfo?.targetProductAmount === 'number' && params.claimInfo.targetProductAmount >= 0
        ? params.claimInfo.targetProductAmount
        : typeof params.subtotalAmount === 'number'
        ? params.subtotalAmount
        : Number(params.totalAmount || 0)
    const targetProductAmountText = `₩${targetProductAmountVal.toLocaleString('ko-KR')}`
    const reasonText = escapeHtml(params.claimInfo?.reasonLabel || '고객 요청')
    const detailText = params.claimInfo?.reasonDetail ? escapeHtml(params.claimInfo.reasonDetail) : ''
    const createdWhen = formatKstDateTime(params.claimInfo?.createdAt)

    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">고객의 신규 <strong>${escapeHtml(reqLabel)}</strong>이 접수되었습니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>신청번호:</strong> ${claimNo}</td></tr>
        <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
        <tr><td><strong>고객명:</strong> ${safeName}</td></tr>
        <tr><td><strong>신청 유형:</strong> ${escapeHtml(reqLabel)}</td></tr>
        <tr><td><strong>신청 대상 상품:</strong> ${escapeHtml(targetProductText)} (총 ${targetQty}개)</td></tr>
        <tr><td><strong>결제 수단:</strong> ${escapeHtml(methodLabel)}</td></tr>
        <tr><td><strong>신청 상품 금액:</strong> ${escapeHtml(targetProductAmountText)} <span style="color:#7A5E48;">(환불 확정 전 기준 금액)</span></td></tr>
        <tr><td><strong>신청 사유:</strong> ${reasonText}</td></tr>
        ${detailText ? `<tr><td><strong>상세 사유:</strong> ${detailText}</td></tr>` : ''}
        <tr><td><strong>신청 일시:</strong> ${escapeHtml(createdWhen)} (KST)</td></tr>
        <tr><td><strong>현재 처리 상태:</strong> ${escapeHtml(currentStatusLabel)}</td></tr>
      </table>
      <p style="margin:14px 0 0 0;font-size:13px;color:#5C473D;">표시된 상품 금액은 최종 환불 확정 금액이 아닙니다. 관리자 주문 상세 화면에서 이용 기록·제작 상태·배송 상태 및 배송비 차감 여부를 확인한 뒤 승인 또는 거절을 처리해 주세요.</p>
    `
    return {
      subject: `[백도화 관리자] 신규 ${reqLabel} 접수 (${params.merchantUid})`,
      html: wrapBaekdohwaLayout({
        title: '신규 취소·반품·환불 신청 접수',
        subtitle: '관리자 주문 상세에서 검토가 필요합니다.',
        bodyHtml,
        ctaLabel: '해당 주문 상세 확인하기',
        ctaUrl: adminOrderDetailUrl,
        includeBrandQuote: false,
      }),
      text: [
        `[백도화 관리자] 신규 ${reqLabel} 접수`,
        `신청번호: ${params.claimInfo?.claimNumber || '-'}`,
        `주문번호: ${params.merchantUid}`,
        `고객명: ${params.customerName}`,
        `신청 유형: ${reqLabel}`,
        `신청 대상 상품: ${targetProductText} (총 ${targetQty}개)`,
        `결제 수단: ${methodLabel}`,
        `신청 상품 금액: ${targetProductAmountText} (환불 확정 전 기준 금액)`,
        `신청 사유: ${params.claimInfo?.reasonLabel || '고객 요청'}`,
        params.claimInfo?.reasonDetail ? `상세 사유: ${params.claimInfo.reasonDetail}` : '',
        `신청 일시: ${createdWhen} (KST)`,
        `현재 처리 상태: ${currentStatusLabel}`,
        `관리자 확인: ${adminOrderDetailUrl}`,
      ].filter(Boolean).join('\n'),
    }
  }

  if (params.emailType === 'claim_decided') {
    const claimNo = escapeHtml(params.claimInfo?.claimNumber || '-')
    const status = params.claimInfo?.status || ''
    const isRejected = status === 'rejected'
    const isReturnWait = status === 'return_requested'
    const statusTitle = isRejected
      ? '취소·반품·환불 신청 거절 안내'
      : isReturnWait
      ? '반품 신청 승인 및 반품 회수 안내'
      : '취소·환불 신청 승인 안내'

    const guideHtml = isRejected
      ? `<p style="margin:14px 0 0 0;font-size:13px;line-height:1.7;color:#5C473D;">추가 문의나 사유 보완이 필요하신 경우 백도화 고객센터로 문의하시거나 주문 조회 화면에서 다시 신청하실 수 있습니다.</p>`
      : isReturnWait
      ? `<p style="margin:14px 0 0 0;font-size:13px;line-height:1.7;color:#5C473D;">반품 신청이 승인되었습니다. 반품 상품이 회수 및 검수 완료된 후 최종 환불이 진행되며, 실제 환불 완료 시 별도 안내 이메일이 발송됩니다.</p>`
      : `<p style="margin:14px 0 0 0;font-size:13px;line-height:1.7;color:#5C473D;">신청이 승인되어 환불/취소 절차가 진행됩니다. 실제 취소 또는 환불 처리가 완료되면 별도 완료 안내 이메일을 보내드립니다.</p>`

    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />접수하신 신청의 검토 결과를 안내드립니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>신청번호:</strong> ${claimNo}</td></tr>
        <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
        <tr><td><strong>상품명:</strong> ${safeProd}</td></tr>
        <tr><td><strong>처리 결과:</strong> ${isRejected ? '신청 거절' : isReturnWait ? '승인 (반품 회수 대기)' : '승인 (처리 대기)'}</td></tr>
        ${isRejected && params.claimInfo?.rejectReason ? `<tr><td><strong>거절 사유:</strong> ${escapeHtml(params.claimInfo.rejectReason)}</td></tr>` : ''}
        ${!isRejected && typeof params.claimInfo?.expectedRefundAmount === 'number' && params.claimInfo.expectedRefundAmount > 0 ? `<tr><td><strong>승인 환불 예정액:</strong> ₩${params.claimInfo.expectedRefundAmount.toLocaleString('ko-KR')}${params.claimInfo.deductedShippingFee ? ` (배송비 차감 ₩${params.claimInfo.deductedShippingFee.toLocaleString('ko-KR')})` : ''}</td></tr>` : ''}
      </table>
      ${guideHtml}
    `
    return {
      subject: `[백도화] ${statusTitle} (${params.merchantUid})`,
      html: wrapBaekdohwaLayout({
        title: statusTitle,
        subtitle: '신청 검토 결과를 안내드립니다.',
        bodyHtml,
        ctaLabel: action.label,
        ctaUrl: action.url,
        includeBrandQuote: false,
      }),
      text: [
        `안녕하세요, ${params.customerName}님. ${statusTitle}드립니다.`,
        `신청번호: ${params.claimInfo?.claimNumber || '-'}`,
        `주문번호: ${params.merchantUid}`,
        `상품명: ${params.productName}`,
        `처리 결과: ${isRejected ? '신청 거절' : isReturnWait ? '승인 (반품 회수 대기)' : '승인 (처리 대기)'}`,
        isRejected && params.claimInfo?.rejectReason ? `거절 사유: ${params.claimInfo.rejectReason}` : '',
        `주문 확인: ${action.url}`,
      ].filter(Boolean).join('\n'),
    }
  }

  if (params.emailType === 'order_cancelled') {
    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />요청하신 주문의 취소 처리가 완료되었습니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
        <tr><td><strong>취소 상품:</strong> ${safeProd}</td></tr>
        <tr><td><strong>처리 상태:</strong> 취소완료 (결제 전 주문 취소)</td></tr>
        ${params.cancelOrRefundReason ? `<tr><td><strong>사유:</strong> ${escapeHtml(params.cancelOrRefundReason)}</td></tr>` : ''}
      </table>
    `
    return {
      subject: `[백도화] 주문 취소 안내 (${params.merchantUid})`,
      html: wrapBaekdohwaLayout({
        title: '주문 취소 완료',
        subtitle: '결제 전 주문 취소 처리 내역을 안내드립니다.',
        bodyHtml,
        ctaLabel: action.label,
        ctaUrl: action.url,
        includeBrandQuote: false,
      }),
      text: [
        `안녕하세요, ${params.customerName}님. 주문 취소 처리가 완료되었습니다.`,
        `주문번호: ${params.merchantUid}`,
        `취소 상품: ${params.productName}`,
        `처리 상태: 취소완료`,
        `주문 확인: ${action.url}`,
      ].join('\n'),
    }
  }

  // refund_complete
  const cumulativeRefundVal = Number(params.refundAmount ?? params.totalAmount ?? 0)
  const cumulativeRefundText = `₩${cumulativeRefundVal.toLocaleString('ko-KR')}`
  const currentClaimRefundVal =
    typeof params.claimInfo?.actualRefundedAmount === 'number' && params.claimInfo.actualRefundedAmount > 0
      ? params.claimInfo.actualRefundedAmount
      : null
  const isPartialRefund =
    params.refundStatus === 'partial_refunded' ||
    (cumulativeRefundVal > 0 && params.totalAmount > 0 && cumulativeRefundVal < params.totalAmount) ||
    (currentClaimRefundVal !== null && currentClaimRefundVal < params.totalAmount)
  const hasSeparateCurrentAndCumulative =
    currentClaimRefundVal !== null && currentClaimRefundVal < cumulativeRefundVal
  const currentRefundText =
    currentClaimRefundVal !== null ? `₩${currentClaimRefundVal.toLocaleString('ko-KR')}` : null
  const refundKindLabel = isPartialRefund ? '부분 환불 완료' : '전액 환불 완료'
  const refundTargetText = params.claimInfo?.targetProductSummary?.trim() || displayProductName
  const refundWhen = formatKstDateTime(params.refundProcessedAt)
  const refundMethodGuide =
    params.paymentMethod === 'bank_transfer_manual'
      ? '무통장 환불 처리가 완료되었습니다. 입금 계좌 반영까지 영업일 기준 1~2일 소요될 수 있습니다.'
      : '카드사/간편결제 취소 반영까지 영업일 기준 2~5일 정도 소요될 수 있습니다.'

  const refundAmountRowsHtml = hasSeparateCurrentAndCumulative
    ? `
      <tr><td><strong>이번 환불 금액:</strong> ${escapeHtml(currentRefundText!)}</td></tr>
      <tr><td><strong>누적 환불 금액:</strong> ${escapeHtml(cumulativeRefundText)} (총 결제금액 ${escapeHtml(amountText)} 중 누적)</td></tr>
    `
    : isPartialRefund
    ? `
      <tr><td><strong>누적 환불 금액:</strong> ${escapeHtml(cumulativeRefundText)} (총 결제금액 ${escapeHtml(amountText)} 중 일부)</td></tr>
    `
    : `
      <tr><td><strong>실제 환불 금액:</strong> ${escapeHtml(cumulativeRefundText)}</td></tr>
    `

  const refundAmountTextLines = hasSeparateCurrentAndCumulative
    ? [
        `이번 환불 금액: ${currentRefundText}`,
        `누적 환불 금액: ${cumulativeRefundText} (총 결제금액 ${amountText} 중 누적)`,
      ]
    : isPartialRefund
    ? [`누적 환불 금액: ${cumulativeRefundText} (총 결제금액 ${amountText} 중 일부)`]
    : [`실제 환불 금액: ${cumulativeRefundText}`]

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />요청하신 주문의 <strong>${escapeHtml(refundKindLabel)}</strong> 처리가 완료되었습니다.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
      <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
      <tr><td><strong>환불 구분:</strong> ${escapeHtml(refundKindLabel)}</td></tr>
      <tr><td><strong>대상 상품:</strong> ${escapeHtml(refundTargetText)}</td></tr>
      ${refundAmountRowsHtml}
      <tr><td><strong>처리 일시:</strong> ${escapeHtml(refundWhen)} (KST)</td></tr>
    </table>
    <p style="margin:14px 0 0 0;font-size:13px;color:#5C473D;">${escapeHtml(refundMethodGuide)}</p>
  `
  return {
    subject: `[백도화] ${isPartialRefund ? '부분 환불' : '환불'} 처리 완료 안내 (${params.merchantUid})`,
    html: wrapBaekdohwaLayout({
      title: isPartialRefund ? '부분 환불 처리 완료' : '환불 처리 완료',
      subtitle: '확정된 환불 내역을 안내드립니다.',
      bodyHtml,
      ctaLabel: action.label,
      ctaUrl: action.url,
      includeBrandQuote: false,
    }),
    text: [
      `안녕하세요, ${params.customerName}님. ${refundKindLabel} 처리가 완료되었습니다.`,
      `주문번호: ${params.merchantUid}`,
      `환불 구분: ${refundKindLabel}`,
      `대상 상품: ${refundTargetText}`,
      ...refundAmountTextLines,
      `처리 일시: ${refundWhen} (KST)`,
      refundMethodGuide,
      `주문 확인: ${action.url}`,
    ].join('\n'),
  }
}

export function renderGuestOtpEmail(params: {
  merchantUid: string
  otpCode: string
  ttlMinutes: number
}): RenderedEmailContent {
  const action = buildActionUrl('guest')
  const safeUid = escapeHtml(params.merchantUid)
  const safeOtp = escapeHtml(params.otpCode)
  const safeTtl = Math.max(1, Math.trunc(params.ttlMinutes || 10))

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>백도화</strong>입니다.<br />비회원 주문 조회를 위한 일회용 인증번호를 안내드립니다.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
      <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
      <tr><td><strong>유효시간:</strong> 발급 후 ${safeTtl}분 이내</td></tr>
    </table>
    <div style="margin:18px 0;padding:20px 16px;background-color:#FAF5EC;border:1px solid #D8C7AE;border-radius:12px;text-align:center;">
      <p style="margin:0 0 8px 0;font-size:12px;color:#7A5E48;font-weight:700;">6자리 인증번호 (복사 가능)</p>
      <p style="margin:0;font-size:32px;line-height:1.2;letter-spacing:8px;font-weight:700;color:#6B1D2F;font-family:'Courier New',Courier,monospace;user-select:all;">${safeOtp}</p>
    </div>
    <ul style="margin:14px 0 0 0;padding-left:18px;font-size:13px;line-height:1.8;color:#4A362F;">
      <li>보안을 위해 <strong>인증번호는 타인에게 절대 공유하지 마세요.</strong></li>
      <li>인증번호 유효시간(${safeTtl}분)이 지나면 다시 요청하셔야 합니다.</li>
      <li>본인이 요청하지 않은 인증번호라면 이 이메일을 무시해 주세요.</li>
    </ul>
  `

  return {
    subject: `[백도화] 비회원 주문 조회 인증번호 (${params.merchantUid})`,
    html: wrapBaekdohwaLayout({
      title: '비회원 주문 조회 인증번호',
      subtitle: '안전한 주문 확인을 위한 일회용 인증번호입니다.',
      bodyHtml,
      ctaLabel: action.label,
      ctaUrl: action.url,
      includeBrandQuote: true,
    }),
    text: [
      '백도화 비회원 주문 조회 인증번호입니다.',
      `주문번호: ${params.merchantUid}`,
      `인증번호: ${params.otpCode}`,
      `유효시간: ${safeTtl}분`,
      '보안을 위해 인증번호는 타인에게 절대 공유하지 마세요.',
      '본인이 요청하지 않은 인증번호라면 이 이메일을 무시해 주세요.',
      `주문 조회: ${action.url}`,
    ].join('\n'),
  }
}

export function renderMemberWelcomeEmail(params: {
  memberEmail: string
  memberName?: string | null
  issuedCoupons?: Array<{
    name: string
    benefitLabel: string
    expiresLabel: string
  }>
}): RenderedEmailContent {
  const baseUrl = getSiteBaseUrl()
  const mypageUrl = `${baseUrl}/mypage`
  const myCouponsUrl = `${baseUrl}/mypage?tab=coupons`
  const displayName = (params.memberName || '').trim() || params.memberEmail.split('@')[0] || '회원'
  const safeName = escapeHtml(displayName)
  const coupons = Array.isArray(params.issuedCoupons) ? params.issuedCoupons.filter((c) => c && c.name) : []

  const couponSectionHtml =
    coupons.length > 0
      ? `
    <div style="margin:18px 0 0 0;padding:18px;background-color:#FAF5EC;border:1px solid #C7A97A;border-radius:12px;">
      <p style="margin:0 0 8px 0;font-size:14px;font-weight:700;color:#6B1D2F;">신규 회원가입 축하 쿠폰이 발급되었습니다</p>
      ${coupons
        .map(
          (c) =>
            `<p style="margin:4px 0;font-size:13px;line-height:1.7;color:#3B151E;">• <strong>${escapeHtml(c.name)}</strong> — <span style="color:#6B1D2F;font-weight:700;">${escapeHtml(c.benefitLabel)}</span> (${escapeHtml(c.expiresLabel)})</p>`
        )
        .join('')}
      <p style="margin:10px 0 0 0;font-size:12px;color:#5C473D;">결제 페이지의 <strong>보유 쿠폰 선택</strong>에서 별도 코드 입력 없이 바로 적용하실 수 있습니다. <a href="${escapeHtml(myCouponsUrl)}" style="color:#6B1D2F;font-weight:700;text-decoration:underline;">나의 쿠폰 확인하기</a></p>
    </div>`
      : ''

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />백도화의 회원이 되신 것을 진심으로 환영합니다.</p>
    <p style="margin:0 0 16px 0;font-size:14px;line-height:1.8;color:#4A2E23;">앞으로 나의 비밀서재(마이페이지)에서 구매하신 전자책과 개인 맞춤 선천코드 리포트, 주문 및 배송 현황을 편리하게 확인하실 수 있습니다.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
      <tr><td><strong>가입 계정:</strong> ${escapeHtml(params.memberEmail)}</td></tr>
      <tr><td><strong>이용 공간:</strong> 나의 비밀서재 (마이페이지)</td></tr>
    </table>
    ${couponSectionHtml}
  `

  const couponTextLines =
    coupons.length > 0
      ? [
          '',
          '[신규 회원가입 쿠폰 발급 안내]',
          ...coupons.map((c) => `- ${c.name}: ${c.benefitLabel} (${c.expiresLabel})`),
          `나의 쿠폰 바로가기: ${myCouponsUrl}`,
        ]
      : []

  return {
    subject: '[백도화] 당신의 새로운 이야기를 환영합니다.',
    html: wrapBaekdohwaLayout({
      title: '백도화에 오신 것을 환영합니다',
      subtitle: '당신의 새로운 이야기가 시작되는 공간, 백도화입니다.',
      bodyHtml,
      ctaLabel: coupons.length > 0 ? '나의 쿠폰 및 비밀서재 바로가기' : '나의 비밀서재 바로가기',
      ctaUrl: coupons.length > 0 ? myCouponsUrl : mypageUrl,
      includeBrandQuote: true,
    }),
    text: [
      `안녕하세요, ${displayName}님. 백도화의 회원이 되신 것을 진심으로 환영합니다.`,
      `가입 계정: ${params.memberEmail}`,
      ...couponTextLines,
      `나의 비밀서재 바로가기: ${mypageUrl}`,
    ].join('\n'),
  }
}

export function renderAdminNewMemberEmail(params: {
  memberEmail: string
  provider?: string | null
  joinedAt?: string | null
}): RenderedEmailContent {
  const baseUrl = getSiteBaseUrl()
  const adminUrl = `${baseUrl}/admin`
  const providerLabel =
    params.provider === 'google'
      ? 'Google 로그인'
      : params.provider === 'kakao'
      ? 'Kakao 로그인'
      : '이메일 가입'
  const joinedWhen = formatKstDateTime(params.joinedAt)

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">백도화에 새로운 회원이 가입했습니다.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
      <tr><td><strong>가입 이메일:</strong> ${escapeHtml(params.memberEmail)}</td></tr>
      <tr><td><strong>가입 경로:</strong> ${escapeHtml(providerLabel)}</td></tr>
      <tr><td><strong>가입 일시:</strong> ${escapeHtml(joinedWhen)} (KST)</td></tr>
    </table>
  `

  return {
    subject: '[백도화] 신규 회원이 가입했습니다.',
    html: wrapBaekdohwaLayout({
      title: '신규 회원 가입 알림',
      subtitle: '관리자 페이지에서 운영 현황을 확인하실 수 있습니다.',
      bodyHtml,
      ctaLabel: '관리자 페이지 바로가기',
      ctaUrl: adminUrl,
      includeBrandQuote: false,
    }),
    text: [
      '[백도화] 신규 회원이 가입했습니다.',
      `가입 이메일: ${params.memberEmail}`,
      `가입 경로: ${providerLabel}`,
      `가입 일시: ${joinedWhen} (KST)`,
      `관리자 페이지: ${adminUrl}`,
    ].join('\n'),
  }
}

export function renderMemberSecurityNoticeEmail(params: {
  kind: 'member_email_changed' | 'member_password_changed' | 'member_withdrawn'
  recipientEmail: string
  previousEmail?: string | null
  newEmail?: string | null
  occurredAt?: string | null
}): RenderedEmailContent {
  const baseUrl = getSiteBaseUrl()
  const mypageUrl = `${baseUrl}/mypage?tab=profile`
  const occurredWhen = formatKstDateTime(params.occurredAt)

  if (params.kind === 'member_email_changed') {
    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">회원님의 백도화 로그인 이메일 주소가 변경되었습니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        ${params.previousEmail ? `<tr><td><strong>기존 이메일:</strong> ${escapeHtml(params.previousEmail)}</td></tr>` : ''}
        ${params.newEmail ? `<tr><td><strong>변경된 이메일:</strong> ${escapeHtml(params.newEmail)}</td></tr>` : ''}
        <tr><td><strong>변경 일시:</strong> ${escapeHtml(occurredWhen)} (KST)</td></tr>
      </table>
      <p style="margin:16px 0 0 0;font-size:13px;line-height:1.7;color:#6B584E;">
        본인이 요청하지 않은 변경이라면 즉시 비밀번호를 재설정하고 백도화 고객센터로 문의해 주세요.
        기존 주문 내역 및 전자책·리포트 열람 권한은 안전하게 그대로 유지됩니다.
      </p>
    `
    return {
      subject: '[백도화] 회원 이메일 주소가 변경되었습니다.',
      html: wrapBaekdohwaLayout({
        title: '이메일 주소 변경 안내',
        subtitle: '계정 보안 보호를 위해 발송된 안내 메일입니다.',
        bodyHtml,
        ctaLabel: '마이페이지 확인하기',
        ctaUrl: mypageUrl,
        includeBrandQuote: false,
      }),
      text: [
        '[백도화] 회원 이메일 주소가 변경되었습니다.',
        params.previousEmail ? `기존 이메일: ${params.previousEmail}` : '',
        params.newEmail ? `변경된 이메일: ${params.newEmail}` : '',
        `변경 일시: ${occurredWhen} (KST)`,
        '본인이 요청하지 않은 경우 즉시 백도화 고객센터로 문의해 주세요.',
      ]
        .filter(Boolean)
        .join('\n'),
    }
  }

  if (params.kind === 'member_password_changed') {
    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">회원님의 백도화 계정 비밀번호가 정상적으로 변경되었습니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>계정 이메일:</strong> ${escapeHtml(params.recipientEmail)}</td></tr>
        <tr><td><strong>변경 일시:</strong> ${escapeHtml(occurredWhen)} (KST)</td></tr>
      </table>
      <p style="margin:16px 0 0 0;font-size:13px;line-height:1.7;color:#6B584E;">
        본인이 변경한 것이 아니라면 즉시 로그인 화면의 ‘비밀번호 찾기’를 통해 비밀번호를 재설정하고 고객센터로 문의해 주세요.
      </p>
    `
    return {
      subject: '[백도화] 계정 비밀번호가 변경되었습니다.',
      html: wrapBaekdohwaLayout({
        title: '비밀번호 변경 보안 알림',
        subtitle: '계정 보안 보호를 위해 발송된 안내 메일입니다.',
        bodyHtml,
        ctaLabel: '마이페이지 바로가기',
        ctaUrl: mypageUrl,
        includeBrandQuote: false,
      }),
      text: [
        '[백도화] 계정 비밀번호가 변경되었습니다.',
        `계정 이메일: ${params.recipientEmail}`,
        `변경 일시: ${occurredWhen} (KST)`,
        '본인이 변경한 것이 아니라면 즉시 비밀번호를 재설정해 주세요.',
      ].join('\n'),
    }
  }

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">백도화 회원 탈퇴 처리가 완료되었습니다.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
      <tr><td><strong>처리 일시:</strong> ${escapeHtml(occurredWhen)} (KST)</td></tr>
    </table>
    <p style="margin:16px 0 0 0;font-size:13px;line-height:1.7;color:#6B584E;">
      그동안 백도화를 이용해 주셔서 감사합니다. 전자상거래법 등 관계 법령에 따라 보존이 필요한 거래 기록은 법정 기간 동안 안전하게 분리 보관됩니다.
    </p>
  `
  return {
    subject: '[백도화] 회원 탈퇴가 완료되었습니다.',
    html: wrapBaekdohwaLayout({
      title: '회원 탈퇴 완료 안내',
      subtitle: '그동안 백도화와 함께해 주셔서 감사합니다.',
      bodyHtml,
      ctaLabel: '백도화 홈으로 이동',
      ctaUrl: baseUrl,
      includeBrandQuote: false,
    }),
    text: [
      '[백도화] 회원 탈퇴가 완료되었습니다.',
      `처리 일시: ${occurredWhen} (KST)`,
      '그동안 백도화를 이용해 주셔서 감사합니다.',
    ].join('\n'),
  }
}
