-- ============================================================================
-- STEP 11-B: 기존 후기 관리 개인정보 보호 및 선택적 공개 보완 (reviews)
-- - 기존 후기 데이터 보존 (기존 행의 consent_confirmed는 임의 승인하지 않고 false 유지)
-- - 익명 표시(is_anonymous), 공개 동의 확인(consent_confirmed), 후기 유형(review_type),
--   노출 순서(sort_order), 수정 시각(updated_at) 컬럼만 최소 추가
-- - 기존 reviews 테이블의 anon/authenticated 직접 조회 권한 회수(REVOKE)로
--   실제 고객명(customer_name) 및 비공개 후기의 외부 직접 조회 원천 차단
-- - 공개 조회는 서버 마스킹 API(/api/reviews/main, service_role) 경유 전용
-- - 운영 DB 적용은 대표자 승인 후 실행한다.
-- ============================================================================

BEGIN;

-- 1. 기존 reviews 테이블 최소 컬럼 보완 (기존 데이터 무변경)
ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS is_anonymous boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS consent_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS review_type text NOT NULL DEFAULT 'verified_purchase',
  ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.reviews
  DROP CONSTRAINT IF EXISTS reviews_review_type_check;
ALTER TABLE public.reviews
  ADD CONSTRAINT reviews_review_type_check
  CHECK (review_type IN ('verified_purchase', 'experience_group'));

ALTER TABLE public.reviews
  DROP CONSTRAINT IF EXISTS reviews_sort_order_check;
ALTER TABLE public.reviews
  ADD CONSTRAINT reviews_sort_order_check
  CHECK (sort_order >= 0);

CREATE INDEX IF NOT EXISTS idx_reviews_main_public_sort
  ON public.reviews (is_public, show_on_main, consent_confirmed, sort_order ASC, created_at DESC);

-- 2. 개인정보 보호 강화: anon/authenticated 직접 테이블 조회·쓰기 완전 차단 (서버 API 경유 전용)
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.reviews FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.reviews TO service_role;

-- 기존 공개 정책이 있다면 모두 제거하여 실제 customer_name 직접 노출 차단
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'reviews'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.reviews', pol.policyname);
  END LOOP;
END;
$$;

CREATE POLICY "reviews_service_all"
  ON public.reviews
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

COMMIT;
