# 백도화 STEP 06-1: 상품 상세페이지·상품 옵션·결제 화면 통합 사전 진단

> 진단일: 2026-12-05  
> 원칙: 읽기 전용 진단 (소스코드·운영 DB·상품 가격·PG·환경변수 미변경, 결제 일시 중단 상태 유지)

---

## 1. 현재 상품별 구매 흐름 및 DB 연결 상태 (운영 DB `products` 13건 실측)

### A. 맞춤형 디지털 리포트 (`digital_report` · 3종)
| 상품명 | DB `slug` / `product_id` | 가격 | `is_active` | 상세페이지 경로 | 결제 연결 상태 |
|---|---|---:|:---:|---|---|
| 선천코드 연애 리포트 | `baekdohwa-report` | 39,000원 | `true` | `/reports/baekdohwa-report` (DB `detail_path`는 `/shop/baekdohwa-report`) | `/checkout?productId=baekdohwa-report` |
| 선천코드 풍요 리포트 | `abundance-report` | 39,000원 | `true` | `/reports/abundance-report` (DB `detail_path`는 `/shop/abundance-report`) | `/checkout?productId=abundance-report` |
| 프리미엄 궁합 리포트 | `premium-compatibility-report` | 59,000원 | `true` | `/reports/premium-compatibility-report` (DB `detail_path`는 `/shop/premium-compatibility-report`) | `/checkout?productId=premium-compatibility-report` |

### B. 전자책 (`digital_ebook` · 4종)
| 상품명 | DB `slug` / `product_id` | 가격 | `is_active` | 상세페이지 경로 | 결제 연결 상태 |
|---|---|---:|:---:|---|---|
| 연애비급 | `love-secret-ebook` | 19,000원 | `true` | `/reports/love-secret` | `/checkout?productId=love-secret-ebook` |
| 풍요비책 | `abundance-secret-guide` (**주의: DB `product_id` 앞에 공백 `" abundance-secret-guide"` 존재**) | 19,000원 | `true` | `/reports/abundance-secret` | `/checkout?productId=abundance-secret-guide` |
| 재회비방 | `reunion-secret-method` | 19,000원 | `true` | `/reports/reunion-secret` | `/checkout?productId=reunion-secret-method` |
| 선천코드 비기 | `seoncheon-code-bigi` | 29,000원 | `true` | `/reports/seoncheon-code-bigi` | `/checkout?productId=seoncheon-code-bigi` |

- **중요 DB 확인 결과**:
  - `public.ebooks` 테이블: **현재 0건** (전자책 PDF 파일이 아직 관리자에서 업로드·매핑되지 않음 → 서버 `prepareOrder`는 `EBOOK_NOT_CONFIGURED`로 안전 차단).
  - `public.product_bundle_items` 테이블: **현재 0건** (`선천코드 비기`가 상세페이지에서는 `3종 올인원 세트`로 안내되지만 DB `type`은 `digital_ebook`이며 `product_bundle_items` 매핑이 아직 없음).

### C. 실물 상품 (`physical` · 6종)
| 상품명 | DB `slug` | 가격 | `is_active` | `requires_shipping` | 비고 |
|---|---|---:|:---:|:---:|---|
| 어디서나 왕빛나 크림 | `wangbitna-cream` | 59,000원 | `true` | `true` | `/shop/wangbitna-cream` |
| 미스하이랜더 플러스 | `miss-highlander` | 69,000원 | `true` | `true` | `/shop/miss-highlander` |
| 골든 포에버 레이디 | `golden-forever-lady` | 89,000원 | **`false` (판매 중지)** | `true` | `/shop/golden-forever-lady` |
| 핑크레이디 | `pink-lady` | 89,000원 | `true` | `true` | `/shop/pink-lady` |
| 프리미엄 플라워 북마크 세트 | `premium-bookmark` | 1,900원 | `true` | `true` | 옵션 `색상: [핑크, 퍼플]` (`checkout` fallback은 영문으로 불일치) |
| 두봄 | `dubom` | 89,000원 | `true` | **`false` (주의)** | `/shop/dubom` |

---

