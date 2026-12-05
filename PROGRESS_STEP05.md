# 백도화 결제·상품 제공·마이페이지 시스템 — STEP 05 진행 기록

- **현재 Git 브랜치**: `feat/payment-order-v2` (결제 일시 중단 상태 유지)
- **운영 DB 기준 데이터**: `orders` 23건, `products` 13건, `user_entitlements` 0건, `payments` 0건

## 1. STEP 05 완료 현황

- **STEP 05-1 (읽기 전용 현황 진단)**:
  - 전자책·번들·Storage·리포트·마이페이지·비회원 OTP·이메일 시스템 전체 진단 완료
  - 확인된 핵심 보완 대상:
    1. `products` 내 전자책 3종(`love-secret-ebook`, `reunion-secret-method`, ` abundance-secret-guide`) 유형 오등록(`digital_report`) 및 `abundance-secret-guide` slug 앞 공백
    2. `admin/reports/[orderId]`의 비공개 `report-files` 버킷 `getPublicUrl()` 사용 및 보호 트리거와 충돌하는 클라이언트 직접 `orders` 수정
    3. `/mypage`·`/mypage/orders`의 `customer_email` 일치 기반 위험 조회 잔존, 테스트/환불 주문 분리 미적용, 구 퍼플 디자인

- **STEP 05-2 (상품 유형 정리 및 DB·Storage 보안 기반 구축)**:
  - [app/api/admin/reports/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/admin/reports/route.ts): `order_status IN ('paid', 'preparing')` 조건으로 보완해 정상 제작 상태(`preparing`) 주문 누락 방지
  - [20261205_006_products_ebooks_reports_security_v2.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/supabase/migrations/20261205_006_products_ebooks_reports_security_v2.sql) (`1004`줄, SHA-256 `D76EEC5F898BAF8F99338CDC2E80DEB737CF7C966C52AC45BC5DD83B8BDE0834`) **운영 DB 적용 및 사후 검증 완료** (`1_ebooks_type_ok=3`, `2_private_buckets_locked=3`, `3_public_bucket_select_policy=1`, `4_private_bucket_policies=3`, `5_new_tables_rls_on=2`, `6_rpcs_service_role_only=4`, `orders` 23건·`products` 13건·`user_entitlements` 0건·`payments` 0건 보존 확인):
    - 전자책 3종(`love-secret-ebook`, `reunion-secret-method`, `abundance-secret-guide`)을 `digital_ebook`으로 변경하고 `abundance-secret-guide` slug 앞 공백 제거 (`seoncheon-code-bigi`는 기존 `digital_ebook` 유지, 리포트 3종은 `digital_report` 유지, 가격·ID·기존 주문 23건 보존)
    - `ebook_file_versions`, `report_file_versions` 이력 테이블 및 `orders` 검수·승인 컬럼(`report_review_status`, `report_file_version`, `report_uploaded_by`, `report_approved_at`, `report_approved_by`, `report_rejected_reason`, `report_delivered_at`) 추가
    - `prepare_order_v2`에 `ebooks.storage_path` 등록 필수 검증(PDF 미등록 전자책·불완전 번들 차단), 복수/2개 이상 `digital_report` 차단(전자책+리포트 1종 혼합 구매는 허용), 실물(`physical`) 상품 결제 차단(배송 정책 확정 전까지 유지) 적용
    - `replace_product_bundle_items`(부모 `products` 행 `FOR UPDATE` 잠금), `record_report_pdf_upload`(새 버전 업로드 시 자동 승인 금지 -> `pending_review`, `order_items.fulfillment_status = 'pending'`), `review_and_approve_report`(`orders` 행 `FOR UPDATE` 잠금으로 환불·승인 경쟁 조건 차단, 반려 시 `fulfillment_status = 'pending'` 및 기존 승인 이력 보존) `service_role` 전용 RPC 구현
    - `storage.buckets` (`ebooks-private`, `report-files`, `reports`) 모두 `public = false` 강제, 버킷 미지정·다중 버킷 정책 정리 후 공개 버킷 `SELECT` 보장 및 비공개 버킷 관리자 전용(`is_admin()`) RLS 정책 적용

