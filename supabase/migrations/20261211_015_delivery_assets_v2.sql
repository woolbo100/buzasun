-- ============================================================================
-- 백도화 STEP 01: 전자책·리포트 복수 파일(추가 파일) 관리 스키마 및 RPC
-- - 기존 본편 PDF(ebooks / ebook_file_versions / orders.report_file_* / report_file_versions) 무변경 보존
-- - 추가 파일 전용 테이블 2개(delivery_assets, delivery_asset_versions) + RPC 1개(save_delivery_asset_version)
-- - 여러 번 실행해도 안전하도록 idempotent(멱등)하게 작성됨
-- ============================================================================

-- 1. delivery_assets: 전자책 또는 리포트 주문에 속한 추가 파일 슬롯
CREATE TABLE IF NOT EXISTS public.delivery_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type text NOT NULL CHECK (owner_type IN ('ebook', 'report')),
  ebook_id uuid REFERENCES public.ebooks(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 120),
  sort_order integer NOT NULL DEFAULT 100 CHECK (sort_order >= 0),
  is_active boolean NOT NULL DEFAULT true,
  current_version_no integer NOT NULL DEFAULT 0 CHECK (current_version_no >= 0),
  storage_bucket text NOT NULL CHECK (storage_bucket IN ('ebooks-private', 'report-files')),
  storage_path text,
  file_ext text CHECK (file_ext IS NULL OR file_ext IN ('pdf', 'zip', 'png', 'jpg', 'jpeg', 'webp')),
  mime_type text,
  file_size_bytes bigint CHECK (file_size_bytes IS NULL OR (file_size_bytes > 0 AND file_size_bytes <= 52428800)),
  file_sha256 text CHECK (file_sha256 IS NULL OR file_sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  uploaded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_assets_owner_ref_check CHECK (
    (owner_type = 'ebook' AND ebook_id IS NOT NULL AND order_id IS NULL AND storage_bucket = 'ebooks-private')
    OR
    (owner_type = 'report' AND order_id IS NOT NULL AND ebook_id IS NULL AND storage_bucket = 'report-files')
  )
);

CREATE INDEX IF NOT EXISTS idx_delivery_assets_ebook_sort
  ON public.delivery_assets (ebook_id, sort_order ASC, created_at ASC)
  WHERE owner_type = 'ebook';

CREATE INDEX IF NOT EXISTS idx_delivery_assets_order_sort
  ON public.delivery_assets (order_id, sort_order ASC, created_at ASC)
  WHERE owner_type = 'report';

-- 2. delivery_asset_versions: 추가 파일 버전 이력 (교체 시 이전 파일·이력 보존)
CREATE TABLE IF NOT EXISTS public.delivery_asset_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL REFERENCES public.delivery_assets(id) ON DELETE CASCADE,
  version_no integer NOT NULL CHECK (version_no >= 1),
  storage_bucket text NOT NULL CHECK (storage_bucket IN ('ebooks-private', 'report-files')),
  storage_path text NOT NULL,
  file_ext text NOT NULL CHECK (file_ext IN ('pdf', 'zip', 'png', 'jpg', 'jpeg', 'webp')),
  mime_type text NOT NULL,
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 52428800),
  file_sha256 text NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  note text
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_asset_versions_asset_ver
  ON public.delivery_asset_versions (asset_id, version_no);

CREATE UNIQUE INDEX IF NOT EXISTS uq_delivery_asset_versions_asset_path
  ON public.delivery_asset_versions (asset_id, storage_path);

CREATE INDEX IF NOT EXISTS idx_delivery_asset_versions_asset_desc
  ON public.delivery_asset_versions (asset_id, version_no DESC);

CREATE INDEX IF NOT EXISTS idx_delivery_asset_versions_storage_path
  ON public.delivery_asset_versions (storage_path);

-- 3. 최소 권한 및 RLS 정책 (기존 ebook_file_versions / report_file_versions 와 동일 패턴)
REVOKE ALL ON TABLE public.delivery_assets FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.delivery_assets TO authenticated;
GRANT ALL ON TABLE public.delivery_assets TO service_role;
ALTER TABLE public.delivery_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery_assets_admin_select" ON public.delivery_assets;
CREATE POLICY "delivery_assets_admin_select"
  ON public.delivery_assets FOR SELECT TO authenticated
  USING (public.is_admin());

