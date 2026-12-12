import crypto from 'node:crypto'
import {
  INQUIRY_CATEGORY_LABELS,
  INQUIRY_STATUS_LABELS,
  type AdminInquiryView,
  type CustomerInquiryView,
  type InquiryAuthorType,
  type InquiryCategory,
  type InquiryStatus,
} from '../inquiry'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/inquiries-service must only be used on the server')
}

const VALID_CATEGORIES = new Set<InquiryCategory>([
  'product_service',
  'order_payment',
  'report_ebook',
  'shipping',
  'cancel_refund',
  'other',
])

const VALID_STATUSES = new Set<InquiryStatus>(['received', 'in_progress', 'answered'])

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface InquiryRecord {
  id: string
  user_id: string | null
  author_type: InquiryAuthorType
  category: InquiryCategory
  customer_name: string
  customer_email: string
  title: string
  content: string
  password_hash?: string | null
  privacy_agreed: boolean
  status: InquiryStatus
  admin_reply_draft: string | null
  admin_reply: string | null
  answered_at: string | null
  answered_by?: string | null
  answer_email_sent_at: string | null
  created_at: string
  updated_at: string
}

export class InquiryValidationError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/**
 * Node.js 내장 scrypt 기반 비회원 문의 비밀번호 안전 해시 생성
 * - 평문 저장 금지, 16바이트 랜덤 솔트 + 64바이트 키 도출
 */
export function hashInquiryPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(plainPassword, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex')
  return `scrypt$${salt}$${derived}`
}

/**
 * 상수 시간(timingSafeEqual) 비밀번호 해시 검증
 */
export function verifyInquiryPassword(plainPassword: string, storedHash: string | null | undefined): boolean {
  if (!plainPassword || !storedHash) return false
  const parts = storedHash.split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  const [, salt, expectedHex] = parts
  if (!salt || !expectedHex) return false
  try {
    const derivedBuf = crypto.scryptSync(plainPassword, salt, 64, { N: 16384, r: 8, p: 1 })
    const expectedBuf = Buffer.from(expectedHex, 'hex')
    if (derivedBuf.length !== expectedBuf.length) return false
    return crypto.timingSafeEqual(derivedBuf, expectedBuf)
  } catch {
    return false
  }
}

function stripControlChars(raw: string): string {
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim()
}

export interface ValidatedCreateInquiryInput {
  author_type: InquiryAuthorType
  user_id: string | null
  category: InquiryCategory
  customer_name: string
  customer_email: string
  title: string
  content: string
  password_hash: string | null
  privacy_agreed: true
}

export function validateCreateInquiryInput(
  body: unknown,
  authenticatedUserId: string | null
): ValidatedCreateInquiryInput {
  if (!body || typeof body !== 'object') {
    throw new InquiryValidationError(400, 'INVALID_BODY', '요청 데이터가 올바르지 않습니다.')
  }
  const input = body as Record<string, unknown>

  const rawCategory = typeof input.category === 'string' ? input.category.trim() : ''
  if (!VALID_CATEGORIES.has(rawCategory as InquiryCategory)) {
    throw new InquiryValidationError(400, 'INVALID_CATEGORY', '문의 유형을 선택해 주세요.')
  }

  const customerName =
    typeof input.customer_name === 'string' ? stripControlChars(input.customer_name) : ''
  if (!customerName || customerName.length > 80) {
    throw new InquiryValidationError(400, 'INVALID_NAME', '고객명을 1자 이상 80자 이하로 입력해 주세요.')
  }

  const customerEmail =
    typeof input.customer_email === 'string'
      ? stripControlChars(input.customer_email).toLowerCase()
      : ''
  if (!customerEmail || customerEmail.length > 160 || !EMAIL_REGEX.test(customerEmail)) {
    throw new InquiryValidationError(400, 'INVALID_EMAIL', '올바른 이메일 주소를 입력해 주세요.')
  }

  const title = typeof input.title === 'string' ? stripControlChars(input.title) : ''
  if (!title || title.length > 200) {
    throw new InquiryValidationError(400, 'INVALID_TITLE', '문의 제목을 1자 이상 200자 이하로 입력해 주세요.')
  }

  const content = typeof input.content === 'string' ? stripControlChars(input.content) : ''
  if (!content || content.length > 4000) {
    throw new InquiryValidationError(400, 'INVALID_CONTENT', '문의 내용을 1자 이상 4000자 이하로 입력해 주세요.')
  }

  if (input.privacy_agreed !== true) {
    throw new InquiryValidationError(
      400,
      'PRIVACY_CONSENT_REQUIRED',
      '개인정보 수집 및 이용에 동의해 주세요.'
    )
  }

  if (authenticatedUserId) {
    return {
      author_type: 'member',
      user_id: authenticatedUserId,
      category: rawCategory as InquiryCategory,
      customer_name: customerName,
      customer_email: customerEmail,
      title,
      content,
      password_hash: null,
      privacy_agreed: true,
    }
  }

  // 비회원: 문의 확인용 비밀번호 최소 8자 필수
  const rawPassword = typeof input.password === 'string' ? input.password : ''
  if (rawPassword.length < 8 || rawPassword.length > 100) {
    throw new InquiryValidationError(
      400,
      'INVALID_PASSWORD',
      '비회원 문의 확인용 비밀번호는 8자 이상 입력해 주세요.'
    )
  }

  return {
    author_type: 'guest',
    user_id: null,
    category: rawCategory as InquiryCategory,
    customer_name: customerName,
    customer_email: customerEmail,
    title,
    content,
    password_hash: hashInquiryPassword(rawPassword),
    privacy_agreed: true,
  }
}

