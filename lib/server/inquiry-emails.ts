import { createSupabaseAdminClient } from './supabase-admin'
import { ResendEmailSender, type TransactionalEmailSender } from './email-sender'
import { escapeHtml, type RenderedEmailContent } from './email-templates'
import { INQUIRY_CATEGORY_LABELS, type InquiryCategory } from '../inquiry'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/inquiry-emails must only be used on the server')
}

export type InquiryEmailType =
  | 'inquiry_received'
  | 'admin_new_inquiry'
  | 'inquiry_answered'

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

function formatKstDateTime(iso: string | null | undefined): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
}

function wrapInquiryEmailLayout(params: {
  title: string
  subtitle: string
  bodyHtml: string
  ctaLabel: string
  ctaUrl: string
  secondaryText?: string
}): string {
  const baseUrl = escapeHtml(getSiteBaseUrl())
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
              ${params.secondaryText ? `<p style="margin:14px 0 0 0;font-size:12px;color:#7A5E48;text-align:center;">${escapeHtml(params.secondaryText)}</p>` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 28px;background-color:#F3EAD9;border-top:1px solid #D8C7AE;font-size:12px;line-height:1.7;color:#5C473D;">
              <p style="margin:0 0 4px 0;font-weight:700;color:#3B151E;">백도화 매력학당 고객센터</p>
              <p style="margin:0;">고객센터: <a href="${baseUrl}/support" style="color:#6B1D2F;">${baseUrl}/support</a> · 이메일: buzasun@naver.com</p>
              <p style="margin:6px 0 0 0;font-size:11px;color:#857063;">개인정보 보호를 위해 문의 본문 및 답변 내용은 이메일에 포함되지 않으며, 본인 인증 후 확인하실 수 있습니다.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

/**
 * 1) 고객 이메일 — 문의 접수 완료 (본문·비밀번호·불필요 개인정보 미포함)
 */
export function renderCustomerInquiryReceivedEmail(params: {
  category: InquiryCategory
  createdAt: string
}): RenderedEmailContent {
  const baseUrl = getSiteBaseUrl()
  const categoryLabel = INQUIRY_CATEGORY_LABELS[params.category] || '기타 문의'
  const receivedAt = formatKstDateTime(params.createdAt)
  const checkUrl = `${baseUrl}/support#private-inquiry`

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-size:15px;line-height:1.75;color:#2B1D1A;">
      안녕하세요, 백도화 매력학당입니다.<br/>
      남겨주신 1:1 문의가 정상적으로 접수되었습니다.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FAF5EC;border:1px solid #EADFD0;border-radius:12px;margin:16px 0;">
      <tr>
        <td style="padding:16px 20px;font-size:13px;line-height:1.8;color:#4B3931;">
          <div><strong>문의 유형:</strong> ${escapeHtml(categoryLabel)}</div>
          <div><strong>접수 일시:</strong> ${escapeHtml(receivedAt)}</div>
        </td>
      </tr>
    </table>
    <p style="margin:14px 0 0 0;font-size:14px;line-height:1.75;color:#4B3931;">
      확인 후 정성껏 답변해 드리겠습니다.<br/>
      답변이 등록되면 입력하신 이메일로 안내해 드립니다.
    </p>
  `

  return {
    subject: '[백도화] 1:1 문의가 정상적으로 접수되었습니다.',
    html: wrapInquiryEmailLayout({
      title: '1:1 문의 접수 완료 안내',
      subtitle: '고객님과 관리자만 확인할 수 있는 비공개 문의입니다.',
      bodyHtml,
      ctaLabel: '내 문의 확인 바로가기',
      ctaUrl: checkUrl,
      secondaryText: '회원은 로그인 후, 비회원은 이메일과 설정하신 비밀번호로 확인하실 수 있습니다.',
    }),
    text: `[백도화] 1:1 문의 접수 완료 안내\n\n남겨주신 문의가 정상적으로 접수되었습니다.\n- 문의 유형: ${categoryLabel}\n- 접수 일시: ${receivedAt}\n\n답변이 등록되면 입력하신 이메일로 안내해 드립니다.\n내 문의 확인: ${checkUrl}\n고객센터: ${baseUrl}/support`,
  }
}

/**
 * 2) 고객 이메일 — 관리자 답변 완료 (답변 본문·비밀번호 미포함, 링크만으로 열람 불가)
 */
export function renderCustomerInquiryAnsweredEmail(params: {
  category: InquiryCategory
  answeredAt: string
}): RenderedEmailContent {
  const baseUrl = getSiteBaseUrl()
  const categoryLabel = INQUIRY_CATEGORY_LABELS[params.category] || '기타 문의'
  const answeredAtText = formatKstDateTime(params.answeredAt)
  const checkUrl = `${baseUrl}/support#private-inquiry`

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-size:15px;line-height:1.75;color:#2B1D1A;">
      안녕하세요, 백도화 매력학당입니다.<br/>
      남겨주신 1:1 문의에 대한 관리자 답변이 등록되었습니다.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FAF5EC;border:1px solid #EADFD0;border-radius:12px;margin:16px 0;">
      <tr>
        <td style="padding:16px 20px;font-size:13px;line-height:1.8;color:#4B3931;">
          <div><strong>문의 유형:</strong> ${escapeHtml(categoryLabel)}</div>
          <div><strong>답변 등록 일시:</strong> ${escapeHtml(answeredAtText)}</div>
        </td>
      </tr>
    </table>
    <p style="margin:14px 0 0 0;font-size:14px;line-height:1.75;color:#4B3931;">
      아래 버튼을 눌러 고객센터에서 본인 확인 후 답변 내용을 확인해 주세요.
    </p>
  `

  return {
    subject: '[백도화] 1:1 문의에 대한 답변이 등록되었습니다.',
    html: wrapInquiryEmailLayout({
      title: '문의 답변 등록 안내',
      subtitle: '고객센터에서 본인 확인 후 답변을 확인하실 수 있습니다.',
      bodyHtml,
      ctaLabel: '내 문의 확인 바로가기',
      ctaUrl: checkUrl,
      secondaryText: '회원은 로그인 후, 비회원은 이메일과 문의 비밀번호로 안전하게 확인하실 수 있습니다.',
    }),
    text: `[백도화] 1:1 문의 답변 등록 안내\n\n남겨주신 문의에 대한 답변이 등록되었습니다.\n- 문의 유형: ${categoryLabel}\n- 답변 등록 일시: ${answeredAtText}\n\n내 문의 확인: ${checkUrl}\n고객센터: ${baseUrl}/support`,
  }
}

/**
 * 3) 관리자 이메일 — 신규 문의 접수 알림 (문의 본문 및 개인정보 미포함)
 */
export function renderAdminNewInquiryEmail(params: {
  inquiryId: string
  category: InquiryCategory
  createdAt: string
}): RenderedEmailContent {
  const baseUrl = getSiteBaseUrl()
  const categoryLabel = INQUIRY_CATEGORY_LABELS[params.category] || '기타 문의'
  const receivedAt = formatKstDateTime(params.createdAt)
  const adminUrl = `${baseUrl}/admin/inquiries?id=${encodeURIComponent(params.inquiryId)}`

  const bodyHtml = `
    <p style="margin:0 0 16px 0;font-size:15px;line-height:1.75;color:#2B1D1A;">
      백도화 고객센터에 새로운 비공개 1:1 문의가 접수되었습니다.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FAF5EC;border:1px solid #EADFD0;border-radius:12px;margin:16px 0;">
      <tr>
        <td style="padding:16px 20px;font-size:13px;line-height:1.8;color:#4B3931;">
          <div><strong>문의 유형:</strong> ${escapeHtml(categoryLabel)}</div>
          <div><strong>접수 일시:</strong> ${escapeHtml(receivedAt)}</div>
        </td>
      </tr>
    </table>
    <p style="margin:14px 0 0 0;font-size:13px;line-height:1.7;color:#6B584E;">
      개인정보 보호를 위해 문의 상세 내용은 관리자 페이지 로그인 후 확인해 주세요.
    </p>
  `

  return {
    subject: `[백도화 관리자] 신규 1:1 문의 접수 (${categoryLabel})`,
    html: wrapInquiryEmailLayout({
      title: '신규 1:1 문의 접수 안내',
      subtitle: '관리자 로그인 후 상세 확인 및 답변을 진행해 주세요.',
      bodyHtml,
      ctaLabel: '관리자 문의 상세 바로가기',
      ctaUrl: adminUrl,
    }),
    text: `[백도화 관리자] 신규 1:1 문의 접수\n- 문의 유형: ${categoryLabel}\n- 접수 일시: ${receivedAt}\n- 관리자 상세: ${adminUrl}`,
  }
}

async function getAdminInquiryNotificationConfig(): Promise<{
  email: string | null
  notifyNewInquiry: boolean
}> {
  const admin = createSupabaseAdminClient()
  let res = await admin
    .from('settings')
    .select('admin_notification_email, admin_email, notify_new_inquiry')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (res.error && (res.error.message || '').includes('does not exist')) {
    const fallback = await admin
      .from('settings')
      .select('admin_notification_email, admin_email')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    res = {
      ...fallback,
      data: fallback.data ? { ...fallback.data, notify_new_inquiry: true } : null,
    } as typeof res
  }

  const row = res.data as
    | { admin_notification_email?: string | null; admin_email?: string | null; notify_new_inquiry?: boolean | null }
    | null
  const rawEmail = (row?.admin_notification_email || row?.admin_email || process.env.ADMIN_NOTIFICATION_EMAIL || '').trim()
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : null
  const notifyNewInquiry = row?.notify_new_inquiry !== false
  return { email, notifyNewInquiry }
}

/**
 * email_outbox에 멱등(idempotency_key) 적재 후 즉시 발송 시도.
 * 실패 시에도 오류를 throw하지 않고 email_outbox에 실패 상태를 기록하여 문의 데이터 보존 및 재발송 가능.
 */
async function enqueueAndDeliverInquiryEmail(params: {
  inquiryId: string
  emailType: InquiryEmailType
  recipientEmail: string
  idempotencyKey: string
  rendered: RenderedEmailContent
  sender?: TransactionalEmailSender
}): Promise<{ ok: boolean; status: string }> {
  const admin = createSupabaseAdminClient()
  const sender = params.sender || new ResendEmailSender()

  // 1) 이미 동일 idempotency_key로 접수/발송된 이력이 있으면 중복 발송 방지
  const { data: existing } = await admin
    .from('email_outbox')
    .select('id, status')
    .eq('idempotency_key', params.idempotencyKey)
    .maybeSingle()

  if (existing && existing.status === 'accepted_by_provider') {
    return { ok: true, status: 'already_sent' }
  }

  let jobId = existing?.id as string | undefined
  if (!jobId) {
    const { data: inserted, error: insertErr } = await admin
      .from('email_outbox')
      .insert({
        order_id: null,
        user_id: null,
        inquiry_id: params.inquiryId,
        email_type: params.emailType,
        recipient_email: params.recipientEmail,
        is_test: false,
        payment_id: null,
        report_version_no: null,
        idempotency_key: params.idempotencyKey,
        status: 'pending',
        attempt_count: 0,
        max_attempts: 5,
        next_retry_at: new Date().toISOString(),
      })
      .select('id')
      .maybeSingle()

    if (insertErr) {
      // unique 위반(동시 중복 요청)이면 중복 발송 방지
      if (insertErr.code === '23505') {
        return { ok: true, status: 'duplicate_skipped' }
      }
      console.error('[inquiry-emails] outbox insert failed:', insertErr.message)
      return { ok: false, status: 'outbox_insert_failed' }
    }
    jobId = inserted?.id
  }

  const result = await sender.sendTransactionalEmail({
    toEmail: params.recipientEmail,
    subject: params.rendered.subject,
    html: params.rendered.html,
    text: params.rendered.text,
    idempotencyKey: params.idempotencyKey,
  })

  const nowIso = new Date().toISOString()
  if (jobId) {
    if (result.sent) {
      await admin
        .from('email_outbox')
        .update({
          status: 'accepted_by_provider',
          attempt_count: 1,
          first_attempted_at: nowIso,
          provider_message_id: result.providerMessageId || null,
          error_code: null,
          error_message: null,
          sent_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', jobId)
    } else {
      const nextStatus =
        result.errorCode === 'EMAIL_PROVIDER_NOT_CONFIGURED'
          ? 'provider_unconfigured'
          : result.isPermanentFailure
          ? 'failed_permanent'
          : 'retry_waiting'
      await admin
        .from('email_outbox')
        .update({
          status: nextStatus,
          attempt_count: 1,
          first_attempted_at: nowIso,
          error_code: result.errorCode || 'SEND_FAILED',
          error_message: (result.errorMessage || '이메일 발송 실패').slice(0, 500),
          next_retry_at: new Date(Date.now() + 5 * 60_000).toISOString(),
          updated_at: nowIso,
        })
        .eq('id', jobId)
    }
  }

  return { ok: result.sent, status: result.sent ? 'accepted_by_provider' : result.errorCode || 'failed' }
}

export async function dispatchNewInquiryEmails(params: {
  inquiryId: string
  category: InquiryCategory
  customerEmail: string
  createdAt: string
}): Promise<void> {
  // 1) 고객 문의 접수 완료 이메일
  try {
    await enqueueAndDeliverInquiryEmail({
      inquiryId: params.inquiryId,
      emailType: 'inquiry_received',
      recipientEmail: params.customerEmail,
      idempotencyKey: `inquiry_received:${params.inquiryId}`,
      rendered: renderCustomerInquiryReceivedEmail({
        category: params.category,
        createdAt: params.createdAt,
      }),
    })
  } catch (err) {
    console.error('[dispatchNewInquiryEmails] customer email error:', err instanceof Error ? err.message : 'unknown')
  }

  // 2) 관리자 신규 문의 알림 이메일 (ON/OFF 설정 확인)
  try {
    const cfg = await getAdminInquiryNotificationConfig()
    if (cfg.notifyNewInquiry && cfg.email) {
      await enqueueAndDeliverInquiryEmail({
        inquiryId: params.inquiryId,
        emailType: 'admin_new_inquiry',
        recipientEmail: cfg.email,
        idempotencyKey: `admin_new_inquiry:${params.inquiryId}`,
        rendered: renderAdminNewInquiryEmail({
          inquiryId: params.inquiryId,
          category: params.category,
          createdAt: params.createdAt,
        }),
      })
    }
  } catch (err) {
    console.error('[dispatchNewInquiryEmails] admin email error:', err instanceof Error ? err.message : 'unknown')
  }
}

export async function dispatchInquiryAnsweredEmail(params: {
  inquiryId: string
  category: InquiryCategory
  customerEmail: string
  answeredAt: string
}): Promise<boolean> {
  try {
    const res = await enqueueAndDeliverInquiryEmail({
      inquiryId: params.inquiryId,
      emailType: 'inquiry_answered',
      recipientEmail: params.customerEmail,
      idempotencyKey: `inquiry_answered:${params.inquiryId}`,
      rendered: renderCustomerInquiryAnsweredEmail({
        category: params.category,
        answeredAt: params.answeredAt,
      }),
    })
    return res.ok
  } catch (err) {
    console.error('[dispatchInquiryAnsweredEmail] error:', err instanceof Error ? err.message : 'unknown')
    return false
  }
}
