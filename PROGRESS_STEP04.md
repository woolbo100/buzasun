# 백도화 결제·주문 관리 시스템 — STEP 04 진행 기록 및 운영 재개 전 필수 검수 항목

- **현재 Git 브랜치**: `feat/payment-order-v2` (결제 일시 중단 상태 유지)
- **운영 DB 기준 데이터**: `orders` 23건, `products` 13건, `user_entitlements` 0건

## 1. STEP 04 완료 현황
- **STEP 04-1**: 서버 환경변수(`SUPABASE_SECRET_KEY`, `PORTONE_API_KEY`, `PORTONE_API_SECRET`) 준비 및 PortOne V1 서버 인증 검증 완료
- **STEP 04-2**:
  - 서버 전용 모듈(`lib/server/payment-config.ts`, `supabase-admin.ts`, `portone.ts`, `rate-limit.ts`) 구현
  - 주문 생성·가격 검증 API(`POST /api/orders/prepare`, `lib/server/order-prepare-service.ts`) 구현
  - 원자적 트랜잭션 및 보안·동시성 SQL(`supabase/migrations/20261205_001_prepare_order_v2.sql`) 작성·운영 DB 적용 완료
- **STEP 04-3**:
  - `POST /api/payments/complete` (`app/api/payments/complete/route.ts`, `lib/server/payment-complete-service.ts`) 구현
  - `20261205_002_apply_verified_payment_v2.sql` (`572`줄, SHA-256 `1C658686A56822580FEE6E92062901CBC8BDB35E1356A013E36E779AF1E1C998`) 운영 DB 적용 및 사후 검증 완료:
    - `orders` 23건, `products` 13건, `user_entitlements` 0건, `payments` 0건 보존 확인
    - `prepare_order_v2`(26개 파라미터, `p_is_test` 포함, 구 25개 시그니처 제거) 및 `apply_verified_payment`(8개 파라미터) 모두 `anon`·`authenticated` 차단, `service_role` 전용 확인
    - `order_security_meta` 접근 제한 유지 확인
- **STEP 04-4**:
  - PortOne V1 웹훅 API(`app/api/payments/webhook/route.ts`, `lib/server/payment-webhook-service.ts`) 구현 및 공통 검증 함수(`verifyPortOnePaymentAgainstOrder`) 분리
  - `20261205_003_payment_webhook_v2.sql` (`441`줄, SHA-256 `F310288C64867F37938C31F12C9C3521D5E42EA52ACC13EB14A56D3257F35DA7`) 운영 DB 적용 및 사후 검증 완료:
    - `orders` 23건, `products` 13건, `user_entitlements` 0건, `payments` 0건 보존 확인
    - `payment_webhook_events` 신규 7개 컬럼(`processing_status`, `claim_token`, `locked_at`, `attempt_count`, `verified_cancel`, `verified_cancel_at`, `updated_at`) 정상 생성 및 일반/비로그인 접근 차단 확인
    - `claim_payment_webhook_event`(6개 파라미터), `finish_payment_webhook_event`(6개 파라미터), `apply_verified_payment`(8개 파라미터) 모두 각 1개 시그니처만 존재, `anon`·`authenticated` 차단 및 `service_role` 전용 허용 확인
- **STEP 04-5**:
  - 무통장 계좌 안내(`GET /api/bank-transfer/info`), 주문별 계좌 스냅샷(`GET /api/orders/bank-snapshot`), 무통장 주문 접수(`POST /api/orders/bank-transfer`), 관리자 주문/리포트 목록·상세(`GET /api/admin/orders`, `GET /api/admin/reports`, `GET/PATCH /api/admin/orders/[id]`), 전용 입금 확인(`POST /api/admin/orders/[id]/confirm-deposit`) 구현
  - [app/admin/(dashboard)/orders/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/orders/page.tsx), [orders/[id]/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/orders/%5Bid%5D/page.tsx), [reports/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/reports/page.tsx), [order-success/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/order-success/page.tsx) 연동 및 하드코딩 계좌 제거
  - `20261205_004_bank_transfer_v2.sql` (`632`줄, SHA-256 `EF9007752F9F4637D6E008D7B0483C4F38B15ED63C2FAD9696A09A2E5757786D`) 운영 DB 적용 및 사후 검증 완료:
    - `orders` 23건, `products` 13건, `user_entitlements` 0건, `payments` 0건 보존 확인
    - `orders` 신규 5개 컬럼(`bank_payment_notice`, `deposit_confirmed_at`, `deposit_confirmed_by`, `deposit_confirmed_amount`, `deposit_confirm_memo`) 및 `payments` 신규 2개 컬럼(`payment_channel`, `bank_reference`), `payments.imp_uid` NULL 허용(`YES`) 확인
    - `payments_payment_channel_check`, `payments_channel_imp_uid_check` 제약조건 및 `uq_payments_bank_reference`, `uq_payments_manual_order_paid` 부분 유니크 인덱스 확인
    - `prepare_order_v2`(31개 파라미터, 이전 시그니처 제거), `confirm_bank_transfer_deposit`(7개 파라미터), `apply_verified_payment`(8개), `claim_payment_webhook_event`(6개), `finish_payment_webhook_event`(6개) 모두 각 1개 시그니처만 존재, `anon`·`authenticated` 차단 및 `service_role` 전용 허용 확인
    - `payment_webhook_events` RLS 활성화(`rowsecurity=true`) 유지 확인
