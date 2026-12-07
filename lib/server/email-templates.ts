if (typeof window !== 'undefined') {
  throw new Error('lib/server/email-templates must only be used on the server')
}

export type OrderEmailType =
  | 'purchase_complete'
  | 'bank_deposit_guide'
  | 'report_ready'
  | 'order_cancelled'
  | 'refund_complete'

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
  buyerType: string | null
  customerName: string
  merchantUid: string
  productName: string
  totalAmount: number
  paymentMethod: string | null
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
}): RenderedEmailContent {
  const action = buildActionUrl(params.buyerType)
  const safeName = escapeHtml(params.customerName || '고객')
  const safeUid = escapeHtml(params.merchantUid)
  const safeProd = escapeHtml(params.productName)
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

    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />백도화 주문 결제가 정상적으로 확인되었습니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
        <tr><td><strong>구매 상품:</strong> ${safeProd}</td></tr>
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
        ctaLabel: action.label,
        ctaUrl: action.url,
        includeBrandQuote: true,
      }),
      text: [
        `안녕하세요, ${params.customerName}님. 백도화 주문 결제가 확인되었습니다.`,
        `주문번호: ${params.merchantUid}`,
        `구매 상품: ${params.productName}`,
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
    const verLabel = params.reportVersionNo ? `v${params.reportVersionNo}` : ''
    const bodyHtml = `
      <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />신청하신 개인 맞춤형 리포트 제작 및 최종 검수가 완료되었습니다.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
        <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
        <tr><td><strong>리포트 상품:</strong> ${safeProd} ${verLabel ? `(${escapeHtml(verLabel)})` : ''}</td></tr>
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
        `리포트 상품: ${params.productName} ${verLabel}`.trim(),
        `확인 및 다운로드: ${action.url}`,
      ].join('\n'),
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
  const refundAmtText = `₩${Number(params.refundAmount ?? params.totalAmount ?? 0).toLocaleString('ko-KR')}`
  const refundWhen = formatKstDateTime(params.refundProcessedAt)
  const refundMethodGuide =
    params.paymentMethod === 'bank_transfer_manual'
      ? '무통장 환불 처리가 완료되었습니다. 입금 계좌 반영까지 영업일 기준 1~2일 소요될 수 있습니다.'
      : '카드사/간편결제 취소 반영까지 영업일 기준 2~5일 정도 소요될 수 있습니다.'

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-size:15px;line-height:1.7;">안녕하세요, <strong>${safeName}</strong>님.<br />요청하신 주문의 환불 처리가 완료되었습니다.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F1E5;border:1px solid #D8C7AE;border-radius:12px;padding:16px;font-size:13px;line-height:1.8;">
      <tr><td><strong>주문번호:</strong> ${safeUid}</td></tr>
      <tr><td><strong>환불 상품:</strong> ${safeProd}</td></tr>
      <tr><td><strong>환불 금액:</strong> ${escapeHtml(refundAmtText)}</td></tr>
      <tr><td><strong>처리 일시:</strong> ${escapeHtml(refundWhen)}</td></tr>
    </table>
    <p style="margin:14px 0 0 0;font-size:13px;color:#5C473D;">${escapeHtml(refundMethodGuide)}</p>
  `
  return {
    subject: `[백도화] 환불 처리 완료 안내 (${params.merchantUid})`,
    html: wrapBaekdohwaLayout({
      title: '환불 처리 완료',
      subtitle: '환불 내역을 안내드립니다.',
      bodyHtml,
      ctaLabel: action.label,
      ctaUrl: action.url,
      includeBrandQuote: false,
    }),
    text: [
      `안녕하세요, ${params.customerName}님. 환불 처리가 완료되었습니다.`,
      `주문번호: ${params.merchantUid}`,
      `환불 상품: ${params.productName}`,
      `환불 금액: ${refundAmtText}`,
      `처리 일시: ${refundWhen}`,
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