## 2. 이미 정상 구현된 기능 (재개발 불필요)
- **서버 API·DB 파이프라인 (STEP 03 ~ 05)**:
  - `POST /api/orders/prepare`: 서버 기준 가격 계산, `is_active` 검증, 미등록 PDF(`EBOOK_NOT_CONFIGURED`)·미구성 번들(`BUNDLE_NOT_CONFIGURED`) 차단, 리포트 수량/1종 제한, `guestProof`·`idempotencyKey` 멱등 생성
  - `POST /api/orders/bank-transfer`: 서버 계좌 스냅샷 저장 + 무통장 주문 생성 + 입금 안내 이메일 대기열 등록
  - `POST /api/payments/complete` & `POST /api/payments/webhook`: PortOne 결제 검증·`is_test` 분리·구매 권한(`user_entitlements`) 생성·이메일 발송
  - `GET /api/bank-transfer/info`, `GET /api/orders/bank-snapshot`, `/mypage`, `/orders/guest`, `/api/downloads/ebook|report` 모두 구현 완료
- **디자인·결제 일시 중단**:
  - `app/checkout/page.tsx`와 `app/order-success/page.tsx`에 `PAYMENT_MAINTENANCE_MODE = true`가 적용되어 현재 결제·주문 생성이 안전하게 일시 중단되어 있음

---

## 3. 기존 프런트엔드와 새 서버 API 간 연결이 필요한 부분
1. **`app/checkout/page.tsx`가 아직 새 서버 API에 연결되지 않음**:
   - 카드결제 시 `POST /api/orders/prepare` 대신 브라우저에서 임의로 `merchantUid`를 생성해 `IMP.request_pay(...)`를 호출하고, 완료 후 URL 쿼리로 `/order-success`에 넘기고 있음
   - 결제 완료 후 `POST /api/payments/complete` 호출이 연결되어 있지 않음
   - 무통장 입금 시 `POST /api/orders/bank-transfer` 호출 없이 URL 쿼리로 `/order-success`로 이동하고 있음
2. **`app/order-success/page.tsx`의 레거시 클라이언트 DB 직접 저장 코드 정리**:
   - 현재 `PAYMENT_MAINTENANCE_MODE = true`로 막혀 있으나, 아래쪽에 여전히 `supabase.from('orders').insert(...)` 직접 저장 레거시 코드가 남아 있어, 서버 API 전환 후 URL 쿼리 기반 조회/저장 코드를 제거하고 서버 검증 결과 표시 전용으로 정리해야 함

---

## 4. 상품 옵션 및 번들 구현에 필요한 작업
1. **전자책 PDF 등록 (`ebooks` 테이블)**:
   - 현재 `ebooks` 0건이므로, 관리자 페이지(`/admin/products` 또는 전자책 관리)에서 각 전자책 PDF 업로드·등록이 선행되어야 서버 주문 검증(`EBOOK_NOT_CONFIGURED`)을 통과함
2. **전자책 2종 세트 / 3종 세트 등 독립 번들 상품**:
   - 현재 DB에 독립 `bundle` 상품과 `product_bundle_items`가 0건임
   - 전자책 단품 / 2종 세트 / 3종 세트는 프런트엔드 임의 할인 계산을 금지하고, **관리자 번들 관리에서 독립 상품(`type = 'bundle'`)과 구성 전자책(`product_bundle_items`)을 DB에 등록**한 뒤 상세페이지 옵션이 해당 DB 번들 상품 ID(`bundleProductId` 또는 독립 `productId`)를 선택·전달하도록 연결해야 함
   - 참고: `선천코드 비기`(`seoncheon-code-bigi`)를 3종 PDF 번들로 판매할지 단일 PDF로 판매할지도 DB 구성과 일치시켜야 함
3. **옵션 불일치 정비**:
   - `premium-bookmark` DB 옵션 `["핑크", "퍼플"]` vs `checkout` fallback `["Pink Edition", "Purple Edition"]` 통일 필요
   - `abundance-secret-guide` DB `product_id` 앞 공백(`" abundance-secret-guide"`)은 `slug` 조회가 우선되나 추후 정리 권장

---

## 5. 결제 화면(`app/checkout/page.tsx`)에서 수정이 필요한 부분
1. **판매 중지·미등록 PDF 상품 사전 차단**:
   - DB 조회 결과 `product.is_active === false`(예: `golden-forever-lady`)이거나, `digital_ebook`인데 `ebooks` 미등록인 경우 결제 버튼 비활성화 및 안내 문구 표시(서버 2차 차단과 병행)
   - `productMap` 하드코딩 fallback에 의존해 비활성·미존재 상품이 결제 화면에 살아나는 현상 방지
2. **서버 주문 생성 → PG 결제 → 서버 검증 연결**:
   - 카드/간편결제: `POST /api/orders/prepare` 호출(서버 확정 `merchantUid`·`totalAmount`·`guestAccessToken` 수신) → `IMP.request_pay` 실행 → 성공 시 `POST /api/payments/complete` 검증 → `/order-success` (또는 `/mypage` / `/orders/guest` 안내)
   - 무통장 입금: `POST /api/orders/bank-transfer` 호출 → 반환된 `merchantUid`·`guestAccessToken`(`sessionStorage` 저장)·계좌 스냅샷으로 `/order-success` 이동
