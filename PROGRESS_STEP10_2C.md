# 백도화 STEP 10-2C: 실제 구매 통합 테스트 환경 분리 설계 및 구축 계획

> 작성일: 2026-12-07  
> 상태: 환경 조사 및 분리 설계 완료 (구축 실행 전 승인 대기)  
> 안전 조건: 운영 DB·고객 데이터·결제 차단(`PAYMENT_MAINTENANCE_MODE = true`, `SERVER_PAYMENT_ENABLED` 미설정)·운영 환경변수·PG 설정·UI 미변경

---

## 1. 현재 환경 조사 결과

1. **로컬 환경 (`.env.local`)**
   - `NEXT_PUBLIC_SUPABASE_URL`이 현재 **운영 Supabase(`gugtulhzhkseurxkenen.supabase.co`)** 에 직접 연결되어 있음.
   - `NEXT_PUBLIC_PORTONE_STORE_CODE`, `NEXT_PUBLIC_PORTONE_PG_ID`, `SERVER_PAYMENT_ENABLED`, `PORTONE_TEST_MODE`, `NEXT_PUBLIC_PAYMENT_TEST_MODE`는 미설정 상태.
2. **Docker / 로컬 Supabase**
   - `bdh-sec-test-pg` 같은 순수 PostgreSQL 컨테이너는 SQL/RLS/트리거 검증에는 매우 유용하나, Supabase Auth·PostgREST·Storage(서명 URL)가 없어 전체 구매 통합 검증이 불가능함.
   - 로컬 Supabase 전체 스택(`supabase start`)은 Docker 컨테이너 10여 개를 상시 구동해야 해 PC 메모리·디스크 부담이 크고, 모바일 실기기 테스트 및 PortOne 웹훅 수신을 위해 별도 터널링이 필요함.