- **STEP 05-3 (관리자 전자책 PDF 등록·교체 및 번들 상품 관리 구현)**:
  - [20261205_007_register_ebook_pdf_version_rpc.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/supabase/migrations/20261205_007_register_ebook_pdf_version_rpc.sql) (`372`줄, SHA-256 `5DAF86705C15A9F6A5287670D0CDDC69139019681E836E182B76D8BEBCCBDFB5`) **운영 DB 적용 및 사후 검증 완료** (`1_uq_indexes_ok=2`, `2_step05_3_rpcs_service_only=2`, `orders` 23건·`products` 13건·`user_entitlements` 0건·`payments` 0건 보존 확인):
    - `uq_ebooks_product_id`·`uq_ebook_file_versions_ebook_version` 유니크 인덱스 추가
    - `register_ebook_pdf_version` (`service_role` 전용) RPC: 부모 `products` `FOR UPDATE` 잠금(동시 최초 등록 중복 차단), 동일 `storage_path` commit 재시도 멱등 처리(`deduplicated: true`), `products.is_active` 및 기존 구매자 권한·주문 스냅샷 보존
    - `save_admin_bundle_product` (`service_role` 전용) 단일 트랜잭션 RPC: 번들 상품 정보·가격·활성화 상태와 `product_bundle_items` 구성을 하나의 트랜잭션으로 처리(실패 시 기존 번들 정보 및 구성 전체 롤백)
  - 서버 서비스 및 API:
    - [admin-ebook-bundle-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/admin-ebook-bundle-service.ts), [admin-ebook-bundle-repo.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/admin-ebook-bundle-repo.ts)
    - `GET /api/admin/ebooks`, `POST /api/admin/ebooks/upload-url`, `POST /api/admin/ebooks/commit`, `GET /api/admin/ebooks/preview`, `POST /api/admin/bundles`
    - Signed Upload URL(`ebooks-private`, `upsert: false`, 유효기간 2시간) + HMAC `uploadTicket` 바인딩(상품·경로·버전·관리자 일치 검증), 스트리밍 O(1) 메모리 방식으로 `%PDF-` 헤더 + `%%EOF` 트레일러·크기(최대 50MB)·SHA-256 검증, DB 참조 파일 삭제 차단 및 불확실 오류 시 정리 보류(`ebook_orphan_file_cleanup_needed` 감사 로그 기록)
  - 관리자 UI:
    - `Digital Bundle` 등록·수정·단품합계·할인액 표시 UI 통합

- **STEP 05-4 (관리자 리포트 제작 관리·PDF 업로드·검수·승인 시스템 구현)**:
  - [20261205_008_report_workflow_v2.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/supabase/migrations/20261205_008_report_workflow_v2.sql) (`543`줄, SHA-256 `0ADA85301CC9D51492E6A7FFBC9549866B88BBB387F35B74BECD75BE8BF4911F`) **운영 DB 적용 및 사후 검증 완료** (`1_uq_report_path_index=1`, `2_step05_4_rpcs_service_only=3`, `orders` 23건·`products` 13건·`user_entitlements` 0건·`payments` 0건 보존 확인):
    - `uq_report_file_versions_order_path` 유니크 인덱스 추가
    - `start_report_writing` (`service_role` 전용) RPC 추가 (`접수완료` -> `작성중` / `preparing`, `pending_review`·`approved`·`rejected`·`발송완료` 보호)
    - `record_report_pdf_upload` (`service_role` 전용): 64자리 hex SHA-256 및 크기(1~50MB) 필수 검증, 결제·권한 검증 후 현재 최신 버전 `storage_path` 재시도만 멱등 처리 (구버전 재시도 차단)
    - `review_and_approve_report` (`service_role` 전용): 승인 후 반려 차단, 반려 후 재업로드 없이 승인 차단, 동일 승인·반려 재시도 멱등 처리 (`already_approved` 반환)
    - 서버 API 승인 전 `report_file_versions`의 `file_sha256`·`file_size_bytes`와 Storage 파일 실측치 일치 검증 및 `uploadTicket` `serverIsTest` 바인딩 추가
    - STEP 05-6 이메일 연동 시 `(order_id, version_no)` 기준 별도 발송 이력/상태를 기록해 `already_approved` 값만으로 발송 성공 여부를 판단하지 않고 실패 재시도·중복 발송 방지가 가능하도록 준비