3. **맞춤형 리포트 고객 정보 입력 보완**:
   - 현재 `checkout/page.tsx`의 `formData`에 생년월일·출생시간·성별·궁합 상대방 정보는 있으나 **양력/음력 구분(`calendarType`) 입력 필드가 없음** (`order-prepare-service.ts`에 `calendarType` 전달 및 서버 저장 여부 함께 연결 필요)
4. **물리적 상품 및 혼합 주문 현재 지원 범위**:
   - `app/api/orders/prepare/route.ts`의 `getPhysicalShippingFeePolicy()`가 현재 `null`을 반환하므로, **실물 상품(`physical`) 또는 실물+디지털 혼합 주문은 서버에서 `SHIPPING_POLICY_UNCONFIGURED`로 차단**됨 (디지털 전용 주문만 현재 즉시 지원 가능, 실물/혼합은 배송비 정책 확정 후 허용)

---

## 6. 발견된 보안 위험 및 오류
1. **[높음] `checkout/page.tsx` & `order-success/page.tsx` 레거시 직접 결제/저장 흐름 잔존**:
   - 현재 `PAYMENT_MAINTENANCE_MODE = true`로 잠겨 있어 당장 악용되지는 않지만, 결제 일시 중단을 해제하기 전에 반드시 `checkout/page.tsx`를 `/api/orders/prepare` + `/api/payments/complete` + `/api/orders/bank-transfer`로 교체하고 `order-success/page.tsx`의 클라이언트 `orders` 직접 `insert` 로직을 제거해야 함
2. **[중간] `checkout/page.tsx` 하드코딩 `productMap` fallback**:
   - DB에 없거나 `is_active = false`인 상품도 화면에 금액이 노출될 수 있으므로 DB `is_active` 기준으로 차단해야 함
3. **[낮음] `products.detail_path` 불일치 및 `dubom.requires_shipping=false` / `abundance-secret-guide` 공백**:
   - 리포트/전자책 7종의 DB `detail_path`가 `/shop/...`로 되어 있으나 실제 상세페이지는 `/reports/...`에 있음 (상세페이지 동작에는 지장 없으나 추후 정리 권장)

---

## 7. STEP 06 세부 작업 순서 제안 (승인 후 진행)
1. **STEP 06-2**: `app/checkout/page.tsx`·`app/order-success/page.tsx`를 새 서버 API(`/api/orders/prepare`, `/api/orders/bank-transfer`, `/api/payments/complete`)에 연결 + 판매 중지/미등록 PDF 차단 + `calendarType`(양력/음력) 추가 (기존 한지 디자인·`PAYMENT_MAINTENANCE_MODE = true` 유지)
2. **STEP 06-3**: 전자책 옵션(단품 / 2종 세트 / 3종 세트) UI 및 관리자 번들 상품 DB 연동 (`선천코드 비기`·전자책 상세페이지·장바구니 ↔ 서버 `bundleProductId`)
3. **STEP 06-4**: 실물 상품 배송비 정책 반영 여부 결정 시 `getPhysicalShippingFeePolicy()` 연결 및 `dubom`·`premium-bookmark` 옵션 정합성 정리
4. **STEP 06-5**: 테스트 모드(`PORTONE_TEST_MODE=true`) 통합 테스트 및 결제 일시 중단 해제 전 최종 체크리스트 점검

---

## 8. 사용자 결정이 필요한 사항
1. **전자책 2종 세트·3종 세트 구성 및 가격 정책**: 어떤 전자책들을 묶어 얼마로 판매할지(독립 번들 상품으로 DB에 등록할 구성 확정) 및 `선천코드 비기`(`29,000원`)를 3종 PDF 번들로 구성할지 단일 PDF로 둘지 결정 필요
2. **실물 상품(`physical`) 및 혼합 주문 지원 여부**: STEP 06에서 디지털 상품(전자책·리포트)만 우선 오픈할지, 실물 상품 배송비 정책(예: 5만원 미만 3,000원 / 이상 무료)을 서버에 확정해 함께 오픈할지 결정 필요
3. **맞춤형 리포트 주문 입력 항목**: 양력/음력(`calendarType`) 선택을 필수 입력으로 추가할지 확인 필요

---

# 백도화 STEP 06-2: 고객 결제 화면 및 서버 시스템 연결

