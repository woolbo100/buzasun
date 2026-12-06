# 백도화 STEP 08-1: 배포 전 작업 상태 및 환경 점검 보고서

> 점검일: 2026-12-06  
> 점검 방식: **읽기 전용 점검** (코드 수정·Git push/병합·Vercel 배포·환경변수 변경·운영 DB 변경·실결제/이메일 발송 미실행)  
> 핵심 결론: **코드·로컬 빌드는 준비 완료 / Vercel 서버 환경변수 8종 미등록 및 Hobby 요금제 상태로 인해 즉시 운영 배포(결제 오픈) 불가 — 사전 조치 후 단계적 배포 필요**

---

## 1. 기존 작업 진행 상태 요약

- **진행 기록 파일**: `PROGRESS_STEP03.md`는 파일 미존재(`git log` 커밋 `2493c3f` 및 `supabase/migrations/20261204_001`~`20261205_012`로 적용 이력 확인), `PROGRESS_STEP04.md`~`PROGRESS_STEP08.md` 확인 완료.

| 영역 | 완료 여부 | 미완료 / 오픈 전 필수 확인 사항 |
|---|---|---|
| **결제 및 주문 시스템** | 코드·DB(`001`~`005`) 완료 | `PAYMENT_MAINTENANCE_MODE = true`, `SERVER_PAYMENT_ENABLED` 미설정으로 차단 중 / PortOne 콘솔 웹훅 URL 등록 및 실결제 1사이클 검증 대기 |
| **회원·비회원 구매 시스템** | 코드·DB 완료 | 회원 `user_id` 조회, 비회원 `guestProof`·토큰·OTP 복구 구현 완료 / 실배포 환경 통합 검증 대기 |
| **전자책 및 번들 판매** | 코드·DB(`006`, `007`) 완료 | **운영 DB `ebooks`에 실제 전자책 4종 PDF 파일 미등록** (등록 전까지 구매 차단 상태) |
| **리포트 제작·검수·전달** | 코드·DB(`008`) 완료 | 6단계 워크플로우·검수 승인·60초 미리보기 구현 완료 / 실PDF 업로드·승인·이메일 수신 E2E 대기 |
| **상품 가격 및 할인 관리** | 코드·DB(`011`) 완료 | 기간 할인 가격 검증 및 관리자 UI 완료 / 현재 모든 상품 할인 비활성 유지 |
| **실물 상품 배송 시스템** | 코드·DB(`012`) 완료 | **현재 `physical_sales_enabled = false`로 판매 비활성 유지** / 제주·도서산간 정책 추후 확정 |
| **이메일 발송 및 OTP 인증** | 코드·DB(`010`) 완료 | 6종 백도화 디자인 이메일·로컬 Resend 1통 실발송 확인 / **Vercel 환경변수 미등록 및 Cron(Pro 플랜) 미연결** |
| **마이페이지** | 코드 완료 | `/mypage` 개편 및 `GET /api/mypage/library`, 다운로드 API 연동 완료 |
| **관리자 대시보드** | 코드 완료 | `computeAdminDashboardData`, `GET /api/admin/dashboard`, `/admin` 실데이터 연동 / **관리자 로그인 후 실화면 E2E 대기** |
| **메인페이지 디자인 및 이미지** | 코드 완료 | 커밋 `0895085`(정원 배경·카피), `e1eb5be`(PC 창호문 미닫이 인트로 `PcHeroDoor.tsx`) 반영 완료 |

---

## 2. Git 작업 상태 점검

- **현재 작업 브랜치**: `feat/payment-order-v2` (`working tree clean`, 커밋되지 않은 변경 파일 없음)
- **최신 커밋**: `e1eb5be` (`e1eb5be92d7c54ce881c5ac0b92039bbb52ee33b` — `feat: PC 창호문 전체화면 미닫이 인트로 및 정원 배경 적용`)
- **로컬 vs 원격(`origin/feat/payment-order-v2`)**: 차이 없음 (`0` / `0`)
- **`main` 브랜치 vs `feat/payment-order-v2`**: `feat/payment-order-v2`가 `main`(`c8ba8e0`)보다 **4개 커밋 앞섬**
  1. `2493c3f` `chore(db): STEP 03 결제·주문 v2 마이그레이션 SQL 확정`
  2. `a9369b5` `feat: complete STEP 04-08 payment, shipping, admin dashboard and verification`
  3. `0895085` `design: confirm garden background and updated hero copy`
  4. `e1eb5be` `feat: PC 창호문 전체화면 미닫이 인트로 및 정원 배경 적용`