- **STEP 05-5 (고객 다운로드 API 및 마이페이지 구축)**:
  - [20261205_009_download_logs_v2.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/supabase/migrations/20261205_009_download_logs_v2.sql) (`38`줄, SHA-256 `B5E6AC240491F5BF9188C61AB1A7B020DC97DBF017696169554521EA8E5657D8`) **운영 DB 적용 및 사후 검증 완료** (`1_download_logs_rls=1`, `2_download_logs_admin_policy=1`, `orders` 23건·`products` 13건·`user_entitlements` 0건·`payments` 0건 보존 확인):
    - `download_link_logs` 테이블 및 관리자 전용(`is_admin()`) SELECT RLS 생성 (signed URL·접근 토큰·고객 출생정보 등 비밀·개인정보 저장 금지)
  - 고객 라이브러리 및 다운로드 API:
    - [customer-download-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/customer-download-service.ts), [customer-download-repo.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/customer-download-repo.ts)
    - `GET /api/mypage/library` (`user_id` 기반 조회 전용, 이메일 일치 조회 제거, `is_legacy=false`, `is_test` 분리, `no-store`)
    - `POST /api/downloads/ebook`, `POST /api/downloads/report` (회원/비회원 OTP 토큰 검증, `checkRateLimit` 20회/분, `payments`·`user_entitlements`·`refund_status='none'`·리포트 `approved` 및 버전 일치 검증 후 60초 Signed URL 발급, 발급된 Signed URL은 유효기간 내 즉시 무효화되지 않을 수 있음을 정책으로 기록)
  - 마이페이지 및 비회원·관리자 UI:
    - [app/mypage/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/mypage/page.tsx) (크림베이지 한지·아이보리 카드·버건디 버튼·샴페인 골드 1280px 개편, 5개 메뉴, 모바일 PDF 저장 안내, 실패 재시도), [app/mypage/orders/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/mypage/orders/page.tsx) (`/mypage?tab=orders` 안전 리다이렉트)
    - [app/orders/guest/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/orders/guest/page.tsx) (비회원 인증 주문 전자책·승인 리포트 다운로드 연동), [app/admin/(dashboard)/orders/[id]/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/orders/[id]/page.tsx) (관리자 다운로드 링크 발급 기록 조회 추가)
    - 보완 및 후속 검토 기록: 전자책 `order_items.bundle_snapshot` 일치 검증 및 signed URL 발급 직전 권한/승인 상태 재확인 추가, 인메모리 `checkRateLimit`의 Vercel 다중 인스턴스 한계로 실제 판매 재개 전 공유 요청 제한 시스템 검토 필요, 실제 PC·모바일 화면·회원 아이콘 실클릭·실제 Storage PDF 다운로드는 최종 통합 검증 필수 항목으로 기록
  - 서버 서비스 및 API:
    - [admin-report-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/admin-report-service.ts), [admin-report-repo.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/admin-report-repo.ts)
    - `GET /api/admin/reports` (실제 결제완료·`active` 리포트 권한·`is_test` 분리·`발송완료` 포함), `GET /api/admin/reports/[orderId]`, `POST /api/admin/reports/[orderId]/start`, `POST /api/admin/reports/[orderId]/report-data`, `POST /api/admin/reports/[orderId]/upload-url`, `POST /api/admin/reports/[orderId]/commit`, `GET /api/admin/reports/[orderId]/preview`, `POST /api/admin/reports/[orderId]/review`
  - 관리자 UI:
    - [app/admin/(dashboard)/reports/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/reports/page.tsx), [app/admin/(dashboard)/reports/[orderId]/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/reports/[orderId]/page.tsx) (기존 만세력 계산·`report_data` 저장 보존, `getPublicUrl` 및 클라이언트 직접 `orders` 수정 제거, 승인 확인 모달·반려·버전 이력·60초 Signed URL 미리보기)
    - 운영 정책 기록: 승인 이후 새 PDF 교체 시 기존 승인 상태는 즉시 초기화되며, 이미 고객이 다운로드한 이전 파일 자체는 회수 불가함을 운영 정책으로 명시

