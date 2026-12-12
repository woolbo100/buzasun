-- ============================================================================
-- STEP 11: 상품별 추천 상품 관리 (product_recommendations + products.recommendations_enabled + 원자적 저장 RPC)
-- - 기존 추가 구매(product_addons), 옵션(product_options), 묶음(product_bundle_items)과 완전 독립
-- - 기존 주문·결제·회원·후기·공지·배너·팝업 테이블 및 데이터 변경 없음
-- - 자기 자신 추천 차단(CHECK) 및 동일 상품 중복 추천 차단(UNIQUE)
-- - RLS 활성화 + 최소 권한 원칙 (서버 API service_role 경유 전용)
-- - 추천 상품 저장 시 products.recommendations_enabled 갱신 + 기존 매핑 삭제 + 신규 등록을
--   하나의 원자적 트랜잭션 RPC(save_admin_product_recommendations)로 안전 처리
-- - 운영 DB 적용은 대표자 승인 후 실행한다.
-- ============================================================================

BEGIN;

-- 1. 상품별 추천 영역 노출 사용 여부 스위치 (기본값 true, 추천 상품 미설정 시 고객 화면 미노출)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS recommendations_enabled boolean NOT NULL DEFAULT true;

-- 2. 상품별 추천 상품 매핑 테이블
CREATE TABLE IF NOT EXISTS public.product_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  recommended_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 100 CHECK (sort_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_recommendations_no_self_ref CHECK (
    source_product_id <> recommended_product_id
  ),
  CONSTRAINT uq_product_recommendations_pair UNIQUE (
    source_product_id,
    recommended_product_id
  )
);

CREATE INDEX IF NOT EXISTS idx_product_recommendations_source_sort
  ON public.product_recommendations (source_product_id, sort_order ASC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_product_recommendations_target
  ON public.product_recommendations (recommended_product_id);

ALTER TABLE public.product_recommendations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.product_recommendations FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.product_recommendations TO service_role;

DROP POLICY IF EXISTS "product_recommendations_service_all" ON public.product_recommendations;
CREATE POLICY "product_recommendations_service_all"
  ON public.product_recommendations
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 3. 원자적 추천 상품 저장 RPC (단일 트랜잭션으로 노출 스위치 갱신 + 기존 매핑 삭제 + 신규 매핑 등록)
CREATE OR REPLACE FUNCTION public.save_admin_product_recommendations(
  p_admin_user_id uuid,
  p_source_product_id uuid,
  p_recommendations_enabled boolean,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_admin boolean := false;
  v_source_exists boolean := false;
  v_elem jsonb;
  v_target_id uuid;
  v_sort_order integer;
  v_seen_ids uuid[] := ARRAY[]::uuid[];
  v_idx integer := 0;
  v_saved_count integer := 0;
BEGIN
  IF p_admin_user_id IS NULL OR p_source_product_id IS NULL THEN
    RAISE EXCEPTION 'admin_user_id and source_product_id are required';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  -- 기준 상품 행 잠금으로 동시 수정 경합 방지
  PERFORM 1 FROM public.products WHERE id = p_source_product_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source product not found: %', p_source_product_id;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'p_items must be a JSON array';
  END IF;

  IF jsonb_array_length(p_items) > 20 THEN
    RAISE EXCEPTION 'At most 20 recommended products are allowed';
  END IF;

  -- 1) 추천 노출 여부 갱신
  UPDATE public.products
  SET recommendations_enabled = COALESCE(p_recommendations_enabled, true)
  WHERE id = p_source_product_id;

  -- 2) 기존 추천 매핑 삭제 (동일 트랜잭션 내: 이후 단계 실패 시 전체 롤백됨)
  DELETE FROM public.product_recommendations
  WHERE source_product_id = p_source_product_id;

  -- 3) 신규 추천 매핑 검증 및 삽입
  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_idx := v_idx + 1;
    IF jsonb_typeof(v_elem) <> 'object' THEN
      RAISE EXCEPTION 'Each recommendation item must be an object';
    END IF;

    v_target_id := NULLIF(btrim(COALESCE(v_elem->>'recommended_product_id', '')), '')::uuid;
    IF v_target_id IS NULL THEN
      RAISE EXCEPTION 'Invalid recommended_product_id at index %', v_idx;
    END IF;

    IF v_target_id = p_source_product_id THEN
      RAISE EXCEPTION 'Self-recommendation is not allowed';
    END IF;

    IF v_target_id = ANY(v_seen_ids) THEN
      RAISE EXCEPTION 'Duplicate recommended_product_id: %', v_target_id;
    END IF;
    v_seen_ids := array_append(v_seen_ids, v_target_id);

    SELECT EXISTS (
      SELECT 1 FROM public.products WHERE id = v_target_id
    ) INTO v_source_exists;
    IF NOT v_source_exists THEN
      RAISE EXCEPTION 'Recommended product not found: %', v_target_id;
    END IF;

    v_sort_order := GREATEST(0, COALESCE((v_elem->>'sort_order')::integer, v_idx * 10));

    INSERT INTO public.product_recommendations (
      source_product_id,
      recommended_product_id,
      sort_order,
      updated_at
    ) VALUES (
      p_source_product_id,
      v_target_id,
      v_sort_order,
      now()
    );

    v_saved_count := v_saved_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'source_product_id', p_source_product_id,
    'recommendations_enabled', COALESCE(p_recommendations_enabled, true),
    'saved_count', v_saved_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_admin_product_recommendations(uuid, uuid, boolean, jsonb)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.save_admin_product_recommendations(uuid, uuid, boolean, jsonb)
  TO service_role;

COMMIT;