> 완료일: 2026-12-05  
> 상태: 코드·검증 완료 (`PAYMENT_MAINTENANCE_MODE = true` 일시 중단 상태 유지, 운영 DB·상품·PG·환경변수 미변경)

## 1. 수정·추가된 파일 및 연결된 API
- **신규 서버 API**:
  - [app/api/products/availability/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/products/availability/route.ts): `GET/POST /api/products/availability` (`is_active=false`, PDF 미등록 전자책, 미구성 번들, 실물 상품 차단 및 한국어 안내 반환)
  - [app/api/orders/summary/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/orders/summary/route.ts): `GET /api/orders/summary` (회원 세션 또는 `X-Guest-Access-Token` 검증 후 서버 확정 주문 요약 반환, PII·토큰 URL 미노출)
- **결제·완료 화면 연결**:
  - [app/checkout/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/checkout/page.tsx): 기존 한지 디자인·`PAYMENT_MAINTENANCE_MODE = true`·모달 유지, `GET/POST /api/products/availability` 상품 검증, 카드결제(`POST /api/orders/prepare` → PortOne 서버 확정 `merchantUid`·`totalAmount` → `POST /api/payments/complete`) 및 무통장 입금(`POST /api/orders/bank-transfer`) 연결, `sessionStorage` 기반 비회원 토큰 보관, 리포트 **양력/음력(`calendarType`)·윤달(`isLeapMonth`)** 입력 추가(궁합 상대방 포함)
  - [app/order-success/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/order-success/page.tsx): 구버전 클라이언트 `orders.insert` 및 URL 쿼리 신뢰 코드 완전 제거, `GET /api/orders/summary` 조회 전용으로 개편(결제 완료 vs 무통장 입금대기 구분, 새로고침 멱등)
  - [app/checkout/success/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/checkout/success/page.tsx): 구버전 클라이언트 `orders.insert` 코드 완전 제거 후 `/order-success?merchant_uid=...` 안전 리다이렉트로 교체
- **리포트 검증 및 관리자 화면 연동**:
  - [lib/server/order-prepare-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/order-prepare-service.ts): 리포트 주문 시 생년월일·성별·양력/음력(`solar`/`lunar`)·윤달(`solar`일 때 윤달 차단)·궁합 상대방 필수 입력 서버 검증 후 `orders.partner_info`에 저장 (추가 DB 마이그레이션 불필요)
  - [app/admin/(dashboard)/reports/[orderId]/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/reports/%5BorderId%5D/page.tsx): `calendar_type`·`is_leap_month`(윤달)·궁합 상대방 달력 구분 표시 보완

## 2. 발견된 사항 및 추가 DB 변경 필요 여부
- **추가 DB 마이그레이션 불필요**: 리포트 양력/음력·윤달 정보는 기존 `orders.partner_info` JSONB 컬럼과 관리자 리포트 상세 화면이 이미 사용하는 `partnerInfo.calendar_type` 구조를 그대로 활용하므로 운영 DB 스키마 변경 없이 완료됨
- **풍요비책 `product_id` 앞 공백(`" abundance-secret-guide"`)**: `products.slug`가 `'abundance-secret-guide'`로 정상 존재하여 `/api/products/availability` 및 `/api/orders/prepare`의 `slug.eq...` 조회에서는 정상 매칭됨. 운영 DB 임의 수정은 금지되어 있으므로 추후 일괄 데이터 정리 시 별도 승인 후 `TRIM(product_id)` 권장

## 3. 검증 결과
- **신규 STEP 06-2 테스트 (`test_checkout_report_prepare.ts`)**: 5/5 통과 (회원 음력·윤달 주문, 양력+윤달 차단, 궁합 리포트 검증·무통장 입금대기·비회원 토큰, `idempotencyKey` 중복 차단, 판매 중지·PDF 미등록·실물 차단)
- **기존 회귀 테스트**: 9개 스위트 39/39 전체 통과
- **클라이언트 직접 DB 저장 제거 확인**: `checkout/page.tsx`, `order-success/page.tsx`, `checkout/success/page.tsx` 내 `.from('orders')` 0건
- **TypeScript & 빌드**: `npx tsc --noEmit` 통과, `npm run build` 통과
- **운영 DB 데이터 보존 확인**: `orders: 23`, `products: 13`, `user_entitlements: 0`, `payments: 0`

---

# 백도화 STEP 06-3: 전자책 단품·번들 옵션 및 관리자 상품 연동

> 완료일: 2026-12-05  
> 상태: 코드·검증 완료 (운영 DB 상품 생성/가격 변경·실제 PDF 등록·결제/배포 미진행, `PAYMENT_MAINTENANCE_MODE = true` 유지)