export function validateGuestLookupInput(body: unknown): { email: string; password: string } {
  if (!body || typeof body !== 'object') {
    throw new InquiryValidationError(400, 'INVALID_BODY', '조회 정보를 입력해 주세요.')
  }
  const input = body as Record<string, unknown>
  const email =
    typeof input.email === 'string' ? stripControlChars(input.email).toLowerCase() : ''
  const password = typeof input.password === 'string' ? input.password : ''

  if (!email || !EMAIL_REGEX.test(email) || password.length < 8) {
    throw new InquiryValidationError(
      401,
      'INVALID_CREDENTIALS',
      '이메일 또는 문의 비밀번호를 다시 확인해 주세요.'
    )
  }
  return { email, password }
}

export interface ValidatedAdminReplyInput {
  status: InquiryStatus
  replyText: string
}

export function validateAdminReplyInput(body: unknown): ValidatedAdminReplyInput {
  if (!body || typeof body !== 'object') {
    throw new InquiryValidationError(400, 'INVALID_BODY', '요청 데이터가 올바르지 않습니다.')
  }
  const input = body as Record<string, unknown>

  const rawStatus = typeof input.status === 'string' ? input.status.trim() : ''
  if (!VALID_STATUSES.has(rawStatus as InquiryStatus)) {
    throw new InquiryValidationError(400, 'INVALID_STATUS', '올바른 처리 상태를 선택해 주세요.')
  }

  const replyText =
    typeof input.reply_text === 'string' ? stripControlChars(input.reply_text) : ''
  if (replyText.length > 6000) {
    throw new InquiryValidationError(400, 'REPLY_TOO_LONG', '답변 내용은 6000자 이하로 입력해 주세요.')
  }

  if (rawStatus === 'answered' && !replyText) {
    throw new InquiryValidationError(
      400,
      'REPLY_REQUIRED_FOR_ANSWERED',
      '답변 완료 상태로 변경하려면 고객에게 공개할 답변 내용을 입력해 주세요.'
    )
  }

  return {
    status: rawStatus as InquiryStatus,
    replyText,
  }
}

/**
 * 고객 화면용 안전 뷰 변환
 * - password_hash, admin_reply_draft, answered_by 등 내부 정보 완전 제거
 * - status === 'answered'일 때만 admin_reply 공개 (작성 중 초안 절대 미노출)
 */
export function toCustomerInquiryView(row: InquiryRecord): CustomerInquiryView {
  const isAnswered = row.status === 'answered'
  return {
    id: row.id,
    category: row.category,
    categoryLabel: INQUIRY_CATEGORY_LABELS[row.category] || '기타 문의',
    title: row.title,
    content: row.content,
    status: row.status,
    statusLabel: INQUIRY_STATUS_LABELS[row.status] || '접수',
    adminReply: isAnswered ? row.admin_reply || null : null,
    answeredAt: isAnswered ? row.answered_at || null : null,
    createdAt: row.created_at,
  }
}

/**
 * 관리자 화면용 안전 뷰 변환
 * - 관리자 화면에서도 password_hash는 절대 반환하지 않음
 */
export function toAdminInquiryView(row: InquiryRecord): AdminInquiryView {
  return {
    id: row.id,
    authorType: row.author_type,
    category: row.category,
    categoryLabel: INQUIRY_CATEGORY_LABELS[row.category] || '기타 문의',
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    title: row.title,
    content: row.content,
    status: row.status,
    statusLabel: INQUIRY_STATUS_LABELS[row.status] || '접수',
    adminReplyDraft: row.admin_reply_draft || null,
    adminReply: row.admin_reply || null,
    answeredAt: row.answered_at || null,
    answerEmailSentAt: row.answer_email_sent_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/**
 * 비회원 이메일 + 비밀번호 매칭 필터
 * - 회원 문의(author_type = 'member')는 절대 포함하지 않음
 * - 동일 이메일이라도 비밀번호가 다른 문의는 제외
 */
export function filterMatchingGuestInquiries(
  candidates: InquiryRecord[],
  email: string,
  plainPassword: string
): CustomerInquiryView[] {
  const normalizedEmail = email.trim().toLowerCase()
  const matched: CustomerInquiryView[] = []
  for (const row of candidates) {
    if (row.author_type !== 'guest') continue
    if (row.customer_email.trim().toLowerCase() !== normalizedEmail) continue
    if (!verifyInquiryPassword(plainPassword, row.password_hash)) continue
    matched.push(toCustomerInquiryView(row))
  }
  return matched
}
