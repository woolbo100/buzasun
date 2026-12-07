if (typeof window !== 'undefined') {
  throw new Error('lib/server/email-sender must only be used on the server')
}

import { renderGuestOtpEmail } from './email-templates'

export interface GuestOtpEmailPayload {
  toEmail: string
  merchantUid: string
  otpCode: string
  ttlMinutes: number
}

export interface EmailSendResult {
  sent: boolean
  reason?: string
}

export interface EmailSender {
  sendGuestOtpEmail(payload: GuestOtpEmailPayload): Promise<EmailSendResult>
}

export interface TransactionalEmailPayload {
  toEmail: string
  subject: string
  html: string
  text: string
  replyTo?: string
  idempotencyKey?: string
}

export interface TransactionalEmailSendResult {
  sent: boolean
  providerMessageId?: string
  httpStatus?: number
  errorCode?: string
  errorMessage?: string
  isPermanentFailure?: boolean
  retryAfterSeconds?: number
}

export interface TransactionalEmailSender {
  sendTransactionalEmail(payload: TransactionalEmailPayload): Promise<TransactionalEmailSendResult>
}

function parseRetryAfterSeconds(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined
  const num = Number(headerVal.trim())
  if (Number.isFinite(num) && num >= 0) {
    return Math.ceil(num)
  }
  const dateMs = Date.parse(headerVal)
  if (Number.isFinite(dateMs)) {
    const diff = Math.ceil((dateMs - Date.now()) / 1000)
    return diff > 0 ? diff : 1
  }
  return undefined
}

function normalizeEmailEnvValue(raw: string | undefined): string {
  return (raw || '').trim().replace(/^["']+|["']+$/g, '').trim()
}

/**
 * Resend 기반 트랜잭션 이메일 발송 어댑터.
 * RESEND_API_KEY 및 EMAIL_FROM 환경변수가 없으면 정상 발송으로 위장하지 않고 안전하게 실패를 반환한다.
 */
export class ResendEmailSender implements EmailSender, TransactionalEmailSender {
  async sendGuestOtpEmail(payload: GuestOtpEmailPayload): Promise<EmailSendResult> {
    const apiKey = normalizeEmailEnvValue(process.env.RESEND_API_KEY)
    const fromEmail = normalizeEmailEnvValue(process.env.EMAIL_FROM)
    if (!apiKey || !fromEmail) {
      return { sent: false, reason: 'EMAIL_PROVIDER_NOT_CONFIGURED' }
    }
    const replyTo = normalizeEmailEnvValue(process.env.EMAIL_REPLY_TO) || undefined

    const rendered = renderGuestOtpEmail(payload)

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [payload.toEmail],
        subject: rendered.subject,
        ...(replyTo ? { reply_to: replyTo } : {}),
        html: rendered.html,
        text: rendered.text,
      }),
      cache: 'no-store',
    })

    if (!res.ok) {
      return { sent: false, reason: `EMAIL_HTTP_${res.status}` }
    }
    return { sent: true }
  }

  async sendTransactionalEmail(
    payload: TransactionalEmailPayload
  ): Promise<TransactionalEmailSendResult> {
    const apiKey = normalizeEmailEnvValue(process.env.RESEND_API_KEY)
    const fromEmail = normalizeEmailEnvValue(process.env.EMAIL_FROM)
    if (!apiKey || !fromEmail) {
      return {
        sent: false,
        errorCode: 'EMAIL_PROVIDER_NOT_CONFIGURED',
        errorMessage: 'RESEND_API_KEY 또는 EMAIL_FROM 환경변수가 설정되지 않았습니다.',
        isPermanentFailure: false,
      }
    }

    const replyTo =
      normalizeEmailEnvValue(payload.replyTo) || normalizeEmailEnvValue(process.env.EMAIL_REPLY_TO) || undefined
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    }
    if (payload.idempotencyKey?.trim()) {
      headers['Idempotency-Key'] = payload.idempotencyKey.trim()
    }

    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          from: fromEmail,
          to: [payload.toEmail],
          subject: payload.subject,
          html: payload.html,
          text: payload.text,
          ...(replyTo ? { reply_to: replyTo } : {}),
        }),
        cache: 'no-store',
      })

      let parsed: Record<string, unknown> | null = null
      try {
        parsed = (await res.json()) as Record<string, unknown>
      } catch {
        parsed = null
      }

      if (res.ok) {
        const providerMessageId =
          typeof parsed?.id === 'string' && parsed.id.trim() ? parsed.id.trim() : undefined
        return {
          sent: true,
          providerMessageId,
          httpStatus: res.status,
        }
      }

      const isPermanentFailure = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429
      const errorCode =
        typeof parsed?.name === 'string' && parsed.name.trim()
          ? parsed.name.trim().slice(0, 64)
          : `EMAIL_HTTP_${res.status}`
      const errorMessage =
        typeof parsed?.message === 'string' && parsed.message.trim()
          ? parsed.message.trim().slice(0, 300)
          : `Resend HTTP ${res.status}`

      return {
        sent: false,
        httpStatus: res.status,
        errorCode,
        errorMessage,
        isPermanentFailure,
        retryAfterSeconds: res.status === 429 ? parseRetryAfterSeconds(res.headers.get('retry-after')) : undefined,
      }
    } catch (err) {
      return {
        sent: false,
        errorCode: 'EMAIL_NETWORK_ERROR',
        errorMessage: err instanceof Error ? err.message.slice(0, 300) : 'Network request failed',
        isPermanentFailure: false,
      }
    }
  }
}

/**
 * 테스트 주문(is_test = true) 또는 단위 테스트용 모의 이메일 발송기.
 * 실제 Resend API를 호출하지 않고 안전하게 발송 성공을 시뮬레이션한다.
 */
export class MockEmailSender implements TransactionalEmailSender {
  async sendTransactionalEmail(
    payload: TransactionalEmailPayload
  ): Promise<TransactionalEmailSendResult> {
    const suffix = payload.idempotencyKey
      ? payload.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)
      : 'test'
    return {
      sent: true,
      providerMessageId: `mock_${suffix}_${Date.now()}`,
      httpStatus: 200,
    }
  }
}

export function resolveEmailSender(): EmailSender {
  return new ResendEmailSender()
}

export function resolveTransactionalEmailSender(isTest: boolean): TransactionalEmailSender {
  return isTest ? new MockEmailSender() : new ResendEmailSender()
}
