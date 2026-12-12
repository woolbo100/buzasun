// 클라이언트·서버 공용 비공개 1:1 문의 타입 및 라벨 상수

export type InquiryCategory =
  | 'product_service'
  | 'order_payment'
  | 'report_ebook'
  | 'shipping'
  | 'cancel_refund'
  | 'other'

export type InquiryStatus = 'received' | 'in_progress' | 'answered'

export type InquiryAuthorType = 'member' | 'guest'

export const INQUIRY_CATEGORIES: Array<{ value: InquiryCategory; label: string }> = [
  { value: 'product_service', label: '상품 및 서비스 문의' },
  { value: 'order_payment', label: '주문 및 결제 문의' },
  { value: 'report_ebook', label: '리포트 및 전자책 이용 문의' },
  { value: 'shipping', label: '배송 문의' },
  { value: 'cancel_refund', label: '취소·환불 관련 문의' },
  { value: 'other', label: '기타 문의' },
]

export const INQUIRY_CATEGORY_LABELS: Record<InquiryCategory, string> = {
  product_service: '상품 및 서비스 문의',
  order_payment: '주문 및 결제 문의',
  report_ebook: '리포트 및 전자책 이용 문의',
  shipping: '배송 문의',
  cancel_refund: '취소·환불 관련 문의',
  other: '기타 문의',
}

export const INQUIRY_STATUS_LABELS: Record<InquiryStatus, string> = {
  received: '접수',
  in_progress: '처리 중',
  answered: '답변 완료',
}

export interface CustomerInquiryView {
  id: string
  category: InquiryCategory
  categoryLabel: string
  title: string
  content: string
  status: InquiryStatus
  statusLabel: string
  adminReply: string | null
  answeredAt: string | null
  createdAt: string
}

export interface AdminInquiryView {
  id: string
  authorType: InquiryAuthorType
  category: InquiryCategory
  categoryLabel: string
  customerName: string
  customerEmail: string
  title: string
  content: string
  status: InquiryStatus
  statusLabel: string
  adminReplyDraft: string | null
  adminReply: string | null
  answeredAt: string | null
  answerEmailSentAt: string | null
  createdAt: string
  updatedAt: string
}
