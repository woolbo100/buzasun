# 백도화 STEP 8: 가격 연동 및 전체 상품 구매 영역 공통화 완료 보고서

> 작업일: 2026-12-08  
> 상태: STEP 8-1, STEP 8-2, STEP 8-3 완료 (`main` @ `7f80b70` 운영 배포 완료)

## 1. 적용 완료 상품 및 페이지 목록

### 전자책 상세페이지 (4종 — 기존 고유 테마 유지)
- `app/reports/love-secret/page.tsx` (`/reports/love-secret`, 로즈·플럼 테마)
- `app/reports/abundance-secret/page.tsx` (`/reports/abundance-secret`, 에메랄드·골드 테마)
- `app/reports/reunion-secret/page.tsx` (`/reports/reunion-secret`, 딥 브라운 버건디·골드 테마)
- `app/reports/seoncheon-code-bigi/page.tsx` (`/reports/seoncheon-code-bigi`, 딥 먹묵자색·토프 테마)

### 선천코드 리포트 상세페이지 (3종 — 기존 고유 테마 유지)
- `app/reports/baekdohwa-report/page.tsx` (`/reports/baekdohwa-report`)
- `app/reports/abundance-report/page.tsx` (`/reports/abundance-report`, 청옥·에메랄드·골드 테마)
- `app/reports/premium-compatibility-report/page.tsx` (`/reports/premium-compatibility-report`, 와인·버건디·골드 테마)

### 실물 상품 상세페이지 (6종 — 백도화 실물 전용 로즈 플럼 · 피치 핑크 · 샴페인 골드 공통 디자인)
- `app/shop/dubom/page.tsx` (`/shop/dubom`)
- `app/shop/pink-lady/page.tsx` (`/shop/pink-lady`)
- `components/PhysicalProductDetail.tsx` 공통 적용 4종:
  - `app/shop/premium-bookmark/page.tsx` (`/shop/premium-bookmark`)
  - `app/shop/miss-highlander/page.tsx` (`/shop/miss-highlander`)
  - `app/shop/wangbitna-cream/page.tsx` (`/shop/wangbitna-cream`)
  - `app/shop/golden-forever-lady/page.tsx` (`/shop/golden-forever-lady`)

### 신규 상품 및 번들 공통 동적 페이지
- `app/reports/[slug]/page.tsx` (`/reports/[slug]`)
  - `type === 'physical'`인 경우 실물 전용 공통 디자인 및 배송 안내 자동 적용
  - `digital_ebook` / `digital_bundle`인 경우 `useEbookPurchaseOptions` 번들·단품 드롭다운 자동 적용
  - 일반 옵션(`products.options`) 등록 시 `ProductOptionDropdown` 자동 적용

*(참고: `app/birok/*` 및 `app/ebooks/*` 경로에는 별도 구매/장바구니 영역이 없음을 확인함)*

---

## 2. 공통 컴포넌트 및 신규 상품 자동 반영 구조
- `components/ProductPurchaseSection.tsx`: 좌측 독립 3:4(`aspect-[3/4]`, `object-contain`) 이미지 + 우측 구매 카드 2단 레이아웃
- `components/ProductOptionDropdown.tsx`: 기본 접힘 상태의 테마 맞춤형 드롭다운 (`digital_ebook`, `digital_bundle`, `physical_option` 지원, 옵션·번들 미등록 시 자동 숨김)
- `components/PhysicalPurchaseTheme.tsx`: 실물 상품 전용 공통 스타일(로즈 플럼 카드, 피치 핑크 구매 버튼, 골드 테두리 장바구니 버튼, 샴페인 골드 가격 및 배송 안내 `PhysicalPriceDisplay`)
- `hooks/useEbookPurchaseOptions.ts`: `/api/products/ebook-options` 기반 단품/번들 자동 조회
- `hooks/useLiveProductPrice.ts`: 관리자 정상가·할인가·할인 기간·배송 정책 자동 연동

---

## 3. 향후 관리자 고도화 작업 목록 (MASTER01 후속 — 이번 단계 미구현)
- [ ] 기본 옵션별 추가 금액 설정 및 정산 연동
- [ ] 옵션별 판매 가능 및 품절 상태 개별 설정
- [ ] 기존 등록 상품을 연결하는 추가 구성 상품 기능
- [ ] 추가 상품별 구매 가격·노출 순서·활성화·연결 해제 관리
- [ ] 추가 상품별 다운로드·리포트 제작·배송 연동
- [ ] 기획형 번들 기능 유지 및 고도화
- [ ] 연관 상품 및 추천 상품 관리
- [ ] 할인·쿠폰과 추가 상품 간 연동
- [ ] 상품별 부분 환불 및 권한 처리

---

## 4. 디자인 후속 작업 목록 (운영자 별도 진행)
- [ ] 상품 이미지 3:4 비율(900×1200px 권장) 재제작 및 교체
- [ ] 상품별 이미지와 구매 카드 높이 세부 조정
- [ ] 실물 상품 구매 카드 색상 및 버튼 세부 조정 (판매 중지 비활성 버튼 가독성 포함)
- [ ] 전체 상세페이지의 최종 시각적 검수

---

## 5. 미완료 및 추가 검증 필요 항목
- 이번 STEP 8 마무리 단계에서는 실제 PG/무통장 결제 실행 및 관리자 페이지에서 신규 상품·번들을 생성해 즉시 반영되는 E2E 흐름은 실행하지 않음 (관리자 고도화 이후 통합 검증 예정).
- `/reports/[slug]` 동적 경로의 실제 신규 등록 상품 렌더링 및 `/reports/love-secret` 이후 전체 전자책 번들 전환 E2E는 후속 단계에서 추가 검증 권장.
- `/shop/golden-forever-lady` 등 판매 중지(`is_active = false`) 상태 실물 상품의 우측 비활성 버튼 텍스트 가독성(`rgba(255,255,255,0.4)` + `opacity-50` 중복)은 디자인 후속 작업에서 보완 권장.