- **포함 여부 확인**: 어제 작업한 메인페이지 이미지·디자인 변경(`0895085`, `e1eb5be`) 및 관리자 대시보드 최종 구현(`a9369b5`) 모두 포함됨.
- **에셋 누락 여부**:
  - 메인페이지 참조 에셋 5종(`/image/baekdohwa-hero-garden-pc.webp`, `baekdohwa-hero-door-pc.webp`, `baekdohwa-door-closed.webp`, `back.webp`, `main.png`) 모두 `public/image/`에 존재.
  - 전체 코드 내 정적 에셋 254건 중 8건 누락 확인: `/images/og-image.png` (`app/layout.tsx`), `/image/abundance/abundance_mockup.png`, `/image/love/love_mockup.png`, `/image/reunion-secret/kakao_blocked.png`, `/image/reunion-secret/reunion-case-02.webp`, `/image/reunion-secret/reunion-case-03.webp`, `/image/seoncheon-code/hero_banner.webp` (일부 상세페이지·OG 메타 이미지).
- **환경변수·비밀키 Git 추적 여부**: `.env.local`은 `.gitignore`(`.env*.local`)로 제외되어 Git 미추적 확인. 단, 연결된 GitHub 저장소(`woolbo100/buzasun`)가 **Public** 상태이므로 향후 커밋 시 비밀키 혼입 절대 주의 필요.

---

## 3. Vercel 배포 상태 점검

- **프로젝트명 / ID**: `buzasun` (`prj_iNNkPAVN99xl0PysISvu6UyciTgW`, 팀: `buzasuns-projects`)
- **운영 도메인**: `baekdohwa.com`, `www.baekdohwa.com` (`buzasun.vercel.app`)
- **연결된 Git 저장소 및 Production 브랜치**: `github.com/woolbo100/buzasun`, Production 브랜치 `main`
- **현재 운영 배포(Production)**: `dpl_HTmg82oe5YRKJ2JQJi38NbpbSkT7` (커밋 `c8ba8e0` — 2026-12-04 배포)
- **최신 커밋(`e1eb5be`) 배포 여부**: **Production(`main`) 미배포** / **Preview(`feat/payment-order-v2`) 자동 배포 완료** (`dpl_2x9d9cxa3c9SRoWcnqYC5RDTwzWm`, `https://buzasun-git-feat-payment-order-v2-buzasuns-projects.vercel.app`)
- **최근 배포 기록**: 최근 6개 배포(Production 5, Preview 1) 모두 `Ready` (실패 없음)
- **현재 Vercel 요금제 및 상업적 운영 가능 여부**: **`hobby` 플랜** — Vercel 이용약관상 Hobby 플랜은 비상업적 개인 용도 전용이며 Cron 실행도 일 1회로 제한됨. **실제 유료 판매(상업적 운영) 전 Pro 플랜 이상 업그레이드 필요**.

---

## 4. 환경변수 점검 (값 미출력 · 등록 여부만 비교)

| 변수명 | 구분 | 로컬(`.env.local`) | Vercel (Production / Preview) | 비고 |
|---|---|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | 공개 | 등록됨 | 등록됨 | |
| `NEXT_PUBLIC_SUPABASE_URL` | 공개 | 등록됨 | 등록됨 | |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 공개 | 등록됨 | 등록됨 | |
| `NEXT_PUBLIC_GA_ID` | 공개 | 등록됨 | 등록됨 | |
| `NEXT_PUBLIC_PORTONE_STORE_CODE` | 공개 | 미등록 | 등록됨 | Vercel 기준 동작 |
| `NEXT_PUBLIC_PORTONE_PG_ID` | 공개 | 미등록 | 등록됨 | Vercel 기준 동작 |
| `NEXT_PUBLIC_PAYMENT_TEST_MODE` | 공개 | 미등록 | 등록됨 | 테스트 모드 설정 확인 필요 |
| `NEXT_PUBLIC_PAYMENT_ENABLED` | 공개 | 미등록 | 등록됨 | 구 플래그(v2는 서버 플래그 사용) |
| `SUPABASE_SECRET_KEY` | **서버 전용** | 등록됨 | **미등록** | **Vercel 필수 등록 필요** |
| `PORTONE_API_KEY` | **서버 전용** | 등록됨 | **미등록** | **Vercel 필수 등록 필요** |
| `PORTONE_API_SECRET` | **서버 전용** | 등록됨 | **미등록** | **Vercel 필수 등록 필요** |
| `RESEND_API_KEY` | **서버 전용** | 등록됨 | **미등록** | **Vercel 필수 등록 필요** |
| `EMAIL_FROM` | **서버 전용** | 등록됨 | **미등록** | **Vercel 필수 등록 필요** |
| `EMAIL_REPLY_TO` | **서버 전용** | 등록됨 | **미등록** | **Vercel 필수 등록 필요** |
| `GUEST_OTP_HMAC_SECRET` | **서버 전용** | 등록됨 | **미등록** | **Vercel 필수 등록 필요** |
| `EMAIL_CRON_SECRET` | **서버 전용** | 등록됨 | **미등록** | **Vercel 필수 등록 필요** |
| `SERVER_PAYMENT_ENABLED` | 서버 제어 | 미등록 | 미등록 | **의도적 비활성 유지** (`true` 시 결제 허용) |

