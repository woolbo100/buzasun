# 백도화 STEP 09: 운영 관리자 대시보드·공통 인증 오류 수정 및 재배포 보고서

> 완료일: 2026-12-06  
> 최종 배포 커밋 ID: `0390f7e` (`main` 및 `feat/payment-order-v2` 동기화 완료)  
> 최종 Production 배포 ID: `dpl_43c3XnneA2kWR2SjLmsqwWNrgFxA` (`READY`, `https://www.baekdohwa.com`)  
> 안전 조건 준수: `PAYMENT_MAINTENANCE_MODE = true`, `SERVER_PAYMENT_ENABLED` 비활성, `physical_sales_enabled = false`, 이메일 Cron 미활성, 운영 DB 미변경, 실결제·환불·이메일 발송 미실행

---

## 1. 진단된 오류 원인 (2건의 서로 다른 원인)

### A. 관리자 대시보드 `500` 오류
- **원인**: Vercel Production 런타임 로그에서 `[GET /api/admin/dashboard] Error: column orders.refunded_at does not exist` 확인.
- **상세**: 운영 DB `public.orders` 테이블의 실제 환불 완료 시각 컬럼명은 `refund_completed_at`이나, 대시보드 API가 `refunded_at`을 조회해 `500` 오류 발생.

### B. 전자책·번들·리포트 제작소·마이페이지 `401` 인증 오류
- **원인**: 브라우저 Supabase 클라이언트([lib/supabase.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/supabase.ts))는 세션을 `localStorage`에만 저장하고 쿠키에 저장하지 않는데, 서버 API([lib/server/supabase-admin.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/supabase-admin.ts))는 `Authorization: Bearer <token>` 헤더 또는 서버 쿠키를 요구함.
- **상세**: 기존 주문·대시보드·리포트 목록 페이지는 개별적으로 `Authorization: Bearer` 헤더를 첨부하고 있었으나, 아래 3곳은 헤더 없이 요청해 로그인 상태에서도 `401 UNAUTHORIZED`가 반환됨:
  1. [components/admin/EbookBundleManager.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/components/admin/EbookBundleManager.tsx) (`/api/admin/ebooks*`, `/api/admin/bundles` 5곳)
  2. [app/admin/(dashboard)/reports/[orderId]/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/%28dashboard%29/reports/%5BorderId%5D/page.tsx) (`/api/admin/reports/[orderId]*` 7곳)
  3. [app/mypage/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/mypage/page.tsx) (`/api/mypage/library`, `/api/downloads/*` 2곳)

---

## 2. 수정 내역 (보안·RLS·권한 구분 유지)

1. **대시보드 컬럼명 수정**:
   - [app/api/admin/dashboard/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/admin/dashboard/route.ts): `refunded_at` → `refund_completed_at`
   - [lib/server/admin-dashboard-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/admin-dashboard-service.ts): `DashboardOrderRow`에 `refund_completed_at` 추가 및 우선 참조
   - [scratch/test_admin_dashboard.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/test_admin_dashboard.ts): 테스트 데이터 컬럼명 일치
2. **공통 인증 Fetch 헬퍼(`authFetch`) 도입 및 보안 강화**:
   - [lib/auth-fetch.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/auth-fetch.ts) 신규 생성:
     - **외부 도메인 유출 차단**: `isSameOriginRequest()`로 상대 경로(`/` 시작, `//` 제외) 및 동일 출처 요청에만 `Authorization: Bearer` 헤더 첨부
     - **만료 토큰 자동 갱신**: 만료되었거나 30초 이내 만료 예정 시 `supabase.auth.refreshSession()` 호출, `401` 응답 시 1회 토큰 갱신 후 재시도
   - `EbookBundleManager.tsx`, `app/admin/(dashboard)/reports/[orderId]/page.tsx`, `app/mypage/page.tsx` 전체 API 호출을 `authFetch`로 전환
3. **권한 구분 유지**:
   - 관리자 API는 기존 `requireAdminUser(request)` (`profiles.role === 'admin'`)로 비로그인 `401` / 일반 회원 `403` 차단 유지
   - 마이페이지 API는 `getAuthenticatedServerUser` 기반 본인 `user_id` 데이터만 조회

---

## 3. 배포 전·후 검증 결과

- **로컬 코드 및 회귀 검증**:
  - `npx tsc --noEmit`: 통과 (오류 0건)
  - 전체 단위·회귀 테스트: **12개 테스트 묶음 모두 통과** (`ALL_UNIT_TESTS_OK=True`)
  - `npm run build`: 통과 (`73/73` 라우트 성공)
  - 운영 DB 실데이터 읽기 전용 집계 및 전자책 쿼리 검증: 대시보드 `0`원 정상 집계, 전자책 상품 `4`종(`love-secret-ebook`, `abundance-secret-guide`, `reunion-secret-method`, `seoncheon-code-bigi`) 정상 조회 확인
- **Staged Production 배포 및 검증**:
  - 배포 ID: `dpl_J1mgVuE43GUgEyRshUaExqDxhik8` (`https://buzasun-2elmsg13j-buzasuns-projects.vercel.app`)
  - `/`, `/shop`, `/admin/products`, `/mypage`, `/checkout` HTTP `200`, 관리자·마이페이지 API 비인증 `401`, 결제 준비 `503 PAYMENT_MAINTENANCE`, `physicalSalesEnabled: false` 확인 후 운영 승격(`vercel promote`)
- **최종 `main` 동기화 및 운영 도메인(`https://www.baekdohwa.com`) 확인**:
  - 최종 배포 ID: `dpl_43c3XnneA2kWR2SjLmsqwWNrgFxA` (`https://buzasun-erwj1wha7-buzasuns-projects.vercel.app`, `READY`)
  - `https://www.baekdohwa.com` 페이지 `200`, 비인증 관리자·마이페이지 API `401`, 결제·무통장 API `503`, `physicalSalesEnabled: false` 확인
  - 운영 DB 보존 확인: `orders: 23`, `products: 13`, `user_entitlements: 0`, `payments: 0`
