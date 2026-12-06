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

---

## 4. STEP 09-1B: 상품 이미지 업로드·표시 오류 수정 및 재배포 (`1e0ad61`)
- **원인**: `product-images` 버킷(`public: true`)과 DB `main_image` URL 저장은 정상이었으나, `next.config.js`에 `remotePatterns`가 누락되어 Next.js `<Image>`(`/_next/image`)가 `400 Bad Request`를 반환함.
- **해결**: [next.config.js](file:///c:/Users/SAMSUNG/Desktop/my/my-website/next.config.js)에 `https://**.supabase.co/storage/v1/object/public/product-images/**`만 허용(비공개 PDF 버킷 차단 유지)하고, [app/admin/(dashboard)/products/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/%28dashboard%29/products/page.tsx)에 JPG/PNG/WEBP 확장자·MIME·10MB 용량 검증 및 `contentType` 명시 적용.
- **검증**: `www.baekdohwa.com/_next/image`에서 `product-images` → `200 image/png`, `ebooks-private` → `400` 차단 확인.

---

## 5. STEP 09-2A: 전자책 PDF 등록 상태·버전 연동 오류 수정 (마스터 스킬 반영 포인트)
- **원인**:
  1. 실제 `ebooks-private` Storage, `ebooks`, `ebook_file_versions`에는 `v1`이 정상 저장되었으나, `GET /api/admin/ebooks` 응답에 `Cache-Control: no-store` 헤더가 누락되어 브라우저·중간 캐시가 이전 응답을 재사용할 수 있었음.
  2. `EbookBundleManager.tsx`의 `fetchCatalog`가 `[selectedProductId]`에 의존해 초기 마운트 시 0.2초 간격으로 2번 연속 호출되는 경쟁 상태가 있었고, `commit` 응답만 보고 먼저 성공 메시지를 띄운 뒤 목록을 재조회해 실제 조회 반영 여부를 검증하지 않음.
- **해결**:
  - [app/api/admin/ebooks/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/admin/ebooks/route.ts): `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache` 헤더 명시.
  - [app/api/admin/ebooks/commit/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/admin/ebooks/commit/route.ts): RPC 완료 후 실제 `ebooks` 테이블 재조회로 `storage_path` 반영 확인 후 `verified: true` 반환.
  - [components/admin/EbookBundleManager.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/components/admin/EbookBundleManager.tsx): `fetchCatalog` 의존성 제거(`[]`), 캐시 버스팅 쿼리(`?t=...`) 적용, 재조회 목록에서 실제 `hasPdf === true` 확인 후에만 성공 메시지 표시.
- **마스터 스킬 반영 표준 규칙**:
  1. 모든 관리자·고객 실시간 상태 조회 API(`GET`)에는 반드시 `Cache-Control: no-store, no-cache, must-revalidate, private` 헤더를 포함한다.
  2. 업로드/등록 `commit` API는 RPC 성공 후 DB 테이블을 재조회해 반영을 검증한 뒤 응답한다.
  3. 클라이언트 목록 `useCallback`은 선택 상태(`selectedId`)를 의존성에 넣지 않아 초기 마운트 중복 호출을 방지하고, 재조회 확인 후 성공 UI를 표시한다.
