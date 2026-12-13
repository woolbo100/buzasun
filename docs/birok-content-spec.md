# 백도화 비록(Birok) 콘텐츠·이미지·링크·CTA 규격 (스킬 연계 기준)

이 문서는 백도화 공식 블로그 제작 스킬(`baekdohwa-birok-publisher`)과 사이트 코드(`lib/bicheop.ts`, `components/MarkdownRenderer.tsx`, `lib/marketing-cta.ts`)가 동일한 규격을 사용하도록 정의한 기준 문서입니다. *(실제 스킬 업데이트는 사이트 기능 통합 검증 후 별도 승인으로 진행합니다.)*

---

## 1. 파일 및 이미지 저장 규격

- **원고 위치**: `content/bicheop/<slug>.md` (ASCII 소문자 kebab-case, 중첩 폴더 금지)
- **대표 이미지 1장**: `public/image/birok/<slug>-thumbnail.webp` (1536×864, 16:9 WebP)
  - 프론트매터 `thumbnail` 필드에 `/image/birok/<slug>-thumbnail.webp`로 지정
  - 상세페이지 한지 본문 컨테이너(`max-w-[960px]`) 내부 최상단에 원본 비율 그대로 자동 렌더링되며, 목록 카드(`aspect-video`, 16:9) 썸네일로도 그대로 재사용됨
  - **본문에 대표 이미지를 중복 삽입하지 않음**
- **본문 이미지 2장**:
  - `public/image/birok/<slug>-01.webp`
  - `public/image/birok/<slug>-02.webp`
  - 대표 이미지와 동일한 가로 너비·좌우 정렬·원본 비율 유지(`w-full max-w-full h-auto`, 강제 잘림 방지)·지연 로딩(`loading="lazy"`)으로 한지 본문 흐름 안에 자연스럽게 배치됨

---

## 1-1. 상세페이지 렌더링 순서 (확정 레이아웃)

1. 상단 헤더: 카테고리 배지 · 발행일 · 제목(H1) · 요약 설명 *(본문과 시각적 구분)*
2. 한지 본문 컨테이너(`max-w-[1280px]` 외부 / `max-w-[960px]` 본문):
   - 대표 이미지 (`post.thumbnail`, 중복 출력 금지)
   - Markdown 본문 (본문 이미지 2장 · 선택적 캡션 · 내부/외부 링크 포함)
3. 설정된 관련 상품 또는 루모라 무료 테스트 CTA (`ContentCtaCard`, 미지정 시 미표시)
4. 콘텐츠 공식 URL 공유 바 (`ContentShareBar`)
5. 기존 관련 게시글 추천 영역 (2편)
6. 기존 뉴스레터 구독 영역 (`NewsletterSignupSection`)

---

## 2. 본문 이미지 · 캡션 · 링크 문법 규격

### ① 본문 이미지 및 선택적 캡션
- 기본 형식(캡션 없음):
  ```markdown
  ![고요한 달빛 아래 차를 따르는 손을 담은 동양적 정물 이미지](/image/birok/sample-01.webp)
  ```
- 선택적 캡션 포함 형식:
  ```markdown
  ![고요한 달빛 아래 차를 따르는 손을 담은 동양적 정물 이미지](/image/birok/sample-01.webp "감정이 흔들릴수록 잠시 멈춰 숨을 고르는 시간이 필요합니다.")
  ```
- **alt 작성 규칙**: 이미지 속 장면과 맥락을 구체적인 한국어 1문장으로 작성 (빈 alt 또는 파일명 나열 금지).
- **허용 이미지 URL**: 내부 `/image/...` 경로 또는 `https://` URL만 허용 (`javascript:`, `data:` 등 위험 스킴 자동 차단).

### ② 본문 내부·외부 링크
- **내부 링크**: `[연애 패턴이 반복되는 이유](/birok/why-love-keeps-missing)` → Next.js `<Link>`로 현재 탭 이동
- **외부 링크**: `[공식 참고 자료](https://example.com/guide)` → `target="_blank" rel="noopener noreferrer"` 자동 적용
- **보안 규칙**: 임의 HTML 태그는 실행되지 않으며, `javascript:`, `data:`, `vbscript:` 등 위험 URL은 링크로 렌더링되지 않고 일반 텍스트로만 표시됨.