## 1. 수정·추가된 파일 및 고객용 상품 선택 방식
- **서버 옵션 조회 서비스 및 API**:
  - [lib/server/ebook-options-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/ebook-options-service.ts), [app/api/products/ebook-options/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/products/ebook-options/route.ts) (`GET /api/products/ebook-options`)
  - 단품 전자책 ID로 조회 시 해당 단품 + 이 전자책을 포함하는 관리자 DB 번들 상품(`digital_bundle` / `bundle`)을 동적 조회하고, 개별 단품 합계(`sumOfIndividualPrices`) 대비 실제 절약 금액(`savingsAmount`)을 계산. 판매 중지 또는 PDF 미등록·비활성 전자책이 포함된 번들은 자동 차단(`available: false`)
- **고객용 전자책·번들 선택 UI**:
  - [components/EbookPurchaseSelector.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/components/EbookPurchaseSelector.tsx): 한지/아이보리/버건디/샴페인 골드 디자인으로 단품 및 DB 번들 옵션을 동적 표시(하드코딩 금지), 번들 선택 시 중복 보유 전자책 안내 표시, 선택 상품의 실제 `slug`/`id`로 `/checkout?productId=...` 및 장바구니 전달
  - 연결된 상세페이지 4종(기존 디자인·이미지·콘텐츠·모바일 스티키바 유지, `선천코드 비기` 29,000원 단품 유지):
    - [app/reports/love-secret/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/reports/love-secret/page.tsx)
    - [app/reports/abundance-secret/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/reports/abundance-secret/page.tsx)
    - [app/reports/reunion-secret/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/reports/reunion-secret/page.tsx)
    - [app/reports/seoncheon-code-bigi/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/reports/seoncheon-code-bigi/page.tsx)
- **장바구니 가격·판매상태 재검증**:
  - [app/cart/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/cart/page.tsx): `POST /api/products/availability`로 최신 서버 가격 및 판매 가능 여부를 재검증해 가격 변동 시 안내 배너 표시 및 자동 반영

## 2. 관리자 상품/가격/할인 연동 현황 및 추가 DB 변경 필요 여부
- **이미 관리자에서 설정 가능한 항목** (`app/admin/(dashboard)/products/page.tsx`, `EbookBundleManager`, `POST /api/admin/bundles`):
  - 상품명, 판매가격(`price`), 상품 이미지(`main_image`), 판매 활성화(`is_active`), 전자책 PDF 등록/교체, 번들 구성 전자책 선택, 번들 가격, 번들 활성화 여부
  - 관리자가 `price` 또는 번들 구성을 변경하면 상세페이지·장바구니·결제·서버 확정 금액에 즉시 반영되며, 기존 주문의 스냅샷(`order_items.bundle_snapshot`) 및 구매 권한(`user_entitlements`)은 변경되지 않음
- **할인 판매가격·할인 기간 기능 현황 (추가 DB 변경 필요 범위)**:
  - 현재 운영 DB `public.products` 테이블에는 **`price`(단일 판매가격) 컬럼만 존재**하며, `regular_price`(정가), `sale_price`(할인가), `is_sale_active`(할인 활성화), `sale_start_at`/`sale_end_at`(할인 기간) 컬럼은 아직 없음
  - 이번 단계에서는 승인 없이 운영 DB 컬럼을 추가하지 않았으며, 추후 정가 대비 기간 한정 할인 기능을 DB로 관리하려면 `products`에 위 컬럼을 추가하는 별도 마이그레이션과 관리자 UI·`order-prepare-service.ts` 유효가격 계산 반영이 필요함

## 3. 검증 결과
- **신규 STEP 06-3 테스트 (`test_ebook_options.ts`)**: 4/4 통과 (단품·2종 세트·3종 세트 동적 계산, 관리자 가격 변경·PDF 활성화 반영, 판매 중지 번들 차단, `선천코드 비기` 29,000원 단품 유지)
- **기존 회귀 테스트**: 9개 스위트 39/39 전체 통과
- **TypeScript & 빌드**: `npx tsc --noEmit` 통과, `npm run build` 통과 (74개 라우트 빌드 완료)
- **운영 DB 데이터 보존 확인**: `orders: 23`, `products: 13`, `user_entitlements: 0`, `payments: 0`

---

# 백도화 STEP 06-3B: 상품 할인 가격 및 기간 관리 시스템 구축

> 완료일: 2026-12-05  
> 상태: 코드·로컬 Docker PG 검증 완료, **운영 DB 마이그레이션 적용 승인 대기** (기존 상품 13개 가격·할인 미활성 보존, 기존 주문 23건 보존, `PAYMENT_MAINTENANCE_MODE = true` 유지)

