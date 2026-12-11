-- ============================================================================
-- 백도화(baekdohwa) STEP 02 후속 보안 보완:
-- product_options / product_addons 공개 SELECT RLS 정책 강화
--
-- 목적:
--   기존 018 정책(is_active = true OR public.is_admin())만으로는
--   연결된 원본 상품(products.is_active = false)이 판매 중지되어도
--   Supabase PostgREST 직접 조회(anon/authenticated)를 통해
--   비활성 상품의 옵션·추가 구매 정보가 노출될 수 있는 경로를 차단합니다.
--
-- 주의:
--   기존 018 마이그레이션을 수정·재실행하지 않고, RLS 정책 2개만 최소 범위로 교체합니다.
--   기존 테이블 데이터·컬럼·제약·RPC·트리거는 변경하지 않습니다.
-- ============================================================================
BEGIN;

DROP POLICY IF EXISTS "product_options_public_active_select" ON public.product_options;
CREATE POLICY "product_options_public_active_select"
  ON public.product_options FOR SELECT TO anon, authenticated
  USING (
    public.is_admin()
    OR (
      is_active = true
      AND EXISTS (
        SELECT 1
        FROM public.products p
        WHERE p.id = product_options.product_id
          AND p.is_active = true
      )
    )
  );

DROP POLICY IF EXISTS "product_addons_public_active_select" ON public.product_addons;
CREATE POLICY "product_addons_public_active_select"
  ON public.product_addons FOR SELECT TO anon, authenticated
  USING (
    public.is_admin()
    OR (
      is_active = true
      AND EXISTS (
        SELECT 1
        FROM public.products bp
        WHERE bp.id = product_addons.base_product_id
          AND bp.is_active = true
      )
      AND EXISTS (
        SELECT 1
        FROM public.products ap
        WHERE ap.id = product_addons.addon_product_id
          AND ap.is_active = true
      )
    )
  );

COMMIT;