- **코드 내 추가 참조 환경변수(로컬/Vercel 미등록, 선택값)**: `CRON_SECRET`, `PORTONE_TEST_MODE`, `PORTONE_EXPECTED_PG_ID`, `PORTONE_EXPECTED_PG_PROVIDER`, `PORTONE_WEBHOOK_ALLOWED_IPS`, `GUEST_OTP_COOLDOWN_SECONDS`, `GUEST_OTP_MAX_ATTEMPTS`, `GUEST_OTP_TTL_SECONDS`.

---

## 5. 결제 및 운영 안전 상태 확인

- **클라이언트 결제 차단**: `app/checkout/page.tsx` 내 `PAYMENT_MAINTENANCE_MODE = true` 유지 중.
- **서버 결제·무통장 차단**: `SERVER_PAYMENT_ENABLED` 미설정으로 `isServerPaymentEnabled() === false` -> `POST /api/orders/prepare`, `POST /api/orders/bank-transfer`, `POST /api/payments/complete` 모두 `503 PAYMENT_MAINTENANCE` 반환.
- **실물 상품 판매 차단**: `public.settings.physical_sales_enabled = false` 유지 및 `prepare_order_v2` 서버 차단 적용.
- **이메일 자동 발송 및 Cron**: `vercel.json`에 `crons` 설정 없음, `EMAIL_CRON_SECRET` Vercel 미등록으로 외부/자동 Cron 실행 비활성 상태.
- **웹훅 및 환불 API 영향**: `SUPABASE_SECRET_KEY`가 Vercel에 없어 현재 운영 서버에서는 미동작. 등록 후에도 `is_legacy = false` 및 `payments = 0` 건 기준이므로 기존 운영 레거시 주문 `23`건에 영향 없음.
- **기존 운영 데이터 보존**: 운영 DB 미접촉 확인(기존 주문 `23`건, 상품 `13`개, `payments = 0`, `user_entitlements = 0` 보존 상태).

---

## 6. 배포 전 코드 검증 결과

- **TypeScript 검사 (`npx tsc --noEmit`)**: **통과** (오류 0건)
- **Next.js 프로덕션 빌드 (`npm run build`)**: **통과** (`73/73` 정적 페이지 및 모든 동적/API 라우트 빌드 성공; 샌드박스 내 `.next` `mkdir EPERM` 일시 오류로 `BypassSandbox` 환경에서 재검증)
- **안전한 단위/회귀 테스트 실행 결과** (실결제·실이메일·운영 DB 미접촉):
  - **통과 (11개)**: `test_admin_dashboard`, `test_admin_ebook_bundle` (`5/5`), `test_admin_report` (`3/3`), `test_bank_confirm` (`3/3`), `test_bank_snapshot` (`3/3`), `test_customer_download` (`5/5`), `test_guest_otp` (`5/5`), `test_payment_complete` (`5/5`), `test_payment_webhook` (`4/4`), `test_refund_service` (`7/7`), `test_shipping_system`.
  - **실패 (1개)**: `test_order_prepare` — 2번 테스트(`존재하지 않는 상품 ID 차단`)에서 `guestProof` 미전달로 `OrderPrepareError`(세션 증명 필요) 발생. (STEP 04-3/04-4 보안 강화 이후 구버전 테스트 스크립트 미갱신)
  - **미실행**: Docker PG 통합 테스트 및 실결제/실이메일/운영 DB 변경 테스트는 제한 조건에 따라 미실행.
- **환경변수 누락 시 런타임 오류 확인**: Vercel에 `SUPABASE_SECRET_KEY` 등 서버 전용 환경변수 8종이 미등록 상태이므로, 이대로 Production 배포 시 관리자 API(`/api/admin/*`), 마이페이지 라이브러리(`/api/mypage/library`), 다운로드(`/api/downloads/*`), 비회원 OTP 조회가 **런타임 500 오류**를 발생시킴.

---

## 7. 배포 계획 및 권고사항

1. **현재 배포 가능 여부**:
   - **Preview 디자인·화면 확인**: 가능 (이미 최신 커밋 `e1eb5be`가 Preview에 배포되어 있으나, 관리자/마이페이지/결제 API는 Vercel 서버 환경변수 누락으로 동작하지 않음).
   - **Production(실운영) 배포 및 판매 오픈**: **불가** (아래 사전 해결 항목 조치 필수).