## 1. 수정·추가된 파일 목록
- **DB 마이그레이션 (운영 DB 미적용)**:
  - [20261205_011_product_sale_pricing_v2.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/supabase/migrations/20261205_011_product_sale_pricing_v2.sql) (`409`줄, SHA-256 `B0B4945B7D9CE1CDBB0648CC092CD03CFB6CC080130AD54DAF848B43400428A6`)
  - `public.products`에 `sale_price`, `is_sale_active`(기본 `false`), `sale_start_at`, `sale_end_at` 컬럼 및 CHECK 제약(`0 < sale_price < price`, `sale_end_at > sale_start_at`) 추가, `public.effective_product_price(...)` 및 `prepare_order_v2` 유효가격 검증 반영
- **공통 가격 계산 및 서버 API**:
  - [lib/pricing.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/pricing.ts): `resolveEffectiveProductPricing` (서버·프런트 공통 유효가격·상태 `none/scheduled/active/ended`·할인율 계산), KST ↔ UTC ISO 변환기
  - [lib/server/order-prepare-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/order-prepare-service.ts), [app/api/orders/prepare/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/orders/prepare/route.ts), [app/api/orders/bank-transfer/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/orders/bank-transfer/route.ts): 유효 판매가격 기준 주문 금액 확정 및 `expectedTotalAmount` 불일치 시 `409 PRICE_CHANGED` 차단
  - [app/api/products/availability/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/products/availability/route.ts), [lib/server/ebook-options-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/ebook-options-service.ts), [app/api/products/ebook-options/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/products/ebook-options/route.ts): 유효가격 반영 및 번들 절약액(단품 유효가격 합계 기준, 음수 방지) 계산
- **관리자·고객 화면**:
  - [app/admin/(dashboard)/products/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/products/page.tsx): 기본가(`price`), 할인가(`sale_price`), 할인 적용 체크, KST 시작/종료 일시, 자동 할인율 및 상태 배지(`미적용/예정/진행 중/종료`)
  - [app/shop/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/shop/page.tsx), [components/EbookPurchaseSelector.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/components/EbookPurchaseSelector.tsx), [app/checkout/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/checkout/page.tsx): 할인 중일 때만 기본가 취소선·할인가·할인율 표시 및 `expectedTotalAmount` 전달

## 2. 검증 결과
- **신규 STEP 06-3B 단위 테스트 (`test_sale_pricing.ts`)**: 8/8 통과
- **로컬 Docker PostgreSQL 테스트 (`run_step06_3b_tests.js`)**: 3/3 통과 (`products_sale_price_check`, `products_sale_period_check`, `effective_product_price`, `prepare_order_v2` 할인가 검증 및 비관리자 가격 수정 차단) 후 임시 컨테이너 삭제
- **기존 회귀 테스트**: 9개 스위트 39/39 전체 통과
- **TypeScript & 빌드**: `npx tsc --noEmit` 통과, `npm run build` 통과
- **운영 DB 데이터 보존 확인**: `orders: 23`, `products: 13`, `user_entitlements: 0`, `payments: 0`
  - **운영 DB 적용 및 사후 검증 완료**: `1_sale_columns_added=4`, `2_sale_constraints_added=2`, `3_all_products_sale_inactive=13`, `4_prepare_order_v2_service_only=1`, `5_effective_price_fn=15000`, `6_orders_preserved=23`, `7_products_preserved=13`, `8_entitlements_preserved=0`, `9_payments_preserved=0` 모두 기대값과 100% 일치 확인

---

# 백도화 STEP 06-4: 상품 정보 및 구매 경로 최종 정리

> 완료일: 2026-12-05  
> 상태: 코드·단위/회귀 검증·빌드 완료 (`PAYMENT_MAINTENANCE_MODE = true` 유지, 기존 상품 13개·주문 23건 보존, 실제 브라우저 E2E 클릭은 최종 통합 검증 대상)

## 1. 전체 상품 노출·구매 경로 점검 및 보완 내역
- **리포트 상세페이지 3종 잔여 하드코딩 가격 제거**:
  - [app/reports/baekdohwa-report/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/reports/baekdohwa-report/page.tsx), [app/reports/abundance-report/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/reports/abundance-report/page.tsx), [app/reports/premium-compatibility-report/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/reports/premium-compatibility-report/page.tsx) 내 상단·본문·CTA 문구의 `39,000원`/`59,000원` 하드코딩을 `useLiveProductPrice` 실시간 DB 가격으로 통일
