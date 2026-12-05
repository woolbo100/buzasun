import { NextResponse } from 'next/server'
import { AdminAuthError, requireAdminUser } from '@/lib/server/admin-auth'
import { createSupabaseEmailOutboxRepo } from '@/lib/server/email-outbox-repo'
import { retryFailedOutboxJobByAdmin } from '@/lib/server/email-outbox-service'
import { resolveTransactionalEmailSender } from '@/lib/server/email-sender'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const adminUser = await requireAdminUser(request)
    const orderId = params.id

    if (!UUID_REGEX.test(orderId)) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_ORDER_ID', message: '유효하지 않은 주문 ID입니다.' },
        { status: 400 }
      )
    }

    const body = await request.json().catch(() => null)
    const jobId = typeof body?.jobId === 'string' ? body.jobId.trim() : ''
    if (!UUID_REGEX.test(jobId)) {
      return NextResponse.json(
        { ok: false, code: 'INVALID_JOB_ID', message: '유효하지 않은 이메일 작업 ID입니다.' },
        { status: 400 }
      )
    }

    if (body?.confirmed !== true) {
      return NextResponse.json(
        { ok: false, code: 'CONFIRMATION_REQUIRED', message: '재발송 확인 절차가 필요합니다.' },
        { status: 400 }
      )
    }

    const repo = createSupabaseEmailOutboxRepo()
    const result = await retryFailedOutboxJobByAdmin(repo, resolveTransactionalEmailSender, {
      orderId,
      jobId,
      adminUserId: adminUser.id,
    })

    if (!result.ok) {
      const status =
        result.reason === 'EMAIL_JOB_NOT_FOUND'
          ? 404
          : result.reason === 'ALREADY_ACCEPTED_BY_PROVIDER' ||
              result.reason === 'CANCELLED_JOB_CANNOT_RETRY' ||
              result.reason === 'JOB_CURRENTLY_PROCESSING'
            ? 409
            : 400

      const messageMap: Record<string, string> = {
        EMAIL_JOB_NOT_FOUND: '이메일 발송 기록을 찾을 수 없습니다.',
        ALREADY_ACCEPTED_BY_PROVIDER: '이미 발송 접수된 이메일은 중복 재발송할 수 없습니다.',
        CANCELLED_JOB_CANNOT_RETRY: '취소된 이메일 작업은 재발송할 수 없습니다.',
        JOB_CURRENTLY_PROCESSING: '현재 발송 처리 중인 작업입니다. 잠시 후 다시 확인해 주세요.',
      }

      return NextResponse.json(
        {
          ok: false,
          code: result.reason || 'RETRY_REJECTED',
          message: messageMap[result.reason || ''] || '이메일 재발송을 처리할 수 없습니다.',
        },
        { status }
      )
    }

    return NextResponse.json({
      ok: true,
      summary: result.summary,
    })
  } catch (err) {
    if (err instanceof AdminAuthError) {
      return NextResponse.json({ ok: false, code: err.code, message: err.message }, { status: err.status })
    }
    return NextResponse.json(
      { ok: false, code: 'INTERNAL_ERROR', message: '이메일 수동 재발송 중 오류가 발생했습니다.' },
      { status: 500 }
    )
  }
}