3. **PortOne V1 · KCP 테스트 지원**
   - [app/checkout/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/checkout/page.tsx#L658-L674)는 `kcp.T0000`을 차단하지 않으며, [lib/server/payment-complete-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/payment-complete-service.ts#L78-L157)는 `sandbox === true` 또는 `pg_id IN ('T0000', 'TC0ONETIME', 'INIpayTest')`를 테스트 결제로 판별하고 `PORTONE_TEST_MODE=true`와 일치하는지 검증함.
4. **이메일 발송 안전성**
   - [lib/server/email-sender.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/email-sender.ts#L64-L110)는 `RESEND_API_KEY`가 없으면 발송하지 않고 안전하게 대기(`EMAIL_PROVIDER_NOT_CONFIGURED`) 처리함. 테스트 DB에 실제 고객 이메일을 1건도 넣지 않고 본인 테스트 이메일만 사용하면 오발송 위험이 0%임.

---

## 2. 추천 테스트 환경 아키텍처

- **추천안**: **별도 무료 Supabase 테스트(Staging) 프로젝트 + Vercel Preview 브랜치(모바일·웹훅용) / 로컬 `npm run dev`(빠른 PC 검증용)**
- **비용**: Supabase Free Tier(프로젝트 2개까지 무료) + Vercel Preview 무료 = **추가 비용 0원**
- **PC 자원 부담**: **거의 없음** (Docker 상시 구동 불필요)
- **완전 분리 원칙**:
  - 운영 DB와 테스트 DB의 URL·Project ID·Auth·Storage·Secret Key 100% 분리 (`is_test` 플래그에만 의존하지 않음).
  - 운영 고객/주문 데이터 복제 금지 (테스트 전용 회원 A/B, 관리자, 상품, 샘플 PDF만 최소 구성).
  - 운영(`Production`) 환경변수·브랜치(`main`)는 결제 차단 유지, 테스트 전용 Preview/로컬 환경에만 테스트 변수 적용.

---

## 3. 테스트 환경 구축 순서 (승인 후 진행)

1. **테스트 전용 Supabase 프로젝트 생성**:
   - Supabase 대시보드에서 무료 프로젝트(`baekdohwa-staging`) 신규 생성 (무료 티어 활성 프로젝트 2개 한도 내).
2. **DB 스키마·보안 정책·테스트 시드 적용 (운영 DB 실행 금지)**:
   - 1단계: [staging_01_base_schema_and_triggers.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/staging_01_base_schema_and_triggers.sql) (기본 테이블, `is_admin()`, 회원가입 자동 프로필 생성 트리거 `on_auth_user_created`, RLS, 비공개 Storage 버킷 3종+공개 4종)
   - 2단계: `supabase/migrations/20261204_001` ~ `20261205_012` (13개 파일 순서대로 적용)
   - 3단계: [step10_2a_apply_min_privilege.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/step10_2a_apply_min_privilege.sql) (최소 권한 적용)
   - 4단계: [staging_02_test_seed.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/staging_02_test_seed.sql) (테스트 전용 상품·무통장·배송·번들 시드)
3. **환경 분리 안전장치**:
   - **기존 `.env.local` 보존**: 운영 연결 설정은 백업·보존하고 테스트 전용 `.env.staging.local` 또는 Vercel Preview 환경변수만 분리 관리.
   - **Vercel Preview 보호 + 웹훅 호환**: Preview Deployment Protection 활성화 시 PortOne 웹훅이 `401`로 막히므로, Vercel `Protection Bypass for Automation` 활성화 후 테스트 웹훅 URL에 `?x-vercel-protection-bypass=<SECRET>` 적용.
   - **검색 노출 차단**: Vercel Preview 기본 도메인(`*.vercel.app`)은 검색 인덱싱 제외(`X-Robots-Tag: noindex`) 자동 적용.
   - **KCP `T0000` 테스트 주의사항**: 일반 신용카드 테스트(`T0000`)는 실제 출금·청구가 발생하지 않아 당일 자동 취소 대상이 아님. 단, KCP 제휴 간편결제(카카오페이 등)는 테스트 모드에서도 실제 출금이 발생할 수 있으므로 승인 전 실결제·간편결제 실행 금지.

---

## 4. 합본 초기화 SQL 및 PostgreSQL 17 `MAINTAIN` 검증 결과 (2026-12-07)

- **합본 초기화 SQL**: [staging_all_in_one_init.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/staging_all_in_one_init.sql)
  - 구성: [staging_01_base_schema_and_triggers.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/staging_01_base_schema_and_triggers.sql) + `supabase/migrations/20261204_001`~`20261205_012` (13종) + [step10_2a_apply_min_privilege.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/step10_2a_apply_min_privilege.sql) + [staging_02_test_seed.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/staging_02_test_seed.sql) + PG17 `MAINTAIN` 회수 + `service_role` 명시 권한 (`Grant API access to new tables automatically: OFF` 대응)
- **적용 후 검증 SQL**: [staging_verify_init.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/staging_verify_init.sql)
- **격리 테스트 결과 (`bdh-staging-aio-test`, `postgres:17-alpine`)**: `AIO_INIT_EXIT=0` (오류 0건)
  - 19개 테이블 모두 `rowsecurity = t`
  - `anon`, `authenticated` 모두 `orders_maint = f`, `prof_maint = f` 확인
  - 18개 핵심 RPC 모두 `anon_exec = f`, `auth_exec = f`, `svc_exec = t` 확인
  - `trg_guard_orders_payment_fields`, `on_auth_user_created` 활성화(`O`), Storage 버킷 7종 및 시드(`products: 6`, `ebooks: 2`, `bundle_items: 2`, `settings: 1`, `orders: 0`) 확인
- **STEP 10-2A 운영 DB 참고**: `REVOKE ALL`로 처리된 `anon`은 `MAINTAIN`도 회수되었으나, `authenticated`에 대한 개별 `REVOKE` 목록에는 `MAINTAIN`이 포함되지 않았었음(운영 DB는 추가 승인 없이 미변경 유지).

---

## 5. `baekdohwa-staging` 검증 기준 보완 및 MASTER01 교훈 (2026-12-07)

- **진단 결과 ([staging_diagnose_18_rpcs.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/staging_diagnose_18_rpcs.sql))**:
  - 비즈니스 RPC 17개: 모두 `anon_exec = false`, `auth_exec = false`, `svc_exec = true` (`OK`)
  - `handle_new_user()`: `return_type = trigger`, `proacl = {postgres=X/postgres}` (`anon=false, auth=false, svc=false`)
- **원인 및 조치**: `handle_new_user()`는 서버 API가 호출하는 RPC가 아니라 회원가입 시 자동 실행되는 트리거 전용 함수이므로 `{postgres=X/postgres}`가 정상 상태임. DB 수정 없이 [staging_verify_single_table.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/staging_verify_single_table.sql)에서 비즈니스 RPC 17개(`CORE_17_RPCS_SERVICE_ONLY`)와 트리거 함수(`SECURITY_FUNCTIONS_ACL`) 검증 기준을 분리함.
- **MASTER01 마스터 스킬 반영 원칙**: 검증 SQL 작성 시 비즈니스 RPC(`service_role` 실행 필수)와 `RETURNS trigger` 전용 함수(`PUBLIC`/`anon`/`authenticated` 차단만 확인)를 반드시 분리한다.

---

## 6. 테스트 환경 연결 및 통합 검증 8단계 로드맵 (2026-12-07)

1. 테스트 전용 환경변수 분리 및 연결 (`.env.staging.local`, `.env.local` 보존)
2. 운영 DB와 테스트 DB 연결 혼용 방지 안전장치 검증
3. 테스트 관리자 계정 생성 및 관리자 로그인 확인
4. 일반 회원 A/B 홈페이지 회원가입 및 프로필 자동 생성 트리거(`on_auth_user_created`) 검증
5. 기존 관리자 전자책 등록 기능을 활용한 샘플 PDF 업로드
6. Vercel 테스트 전용 브랜치 Preview 환경 구축
7. PortOne 테스트 채널 및 결제 조건 확인
8. 실제 구매 통합 테스트 진행

---

## 7. 3단계 관리자 화면 검증 진단 및 스키마 보완 (2026-12-07)

- **발견된 원인**:
  1. **상품/전자책 관리 (`/admin/products`, `GET /api/admin/ebooks 500`)**: `baekdohwa-staging`의 `products` 테이블에 운영 레거시 컬럼(`sort_order`, `short_description`, `payment_name`, `in_stock` 등)과 `authenticated`의 `products` 쓰기 권한(`products_admin_write` RLS 전제)이 누락됨.
  2. **후기 관리 (`/admin/reviews`)**: `public.reviews` 테이블이 초기 스키마에 누락됨.
  3. **설정 관리 (`/admin/settings`)**: `settings` 테이블이 `authenticated`에 대해 `REVOKE ALL` 상태였고(`Grant API access OFF` 영향), 운영 레거시 컬럼(`site_name`, `is_sales_paused` 등)이 누락됨. (`settings_admin_*` RLS가 `is_admin()`으로 보호하므로 `authenticated` 테이블 권한 부여 시에도 일반 회원·비로그인은 계속 차단됨)
- **해결 SQL**: [staging_03_admin_schema_sync.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/staging_03_admin_schema_sync.sql) 작성 (보안 정책 완화 없이 누락 컬럼·테이블·관리자 RLS 전제 권한만 보완).
- **MASTER01 마스터 스킬 교훈**: 신규 Supabase 프로젝트(`Grant API access to new tables automatically: OFF`) 초기화 시, 서버 API(`service_role`) 전용 테이블뿐 아니라 **기존 관리자 페이지가 `is_admin()` RLS 하에 브라우저에서 직접 조회·수정하는 테이블(`products`, `settings`, `reviews`, `report_templates`)의 `authenticated` 테이블 권한 및 전체 레거시 컬럼**을 초기화 SQL에 반드시 포함한다.

---

## 8. 3단계 관리자 화면 검증 완료 및 재검증 결과 (2026-12-07)

- **적용 SQL**: [staging_03_admin_schema_sync.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/staging_03_admin_schema_sync.sql) 실행 완료
- **관리자 화면 확인**: `/admin`, `/admin/products`, `/admin/orders`, `/admin/reviews`, `/admin/reports`, `/admin/settings` 모두 정상 표시 확인
- **DB 권한 재검증**:
  - `anon`: `settings` 조회(`401`), `report_templates` 조회(`401`), `reviews` 쓰기(`401`), `products` 쓰기(`401`) 모두 차단 확인
  - `service_role`: `products` 6건, `settings` 1건, `reviews` 0건, `report_templates` 0건 정상 조회 확인
  - 일반 회원(`authenticated` 비관리자) 쓰기 차단 실측은 4단계 일반 회원 A 생성 직후 교차 검증 예정
- **MASTER01 초기 설치 자료 반영 사항**: 신규 Supabase 초기 설치 SQL에는 `profiles`, `products`(전체 28컬럼), `orders`, `settings`(전체 23컬럼), `reviews`, `report_templates` 및 `is_admin()` 기반 관리자 RLS/권한을 처음부터 포함하도록 표준화함.

---

## 9. 회원가입 정책 개선 및 보안 검토 (2026-12-07)

- **발견 원인**:
  1. `baekdohwa-staging` 기본 `Confirm email = ON` 설정으로 가입 직후 `Email not confirmed` 오류 발생.
  2. [app/signup/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/signup/page.tsx)가 `emailRedirectTo`를 `/login`으로 보내고 있었고, `URL Configuration` 미등록 시 인증 링크 연결 오류 발생.
  3. [app/signup/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/signup/page.tsx), [app/login/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/login/page.tsx)에서 영문 오류 메시지가 그대로 노출됨.
- **보안 영향 검토 (`Confirm email = OFF` 기준)**:
  - 백도화 주문/권한 조회(`/api/mypage/library`)는 `orders.user_id`로만 매칭하고 이메일로 자동 연결하지 않으며, 비회원 주문 전환(`/api/orders/guest/claim`)도 별도 이메일 OTP 검증이 필수이므로 미인증 이메일로 타인 구매 권한을 가로챌 수 없음.
  - 소셜 로그인(카카오·구글) 자동 계정 통합(Pre-Account Takeover) 방지를 위해, 소셜 제공자의 이메일 검증 정책 확인 및 필요 시 수동/엄격 연동 점검 필요.
  - 비밀번호 재설정 및 비회원 주문 조회(OTP)는 계속 이메일 소유자 인증을 거침.
- **코드 보완**:
  - [lib/auth-error-ko.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/auth-error-ko.ts): Supabase Auth 오류 메시지 한글화
  - [app/signup/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/signup/page.tsx): `data.session` 존재 시 즉시 `/mypage` 로그인 이동, 미존재 시 `/auth/callback?next=/mypage` 리다이렉트 및 한글 오류 표시
  - [app/login/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/login/page.tsx): 한글 오류 변환 적용

---

## 10. 4단계 일반 회원 A/B 실JWT 권한 검증 및 `.next` 캐시 오류 기록 (2026-12-07)

- **개발 서버 `.next` 캐시 오류(`errno: -4094`) 해결**:
  - `next dev` 실행 중 `npm run build`를 병행 실행해 `.next/server/app/page.js`가 손상되어 `/signup`에서 `Internal Server Error`가 발생함.
  - 서버 중지 → `.next` 폴더 삭제 → `scratch/run-staging-dev.ps1` 재시작으로 `/signup`·`/login` 모두 `200 OK` 정상 복구.
  - **MASTER01 원칙**: `next dev` 구동 중에는 `npm run build`를 동시에 실행하지 않으며, 빌드 검증 후에는 `.next`를 정리하고 개발 서버를 재시작한다.
- **회원 A/B 실JWT(로그인 토큰) 교차 검증 결과 (비밀번호·데이터 무변경)**:
  - 회원 A(`bu***@naver.com`), 회원 B(`ja***@naver.com`) 모두 `on_auth_user_created` 트리거로 `public.profiles` 자동 생성(`role = 'user'`) 확인.
  - 회원 A의 본인 `profiles`만 조회(`1건`), 타인 회원 B·관리자 프로필 및 타인 `orders` 조회 차단(`0건`).
  - 회원 A의 `profiles.role = 'admin'` 변경(`403`), `orders` 직접 쓰기(`403`), `products`/`reviews` 직접 쓰기(`403`), `settings` 조회(`0건`) 모두 차단.
  - 회원 A의 `/api/admin/dashboard`, `/api/admin/orders`, `/api/admin/orders/[id]/confirm-deposit` 호출 모두 **`403`** 차단, `/api/mypage/library`만 **`200`** 정상 응답 확인.

---

## 11. 구글 OAuth 분리 설계 및 마이페이지 기능 점검 (2026-12-07)

- **운영·테스트 OAuth 클라이언트 분리**:
  - 기존 운영용 Google OAuth 클라이언트를 수정하지 않고, Google Cloud Console에서 테스트 전용 **별도 OAuth 2.0 클라이언트 ID(`baekdohwa-staging-oauth`)** 를 신규 생성하여 `baekdohwa-staging` Callback URL(`https://qvxzmzcnfnzgnepqzafs.supabase.co/auth/v1/callback`)만 등록함.
- **이메일 인증 생략 시 소셜 자동 연결 보안 검토**:
  - Supabase는 기본적으로 이메일을 기준으로 계정을 식별하며 `Confirm email = OFF` 시 이메일/비밀번호 가입자를 신뢰하므로, 타인 Gmail로 선점 가입 후 소셜 자동 통합 충돌/선점 탈취 위험을 막기 위해 Google/Kakao의 검증된 이메일만 신뢰하고, 백도화 주문·권한 API는 `orders.user_id` + 별도 OTP로만 연결함.
- **마이페이지(`app/mypage/page.tsx`) 회원 기능 점검 결과 (정식 오픈 전 필수 보완 목록)**:
  - 현재 구현됨: 로그인 이메일 표시, 비회원 주문 연결 안내
  - **미구현 (정식 오픈 전 필수 보완 대상)**:
    1. 회원정보(이름 등) 수정
    2. 이메일 변경
    3. 비밀번호 변경 및 비밀번호 찾기(재설정)
    4. 회원 탈퇴 (전자상거래 주문·정산 기록 보존 정책 포함)

---

## 12. 검증 전략 변경 및 실제 백도화(`www.baekdohwa.com`) 통합 검증 전환 (2026-12-07)

### A. 전략 변경 결정 및 보존 범위
- **보존 완료된 staging 성과**: `baekdohwa-staging` 프로젝트 생성, 합본 DB 초기화 및 `13/13` 보안 검증, 관리자 화면 누락 스키마(`products`, `settings`, `reviews`, `report_templates`) 파악 및 해결, 일반 회원 A/B 회원가입(`on_auth_user_created`) 및 실JWT 격리·권한 차단 검증 완료.
- **전환 원칙**:
  - `baekdohwa-staging` 추가 외부 연동(Google/Kakao OAuth 신규 등록 등)은 중단하고, 기존 `baekdohwa-staging`은 향후 위험한 DB 구조 변경 및 보안 실험 전용으로만 보존.
  - 이미 구축된 운영 백도화 코드·DB·외부 서비스(PortOne·KCP, Google·Kakao OAuth, Resend)를 최대한 재사용하여 **실제 백도화(`www.baekdohwa.com`)의 정상 작동과 판매 시스템 완성을 최우선 목표로 검증**함.

### B. 운영 환경 안전 검증 설계 (승인 후 적용)
1. **일반 고객 차단 + 승인된 테스트 계정만 실결제 허용**:
   - 관리자 권한(`is_admin`)을 우회 수단으로 쓰지 않고, 서버에서 `supabase.auth.getUser()`로 검증된 **테스트 허용 계정(이메일/UID 환경변수 `PAYMENT_TEST_ALLOWLIST`)** 만 결제 차단(`SERVER_PAYMENT_ENABLED=false`, `PAYMENT_MAINTENANCE_MODE=true`)을 예외 통과하도록 설계.
2. **테스트 결제 및 환불 기록 구분**:
   - 실제 PortOne 라이브 결제(`is_test=false`) 후 즉시 관리자 환불을 실행해 PG 정산·환불 기록을 정확히 보존하고, 대시보드 순매출에서 환불액이 자동 차감되며 `admin_memo` 등으로 테스트 건을 명확히 구분.
3. **운영 DB 차이 사전 확인 항목**:
   - 운영 DB `public.orders`, `public.profiles`의 PG17 `MAINTAIN` 권한 상태, `Confirm email` 설정 및 소셜 자동 연결 보안 점검.

### C. 쇼핑몰·관리자 고도화 필수 목록 (결제 검증 완료 후 진행)
- **회원·계정 고도화**: 회원정보 수정, 이메일 변경(소유권 확인 포함), 비밀번호 변경 및 재설정, 회원 탈퇴(전자상거래 거래 기록 보존 포함), 배송지 등록·수정·삭제 및 기본 배송지 설정, 마케팅 수신 동의 및 철회.
- **기존 계획 유지**: 쿠폰, 팝업, 배너, 공지사항, 추천 상품, 후기, 복수 입금 계좌, CRM, 뉴스레터, 파트너 및 정산 기능.

### D. MASTER01 / MASTER02 / MASTER03 반영 원칙
- **MASTER01**: 검증된 판매 시스템 코드, DB 최소 권한·RLS 구조, 회원·인증 정책, 주문·결제·상품 전달·환불·웹훅, 오류 해결 사례(`.next` 캐시 충돌, `ADMIN_EMAILS`, PG17 `MAINTAIN`, 모바일 `m_redirect_url`, 카카오 OAuth `Client Secret` 재입력, Tailwind CSS 변수 투명도 표기 주의), 통합 검증 체크리스트 수록.
- **MASTER02 / MASTER03**: 기존 검증된 기능을 최대한 재사용하고 중복 구축을 최소화한다.

---

## 13. 운영 사이트 회원 인증·헤더·장바구니 오류 해결 기록 (2026-12-07)

### A. 오늘 해결한 주요 오류 및 조치 내역
1. **카카오 간편 로그인 실패 (동의 후 비로그인 복귀)**:
   - **원인**: 운영 Supabase의 `Kakao` 제공자가 꺼져(`OFF`) 있었고, 활성화 후에도 `Client Secret` 값이 일치하지 않아 카카오 동의 후 세션이 생성되지 않음(`auth.users` 내 `kakao` 제공자 0건).
   - **해결**: 운영 Supabase에서 Kakao `Enabled = ON` 설정 후 기존 카카오 앱의 `Client Secret`을 재입력하여 정상 로그인 확인. OAuth 콜백 오류 내용을 화면에서 바로 볼 수 있도록 [route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/auth/callback/route.ts) 및 [page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/login/page.tsx)에 한국어 상세 오류 안내 추가.
2. **헤더 UI 중복 및 로그아웃 글자색 시인성 오류**:
   - **원인**: [Navigation.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/components/Navigation.tsx)에서 사람 아이콘과 `마이페이지`가 분리되어 있었고, `로그아웃` 버튼에 `text-[var(--accent-gold)]/90`이 적용되어 어두운 배경 위에서 글자가 어둡게 표시됨.
   - **해결**: 사람 아이콘 + `마이페이지`를 하나의 링크로 통합하고, PC/모바일 `로그아웃` 버튼 색상을 `text-bd-ivory/85 hover:text-[var(--accent-gold)]`로 수정.
3. **계정 전환 시 장바구니 데이터 섞임 및 UI 불일치**:
   - **해결**: [useCart.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/hooks/useCart.ts)에서 회원별·비회원별 장바구니 저장 키를 분리하고, [page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/cart/page.tsx)를 결제 페이지와 동일한 크림베이지 한지 디자인(최대 너비 1280px)으로 통일.

### B. MASTER01 반영 교훈
- **카카오 OAuth 점검 순서**: 동의 화면에 이메일·닉네임이 정상 표시되어도 로그인 세션이 안 만들어지면 ① Supabase `Kakao Enabled` 상태 ② `REST API Key`와 `Client Secret` 재입력 여부 ③ 카카오 콘솔 `Redirect URI`(`https://<supabase-project>.supabase.co/auth/v1/callback`)를 가장 먼저 확인한다.
- **Tailwind CSS 변수 투명도 주의**: `text-[var(--accent-gold)]/90`처럼 hex 기반 CSS 변수에 `/투명도`를 붙이면 브라우저에서 색상이 무효 처리될 수 있으므로 `text-bd-ivory/85` 같은 정의된 테마 색상이나 `var(--accent-gold)` 단독 표기를 사용한다.