---

## 3. 프론트매터 규격 (기존 SEO 필드 유지 + 선택적 CTA 확장)

`lib/bicheop.ts` 파서는 **단일행 `key: "value"`** 형식을 사용합니다.

```yaml
---
title: "게시글 제목"
slug: "example-post-slug"
category: "love"
categoryName: "연애비록"
tags: "연애심리, 애착패턴, 선천코드"
excerpt: "게시글 요약 1~2문장"
thumbnail: "/image/birok/example-post-slug-thumbnail.webp"
date: "2026-12-14"
updatedAt: "2026-12-14"
status: "draft"
seoIndexable: "true"
seoTitle: "SEO 제목 | 백도화 비록"
seoDescription: "검색 결과에 표시될 요약 설명"
# --- 아래 CTA 필드는 모두 선택 사항 (미지정 시 카테고리 기본값 상속, 기본값도 없으면 미표시) ---
ctaEnabled: "true"
ctaType: "product"
ctaTarget: "abundance-report"
ctaTitle: "CTA 제목"
ctaDescription: "CTA 설명 문구"
ctaButtonLabel: "자세히 보기"
ctaTrackingId: "post:love:example-post-slug:abundance"
---
```

### CTA 우선순위 및 동작 규칙
1. **게시글에서 `ctaEnabled: "false"` 또는 `ctaType: "none"` 지정**: 카테고리 기본 CTA가 있더라도 **표시하지 않음**.
2. **게시글별 개별 CTA 지정**: 게시글에 지정된 CTA 표시.
3. **카테고리별 기본 CTA 상속** *(STEP 16-A-3에서 DB/관리자 연결 예정)*: 게시글 CTA 미지정 시 카테고리 기본값 적용.
4. **모두 미지정**: CTA 영역 자체를 렌더링하지 않음 (임의 상품·가상 CTA 삽입 금지).

### 지원 `ctaType` 목록
- `product`: 백도화 상품 (`ctaTarget`에 상품 `slug` 또는 `product_id` 입력 → `resolveProductDetailHref`로 공식 경로 자동 연결, 비활성·미존재 상품은 자동 미표시)
- `lumora_test`: 루모라 무료 테스트 (`https://www.lumoracode.kr/...` 승인 호스트만 허용)
- `internal_page`: 백도화 내부 페이지 (`/reports`, `/shop`, `/birok/...` 등 `/`로 시작하는 내부 경로)
- `external_url`: 승인된 `https://` 외부 URL
- `none`: CTA 명시적 비활성화

---

## 4. `baekdohwa-birok-publisher` 스킬 고도화 연계 워크플로우

별도의 CTA 관리자 화면·DB 테이블을 두지 않고, Markdown 프론트매터를 단일 소스로 관리하기 위한 향후 스킬 표준 절차입니다. *(실제 스킬 수정은 별도 승인 후 진행합니다.)*

1. **이미지 3장 기획 및 생성**: 대표 이미지 1장(핵심 정서) + 본문 이미지 2장(갈등/패턴 1장, 회복/선택 1장), 16:9 WebP(1536×864)
2. **파일명 및 저장 경로 자동 지정**: `public/image/birok/<slug>-thumbnail.webp`, `-01.webp`, `-02.webp`
3. **대표·본문 이미지 자동 연결**: `thumbnail` 프론트매터와 본문 독립 행 `![alt](url)` 자동 삽입 (대표 이미지 중복 금지)
4. **관련 상품·루모라 테스트·관련 콘텐츠 자동 추천**: 주제 관련성이 높은 대상만 선별 (관련성이 낮으면 억지 추천 금지, `ctaType: "none"` 또는 미지정 허용)
5. **CTA 프론트매터 자동 작성**: 공식 상품 URL(`resolveProductDetailHref`) 기준 `ctaType`, `ctaTarget`, `ctaTitle`, `ctaDescription`, `ctaButtonLabel` 작성
6. **원고 및 이미지 에셋 통합 검수**: 파일 존재, WebP 규격, alt 텍스트, 내부·외부 링크 유효성, CTA 목적지 검증
7. **대표자 승인 후 업로드**: 기본은 `status: "draft"` 초안 생성, 대표자 명시 승인 시 `published` 전환 및 선별 커밋·배포