REVOKE ALL ON TABLE public.delivery_asset_versions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.delivery_asset_versions TO authenticated;
GRANT ALL ON TABLE public.delivery_asset_versions TO service_role;
ALTER TABLE public.delivery_asset_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "delivery_asset_versions_admin_select" ON public.delivery_asset_versions;
CREATE POLICY "delivery_asset_versions_admin_select"
  ON public.delivery_asset_versions FOR SELECT TO authenticated
  USING (public.is_admin());

-- 4. RPC: save_delivery_asset_version
-- - 신규 추가 파일 등록(version_no = 1) 및 기존 추가 파일 교체(version_no + 1)를 원자적으로 처리
-- - 동시 교체 충돌 방지(p_expected_version_no), 동일 storage_path 재시도 멱등 처리(deduplicated: true)
-- - 리포트 주문은 결제·권한·테스트모드 자격을 검증하되, 승인 완료 리포트의 주문 상태는 변경하지 않음(A안)
CREATE OR REPLACE FUNCTION public.save_delivery_asset_version(
  p_owner_type text,
  p_owner_id uuid,
  p_asset_id uuid,
  p_admin_user_id uuid,
  p_display_name text,
  p_sort_order integer,
  p_is_active boolean,
  p_expected_version_no integer,
  p_storage_path text,
  p_file_ext text,
  p_mime_type text,
  p_file_size_bytes bigint,
  p_file_sha256 text,
  p_note text DEFAULT NULL,
  p_server_is_test boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_admin boolean := false;
  v_clean_owner_type text := lower(btrim(COALESCE(p_owner_type, '')));
  v_clean_name text := btrim(COALESCE(p_display_name, ''));
  v_clean_path text := NULLIF(btrim(COALESCE(p_storage_path, '')), '');
  v_clean_ext text := lower(btrim(COALESCE(p_file_ext, '')));
  v_clean_mime text := lower(btrim(COALESCE(p_mime_type, '')));
  v_clean_sha text := lower(btrim(COALESCE(p_file_sha256, '')));
  v_clean_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_bucket text;
  v_expected_prefix text;
  v_ebook public.ebooks%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_asset public.delivery_assets%ROWTYPE;
  v_existing_ver public.delivery_asset_versions%ROWTYPE;
  v_report_item_count integer := 0;
  v_has_paid_payment boolean := false;
  v_has_report_entitlement boolean := false;
  v_next_version integer := 1;
  v_sort_order integer := GREATEST(0, COALESCE(p_sort_order, 100));
  v_is_active boolean := COALESCE(p_is_active, true);
BEGIN
  IF p_owner_id IS NULL OR p_asset_id IS NULL OR p_admin_user_id IS NULL THEN
    RAISE EXCEPTION 'owner_id, asset_id, and admin_user_id are required';
  END IF;

  IF v_clean_owner_type NOT IN ('ebook', 'report') THEN
    RAISE EXCEPTION 'Invalid owner_type: %', p_owner_type;
  END IF;

  IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 120 THEN
    RAISE EXCEPTION 'display_name must be between 1 and 120 characters';
  END IF;

  IF v_clean_path IS NULL OR position('..' in v_clean_path) > 0 OR left(v_clean_path, 1) = '/' THEN
    RAISE EXCEPTION 'Invalid storage_path';
  END IF;

  IF v_clean_ext NOT IN ('pdf', 'zip', 'png', 'jpg', 'jpeg', 'webp') THEN
    RAISE EXCEPTION 'Unsupported file extension: %', p_file_ext;
  END IF;

  IF v_clean_mime = '' THEN
    RAISE EXCEPTION 'mime_type is required';
  END IF;

  IF p_file_size_bytes IS NULL OR p_file_size_bytes <= 0 OR p_file_size_bytes > 52428800 THEN
    RAISE EXCEPTION 'file_size_bytes must be between 1 and 52428800 bytes';
  END IF;

  IF v_clean_sha !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Valid 64-character hex file_sha256 is required';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  -- 소유 대상 검증 및 행 잠금
  IF v_clean_owner_type = 'ebook' THEN
    v_bucket := 'ebooks-private';
    SELECT * INTO v_ebook FROM public.ebooks WHERE id = p_owner_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Ebook not found: %', p_owner_id;
    END IF;
    IF v_ebook.product_id IS NULL THEN
      RAISE EXCEPTION 'Ebook product_id is missing: %', p_owner_id;
    END IF;
  ELSE
    v_bucket := 'report-files';
    IF p_server_is_test IS NULL THEN
      RAISE EXCEPTION 'server_is_test is required for report assets';
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = p_owner_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order not found: %', p_owner_id;
    END IF;
    IF v_order.is_legacy THEN
      RAISE EXCEPTION 'Legacy order is not eligible for report asset upload';
    END IF;
    IF v_order.is_test IS DISTINCT FROM p_server_is_test THEN
      RAISE EXCEPTION 'Order test/live mode mismatch';
    END IF;
    IF v_order.payment_status IS DISTINCT FROM '결제완료'
       OR v_order.order_status NOT IN ('paid', 'preparing', 'shipped', 'delivered')
       OR v_order.refund_status IS DISTINCT FROM 'none' THEN
      RAISE EXCEPTION 'Order % is not eligible for report asset upload', p_owner_id;
    END IF;

    SELECT count(*)::integer INTO v_report_item_count
    FROM public.order_items
    WHERE order_id = p_owner_id AND product_type = 'digital_report';
    IF v_report_item_count <> 1 THEN
      RAISE EXCEPTION 'Order % is not a single digital_report order', p_owner_id;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.payments
      WHERE order_id = p_owner_id AND status = 'paid' AND is_test = p_server_is_test
    ) INTO v_has_paid_payment;
    IF NOT v_has_paid_payment THEN
      RAISE EXCEPTION 'Order % has no verified paid payment', p_owner_id;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.user_entitlements
      WHERE order_id = p_owner_id AND entitlement_type = 'report' AND status = 'active'
    ) INTO v_has_report_entitlement;
    IF NOT v_has_report_entitlement THEN
      RAISE EXCEPTION 'Order % has no active report entitlement', p_owner_id;
    END IF;
  END IF;

  -- 기존 추가 파일 조회 (교체 vs 신규)
  SELECT * INTO v_asset FROM public.delivery_assets WHERE id = p_asset_id FOR UPDATE;

  IF FOUND THEN
    -- 소유자 일치 확인
    IF v_asset.owner_type <> v_clean_owner_type
       OR (v_clean_owner_type = 'ebook' AND v_asset.ebook_id IS DISTINCT FROM p_owner_id)
       OR (v_clean_owner_type = 'report' AND v_asset.order_id IS DISTINCT FROM p_owner_id) THEN
      RAISE EXCEPTION 'Asset % does not belong to owner %', p_asset_id, p_owner_id;
    END IF;

    -- 동일 storage_path 멱등 재시도 처리
    SELECT * INTO v_existing_ver
    FROM public.delivery_asset_versions
    WHERE asset_id = p_asset_id AND storage_path = v_clean_path
    LIMIT 1;

    IF FOUND THEN
      IF v_existing_ver.file_sha256 IS DISTINCT FROM v_clean_sha
         OR v_existing_ver.file_size_bytes IS DISTINCT FROM p_file_size_bytes THEN
        RAISE EXCEPTION 'Idempotency mismatch for already-registered storage_path %', v_clean_path;
      END IF;
      RETURN jsonb_build_object(
        'deduplicated', true,
        'asset_id', v_asset.id,
        'owner_type', v_asset.owner_type,
        'version_no', v_existing_ver.version_no,
        'storage_path', v_existing_ver.storage_path,
        'file_ext', v_existing_ver.file_ext,
        'mime_type', v_existing_ver.mime_type,
        'file_size_bytes', v_existing_ver.file_size_bytes,
        'file_sha256', v_existing_ver.file_sha256,
        'display_name', v_asset.display_name,
        'sort_order', v_asset.sort_order,
        'is_active', v_asset.is_active
      );
    END IF;

    IF COALESCE(p_expected_version_no, -1) <> v_asset.current_version_no THEN
      RAISE EXCEPTION 'Version conflict: expected %, current %', p_expected_version_no, v_asset.current_version_no;
    END IF;

    v_next_version := v_asset.current_version_no + 1;
  ELSE
    IF COALESCE(p_expected_version_no, 0) <> 0 THEN
      RAISE EXCEPTION 'Version conflict: expected %, current 0', p_expected_version_no;
    END IF;
    v_next_version := 1;
  END IF;

  -- 저장 경로 prefix 및 확장자 검증
  IF v_clean_owner_type = 'ebook' THEN
    v_expected_prefix := v_ebook.product_id::text || '/assets/' || p_asset_id::text || '/v' || v_next_version::text || '/';
  ELSE
    v_expected_prefix := p_owner_id::text || '/assets/' || p_asset_id::text || '/v' || v_next_version::text || '/';
  END IF;

  IF left(v_clean_path, char_length(v_expected_prefix)) <> v_expected_prefix
     OR lower(right(v_clean_path, char_length(v_clean_ext) + 1)) <> ('.' || v_clean_ext) THEN
    RAISE EXCEPTION 'Invalid versioned storage_path: must start with % and end with .%', v_expected_prefix, v_clean_ext;
  END IF;

  IF v_asset.id IS NULL THEN
    INSERT INTO public.delivery_assets (
      id, owner_type, ebook_id, order_id,
      display_name, sort_order, is_active,
      current_version_no, storage_bucket, storage_path,
      file_ext, mime_type, file_size_bytes, file_sha256,
      uploaded_by, uploaded_at, updated_at
    ) VALUES (
      p_asset_id,
      v_clean_owner_type,
      CASE WHEN v_clean_owner_type = 'ebook' THEN p_owner_id ELSE NULL END,
      CASE WHEN v_clean_owner_type = 'report' THEN p_owner_id ELSE NULL END,
      v_clean_name,
      v_sort_order,
      v_is_active,
      v_next_version,
      v_bucket,
      v_clean_path,
      v_clean_ext,
      v_clean_mime,
      p_file_size_bytes,
      v_clean_sha,
      p_admin_user_id,
      now(),
      now()
    );
  ELSE
    UPDATE public.delivery_assets
    SET display_name = v_clean_name,
        sort_order = v_sort_order,
        is_active = v_is_active,
        current_version_no = v_next_version,
        storage_path = v_clean_path,
        file_ext = v_clean_ext,
        mime_type = v_clean_mime,
        file_size_bytes = p_file_size_bytes,
        file_sha256 = v_clean_sha,
        uploaded_by = p_admin_user_id,
        uploaded_at = now(),
        updated_at = now()
    WHERE id = p_asset_id;
  END IF;

  INSERT INTO public.delivery_asset_versions (
    asset_id, version_no, storage_bucket, storage_path,
    file_ext, mime_type, file_size_bytes, file_sha256,
    uploaded_by, uploaded_at, note
  ) VALUES (
    p_asset_id,
    v_next_version,
    v_bucket,
    v_clean_path,
    v_clean_ext,
    v_clean_mime,
    p_file_size_bytes,
    v_clean_sha,
    p_admin_user_id,
    now(),
    v_clean_note
  );

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    CASE WHEN v_next_version = 1 THEN 'delivery_asset_created' ELSE 'delivery_asset_replaced' END,
    'delivery_assets',
    p_asset_id::text,
    jsonb_build_object(
      'owner_type', v_clean_owner_type,
      'owner_id', p_owner_id,
      'display_name', v_clean_name,
      'version_no', v_next_version,
      'file_ext', v_clean_ext,
      'file_size_bytes', p_file_size_bytes,
      'storage_path', v_clean_path
    ),
    COALESCE(v_clean_note, 'Additional delivery asset saved')
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'asset_id', p_asset_id,
    'owner_type', v_clean_owner_type,
    'version_no', v_next_version,
    'storage_path', v_clean_path,
    'file_ext', v_clean_ext,
    'mime_type', v_clean_mime,
    'file_size_bytes', p_file_size_bytes,
    'file_sha256', v_clean_sha,
    'display_name', v_clean_name,
    'sort_order', v_sort_order,
    'is_active', v_is_active
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_delivery_asset_version(
  text, uuid, uuid, uuid, text, integer, boolean, integer, text, text, text, bigint, text, text, boolean
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.save_delivery_asset_version(
  text, uuid, uuid, uuid, text, integer, boolean, integer, text, text, text, bigint, text, text, boolean
) TO service_role;