- **전자책 4종·비밀상점·장바구니·결제·메인 카드 점검**:
  - 전자책 4종(`love-secret`, `abundance-secret`, `reunion-secret`, `seoncheon-code-bigi`): `EbookPurchaseSelector`가 `GET /api/products/ebook-options`로 단품·번들·할인·PDF 준비 여부를 실시간 반영하며, PDF 미등록 시 구매 불가 안내 표시
  - 비밀상점([app/shop/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/shop/page.tsx)): `is_active = true`만 노출 + `resolveEffectiveProductPricing` 적용
  - 장바구니([app/cart/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/cart/page.tsx)) & 결제([app/checkout/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/checkout/page.tsx)): `GET/POST /api/products/availability`로 판매 중지·PDF 미등록·미구성 번들·실물·혼합 주문 차단, `409 PRICE_CHANGED` 시 재동의 유도
  - PC·모바일 마이페이지 아이콘([components/Navigation.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/components/Navigation.tsx)): PC(327행)·모바일(436행) 모두 `user ? "/mypage" : "/login"` 정상 연결 확인

## 2. 데이터 정합성 및 향후 정리 항목 (운영 DB 미수정)
- **풍요비책(`abundance-secret-guide`) `product_id` 앞 공백**: `orders` 테이블에 해당 `product_id` 참조 주문이 **0건**임을 확인했고 `slug` 조회가 우선되므로 현재 정상 동작함. 추후 별도 승인 후 실행할 안전한 정리 SQL:
  - `UPDATE public.products SET product_id = 'abundance-secret-guide' WHERE slug = 'abundance-secret-guide' AND product_id = ' abundance-secret-guide';`
- **테스트용 후기 2건**: `public.reviews`에 샘플 후기 2건(`product_id: null`)이 존재하므로 정식 오픈 전 관리자 후기 화면에서 정리 필요
- **실물 상품**: 상세페이지·상품 데이터 보존, 서버에서 `SHIPPING_POLICY_UNCONFIGURED` 차단 유지 (향후 배송비 정책 확정 시 `getPhysicalShippingFeePolicy()` 및 `prepare_order_v2` 실물 허용 조건 확장 필요)

## 3. 검증 결과 및 미실행 항목 구분
- **코드·단위·회귀·빌드 검증 (모두 통과)**:
  - STEP 06 단위 테스트 3종(17건: `test_checkout_report_prepare`, `test_ebook_options`, `test_sale_pricing`) + 기존 회귀 9개 스위트(39건) = **56/56 통과**
  - `npx tsc --noEmit` 통과, `npm run build` 통과 (74개 라우트 빌드 완료)
  - 운영 DB 원격 읽기 확인: `orders: 23`, `products: 13`, `user_entitlements: 0`, `payments: 0`
- **미실행 항목 (최종 통합 검증 대상)**:
  - 실제 브라우저(PC·모바일) 환경에서 결제 일시 중단 해제 후 실화면 클릭·장바구니·결제 흐름 확인 (현재 `PAYMENT_MAINTENANCE_MODE = true` 및 배포 금지 원칙에 따라 코드·단위 검증만 수행)


---

# 백도화 STEP 06-4 추가 보완: 실물 상품 판매 및 기본 배송 시스템

> 완료일: 2026-12-05  
> 상태: 코드·단위·로컬 Docker PG·빌드 검증 완료 (**운영 DB 마이그레이션 적용 승인 대기**, `physical_sales_enabled = false`, `PAYMENT_MAINTENANCE_MODE = true` 유지, 기존 상품 13개·주문 23건 보존)

## 1. 수정·추가된 파일 목록
- **DB 마이그레이션 (운영 DB 미적용)**:
  - [20261205_012_shipping_policy_and_fulfillment_v2.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/supabase/migrations/20261205_012_shipping_policy_and_fulfillment_v2.sql) (`634`줄, SHA-256 `3A327414210636C4B58042E0D2E6695FC0EBAAF99A1A7168863D5861E7E9F07E`)
  - `public.settings`에 `physical_sales_enabled`(기본 `false`), `shipping_base_fee`(기본 `3000`), `free_shipping_threshold`(기본 `50000`), `free_shipping_enabled`(기본 `true`), `shipping_notice` 추가
  - `public.orders`에 `receiver_name`, `receiver_phone`, `zipcode`, `address`, `detail_address`, `delivery_note`, `shipping_status`, `courier`, `tracking_number`, `shipped_at`, `delivered_at`, `shipping_policy_snapshot` 추가
  - `public.calculate_shipping_fee(...)`, `prepare_order_v2` 실물 판매 정책·배송비·배송지 검증 및 스냅샷 저장, `public.update_order_shipping_status(...)` (`service_role` 전용, 결제완료·미환불 실물 주문만 허용, 감사 로그 기록, 전자책·리포트 상태 불변)