- **STEP 04-6**:
  - 취소·환불 및 구매 권한 회수([lib/server/order-refund-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/order-refund-service.ts), [lib/server/portone.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/portone.ts), [app/api/admin/orders/[id]/refund/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/admin/orders/%5Bid%5D/refund/route.ts)), 결제 취소 웹훅 연동([lib/server/payment-webhook-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/payment-webhook-service.ts), [app/api/payments/webhook/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/payments/webhook/route.ts)) 구현
  - 비회원 OTP 주문 복구 및 회원 전환([lib/server/email-sender.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/email-sender.ts), [lib/server/guest-otp-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/guest-otp-service.ts), `/api/orders/guest/*`, [app/orders/guest/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/orders/guest/page.tsx)) 구현
  - 관리자 주문 상세 취소·환불 모달 및 감사 이력([app/admin/(dashboard)/orders/[id]/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/orders/%5Bid%5D/page.tsx)) 추가
  - `20261205_005_refund_and_guest_otp_v2.sql` (`1172`줄, SHA-256 `213E65FA60107310AACB6C8FFE6683310F1F6EDE19A95FD15CC18881226DF31B`) 운영 DB 적용 및 사후 검증 완료:
    - `orders` 23건, `products` 13건, `user_entitlements` 0건, `payments` 0건 보존 확인
    - `orders` 환불·취소 7개 컬럼, `payments` 취소 4개 컬럼, `guest_order_verifications.access_token_expires_at` 정상 생성 및 제약조건·`uq_payments_refund_bank_reference` 인덱스 확인
    - 신규 RPC 9개(`cancel_unpaid_order`, `begin_pg_refund_request`, `apply_verified_refund`, `mark_refund_needs_review`, `confirm_bank_transfer_refund`, `issue_guest_order_otp`, `invalidate_pending_guest_otp`, `verify_guest_order_otp`, `claim_guest_order_to_member`) 모두 `anon`·`authenticated` 차단 및 `service_role` 전용 허용 확인
    - `guest_otp_scope_rate_limits`, `payment_webhook_events` RLS 활성화(`rowsecurity=true`) 유지 확인

## 2. 이후 단계(STEP 04-6+) 필수 보완 및 운영 재개 전 검수 항목

1. **[운영 수동 입금 확인 시 주의] 거래 참조번호(`bank_reference`) 미입력 건 대조**
   - 은행 거래 고유번호(`bank_reference`)가 없는 수동 입금 확인의 경우, 서로 다른 두 주문에 같은 실제 입금을 중복 매칭하는 것을 시스템만으로 완전 차단할 수 없으므로 관리자 입금 확인 시 통장 내역·입금자명·거래 참조번호 대조가 필요합니다.
2. **[STEP 04-6] 취소·환불, 구매 권한 회수 및 비회원 OTP 주문 복구 구현**
   - 전액·부분 취소/환불 시 `user_entitlements` 회수(`revoked`), `webhook_cancel_after_paid_requires_refund_revocation` 후속 처리 및 비회원 OTP(`guest_order_verifications`) 복구·조회 API 구현
   - 운영 재개 전 PortOne 콘솔 웹훅 URL 등록, 재발송 설정(최대 5회/1분 간격, 참고: `developers.portone.io`), 실패 이벤트 관리자 수동 재처리 기능 및 외부 PG 상태·DB 상태 간 주기적 결제 대사/취소 권한 회수 검증 필수
2. **[STEP 04-3/04-4] 비회원 최초 응답 유실 시 토큰 복구 및 조회 API**
   - `POST /api/orders/prepare`는 멱등 재응답 시 보안상 `guestAccessToken`을 재발급하지 않으므로, 최초 응답 유실 시 `guest_order_verifications`(이메일 OTP) 기반 주문 조회·복구 API를 구현해야 합니다.
3. **[STEP 04-5] 관리자 번들 수정 API 잠금 전략 일치**
   - 관리자 상품·번들 수정 API 구현 시 `product_bundle_items` INSERT/DELETE 전에 반드시 부모 `public.products` 행에 `FOR UPDATE` 잠금을 먼저 획득해, `prepare_order_v2`의 `FOR SHARE` 잠금과 직렬화되도록 일치시켜야 합니다.
4. **[운영 재개 전] 다중 인스턴스 환경 전역 Rate Limit 적용**
   - 현재 인메모리 `rate-limit.ts`는 Vercel 다중 인스턴스에서 카운트가 분산되므로, 운영 재개 전 Vercel WAF Rate Limiting 또는 Redis/DB 기반 전역 요청 제한으로 보완해야 합니다.
5. **[운영 재개 전 필수] 테스트 결제(`is_test = true`) 구매 권한·제작·매출 완전 격리**
   - 테스트 결제로 부여된 `user_entitlements(status = 'active')`가 실제 전자책 파일(`ebooks-private` Signed URL) 다운로드 및 실제 리포트 제작/발송(`report_status = '접수완료'`)으로 연결되지 않도록, 다운로드 API·마이페이지·관리자 리포트 제작 목록·실매출 집계에서 반드시 `orders.is_test = false` 조건을 강제 구현하고 검증해야 합니다.
6. **[운영 재개 전] 데이터 및 배송 정책 확정**
   - 실물 상품 배송비 정책 확정 및 서버 반영
   - 실제 전자책(`ebooks`) 및 번들(`product_bundle_items`) 매핑 데이터 등록
   - `admin_audit_logs`의 운영 DB `rowsecurity = true` 최종 확인 및 일반 회원(`authenticated`) JWT 실측 테스트
   - Vercel 환경변수(`SUPABASE_SECRET_KEY`, `PORTONE_API_KEY`, `PORTONE_API_SECRET`) 등록