## 2. STEP 05-4 서버 API 구현 시 필수 검증 사항
- **리포트 승인 시 실제 PDF 존재 및 덮어쓰기 방지**: `record_report_pdf_upload`·`review_and_approve_report` 호출 전후로 `report-files` 버킷에 실제 객체가 존재하는지 검증하고, `upsert: false` 및 버전별 고유 경로(`<order_id>/v<next_version>/...`)로 기존 파일 덮어쓰기를 차단
- **승인 중복 요청에 따른 이메일 중복 발송 방지**: 승인 처리 시 이미 `approved`·`발송완료` 상태이거나 동일 버전 승인 중복 요청인 경우 원자적 상태 전이 확인 후 고객 알림 이메일을 1회만 발송


- **STEP 05-6 (이메일 자동 발송 시스템 구축 — 코드/테스트 완료, 운영 DB 적용 대기)**:
  - [20261205_010_email_outbox_v2.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/supabase/migrations/20261205_010_email_outbox_v2.sql) (`164`줄, SHA-256 `1916DFF0703685B1DBC732798F13515BAD0755EA044B12C206E9023BC704DEC9`) — **로컬 Docker PostgreSQL 검증 완료, 운영 DB 미적용(승인 대기)**:
    - `public.email_outbox` 테이블(`idempotency_key UNIQUE`, `is_test`, `status`, `attempt_count`, `max_attempts`, `next_retry_at`, `processing_claim_token`, `provider_message_id` 등) 및 관리자 전용(`is_admin()`) SELECT RLS 생성
    - `claim_email_outbox_jobs` (`FOR UPDATE SKIP LOCKED` + 5분 초과 stale lock 복구) 및 `finish_email_outbox_job` (`service_role` 전용, `processing_claim_token` 일치 검증)
  - 서버 서비스·템플릿·발송 어댑터:
    - [email-sender.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/email-sender.ts) (`ResendEmailSender.sendTransactionalEmail` — `Idempotency-Key`·`EMAIL_REPLY_TO` 지원, 영구 4xx vs 재시도 가능 408/429/5xx 구분; `MockEmailSender` — `is_test = true` 분리; 기존 `sendGuestOtpEmail` 보존)
    - [email-templates.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/email-templates.ts) (`purchase_complete`, `bank_deposit_guide`, `report_ready`, `order_cancelled`, `refund_complete` 5종 백도화 크림베이지/버건디/골드 반응형 HTML + 텍스트 템플릿, `escapeHtml` 적용, 회원 `/mypage`·비회원 `/orders/guest` 분기)
    - [email-outbox-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/email-outbox-service.ts), [email-outbox-repo.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/email-outbox-repo.ts) (`triggerOrderEmailSafe` 비차단 발송, 백오프 `60s -> 300s -> 1800s -> failed_needs_review`, 발송 직전 주문/환불/승인 상태 재확인 취소, 키 미설정 시 `provider_unconfigured` 유지)
  - API 연결 및 관리자 UI:
    - 연결 라우트: `POST /api/orders/bank-transfer`, `POST /api/payments/complete`, `POST /api/payments/webhook`, `POST /api/admin/orders/[id]/confirm-deposit`, `POST /api/admin/orders/[id]/refund`, `POST /api/admin/reports/[orderId]/review`
    - 신규 라우트: `POST/GET /api/internal/email-outbox/process` (`EMAIL_CRON_SECRET`/`CRON_SECRET` 또는 관리자 인증), `POST /api/admin/orders/[id]/emails/retry` (수신 이메일 수정 불가·확인 절차·`admin_audit_logs` 기록·`accepted_by_provider` 중복 재발송 차단)
    - [app/admin/(dashboard)/orders/[id]/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/orders/[id]/page.tsx), [app/api/admin/orders/[id]/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/admin/orders/[id]/route.ts): 주문 상세 이메일 발송 기록 조회 및 수동 재발송 버튼·확인 창 추가
  - 검증 결과: 신규 이메일 단위 테스트 17건 + 기존 회귀 단위 테스트 9종(39건) + Docker PostgreSQL 테스트 4건 + `npx tsc --noEmit` + `npm run build` 모두 통과, 운영 DB 원격 읽기 검증(`orders: 23, products: 13, user_entitlements: 0, payments: 0`) 확인
  - 최종 점검 보완 사항:
    - **유실 복구 및 레거시 보호**: `validateOrderEmailEligibility`에서 `is_legacy = true` 주문을 명시 차단해 기존 미검증 주문 23건에 대한 자동 이메일 생성을 원천 방지하고, `reconcileMissingOrderEmails` 및 웹훅 `ALREADY_COMPLETED`·무통장 `deduplicated` 경로 보완으로 DB 커밋 직후 서버 종료/네트워크 오류로 누락된 신규 정상 주문 이메일을 복구
    - **24시간 멱등성 창 보호**: `EMAIL_NETWORK_ERROR` 후 재시도 시 Resend `Idempotency-Key` 공식 유효기간(24시간)이 경과한 건은 자동 재발송 대신 `failed_needs_review`(`IDEMPOTENCY_WINDOW_EXPIRED_REVIEW`)로 전환
    - **Mock/실발송 UI 분리 및 Vercel Hobby 제한 기록**: 관리자 주문 상세 화면에서 `is_test`/`mock_` 건을 `테스트 모의 발송 (실발송 아님)`으로 분리 표시하고, Vercel Hobby의 **일 1회 이하 Cron 제한** 및 **비상업적 개인 용도 제한**을 기록(실제 판매 재개 전 Vercel Pro 업그레이드 및 `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `EMAIL_CRON_SECRET`, `GUEST_OTP_HMAC_SECRET` 설정 필요)
    - **최종 재검증**: 신규 단위 테스트 20건 + 기존 회귀 9개 스위트 39건 + `npx tsc --noEmit` + `npm run build` 모두 통과
  - 최종 적용 전 추가 확인 완료 (`20261205_010_email_outbox_v2.sql` `166`줄, SHA-256 `16F5FB2814B05E3F2F0294C235952A7A98EFF8FA070D24538FDE8960D3D67F5A`):
    - **환불 상태값 일치 확인**: `20261205_005_refund_and_guest_otp_v2.sql`의 실제 제약(`refund_status IN ('none','requested','processing','partial_review_required','completed','failed_needs_review')`)에 맞춰 `refund_complete`는 `order_status='refunded'`(또는 `payment_status='환불완료'`)이면서 `refund_status='completed'`일 때만 허용하고, 결제 전 취소(`order_status='cancelled'`)·부분 환불 검토(`partial_review_required`)·진행 중(`requested`/`processing`)은 차단
    - **중복 발송 방지 보완**: `email_outbox.first_attempted_at` 컬럼 및 `claim_email_outbox_jobs` 최초 선점 시각 기록(`COALESCE(eo.first_attempted_at, now())`) 추가. 최초 시도 후 24시간(Resend 멱등성 유효기간)이 지난 불확실 건(네트워크 오류·stale lock 복구)은 자동 재발송을 차단하고 `failed_needs_review`(`IDEMPOTENCY_WINDOW_EXPIRED_REVIEW`)로 전환하며, 관리자 수동 재발송 시에만 확인 창 경고 후 명시 허용. 재시도 시 `email_outbox.recipient_email` 고정 사용
    - **누락 복구 범위 확대 및 제한 기록**: 최근 30일 내 `updated_at`·`cancelled_at`·`refund_completed_at` 기준(`is_legacy = false`만 대상, 기존 23건 제외)으로 7일 초과 주문의 최근 승인·취소·환불도 복구. 30일 이상 지난 장기 장애 미처리 건은 관리자 주문 상세 화면에서 수동 확인 필요함을 운영 제한으로 기록
    - **최종 재검증**: 신규 단위 테스트 22건 + 기존 회귀 9개 스위트 39건 + Docker PG 테스트 4건 + `npx tsc --noEmit` + `npm run build` 모두 통과
  - **운영 DB 적용 및 사후 검증 완료**: `1_email_outbox_rls=1`, `2_email_outbox_first_attempted_col=1`, `3_email_outbox_admin_policy=1`, `4_email_outbox_rpcs_service_only=2`, `5_orders_preserved=23`, `6_products_preserved=13`, `7_entitlements_preserved=0`, `8_payments_preserved=0` 모두 기대값과 100% 일치 확인

- **STEP 05-7 (Resend 연결 및 환경변수 검증 — 실제 발송 전 점검 완료)**:
  - `.env.local` 필수 환경변수 5종(`RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `GUEST_OTP_HMAC_SECRET`, `EMAIL_CRON_SECRET`) 설정 및 형식 검증 완료(비밀키 값 비노출, `GUEST_OTP_HMAC_SECRET` ≠ `EMAIL_CRON_SECRET` 각 64자 서로 다른 값 확인, 기존 Supabase/PortOne 키 보존 확인)
  - 발신 설정 확인: `EMAIL_FROM="백도화 <hello@baekdohwa.com>"`, `EMAIL_REPLY_TO="buzasun@naver.com"` — [email-sender.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/email-sender.ts)와 100% 호환 확인
  - Resend API 연결 확인(발송 없음): `GET https://api.resend.com/domains` 호출 시 `401 restricted_api_key ("This API key is restricted to only send emails")` 응답으로 발송 전용(Sending access) API 키 유효성 및 TLS 연결 확인
  - 보안 검증 완료: `.gitignore`(`.env*.local`)로 Git 제외 확인, 클라이언트 코드(`components/`, `app/**/*.tsx`) 및 `.next/static/` 빌드 결과 내 비밀키 노출 0건 확인
  - 본인 이메일 전용 안전 테스트 스크립트(`scratch/send_test_email_preview.ts`, 기본 dry-run / `--confirm-send --to <이메일>` 시에만 1회 발송, 기존 주문 23건·DB·결제 무접촉) 준비 완료
  - **승인된 본인 이메일 1통 실발송 테스트 성공**: `buzasun@naver.com`으로 `[테스트 이메일] [백도화] 결제가 완료되었습니다 (BDH_SELFTEST_PREVIEW)` 발송 완료 (`HTTP 200`, `sent: true`, `providerMessageId: 01a24609-02f6-7a1f-b53a-9e11a11be1f5`, 기존 운영 DB·주문·결제·구매 권한 변경 없음)
  - **STEP 05-7 로컬 이메일 발송 테스트 완료 (사용자 네이버 메일함 직접 수신 확인)**:
    - 실제 이메일 정상 수신 (`buzasun@naver.com`, 스팸 차단 없이 정상 도착)
    - 발신자명(`백도화`) 및 발신 주소(`hello@baekdohwa.com`) 정상 표시
    - 회신 주소(`buzasun@naver.com`) 정상 적용
    - 모바일 이메일 디자인 정상 렌더링
    - 한글 및 주문 정보 정상 표시
    - 백도화 브랜드 디자인(한지 크림베이지·버건디·샴페인 골드) 정상 적용
  - **재사용 가능한 Resend 이메일 연동 표준 절차 (마스터 스킬 참고용 · 비밀키 비기록)**:
    1. **Resend 계정 및 리전 설정**: Resend 가입 후 서비스 대상 지역에 맞는 리전(예: Tokyo) 선택
    2. **도메인 인증 및 DNS 설정**: 발신 도메인(예: `baekdohwa.com`) 추가 후 안내된 DKIM·SPF DNS 레코드를 도메인 호스팅에 등록해 `Verified` 상태 확인
    3. **최소 권한 API 키 발급**: 관리 권한 없이 발송 전용(`Sending access`) API 키를 발급받아 사용
    4. **환경변수 5종 설정**: `.env.local`(및 배포 환경)에 `RESEND_API_KEY`, `EMAIL_FROM` (`"백도화 <hello@baekdohwa.com>"`), `EMAIL_REPLY_TO`, `GUEST_OTP_HMAC_SECRET`(32자 이상), `EMAIL_CRON_SECRET`(32자 이상, OTP 키와 서로 다른 값) 등록 및 `.gitignore` 제외·클라이언트 미노출 확인
    5. **안전 테스트 절차**: 기존 DB·주문을 건드리지 않는 독립 테스트 스크립트로 Dry-run 확인 → 관리자 본인 이메일로 1통 실발송 → 모바일·한글·발신자·회신자·브랜드 디자인·스팸함 여부 확인
  - **STEP 05-7 이후 미완료(실환경 미검증) 항목**:
    - [ ] 비회원 주문 조회 OTP 이메일(`sendGuestOtpEmail`) 실발송 및 수신 검증
    - [ ] 실제 주문(구매 완료·무통장 입금 안내·리포트 도착·주문 취소·환불 완료) 이벤트 연동 실발송 검증
    - [ ] Vercel 운영 환경변수 등록·배포 후 동작 및 자동 예약 재시도(Vercel Pro 업그레이드 포함) 검증