- **배송 정책·가격·주문 API**:
  - [lib/pricing.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/pricing.ts): `ShippingPolicy`, `DEFAULT_SHIPPING_POLICY`, `calculateShippingFee(physicalSubtotal, policy)`
  - [lib/server/shipping-policy-repo.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/shipping-policy-repo.ts), [app/api/shipping/policy/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/shipping/policy/route.ts) (`GET /api/shipping/policy`)
  - [lib/server/order-prepare-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/order-prepare-service.ts), [app/api/orders/prepare/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/orders/prepare/route.ts), [app/api/orders/bank-transfer/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/orders/bank-transfer/route.ts): 실물 판매 활성화 체크, `product.options` 검증, 실물 포함 시에만 배송지 필수, 할인 후 실물 소계(`physicalSubtotal`) 기준 배송비 계산(디지털 금액 제외), 혼합 주문 지원
  - [app/api/products/availability/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/products/availability/route.ts): `physical_sales_enabled` 연동 및 `shippingPolicy` 응답
- **고객 화면·조회 API**:
  - [app/checkout/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/checkout/page.tsx): 실물 포함 시에만 배송지 입력 및 다음/카카오 우편번호 검색(미로드 시 직접 입력 폴백), 혼합 주문(리포트+실물) 동시 입력 지원, 서버 배송 정책 기반 동적 배송비 표시
  - [app/cart/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/cart/page.tsx): 하드코딩 3,000/50,000 제거, 서버 배송 정책 및 실물 소계 기반 배송비 계산
  - [app/api/orders/summary/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/orders/summary/route.ts), [app/order-success/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/order-success/page.tsx), [app/api/mypage/library/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/mypage/library/route.ts), [app/mypage/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/mypage/page.tsx), [lib/server/guest-otp-service.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/lib/server/guest-otp-service.ts), [app/orders/guest/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/orders/guest/page.tsx): 실물 배송 상태·택배사·송장번호·배송비·배송지 표시 (마이그레이션 적용 전에도 폴백 쿼리로 정상 동작)
- **관리자 화면·API**:
  - [app/admin/(dashboard)/settings/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/settings/page.tsx): 실물 상품 배송 정책 설정(판매 활성화, 기본 배송비, 무료배송 기준, 무료배송 활성화, 배송 안내 문구)
  - [app/api/admin/orders/[id]/shipping/route.ts](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/api/admin/orders/[id]/shipping/route.ts), [app/admin/(dashboard)/orders/[id]/page.tsx](file:///c:/Users/SAMSUNG/Desktop/my/my-website/app/admin/(dashboard)/orders/[id]/page.tsx): 실물 주문 배송 상태(`pending`/`preparing`/`shipped`/`delivered`)·택배사·송장번호 관리

## 2. 최종 검증 결과
- **신규 배송 단위 테스트 (`scratch/test_shipping_system.ts`)**: 통과 (실물 0원/19,000원/50,000원/할인 후 45,000원, 혼합 주문 디지털 제외 배송비 계산, 옵션 검증, 배송지 누락 차단, `409 PRICE_CHANGED`, 제주·도서산간 `422 REMOTE_AREA_SHIPPING_UNSUPPORTED`)
- **로컬 Docker PostgreSQL 테스트 (`scratch/run_step06_4_shipping_tests.js`)**: **6/6 통과** (`physical_sales_enabled = false` 기본 차단, 배송비 변조 차단, 혼합 주문 정책 스냅샷 저장, 미결제 주문 차단, 비관리자·송장누락·역방향 상태 전이 차단 + 감사로그 저장 + 전자책 권한 유지, 제주·도서산간 DB 차단) 후 임시 컨테이너 삭제
- **기존 회귀 테스트 9개 스위트 (`test_bank_confirm`, `test_bank_snapshot`, `test_customer_download`, `test_guest_otp`, `test_payment_complete`, `test_payment_webhook`, `test_refund_service`, `test_admin_report`, `test_admin_ebook_bundle`)**: **39/39 전체 통과**
- **TypeScript (`npx tsc --noEmit`)**: 통과
- **운영 DB 데이터 보존**: 마이그레이션 미적용 및 데이터 미수정 (`orders: 23`, `products: 13`, `user_entitlements: 0`, `payments: 0`, `physical_sales_enabled: false`, `PAYMENT_MAINTENANCE_MODE: true`)
