-- ============================================================================
-- 백도화(baekdohwa) STEP 05-3: 관리자 전자책 PDF 등록·교체 및 번들 저장 원자적 RPC
-- 주의: 기존 적용 SQL을 수정하지 않고 신규 보완 마이그레이션으로 작성.
-- 주의: 운영 DB 실행은 별도 승인 후 진행합니다.
-- ============================================================================
BEGIN;

-- ============================================================================
-- 1. 전자책 상품 1:1 매핑 및 (ebook_id, version) 조합 중복 방지 유니크 인덱스
-- ============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS uq_ebooks_product_id
  ON public.ebooks (product_id)
  WHERE product_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ebook_file_versions_ebook_version
  ON public.ebook_file_versions (ebook_id, version);

-- ============================================================================
-- 2. 관리자 전자책 PDF 등록·교체 원자적 RPC
--    - 부모 products FOR UPDATE 잠금으로 동시 최초 등록 중복 생성 차단
--    - 동일 storage_path commit 재시도 멱등 처리 (deduplicated: true)
--    - products.is_active(판매 상태) 및 기존 구매자 권한·스냅샷 불변 유지
-- ============================================================================
CREATE OR REPLACE FUNCTION public.register_ebook_pdf_version(
  p_product_id uuid,
  p_admin_user_id uuid,
  p_storage_path text,
  p_file_size_bytes bigint,
  p_file_sha256 text,
  p_expected_version text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_prod public.products%ROWTYPE;
  v_ebook public.ebooks%ROWTYPE;
  v_existing_ver public.ebook_file_versions%ROWTYPE;
  v_is_admin boolean := false;
  v_clean_path text := NULLIF(btrim(COALESCE(p_storage_path, '')), '');
  v_clean_sha text := NULLIF(btrim(COALESCE(p_file_sha256, '')), '');
  v_clean_expected text := NULLIF(btrim(COALESCE(p_expected_version, '')), '');
  v_clean_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_next_ver_num integer := 1;
  v_next_ver_label text;
  v_slug text;
  v_action text;
BEGIN
  IF p_product_id IS NULL OR p_admin_user_id IS NULL OR v_clean_path IS NULL OR v_clean_sha IS NULL THEN
    RAISE EXCEPTION 'product_id, admin_user_id, storage_path, and file_sha256 are required';
  END IF;
  IF p_file_size_bytes IS NULL OR p_file_size_bytes <= 0 THEN
    RAISE EXCEPTION 'file_size_bytes must be positive';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  -- 부모 products 행 FOR UPDATE 잠금으로 동시 최초 등록/교체 직렬화
  SELECT * INTO v_prod
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found: %', p_product_id;
  END IF;
  IF v_prod.type IS DISTINCT FROM 'digital_ebook' THEN
    RAISE EXCEPTION 'Product % is not digital_ebook (got %)', p_product_id, v_prod.type;
  END IF;

  SELECT * INTO v_ebook
  FROM public.ebooks
  WHERE product_id = p_product_id
  ORDER BY created_at ASC
  LIMIT 1
  FOR UPDATE;

  IF v_ebook.id IS NOT NULL THEN
    -- 응답 유실 등으로 동일 commit 요청이 재시도된 경우 멱등 반환 (중복 버전/파일 삭제 방지)
    SELECT * INTO v_existing_ver
    FROM public.ebook_file_versions
    WHERE ebook_id = v_ebook.id
      AND storage_path = v_clean_path
    LIMIT 1;

    IF v_existing_ver.id IS NOT NULL THEN
      IF v_existing_ver.file_sha256 IS DISTINCT FROM v_clean_sha
         OR v_existing_ver.file_size_bytes IS DISTINCT FROM p_file_size_bytes THEN
        RAISE EXCEPTION 'Idempotency mismatch for already-registered storage_path %', v_clean_path;
      END IF;
      RETURN jsonb_build_object(
        'deduplicated', true,
        'ebook_id', v_ebook.id,
        'product_id', p_product_id,
        'version', v_existing_ver.version,
        'storage_path', v_existing_ver.storage_path,
        'file_size_bytes', v_existing_ver.file_size_bytes,
        'file_sha256', v_existing_ver.file_sha256
      );
    END IF;
  END IF;

  IF v_ebook.id IS NULL THEN
    IF v_clean_expected IS NOT NULL THEN
      RAISE EXCEPTION 'Version conflict: expected %, current unregistered', v_clean_expected;
    END IF;

    v_next_ver_num := 1;
    v_next_ver_label := 'v1';
    IF v_clean_path LIKE '%..%' OR v_clean_path NOT LIKE (p_product_id::text || '/v1/%') THEN
      RAISE EXCEPTION 'Invalid storage_path: must start with %/v1/', p_product_id;
    END IF;

    v_slug := btrim(COALESCE(NULLIF(btrim(v_prod.slug), ''), NULLIF(btrim(v_prod.product_id), ''), v_prod.id::text));

    INSERT INTO public.ebooks (
      slug, product_id, title, version, storage_bucket, storage_path,
      file_size_bytes, file_sha256, uploaded_at, uploaded_by, is_active
    ) VALUES (
      v_slug, p_product_id, btrim(v_prod.name), v_next_ver_label, 'ebooks-private', v_clean_path,
      p_file_size_bytes, v_clean_sha, now(), p_admin_user_id, true
    )
    RETURNING * INTO v_ebook;

    v_action := 'ebook_pdf_registered';
  ELSE
    IF NULLIF(btrim(COALESCE(v_ebook.storage_path, '')), '') IS NOT NULL THEN
      IF v_clean_expected IS DISTINCT FROM v_ebook.version THEN
        RAISE EXCEPTION 'Version conflict: expected %, current %', COALESCE(v_clean_expected, 'NULL'), v_ebook.version;
      END IF;
      v_action := 'ebook_pdf_replaced';
    ELSE
      IF v_clean_expected IS NOT NULL THEN
        RAISE EXCEPTION 'Version conflict: expected %, current unregistered', v_clean_expected;
      END IF;
      v_action := 'ebook_pdf_registered';
    END IF;

    SELECT COALESCE(count(*), 0) + 1 INTO v_next_ver_num
    FROM public.ebook_file_versions
    WHERE ebook_id = v_ebook.id;

    v_next_ver_label := 'v' || v_next_ver_num::text;

    IF v_clean_path LIKE '%..%' OR v_clean_path NOT LIKE (p_product_id::text || '/v' || v_next_ver_num::text || '/%') THEN
      RAISE EXCEPTION 'Invalid storage_path: must start with %/v%/', p_product_id, v_next_ver_num;
    END IF;

    -- 기존 ebook_id 및 products.is_active 유지, 최신 파일 메타데이터만 갱신
    UPDATE public.ebooks
    SET title = btrim(v_prod.name),
        version = v_next_ver_label,
        storage_bucket = 'ebooks-private',
        storage_path = v_clean_path,
        file_size_bytes = p_file_size_bytes,
        file_sha256 = v_clean_sha,
        uploaded_at = now(),
        uploaded_by = p_admin_user_id,
        updated_at = now()
    WHERE id = v_ebook.id
    RETURNING * INTO v_ebook;
  END IF;

  INSERT INTO public.ebook_file_versions (
    ebook_id, version, storage_bucket, storage_path, file_size_bytes, file_sha256, uploaded_by, note
  ) VALUES (
    v_ebook.id, v_next_ver_label, 'ebooks-private', v_clean_path, p_file_size_bytes, v_clean_sha, p_admin_user_id, v_clean_note
  );

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    v_action,
    'ebooks',
    v_ebook.id::text,
    jsonb_build_object(
      'product_id', p_product_id,
      'ebook_id', v_ebook.id,
      'version', v_next_ver_label,
      'storage_path', v_clean_path,
      'file_size_bytes', p_file_size_bytes,
      'file_sha256', v_clean_sha
    ),
    COALESCE(v_clean_note, 'Admin registered or replaced ebook PDF')
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'ebook_id', v_ebook.id,
    'product_id', p_product_id,
    'version', v_next_ver_label,
    'storage_path', v_clean_path,
    'file_size_bytes', p_file_size_bytes,
    'file_sha256', v_clean_sha
  );