- **STEP 05-8 (비회원 OTP 인증 및 주문 조회 검증 — 코드·보안·격리 테스트 완료, 실발송 승인 대기)**:
  - 기존 구현 확인 완료(재개발 없음): [app/orders/guest/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/orders/guest/page.tsx), [otp/request/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/orders/guest/otp/request/route.ts), [otp/verify/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/orders/guest/otp/verify/route.ts), [order/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/orders/guest/order/route.ts), [claim/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/orders/guest/claim/route.ts), [guest-otp-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/guest-otp-service.ts), [20261205_005_refund_and_guest_otp_v2.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/supabase/migrations/20261205_005_refund_and_guest_otp_v2.sql)
  - 보안 검증 완료: OTP 10분 유효(`600s`), 실패 5회 잠금(`429`), 재발송 60초 쿨다운 + 윈도우 제한(`guest_otp_scope_rate_limits` DB 기반 분산 적용), HMAC-SHA256 해시만 저장(평문·로그 미출력), 접근 토큰 30분 만료(`1800s`), `merchant_uid` + `user_id IS NULL` + `access_token_hash` 일치 검증, 회원 연결(`claim_guest_order_to_member`) 시 기존 비회원 토큰 즉시 무효화(`used_at`, `access_token_hash=NULL`, `access_token_expires_at=now()`)
  - 관찰된 경미한 개선 검토 항목(수정 불필요/참고): `sendGuestOtpEmail`은 `EMAIL_REPLY_TO` 미전달(`EMAIL_FROM`만 사용) — 필요 시 추후 선택 보완 가능
  - 격리 테스트 통과: `test_guest_otp.js` (4건) + `test_customer_download.js` (5건) + 신규 8개 시나리오 격리 테스트(`test_guest_otp_e2e_local.ts`, 모의 발송/인메모리 DB 사용, 운영 DB 무접촉) 모두 통과
  - 실발송 대기: `buzasun@naver.com` 전용 1통 OTP 실발송(`--confirm-send --to buzasun@naver.com`) 준비 완료(사용자 승인 후 실행 예정)
  - **STEP 05-8 보완 및 실제 OTP 테스트 1통 발송 접수 완료 (사용자 수신 확인 대기)**:
    - [email-sender.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/email-sender.ts) `sendGuestOtpEmail`에 `EMAIL_REPLY_TO` (`reply_to`) 설정 적용 완료
    - 회귀 테스트(`test_guest_otp.js` 4건 + 격리 테스트 8건 + `npx tsc --noEmit`) 모두 통과
    - `buzasun@naver.com`으로 테스트 전용 OTP 이메일 1통 실발송 접수 완료 (`sent: true`, 제목: `[백도화] 비회원 주문 조회 인증번호 (TEST_EMAIL_DO_NOT_USE)`, 발신: `백도화 <hello@baekdohwa.com>`, 회신: `buzasun@naver.com`, OTP/비밀키 로그 미출력, 운영 DB·기존 23건 무변경) — 사용자 메일함 수신 확인 대기 중
  - **STEP 05-8 디자인 통일 및 최종 마무리 (사용자 OTP 수신 확인 완료)**:
    - 사용자 메일함(`buzasun@naver.com`)에서 비회원 OTP 테스트 이메일 정상 수신 확인 완료
    - **6종 이메일 마스터 디자인 통일 완료**: [email-templates.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/email-templates.ts)의 공통 레이아웃(`wrapBaekdohwaLayout` — 크림베이지 `#F7F1E5`·아이보리 `#FFFDF8`·버건디 `#6B1D2F`·샴페인 골드 `#D8C7AE`·모바일 반응형 인라인 CSS·브랜드 인용문·고객 문의 푸터·일반 텍스트 병행)을 기존 5종에 이어 6번째 `renderGuestOtpEmail`에도 동일 적용하고, [email-sender.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/email-sender.ts) `sendGuestOtpEmail`에 연결(`EMAIL_REPLY_TO`·기존 OTP 보안 정책 유지)
    - **OTP 이메일 전용 구성**: 제목(`비회원 주문 조회 인증번호`), 주문번호, 복사 가능한 텍스트형 6자리 인증번호 강조, 유효시간 10분·타인 공유 금지·미요청 시 무시 안내, 고객 문의 안내 포함
    - **Dry-run 및 회귀 검증**: 6종 이메일 HTML/텍스트 Dry-run 포함 23개 단위 테스트 + `test_guest_otp.js` 4건 + `npx tsc --noEmit` 모두 통과(추가 실발송·운영 DB·환경변수·배포 변경 없음)
    - **마스터 스킬 재사용용 공통 이메일 템플릿 표준**: `wrapBaekdohwaLayout` 단일 레이아웃 함수로 헤더·카드·버튼·푸터를 중앙 관리하고, 신규 이메일 추가 시 `render*` 본문만 조립하는 구조로 표준화
    - **최종 통합 검증 대기 항목**: 실제 운영 환경(Vercel 배포 후)에서의 OTP 인증 → 주문 조회 → 전자책/리포트 다운로드 전 흐름 통합 검증
  - **STEP 05-8 최종 수신 확인 및 STEP 05 개별 기능 검증 완료**:
    - 사용자가 공통 브랜드 디자인이 적용된 비회원 OTP 테스트 이메일(`buzasun@naver.com`)을 실제 수신하고 백도화 디자인·복사 가능한 6자리 인증번호·회신 주소 정상 적용을 최종 확인함
    - **STEP 05 개별 기능 검증 완료** (단, 실제 운영 환경 Vercel 배포 후 OTP 인증·주문 조회·다운로드 통합 검증은 최종 통합 검증 항목으로 유지)
