# 백도화 STEP 7: 이메일 통합 개선 및 후속 검토 기록

> 작업일: 2026-12-08  
> 상태: STEP 7 완료 (`main` @ 운영 배포 완료, `20261208_014_email_integration_v2.sql` 운영 DB 적용 완료)

## 1. 일반 이메일 회원가입 환영 메일 보류 (추후 회원 관리 작업 검토)
- 현재 백도화는 일반 회원가입 시 이메일 인증이 비활성화되어 있어, `email_confirmed_at` 값만으로는 실제 이메일 소유권이 보장되지 않음.
- 타인 이메일 도용·반복 가입·스팸 발송 악용을 방지하고 기존 인증 정책을 변경하지 않기 위해, 현재 `member_welcome` 및 `admin_new_member` 발송 대상은 **OAuth 제공자가 이메일 소유권을 검증한 소셜 최초 가입(`google`, `kakao`)으로만 제한**함.
- 추후 회원 관리·인증 개편 작업에서 이메일 소유권 검증 도입 시 일반 회원가입 환영 이메일 발송 재개 검토.

## 2. 관리자 취소·환불 완료 알림 신규 발송 중단 및 전환 계획
- 기존 관리자 취소·환불 완료 알림(`admin_order_cancelled_or_refunded`)은 관리자가 직접 처리 시 불필요한 중복 알림이 되므로 **신규 발송을 중단**함 (`refund/route.ts`, `webhook/route.ts`에서 호출 제거, 기존 `email_outbox` 과거 이력 및 DB 제약은 그대로 보존).
- 향후 관리자 및 회원·마이페이지 고도화 단계에서 **고객 취소·환불 신청 접수 알림**(`admin_cancel_refund_requested` / `cancel_refund_requested`)으로 전환 예정.

## 3. 취소·반품·환불 및 회원·마이페이지 조사 현황 (2026-12-08 확인)
- **회원 마이페이지 (`/mypage`)**: `app/api/mypage/library/route.ts`에서 `refund_status`를 조회 중이나, 신청 버튼·사유 입력 UI·신청 API는 미구현.
- **비회원 주문 조회 (`/orders/guest`)**: OTP 인증 후 주문 조회·다운로드·배송조회만 지원하며, 취소·환불 신청 UI·API는 미구현.
- **DB 및 기존 환불 RPC**: `orders` 테이블에 `refund_status`(`'none'`, `'requested'`, `'processing'`, `'partial_review_required'`, `'completed'`, `'failed_needs_review'`), `refund_reason`, `refund_requested_at` 컬럼이 이미 존재하며, 기존 관리자 환불 RPC(`cancel_unpaid_order`, `begin_pg_refund_request`, `confirm_bank_transfer_refund`)와 호환 가능함.
- **필요 변경 범위 (향후 고도화 시 적용)**: `email_outbox` `email_type`에 신청 접수 메일 추가, 회원/비회원 신청 API 신설(자동 환불 없이 `refund_status = 'requested'`만 기록), `/mypage`·`/orders/guest` 신청 UI 및 `/admin/orders` 신청 건 표시·승인/반려 연동.

## 4. MASTER01 후속 고도화 필수 작업 목록
- [ ] 상품 유형별 취소·환불 정책 및 신중 구매 안내
- [ ] 전자책 다운로드 이력 검증 (환불 가능 여부 판단 연동)
- [ ] 맞춤형 리포트 제작 상태 검증 (제작 착수/완료 여부 판단 연동)
- [ ] 회원·비회원 취소·반품·환불 신청 기능
- [ ] 관리자 신청 승인 및 반려 처리
- [ ] 실물 상품 반품 회수 및 검수
- [ ] 단순 변심 및 판매자 귀책에 따른 왕복 배송비 정산
- [ ] 반품 승인과 실제 환불 실행 분리
- [ ] 고객 신청 접수 및 처리 결과 이메일 (`cancel_refund_requested` 등)
- [ ] 관리자 고객 취소·반품·환불 신청 알림 (`admin_cancel_refund_requested`)
- [ ] 회원 기본 배송지 및 결제 시 자동 입력
- [ ] 이메일 변경 인증 및 비밀번호 재설정 인증
- [ ] 관리자 이메일 발송 이력 관리

## 5. 운영 설정 참고
- 마이그레이션 파일: [supabase/migrations/20261208_014_email_integration_v2.sql](supabase/migrations/20261208_014_email_integration_v2.sql) (`BEGIN;` ~ `COMMIT;`)
- Cron 주기: [vercel.json](vercel.json) (`*/5 * * * *`, Vercel Pro 적용 완료)