END;
$$;

-- ============================================================================
-- 3. 관리자 번들 상품 등록·수정 단일 트랜잭션 RPC
--    - 상품 정보/가격/활성화 상태와 product_bundle_items 구성을 하나의 트랜잭션으로 처리
--    - 실패 시 기존 번들 상품 정보·가격·구성 모두 롤백되어 불완전한 변경이 남지 않음
-- ============================================================================
CREATE OR REPLACE FUNCTION public.save_admin_bundle_product(
  p_admin_user_id uuid,
  p_bundle_product_id uuid,
  p_name text,
  p_slug text,
  p_price integer,
  p_category text,
  p_short_description text,
  p_description text,
  p_main_image text,
  p_payment_name text,
  p_is_active boolean,
  p_ebook_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_admin boolean := false;
  v_clean_name text := NULLIF(btrim(COALESCE(p_name, '')), '');
  v_clean_slug text := NULLIF(btrim(COALESCE(p_slug, '')), '');
  v_clean_category text := COALESCE(NULLIF(btrim(COALESCE(p_category, '')), ''), 'SECRET METHOD');
  v_clean_payment_name text := COALESCE(NULLIF(btrim(COALESCE(p_payment_name, '')), ''), v_clean_name);
  v_prod public.products%ROWTYPE;
  v_valid_count integer := 0;
  v_ebook_id uuid;
BEGIN
  IF p_admin_user_id IS NULL OR v_clean_name IS NULL OR v_clean_slug IS NULL THEN
    RAISE EXCEPTION 'admin_user_id, name, and slug are required';
  END IF;
  IF p_price IS NULL OR p_price <= 0 THEN
    RAISE EXCEPTION 'Bundle price must be positive';
  END IF;
  IF p_ebook_ids IS NULL OR array_length(p_ebook_ids, 1) IS NULL OR array_length(p_ebook_ids, 1) = 0 THEN
    RAISE EXCEPTION 'At least one ebook_id is required for bundle';
  END IF;
  IF array_position(p_ebook_ids, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'ebook_ids must not contain NULL';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  IF p_bundle_product_id IS NOT NULL THEN
    SELECT * INTO v_prod
    FROM public.products
    WHERE id = p_bundle_product_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Bundle product not found: %', p_bundle_product_id;
    END IF;
    IF v_prod.type NOT IN ('bundle', 'digital_bundle') THEN
      RAISE EXCEPTION 'Product % is not a bundle type (got %)', p_bundle_product_id, v_prod.type;
    END IF;

    UPDATE public.products
    SET name = v_clean_name,
        slug = v_clean_slug,
        product_id = v_clean_slug,
        type = 'digital_bundle',
        category = v_clean_category,
        price = p_price,
        short_description = COALESCE(btrim(p_short_description), ''),
        description = COALESCE(btrim(p_description), ''),
        main_image = COALESCE(btrim(p_main_image), ''),
        payment_name = v_clean_payment_name,
        is_active = COALESCE(p_is_active, true),
        requires_shipping = false,
        in_stock = true,
        detail_path = '/shop/' || v_clean_slug,
        checkout_path = '/checkout?productId=' || v_clean_slug
    WHERE id = p_bundle_product_id
    RETURNING * INTO v_prod;
  ELSE
    INSERT INTO public.products (
      name, slug, product_id, type, category, price,
      short_description, description, main_image, payment_name,
      is_active, requires_shipping, in_stock, detail_path, checkout_path
    ) VALUES (
      v_clean_name, v_clean_slug, v_clean_slug, 'digital_bundle', v_clean_category, p_price,
      COALESCE(btrim(p_short_description), ''), COALESCE(btrim(p_description), ''), COALESCE(btrim(p_main_image), ''),
      v_clean_payment_name, COALESCE(p_is_active, true), false, true,
      '/shop/' || v_clean_slug, '/checkout?productId=' || v_clean_slug
    )
    RETURNING * INTO v_prod;
  END IF;

  -- prepare_order_v2와 잠금 순서 일치: 부모 products FOR UPDATE -> ebooks FOR SHARE
  PERFORM 1
  FROM public.ebooks e
  WHERE e.id = ANY(p_ebook_ids)
  FOR SHARE;

  SELECT count(DISTINCT e.id) INTO v_valid_count
  FROM public.ebooks e
  WHERE e.id = ANY(p_ebook_ids)
    AND e.is_active = true
    AND NULLIF(btrim(COALESCE(e.storage_path, '')), '') IS NOT NULL;

  IF v_valid_count <> (SELECT count(DISTINCT x) FROM unnest(p_ebook_ids) AS x) THEN
    RAISE EXCEPTION 'All bundle ebooks must be active and have a registered PDF storage_path';
  END IF;

  DELETE FROM public.product_bundle_items
  WHERE bundle_product_id = v_prod.id;

  FOREACH v_ebook_id IN ARRAY p_ebook_ids
  LOOP
    INSERT INTO public.product_bundle_items (bundle_product_id, ebook_id)
    VALUES (v_prod.id, v_ebook_id)
    ON CONFLICT (bundle_product_id, ebook_id) DO NOTHING;
  END LOOP;

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    CASE WHEN p_bundle_product_id IS NULL THEN 'bundle_product_created' ELSE 'bundle_product_updated' END,
    'products',
    v_prod.id::text,
    jsonb_build_object(
      'name', v_prod.name,
      'slug', v_prod.slug,
      'price', v_prod.price,
      'is_active', v_prod.is_active,
      'ebook_count', v_valid_count,
      'ebook_ids', to_jsonb(p_ebook_ids)
    ),
    'Admin saved bundle product and items in single transaction'
  );

  RETURN jsonb_build_object(
    'product', jsonb_build_object(
      'id', v_prod.id,
      'slug', v_prod.slug,
      'name', v_prod.name,
      'type', v_prod.type,
      'price', v_prod.price,
      'is_active', v_prod.is_active
    ),
    'bundle', jsonb_build_object(
      'bundle_product_id', v_prod.id,
      'ebook_count', v_valid_count
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.register_ebook_pdf_version(uuid, uuid, text, bigint, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_ebook_pdf_version(uuid, uuid, text, bigint, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.save_admin_bundle_product(uuid, uuid, text, text, integer, text, text, text, text, text, boolean, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_admin_bundle_product(uuid, uuid, text, text, integer, text, text, text, text, text, boolean, uuid[]) TO service_role;

COMMIT;