2. **배포 전 반드시 해결해야 할 문제**:
   1. **Vercel 서버 전용 환경변수 8종 등록** (`SUPABASE_SECRET_KEY`, `PORTONE_API_KEY`, `PORTONE_API_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `GUEST_OTP_HMAC_SECRET`, `EMAIL_CRON_SECRET` — Production 및 Preview 모두 등록, 단 `SERVER_PAYMENT_ENABLED`는 검증 완료 전까지 미등록/false 유지).
   2. **Vercel Pro 플랜 업그레이드**: 상업적 유료 판매 운영 및 이메일 대기열 Cron 연동을 위해 필요.
   3. **누락된 OG 이미지 등 에셋 점검**: 최소한 `app/layout.tsx`의 `/images/og-image.png` 등 실제 노출에 쓰이는 누락 이미지 8건 확인.
   4. **관리자 실데이터 준비**: 전자책 4종 PDF 업로드(`/admin/products`), 무통장 입금 계좌 확인(`/admin/settings`).
   5. **(선택) `scratch/test_order_prepare.ts` 갱신**: `guestProof` 필수 정책에 맞게 테스트 보완.
3. **안전한 검증용 배포 및 운영 배포 순서**:
   1. Vercel에 서버 환경변수 8종 등록 (`SERVER_PAYMENT_ENABLED`는 비활성 유지)
   2. Preview URL에서 메인페이지·상점·관리자 로그인(`/admin`)·마이페이지(`/mypage`)·전자책 PDF 등록 정상 동작 확인
   3. `feat/payment-order-v2` -> `main` 병합 및 Production 배포 (`PAYMENT_MAINTENANCE_MODE = true` 유지 상태로 안전 배포, 기존 운영 사이트의 신규 기능·디자인 반영)
   4. 대표자 테스트 계정으로 소액/테스트 결제·무통장·환불·리포트 검수·이메일 수신 1사이클 검증 후 `PAYMENT_MAINTENANCE_MODE = false` + `SERVER_PAYMENT_ENABLED = true` 전환 및 최종 배포
4. **기존 운영 사이트 영향 및 DB 호환성**:
   - 운영 DB 마이그레이션(`20261204_001`~`20261205_012`)은 이미 모두 적용 완료되었으며, 이전 배포(`c8ba8e0`)와도 기존 레거시 주문(`23`건) 보존 및 결제 중단 상태 유지로 충돌 없음.
5. **배포 실패 시 복구 방법**:
   - Vercel 대시보드(`buzasun`)에서 직전 정상 Production 배포(`dpl_HTmg82oe5YRKJ2JQJi38NbpbSkT7`, 커밋 `c8ba8e0`)로 즉시 **Instant Rollback** 실행, 또는 `SERVER_PAYMENT_ENABLED` 제거/`PAYMENT_MAINTENANCE_MODE = true` 복원.

---

# 백도화 STEP 08-4: 운영 환경 안전 배포 보고서

> 배포일: 2026-12-06  
> 최종 배포 커밋 ID: `00fa069` (`main` 및 `feat/payment-order-v2` 동기화 완료)  
> 안전 조건 준수: `PAYMENT_MAINTENANCE_MODE = true`, `SERVER_PAYMENT_ENABLED` 비활성, `physical_sales_enabled = false`, 이메일 Cron 미활성, 실결제·환불·주문·이메일 발송 미실행, GitHub 공개 범위 미변경

## 1. 배포 전 안전 점검 및 사전 조건 확인
- **Vercel 요금제**: `pro` 업그레이드 및 사용량 알림 설정 확인
- **Production 서버 전용 환경변수 8종 등록 확인 (값 비출력)**: `SUPABASE_SECRET_KEY`, `PORTONE_API_KEY`, `PORTONE_API_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `GUEST_OTP_HMAC_SECRET`, `EMAIL_CRON_SECRET` 모두 `Production` 등록 확인 (`SERVER_PAYMENT_ENABLED` 미등록 유지)
- **복구 기준(직전 운영 배포)**: ID `dpl_HTmg82oe5YRKJ2JQJi38NbpbSkT7` (커밋 `c8ba8e0`), 복구 필요 시 Vercel 대시보드 **Instant Rollback** 또는 `vercel promote dpl_HTmg82oe5YRKJ2JQJi38NbpbSkT7` 실행

## 2. 단계적 배포(Staged Production) 및 최종 반영 내역
1. **Staged Production 배포 및 사전 검증**:
   - 배포 ID: `dpl_5G2ViowMbhBTpcRakftQi2jdHpjT`
   - Staged URL: `https://buzasun-7ksvuoqmc-buzasuns-projects.vercel.app` (`READY`)
   - 검증 통과: 메인(`/`, `baekdohwa-hero-door-pc.webp`, `baekdohwa-hero-garden-pc.webp`), `/shop`, `/reports/baekdohwa-report`, `/reports/love-secret`, `/login`, `/admin/login`, `/mypage`, `/orders/guest`, `/checkout` 모두 `200` / 관리자 API(`/api/admin/dashboard`, `/api/admin/orders`)·마이페이지 API(`/api/mypage/library`) `401` 차단 / 서버 DB API(`/api/shipping/policy`, `/api/products/availability`) 정상 `200` (`physicalSalesEnabled: false`) / 결제·무통장 주문 API(`prepare`, `bank-transfer`, `complete`) 모두 `503 PAYMENT_MAINTENANCE` 차단 확인
2. **운영 도메인 반영 및 브랜치 동기화**:
   - 검증된 Staged 배포를 운영 도메인에 승격(`vercel promote`) 후 `feat/payment-order-v2` → `main`(`00fa069`) Fast-Forward 병합 및 원격 푸시 완료
   - 최종 `main` 자동 Production 배포: ID `dpl_E7NrcaQwbUGQ81mXQhN96wyGJr75`, URL `https://buzasun-4t23uoatr-buzasuns-projects.vercel.app` (`READY`, `https://www.baekdohwa.com` / `https://baekdohwa.com` 연결)

## 3. 실제 운영 도메인(`https://www.baekdohwa.com`) 배포 후 확인 결과
- **페이지 및 디자인 에셋**: `/`, `/image/baekdohwa-hero-door-pc.webp`, `/image/baekdohwa-hero-garden-pc.webp`, `/shop`, `/reports/baekdohwa-report`, `/login`, `/admin/login`, `/mypage`, `/checkout` 모두 HTTP `200` 정상 접속
- **인증·권한 보호**: `/api/admin/dashboard`, `/api/admin/orders`, `/api/mypage/library` 비인증 접근 시 `401` 차단 확인
- **안전 잠금 유지**: `/api/shipping/policy` `physicalSalesEnabled: false` 확인, `POST /api/orders/prepare`, `POST /api/orders/bank-transfer`, `POST /api/payments/complete` 모두 `503 PAYMENT_MAINTENANCE` 차단 확인
- **운영 DB 보존 확인**: `orders: 23`, `products: 13`, `user_entitlements: 0`, `payments: 0` (100% 보존)

## 4. 남은 문제 및 판매 오픈 전 필수 확인 사항
1. **전자책 4종 PDF 업로드**: `/admin/products`에서 전자책 PDF 파일 등록 필요
2. **무통장 입금 계좌 확인**: `/admin/settings`에서 실제 운영 입금 계좌 확인 필요
3. **대표자 직접 실사용 통합 검증**: 관리자 로그인 후 `/admin` 실화면 확인, 점검 모드 해제 후 소액 테스트 결제·무통장 입금 확인·환불·리포트 검수·이메일 수신 1사이클 확인
4. **누락 에셋 보완(선택)**: `/images/og-image.png` 및 `reunion-case-02.webp`, `reunion-case-03.webp` 배치 권장
5. **Preview 환경변수(선택)**: 현재 서버 전용 8종은 `Production`에만 등록되어 있으므로, 향후 Preview URL에서도 API 테스트가 필요하면 `Preview`에도 등록 권장

---

# 백도화 STEP 08-2: 배포 전 잔여 오류 및 에셋 정리 보고서

> 작업일: 2026-12-06  
> 작업 브랜치: `feat/payment-order-v2`  
> 안전 조건 준수: 운영 DB 미변경, 실제 결제·환불·이메일 발송 미실행, 환경변수 미변경, 결제 제한(`PAYMENT_MAINTENANCE_MODE = true`, `SERVER_PAYMENT_ENABLED` 비활성) 유지, 실물 판매 비활성 유지, Git push/병합 및 Vercel 배포 미실행

## 1. 비회원 주문 테스트 수정 ([scratch/test_order_prepare.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/test_order_prepare.ts))
- **실패 원인 확인**: 실제 서비스 코드([lib/server/order-prepare-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/order-prepare-service.ts))에 `guestProof`(비회원 세션 증명, 16자 이상) 필수 검증 및 맞춤형 리포트 주문당 1개/생년월일 필수 검증이 강화되었으나, 기존 테스트 스크립트가 구버전 입력값을 사용해 실패함.
- **조치 내역 (실제 서비스 보안 조건 완화 없음)**:
  - `createInMemoryRepo()`의 `idempotency_key` 중복 검증에 실제 DB RPC(`prepare_order_v2`)와 동일한 `guest_proof_hash` 일치 검증(`403 FORBIDDEN_ORDER_ACCESS`) 반영
  - 기존 비회원(`buyerType: 'guest'`) 테스트 및 리포트(`baekdohwa-report`) 테스트에 유효한 `guestProof` 및 필수 출생정보 반영, 리포트 2개 주문 차단(`422 INVALID_REPORT_QUANTITY`) 검증 추가
  - **신규 13번 테스트 추가**: `guestProof` 누락/짧은 값(`400 MISSING_GUEST_PROOF`) 차단, 정상 `guestProof` 주문 성공 및 동일 키+동일 증명 재시도 시 `guestAccessToken` 미재발급 멱등 응답, **다른 비회원의 `guestProof`로 기존 주문 재사용 시 `403 FORBIDDEN_ORDER_ACCESS` 차단** 검증
- **결과**: `test_order_prepare.ts` **`13/13` 통과**

## 2. 누락 이미지 8건 점검 결과 (임의 제작/디자인 변경 없음)

| 구분 | 이미지 경로 | 사용 위치 | 실제 사용 여부 및 상태 | 대안 / 조치 필요 여부 |
|---|---|---|---|---|
| 주석 예시 (4건) | `/image/abundance/abundance_mockup.png` | [app/reports/abundance-secret/assets.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/reports/abundance-secret/assets.ts#L4) | **미사용(주석 예시)** | 수정 불필요 |
| 주석 예시 | `/image/love/love_mockup.png` | [app/reports/love-secret/assets.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/reports/love-secret/assets.ts#L4) | **미사용(주석 예시)** | 수정 불필요 |
| 주석 예시 | `/image/reunion-secret/kakao_blocked.png` | [app/reports/reunion-secret/assets.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/reports/reunion-secret/assets.ts#L4) | **미사용(주석 예시)** (실제 코드는 `kakao_blocked_placeholder.webp` 정상 사용) | 수정 불필요 |
| 주석 예시 | `/image/seoncheon-code/hero_banner.webp` | [app/reports/seoncheon-code-bigi/assets.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/reports/seoncheon-code-bigi/assets.ts#L4) | **미사용(주석 예시)** | 수정 불필요 |
| 슬라이드 미제작 (2건) | `/image/reunion-secret/reunion-case-02.webp`, `reunion-case-03.webp` | [app/reports/reunion-secret/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/reports/reunion-secret/page.tsx#L426-L444) | **실제 사용(`ReunionCaseImageSlot`)**, 현재 파일 미배치로 `onError` 플레이스홀더 카드 표시 중 | 같은 폴더의 다른 이미지는 타 섹션에서 이미 사용 중이므로 **전용 이미지 2종 제작·배치 권장** |
| 대표 OG 이미지 (2회 참조) | `/images/og-image.png` | [app/layout.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/layout.tsx#L23-L33) | **실제 사용(OpenGraph / Twitter 메타)**, 파일 미배치 | 전용 OG 이미지(`1200x630`) 제작 전까지 기존 브랜드 에셋 `/image/baekdohwa-hero-garden-pc.webp` 또는 `/image/baekdohwa-declaration-top-banner.webp` 연결 제안 |

## 3. 공개 GitHub 저장소 보안 점검
- **현재 추적 파일 스캔**: `.env.local` 미추적, `scratch_*.js` 포함 추적 파일 내 하드코딩된 서버 비밀키·JWT 0건 확인 (`lib/server/supabase-admin.ts`의 주석 문자열만 존재).
- **과거 Git 커밋 이력 스캔**: `git log --all` 기준 `.env*`·`*.pem`·`*.key` 커밋 이력 0건. 2026년 5월 커밋 4건(`98c7be7`, `7d41b58`, `e7f45d9`, `bfe3206`)에서 JWT가 포함된 적이 있으나 모두 payload `role=anon`(브라우저 공개용 익명 키)으로 확인됨. **서버 전용 비밀키(`SUPABASE_SECRET_KEY`, `PORTONE_API_SECRET`, `RESEND_API_KEY` 등) 유출 이력 없음.**
- **Private(비공개) 전환 시 Vercel 영향**: 저장소(`woolbo100/buzasun`)와 Vercel 프로젝트(`buzasun`)가 동일 소유자(`woolbo100`)의 GitHub App 연동으로 연결되어 있어, **비공개로 전환해도 기존 자동 배포·Preview·Production 연동은 끊어지지 않고 정상 유지됨** (승인 전 변경 미실행).

## 4. 최종 검증 결과
- **전체 단위/회귀 테스트**: **12개 테스트 묶음 전체 통과** (`test_admin_dashboard`, `test_admin_ebook_bundle` `5/5`, `test_admin_report` `3/3`, `test_bank_confirm` `3/3`, `test_bank_snapshot` `3/3`, `test_customer_download` `5/5`, `test_guest_otp` `5/5`, `test_order_prepare` `13/13`, `test_payment_complete` `5/5`, `test_payment_webhook` `4/4`, `test_refund_service` `7/7`, `test_shipping_system`)
- **TypeScript 검사 (`npx tsc --noEmit`)**: **통과** (오류 0건)
- **Next.js 프로덕션 빌드 (`npm run build`)**: **통과** (`73/73` 라우트 성공)
- **기존 작업 보존 확인**: `git status --short` 기준 앱/컴포넌트 코드 변경 0건 — 메인페이지 창호문·정원 배경·인터랙션 및 관리자 대시보드 100% 보존됨

---

# (참고) 이전 기록 — 백도화 STEP 08: 판매·운영 시스템 최종 통합 검증 보고서 (2026-12-05)

> 완료일: 2026-12-05  
> 상태: **코드·DB·보안·단위/회귀·빌드·비인증 브라우저 검증 완료 / 대표자 실결제·관리자 로그인 E2E 검증 대기**  
> 안전 조건 준수: `PAYMENT_MAINTENANCE_MODE = true`, `physical_sales_enabled = false`, 기존 주문 `23`건·상품 `13`개·가격·PG·환경변수 모두 보존, 실제 결제·환불·이메일 발송 미실행

---

## 1. 검증 항목별 상태 요약 (성공 / 실패 / 미실행)

| 영역 | 검증 항목 | 상태 | 검증 근거 |
|---|---|---|---|
| **관리자 보안** | 미로그인 `/admin` 접근 시 `/admin/login` 리다이렉트 | **성공** | 실제 브라우저(`http://localhost:3000/admin`) 확인 |
| **관리자 API** | 비인증 `GET /api/admin/dashboard`, `/orders`, `/reports` 차단(`401`) | **성공** | 로컬 프로덕션 서버 HTTP 실측 (`9/9` 통과) |
| **관리자 대시보드 집계** | KST 매출/순매출, 7일·30일 추이, 레거시·테스트 분리, 번들 중복 방지, 리포트 6단계, 배송 4단계, 알림 9종, 0건 상태 | **성공** | [test_admin_dashboard.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/test_admin_dashboard.ts) 통과 |
| **관리자 로그인 후 화면** | 실제 관리자 계정 로그인 후 `/admin` 렌더링, 카드 클릭 이동, PC/모바일 반응형 | **미실행** | 관리자 계정 비밀번호 미보유 — **대표자 직접 검증 필요** |
| **고객 공개 화면** | `/`, `/shop`, `/reports/baekdohwa-report`, `/reports/love-secret`, `/checkout`, `/orders/guest` 렌더링 및 콘솔 에러 0건 | **성공** | 실제 브라우저 6개 라우트 HTTP 200, ConsoleError 0건 |
| **서버 결제·상품 API** | `/api/shipping/policy`, `/api/products/availability`(리포트 허용 / 실물 비활성 차단), `/api/products/ebook-options`, `/api/orders/prepare`(`503` 유지) | **성공** | 로컬 프로덕션 서버 HTTP 실측 통과 |
| **주문·결제·환불·다운로드·이메일 로직** | 주문 생성, 할인 가격, 번들/단품, 무통장 입금 확인, 웹훅, 환불·권한 회수, 리포트 검수, 다운로드 링크, 비회원 OTP | **성공** | 기존 9개 회귀 스위트(`39/39`), 배송 단위 테스트, Docker PG(`6/6`) 통과 |
| **실결제·실이메일·실PDF E2E** | `PAYMENT_MAINTENANCE_MODE` 해제 후 실카드/간편결제 승인, 무통장 입금 확인 이메일 수신, 전자책 PDF 등록 후 실제 다운로드, 리포트 승인·수신 | **미실행** | 안전 제한(실결제·실이메일·환경변수 변경 금지) — **대표자 직접 검증 필요** |
| **운영 DB 적용** | `20261205_011`, `20261205_012` 운영 DB 적용 및 사후 검증 SQL | **성공** | 대표자 Supabase SQL Editor 실행 결과 기대값 100% 일치 |
| **빌드·타입** | `npx tsc --noEmit` 및 `npm run build` (`73/73` 라우트) | **성공** | 최종 코드 기준 통과 |

---

## 2. 실제 브라우저 검증 결과 (`http://localhost:3000`, `npm run start`)
- `/`: `백도화 매력학당` 메인 페이지 정상 렌더링, 콘솔·네트워크 오류 0건
- `/shop`: `비밀상점` 5개 카테고리 및 12개 상품 카드(`₩1,900`~`₩89,000`) 정상 표시
- `/reports/baekdohwa-report`: `39,000 원` 및 신청/장바구니 버튼 정상 표시
- `/reports/love-secret`: `EbookPurchaseSelector`가 DB 상태를 실시간 반영해 `전자책 PDF 등록 준비 중인 상품입니다.` 안내 및 구매 버튼 비활성 정상 표시
- `/checkout?productId=baekdohwa-report`: `주문 / 결제` 화면에서 결제 시스템 점검 안내 배너 표시, 리포트 생년월일/양력·음력 입력 폼 표시, 실물 배송지 입력창 미노출 확인
- `/orders/guest`: 비회원 주문 조회(주문번호·이메일·인증번호 받기) 정상 렌더링
- `/admin`: 미로그인 시 `/admin/login?error=unauthorized`로 안전 리다이렉트 확인

---

## 3. 기존 데이터 보존 여부
- **운영 DB 데이터 100% 보존 확인** (대표자 사후 검증 SQL 결과):
  - `orders`: `23`건 (기존 미검증 레거시 주문 보존, 신규 대시보드 매출 집계에서 제외)
  - `products`: `13`개 (기존 기본 판매가격 유지, 모든 상품 할인 비활성)
  - `user_entitlements`: `0`건, `payments`: `0`건
  - `physical_sales_enabled = false`, `PAYMENT_MAINTENANCE_MODE = true` 유지

---

## 4. 판매 오픈 전 필수 해결 사항 (대표자 확인·조치 필요)
1. **전자책 PDF 등록**: 관리자 상품 관리(`/admin/products`)에서 전자책 4종(`연애비급`, `재회비방`, `풍요비책`, `선천코드 비기`)의 실제 PDF 파일을 업로드해야 고객 구매가 활성화됩니다. (2종·3종 세트 번들도 원하실 경우 관리자에서 생성)
2. **무통장 입금 계좌 확인**: `/admin/settings`에 실제 운영 입금 계좌(은행명·계좌번호·예금주)가 입력되어 있는지 확인해 주세요.
3. **대표자 직접 통합 테스트 (오픈 직전 1회)**:
   - 관리자 로그인 후 `/admin` 대시보드 화면·카드 이동 확인
   - 결제 점검 모드 해제 후 테스트 결제(카드/간편결제 + 무통장 입금 확인 + 전체 환불) 1사이클 확인
   - 전자책 다운로드 및 리포트 PDF 업로드·검수 승인·이메일 수신 확인
4. **결제 점검 모드 해제**: `app/checkout/page.tsx`의 `PAYMENT_MAINTENANCE_MODE = false` 및 서버 환경변수 `SERVER_PAYMENT_ENABLED=true` 전환 후 배포
5. **실물 상품 판매 시**: 준비 완료 시점에만 `/admin/settings`에서 `실물 상품 판매` 토글을 활성화

---

## 5. 판매 오픈 이후 개선 가능한 사항
- 제주·도서산간 지역 추가 배송비 정책 확정 후 지역 제한 해제
- 테스트용 샘플 후기 2건 정리 (`/admin/reviews`)
- `abundance-secret-guide`의 `product_id` 앞 공백 정리 SQL 실행
- `premium-bookmark` DB 옵션(`핑크`/`퍼플`)과 상세페이지(`Pink Edition`/`Purple Edition`) 표기 통일

---

## 6. 최종 판매 오픈 가능 여부 및 판단 근거
- **판단**: **코드·DB·보안 시스템 구축 완료 — 위 "오픈 전 필수 해결 사항" 1~4번 완료 후 즉시 판매 오픈 가능 (현재 상태 그대로 즉시 오픈은 불가)**
- **근거**:
  1. 결제 보안, 주문 생성, 할인, 번들, 무통장 입금, 환불·권한 회수, 리포트 검수, 실물 배송, 관리자 대시보드까지 서버·DB·UI 구현과 자동화·로컬 DB·빌드 검증이 모두 통과했습니다.
  2. 다만 현재 안전을 위해 `PAYMENT_MAINTENANCE_MODE = true`로 결제가 잠겨 있고, 전자책 PDF 파일이 아직 운영 DB에 등록되지 않았으므로, 대표자께서 PDF 등록·계좌 확인·관리자/실결제 1회 확인 후 점검 모드를 해제하시면 바로 정상 판매를 시작하실 수 있습니다.

---

## 7. 내일(2026-12-06) 작업 재개 지점 및 안전 잠금 상태
- **현재 안전 잠금 상태 (유지)**:
  - `PAYMENT_MAINTENANCE_MODE = true` ([app/checkout/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/checkout/page.tsx))
  - 서버 결제 비활성 (`SERVER_PAYMENT_ENABLED` 미활성)
  - 실물 상품 판매 비활성 (`public.settings.physical_sales_enabled = false`)
  - 운영 DB 기존 주문 `23`건, 상품 `13`개, `user_entitlements = 0`, `payments = 0`, PG 설정 및 환경변수 보존
- **내일(2026-12-06) 재개할 실제 운영 검증 순서 (기존 완료 작업 재개발 금지)**:
  1. 관리자 로그인 및 `/admin` 대시보드 실화면·카드 이동 확인
  2. 전자책 4종 PDF 등록 및 상품/번들/할인 설정 확인 (`/admin/products`)
  3. 무통장 입금 계좌 설정 확인 (`/admin/settings`)
  4. 실제 카드·간편결제 및 무통장 입금 확인 주문 1사이클 검증
  5. 마이페이지·비회원 조회, 전자책 다운로드, 이메일 수신 확인
  6. 리포트 제작·검수·승인·전달 확인 (`/admin/reports`)
  7. 환불 및 상품 접근 권한 회수 검증
- **분리 진행 안내**: 오늘 밤 진행하는 메인 페이지 디자인 고도화는 결제·주문·관리자·DB·인증·상품 권한 로직을 수정하지 않고 별도로 진행함.
