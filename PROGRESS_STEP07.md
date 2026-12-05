# 백도화 STEP 07: 관리자 대시보드 실데이터 연동

> 완료일: 2026-12-05  
> 상태: 코드·단위/회귀·TypeScript·빌드 검증 완료 (`PAYMENT_MAINTENANCE_MODE = true`, `physical_sales_enabled = false`, 기존 주문 23건·상품 13개 보존, 운영 DB 추가 마이그레이션 불필요)

## 1. 신규 및 수정 파일
- **서버 집계 서비스**:
  - [lib/server/admin-dashboard-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/admin-dashboard-service.ts): `computeAdminDashboardData(...)`, `toKstDateKey(...)` — KST(UTC+9) 기준 일/월/기간 경계 집계, 검증 결제·환불 차감 순매출 계산, 테스트/레거시 주문 분리, 번들 매출 중복 방지, 주문 당시 `order_items.line_total` 기준 집계, 리포트 6단계/실물 배송 4단계/이메일·다운로드 로그 집계
- **관리자 대시보드 API**:
  - [app/api/admin/dashboard/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/admin/dashboard/route.ts) (`GET /api/admin/dashboard`): `requireAdminUser` 관리자 인증·권한 검증, `period`(`today`/`7d`/`30d`/`month`/`all`)·`mode`(`live`/`test`) 검증, `createSupabaseAdminClient()` 서버 전용 병렬 조회, `Cache-Control: no-store, no-cache, must-revalidate, private` 적용
- **관리자 대시보드 및 필터 연동 화면**:
  - [app/admin/(dashboard)/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/page.tsx): 하드코딩 예시 데이터 제거, 8대 경영 KPI, 최근 7일·30일 KST 매출 추이 그래프, 상품 유형별·상품별 판매 순위, 회원/비회원·결제수단 비중, 리포트 6단계 현황, 실물 배송 4단계 현황, 상품/할인/PDF 준비 현황, 9종 운영 알림, 최근 주문 10건 및 0건/오류 재조회 UI 구현
  - [app/admin/(dashboard)/orders/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/orders/page.tsx), [app/admin/(dashboard)/reports/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/reports/page.tsx): 대시보드 카드 클릭 시 URL 쿼리(`?filter=...`, `?status=...`)로 해당 상태 목록에 바로 연결되도록 보완
- **단위 테스트**:
  - [scratch/test_admin_dashboard.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/test_admin_dashboard.ts)

## 2. 대시보드 지표 정의 및 집계 기준
- **실제 결제금액 / 순매출**:
  - `is_legacy = false` 및 선택 모드(`live`: `is_test = false`, `test`: `is_test = true`)에 해당하는 주문 중 검증된 `payments`(`paid`/`cancelled`/`partial_cancelled`) 또는 입금 확인(`deposit_confirmed_at`)이 완료된 건만 집계
  - **순매출 = 해당 기간 검증 결제금액 − 해당 기간 확정 환불금액** (PG 수수료·세금·원가 차감 전 매출 기준)
  - 모든 일자 경계는 한국 시간(`Asia/Seoul`, UTC+9) 기준
- **상품별 매출 및 번들 중복 방지**:
  - 주문 당시 확정된 `order_items.line_total`만 합산(현재 `products.price`로 과거 매출 재계산 금지)
  - 번들 상품(`digital_bundle`/`bundle`)은 `order_items` 1행으로 저장되므로 구성 전자책과 중복 집계되지 않음
  - 배송비(`orders.shipping_fee`)는 상품 매출과 별도로 `shippingFeeTotal`로 구분 표시, 부분 환불은 상품별 임의 배분 없이 별도 건수/금액으로 안내
- **고객·이메일·다운로드 구분**:
  - 비회원 주문 건수를 고유 고객 수로 표시하지 않고 주문 건수로 명시
  - `email_outbox.accepted_by_provider`는 발송 서비스 접수 완료로 표시해 고객 수신 완료와 구분하며, `download_link_logs.issued`는 링크 발급 기록으로 표시해 실제 다운로드 완료 횟수와 구분

## 3. 관리자 권한 검증 및 보안
- `GET /api/admin/dashboard`는 `requireAdminUser(request)`로 Bearer 토큰 및 `profiles.role = 'admin'`을 서버에서 검증하며 미인증(`401`)·일반 회원(`403`) 접근을 차단함
- 전체 주문을 브라우저로 내려보내지 않고 서버에서 집계 결과(`AdminDashboardResult`)만 반환하며, `recentOrders`에는 불필요한 개인정보(전화번호·주소·생년월일)를 포함하지 않음

## 4. 운영 DB 변경 필요 여부
- **추가 DB 마이그레이션 불필요**: 기존 `orders`, `order_items`, `payments`, `products`, `ebooks`, `product_bundle_items`, `profiles`, `email_outbox`, `download_link_logs`, `settings` 스키마를 그대로 재사용함
- **운영 DB 데이터 보존**: 기존 주문 `23`건, 상품 `13`개, `user_entitlements` `0`건, `payments` `0`건, `physical_sales_enabled = false`, `PAYMENT_MAINTENANCE_MODE = true` 유지

## 5. 검증 결과 (테스트 환경 vs 실제 브라우저 구분)
- **코드·단위·회귀·빌드 검증 (통과)**:
  - `scratch/test_admin_dashboard.ts`: 통과 (KST 날짜 경계, 결제/미결제/테스트/레거시 분리, 전체·부분 환불, 번들 중복 방지, 과거 단가 유지, 리포트 6단계, 배송 4단계, 이메일·다운로드 집계, 0건 빈 상태)
  - 기존 회귀 테스트 9개 스위트(`39/39`) + 배송 단위 테스트(`test_shipping_system.ts`) + Docker PG 테스트(`run_step06_4_shipping_tests.js` `6/6`) 통과
  - `npx tsc --noEmit` 통과, `npm run build` 통과
- **미실행 (실제 브라우저 E2E 확인 대상)**:
  - 실제 브라우저에서 관리자 로그인 후 `/admin` 대시보드 시각 렌더링·반응형 레이아웃 및 카드 클릭 이동은 최종 통합 검증 단계에서 확인 필요

## 6. 향후 마스터 스킬 재사용 가능 구조
- `computeAdminDashboardData(raw, { period, mode, nowMs })` 순수 집계 함수를 DB 조회 라우트와 분리해 두어, 자명스쿨 및 타 디지털·실물 혼합 상점 프로젝트에서도 동일한 KST 매출·순매출·이행 상태 대시보드 엔진으로 즉시 재사용 가능함
