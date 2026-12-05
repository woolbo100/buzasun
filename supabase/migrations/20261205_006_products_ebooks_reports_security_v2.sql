-- ============================================================================
-- 백도화(baekdohwa) STEP 05-2: 상품 유형 정리 및 전자책·리포트·Storage 보안 기반
-- 주의: 기존 적용 SQL을 수정하지 않고 신규 보완 마이그레이션으로 작성.
-- 주의: 운영 DB 실행은 별도 승인 후 진행합니다.
-- ============================================================================
BEGIN;

-- ============================================================================
-- 1. 기존 전자책 3종 상품 유형 정리 및 abundance-secret-guide slug 공백 정리
--    (기존 ID, 가격, 이미지, 판매 상태, 기존 주문 23건은 변경하지 않음)
-- ============================================================================
UPDATE public.products
SET type = 'digital_ebook'
WHERE id IN (
  'bb61bbaa-365e-41d4-adc8-132f9043270d', -- 연애비급 (love-secret-ebook)
  '5594bf01-0b83-443d-8a33-1235b4053d82', -- 재회비방 (reunion-secret-method)
  '10898351-7c14-4912-a970-f079dd477b1a'  -- 풍요비책 (abundance-secret-guide)
)
  AND type IS DISTINCT FROM 'digital_ebook';

UPDATE public.products
SET slug = 'abundance-secret-guide'
WHERE id = '10898351-7c14-4912-a970-f079dd477b1a'
  AND btrim(slug) = 'abundance-secret-guide'
  AND slug IS DISTINCT FROM 'abundance-secret-guide';

-- ============================================================================
-- 2. 전자책 파일 메타데이터 및 버전 교체 이력 테이블
-- ============================================================================
ALTER TABLE public.ebooks
  ADD COLUMN IF NOT EXISTS file_size_bytes bigint,
  ADD COLUMN IF NOT EXISTS file_sha256 text,
  ADD COLUMN IF NOT EXISTS uploaded_at timestamptz,
  ADD COLUMN IF NOT EXISTS uploaded_by uuid REFERENCES auth.users(id);

ALTER TABLE public.ebooks
  DROP CONSTRAINT IF EXISTS ebooks_file_size_bytes_check;
ALTER TABLE public.ebooks
  ADD CONSTRAINT ebooks_file_size_bytes_check
  CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0);

CREATE TABLE IF NOT EXISTS public.ebook_file_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ebook_id uuid NOT NULL REFERENCES public.ebooks(id) ON DELETE CASCADE,
  version text NOT NULL,
  storage_bucket text NOT NULL DEFAULT 'ebooks-private',
  storage_path text NOT NULL,
  file_size_bytes bigint CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  file_sha256 text,
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  note text
);

CREATE INDEX IF NOT EXISTS idx_ebook_file_versions_ebook_id
  ON public.ebook_file_versions (ebook_id, uploaded_at DESC);

REVOKE ALL ON TABLE public.ebook_file_versions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.ebook_file_versions TO authenticated;
GRANT ALL ON TABLE public.ebook_file_versions TO service_role;
ALTER TABLE public.ebook_file_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ebook_file_versions_admin_select" ON public.ebook_file_versions;
CREATE POLICY "ebook_file_versions_admin_select"
  ON public.ebook_file_versions FOR SELECT TO authenticated
  USING (public.is_admin());

-- ============================================================================
-- 3. 리포트 검수·승인 메타데이터 및 버전 이력 테이블 (기존 컬럼 재사용)
-- ============================================================================
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS report_review_status text NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS report_file_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS report_uploaded_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS report_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS report_approved_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS report_rejected_reason text,
  ADD COLUMN IF NOT EXISTS report_delivered_at timestamptz;

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_report_review_status_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_report_review_status_check
  CHECK (report_review_status IN ('not_started', 'writing', 'pending_review', 'approved', 'rejected', 'delivered'));

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_report_file_version_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_report_file_version_check
  CHECK (report_file_version >= 0);

CREATE TABLE IF NOT EXISTS public.report_file_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  version_no integer NOT NULL CHECK (version_no > 0),
  storage_bucket text NOT NULL DEFAULT 'report-files',
  storage_path text NOT NULL,
  file_size_bytes bigint CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  file_sha256 text,
  review_status text NOT NULL DEFAULT 'pending_review'
    CHECK (review_status IN ('pending_review', 'approved', 'rejected')),
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  rejected_reason text,
  UNIQUE (order_id, version_no)
);

REVOKE ALL ON TABLE public.report_file_versions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.report_file_versions TO authenticated;
GRANT ALL ON TABLE public.report_file_versions TO service_role;
ALTER TABLE public.report_file_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "report_file_versions_admin_select" ON public.report_file_versions;
CREATE POLICY "report_file_versions_admin_select"
  ON public.report_file_versions FOR SELECT TO authenticated
  USING (public.is_admin());

-- ============================================================================
-- 4. 주문 보호 트리거 보강: 리포트 승인·파일·버전·환불·입금확정 컬럼 직접 UPDATE 차단
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_orders_payment_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF current_setting('role', true) = 'service_role'
     OR current_setting('app.allow_payment_mutation', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status
     OR NEW.order_status IS DISTINCT FROM OLD.order_status
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.is_test IS DISTINCT FROM OLD.is_test
     OR NEW.is_legacy IS DISTINCT FROM OLD.is_legacy
     OR NEW.legacy_verification_status IS DISTINCT FROM OLD.legacy_verification_status
     OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
     OR NEW.subtotal_amount IS DISTINCT FROM OLD.subtotal_amount
     OR NEW.shipping_fee IS DISTINCT FROM OLD.shipping_fee
     OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
     OR NEW.amount IS DISTINCT FROM OLD.amount
     OR NEW.merchant_uid IS DISTINCT FROM OLD.merchant_uid
     OR NEW.refund_status IS DISTINCT FROM OLD.refund_status
     OR NEW.refund_amount IS DISTINCT FROM OLD.refund_amount
     OR NEW.refund_reason IS DISTINCT FROM OLD.refund_reason
     OR NEW.refund_requested_at IS DISTINCT FROM OLD.refund_requested_at
     OR NEW.refund_completed_at IS DISTINCT FROM OLD.refund_completed_at
     OR NEW.refund_processed_by IS DISTINCT FROM OLD.refund_processed_by
     OR NEW.refund_bank_reference IS DISTINCT FROM OLD.refund_bank_reference
     OR NEW.deposit_confirmed_at IS DISTINCT FROM OLD.deposit_confirmed_at
     OR NEW.deposit_confirmed_amount IS DISTINCT FROM OLD.deposit_confirmed_amount
     OR NEW.deposit_confirmed_by IS DISTINCT FROM OLD.deposit_confirmed_by
     OR NEW.report_status IS DISTINCT FROM OLD.report_status
     OR NEW.report_review_status IS DISTINCT FROM OLD.report_review_status
     OR NEW.report_file_version IS DISTINCT FROM OLD.report_file_version
     OR NEW.report_file_path IS DISTINCT FROM OLD.report_file_path
     OR NEW.report_file_url IS DISTINCT FROM OLD.report_file_url
     OR NEW.report_uploaded_at IS DISTINCT FROM OLD.report_uploaded_at
     OR NEW.report_uploaded_by IS DISTINCT FROM OLD.report_uploaded_by
     OR NEW.report_approved_at IS DISTINCT FROM OLD.report_approved_at
     OR NEW.report_approved_by IS DISTINCT FROM OLD.report_approved_by
     OR NEW.report_rejected_reason IS DISTINCT FROM OLD.report_rejected_reason
     OR NEW.report_delivered_at IS DISTINCT FROM OLD.report_delivered_at THEN
    RAISE EXCEPTION 'Direct modification of payment, order_status, refund, report approval/file, user_id, is_test, or amount fields is prohibited; use verified server API';
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 5. Storage 비공개 버킷 강제 및 비공개 버킷 기존 잔존 정책 정리 후 관리자 전용 재설정
--    (공개 버킷 blog-images, product-images, freebies, thumbnails는 변경하지 않음)
-- ============================================================================
UPDATE storage.buckets
SET public = false
WHERE id IN ('ebooks-private', 'report-files', 'reports');

DO $$
DECLARE
  v_pol record;
BEGIN
  FOR v_pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND (
        COALESCE(qual, '') ~* '(ebooks-private|report-files|reports)'
        OR COALESCE(with_check, '') ~* '(ebooks-private|report-files|reports)'
        OR (
          COALESCE(qual, '') !~* 'bucket_id'
          AND COALESCE(with_check, '') !~* 'bucket_id'
        )
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', v_pol.policyname);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "storage_public_buckets_select" ON storage.objects;
CREATE POLICY "storage_public_buckets_select"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id IN ('blog-images', 'product-images', 'freebies', 'thumbnails'));

CREATE POLICY "storage_ebooks_private_admin_all"
  ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'ebooks-private' AND public.is_admin())
  WITH CHECK (bucket_id = 'ebooks-private' AND public.is_admin());

CREATE POLICY "storage_report_files_admin_all"
  ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'report-files' AND public.is_admin())
  WITH CHECK (bucket_id = 'report-files' AND public.is_admin());

CREATE POLICY "storage_reports_admin_all"
  ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'reports' AND public.is_admin())
  WITH CHECK (bucket_id = 'reports' AND public.is_admin());

-- ============================================================================
-- 6. prepare_order_v2: STEP 04-5 보안 검증 100% 유지 + PDF(storage_path) 필수 검증 추가
-- ============================================================================
CREATE OR REPLACE FUNCTION public.prepare_order_v2(
  p_merchant_uid text,
  p_idempotency_key text,
  p_request_hash text,
  p_user_id uuid,
  p_buyer_type text,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_payment_method text,
  p_subtotal_amount integer,
  p_shipping_fee integer,
  p_discount_amount integer,
  p_total_amount integer,
  p_is_test boolean,
  p_product_id text,
  p_product_name text,
  p_product_title text,
  p_payment_name text,
  p_birth_date text,
  p_birth_time text,
  p_gender text,
  p_partner_info jsonb,
  p_shipping_memo text,
  p_guest_proof_hash text,
  p_guest_access_token_hash text,
  p_items jsonb,
  p_depositor_name text DEFAULT NULL,
  p_bank_name text DEFAULT NULL,
  p_bank_account text DEFAULT NULL,
  p_account_holder text DEFAULT NULL,
  p_bank_payment_notice text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing_meta public.order_security_meta%ROWTYPE;
  v_existing_order public.orders%ROWTYPE;
  v_order_id uuid;
  v_item jsonb;
  v_item_count integer := 0;
  v_report_item_count integer := 0;
  v_calc_subtotal integer := 0;
  v_has_physical boolean := false;
  v_prod public.products%ROWTYPE;
  v_ebook public.ebooks%ROWTYPE;
  v_unit_price integer;
  v_quantity integer;
  v_line_total integer;
  v_prod_uuid uuid;
  v_db_slug text;
  v_db_name text;
  v_snap jsonb;
  v_snap_count integer;
  v_db_bundle_count integer;
  v_db_active_bundle_match integer;
BEGIN
  IF p_merchant_uid IS NULL OR btrim(p_merchant_uid) = '' THEN
    RAISE EXCEPTION 'merchant_uid is required';
  END IF;
  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'idempotency_key is required';
  END IF;
  IF p_request_hash IS NULL OR btrim(p_request_hash) = '' THEN
    RAISE EXCEPTION 'request_hash is required';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('card', 'easy_pay', 'bank_transfer_manual') THEN
    RAISE EXCEPTION 'Invalid payment_method';
  END IF;
  IF p_payment_method = 'bank_transfer_manual' THEN
    IF NULLIF(btrim(COALESCE(p_depositor_name, '')), '') IS NULL
       OR NULLIF(btrim(COALESCE(p_bank_name, '')), '') IS NULL
       OR NULLIF(btrim(COALESCE(p_bank_account, '')), '') IS NULL
       OR NULLIF(btrim(COALESCE(p_account_holder, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Bank transfer requires depositor_name and valid bank account snapshot';
    END IF;
  END IF;
  IF p_subtotal_amount IS NULL OR p_shipping_fee IS NULL OR p_discount_amount IS NULL OR p_total_amount IS NULL THEN
    RAISE EXCEPTION 'Amount fields must not be null';
  END IF;
  IF p_subtotal_amount <= 0 OR p_shipping_fee < 0 OR p_discount_amount <> 0 OR p_total_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid amount, zero-won order, or unsupported discount';
  END IF;
  IF p_is_test IS NULL THEN
    RAISE EXCEPTION 'is_test must not be null';
  END IF;
  IF p_buyer_type = 'member' THEN
    IF p_user_id IS NULL OR p_guest_proof_hash IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid member ownership parameters';
    END IF;
  ELSIF p_buyer_type = 'guest' THEN
    IF p_user_id IS NOT NULL OR p_guest_proof_hash IS NULL OR btrim(p_guest_proof_hash) = ''
       OR p_guest_access_token_hash IS NULL OR btrim(p_guest_access_token_hash) = '' THEN
      RAISE EXCEPTION 'Invalid guest ownership parameters';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid buyer_type';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Order items must be a non-empty array';
  END IF;

  SELECT * INTO v_existing_meta
  FROM public.order_security_meta
  WHERE idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_meta.buyer_type <> p_buyer_type THEN
      RAISE EXCEPTION 'Forbidden: idempotency_key buyer_type mismatch';
    END IF;
    IF p_buyer_type = 'member' AND v_existing_meta.user_id IS DISTINCT FROM p_user_id THEN
      RAISE EXCEPTION 'Forbidden: idempotency_key belongs to another user';
    END IF;
    IF p_buyer_type = 'guest' AND v_existing_meta.guest_proof_hash IS DISTINCT FROM p_guest_proof_hash THEN
      RAISE EXCEPTION 'Forbidden: guest proof mismatch';
    END IF;
    IF v_existing_meta.request_hash IS DISTINCT FROM p_request_hash THEN
      RAISE EXCEPTION 'Conflict: idempotency_key already used with different payload';
    END IF;

    SELECT * INTO v_existing_order FROM public.orders WHERE id = v_existing_meta.order_id;
    IF v_existing_order.is_test IS NULL OR v_existing_order.is_test IS DISTINCT FROM p_is_test THEN
      RAISE EXCEPTION 'Conflict: existing order test/live mode mismatch';
    END IF;
    RETURN jsonb_build_object(
      'deduplicated', true,
      'order_id', v_existing_order.id,
      'merchant_uid', v_existing_order.merchant_uid,
      'payment_status', v_existing_order.payment_status,
      'order_status', v_existing_order.order_status,
      'subtotal_amount', v_existing_order.subtotal_amount,
      'shipping_fee', v_existing_order.shipping_fee,
      'total_amount', v_existing_order.total_amount
    );
  END IF;

  INSERT INTO public.orders (
    merchant_uid, user_id, buyer_type, customer_name, customer_email, customer_phone,
    product_id, product_name, product_title, payment_name,
    amount, subtotal_amount, shipping_fee, discount_amount, total_amount,
    payment_status, order_status, payment_method, is_test,
    depositor_name, bank_name, bank_account, account_holder, bank_payment_notice,
    birth_date, birth_time, gender, partner_info, shipping_memo, is_legacy
  ) VALUES (
    p_merchant_uid, p_user_id, p_buyer_type, p_customer_name, p_customer_email, p_customer_phone,
    p_product_id, p_product_name, p_product_title, p_payment_name,
    p_total_amount, p_subtotal_amount, p_shipping_fee, p_discount_amount, p_total_amount,
    '결제대기', 'pending', p_payment_method, p_is_test,
    NULLIF(btrim(COALESCE(p_depositor_name, '')), ''),
    NULLIF(btrim(COALESCE(p_bank_name, '')), ''),
    NULLIF(btrim(COALESCE(p_bank_account, '')), ''),
    NULLIF(btrim(COALESCE(p_account_holder, '')), ''),
    NULLIF(btrim(COALESCE(p_bank_payment_notice, '')), ''),
    p_birth_date, p_birth_time, p_gender, p_partner_info, p_shipping_memo, false
  )
  RETURNING id INTO v_order_id;

  BEGIN
    INSERT INTO public.order_security_meta (
      order_id, idempotency_key, request_hash, buyer_type, user_id, guest_proof_hash, guest_access_token_hash
    ) VALUES (
      v_order_id, p_idempotency_key, p_request_hash, p_buyer_type, p_user_id, p_guest_proof_hash, p_guest_access_token_hash
    );
  EXCEPTION WHEN unique_violation THEN
    DELETE FROM public.orders WHERE id = v_order_id;

    SELECT * INTO v_existing_meta
    FROM public.order_security_meta
    WHERE idempotency_key = p_idempotency_key
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Concurrent idempotency conflict retry required';
    END IF;
    IF v_existing_meta.buyer_type <> p_buyer_type THEN
      RAISE EXCEPTION 'Forbidden: idempotency_key buyer_type mismatch';
    END IF;
    IF p_buyer_type = 'member' AND v_existing_meta.user_id IS DISTINCT FROM p_user_id THEN
      RAISE EXCEPTION 'Forbidden: idempotency_key belongs to another user';
    END IF;
    IF p_buyer_type = 'guest' AND v_existing_meta.guest_proof_hash IS DISTINCT FROM p_guest_proof_hash THEN
      RAISE EXCEPTION 'Forbidden: guest proof mismatch';
    END IF;
    IF v_existing_meta.request_hash IS DISTINCT FROM p_request_hash THEN
      RAISE EXCEPTION 'Conflict: idempotency_key already used with different payload';
    END IF;

    SELECT * INTO v_existing_order FROM public.orders WHERE id = v_existing_meta.order_id;
    IF v_existing_order.is_test IS NULL OR v_existing_order.is_test IS DISTINCT FROM p_is_test THEN
      RAISE EXCEPTION 'Conflict: existing order test/live mode mismatch';
    END IF;
    RETURN jsonb_build_object(
      'deduplicated', true,
      'order_id', v_existing_order.id,
      'merchant_uid', v_existing_order.merchant_uid,
      'payment_status', v_existing_order.payment_status,
      'order_status', v_existing_order.order_status,
      'subtotal_amount', v_existing_order.subtotal_amount,
      'shipping_fee', v_existing_order.shipping_fee,
      'total_amount', v_existing_order.total_amount
    );
  END;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_prod_uuid := (v_item->>'product_id')::uuid;
    v_unit_price := (v_item->>'unit_price')::integer;
    v_quantity := (v_item->>'quantity')::integer;
    v_line_total := (v_item->>'line_total')::integer;
    v_snap := CASE
      WHEN v_item->'bundle_snapshot' IS NULL OR v_item->'bundle_snapshot' = 'null'::jsonb
      THEN NULL
      ELSE v_item->'bundle_snapshot'
    END;

    SELECT * INTO v_prod FROM public.products WHERE id = v_prod_uuid FOR SHARE;
    IF NOT FOUND OR v_prod.is_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Concurrent product modification detected: product % unavailable', v_prod_uuid;
    END IF;

    IF v_prod.type = 'physical' THEN
      v_has_physical := true;
    END IF;

    IF v_prod.type = 'digital_report' THEN
      IF v_quantity IS NULL OR v_quantity <> 1 THEN
        RAISE EXCEPTION 'Digital report quantity must be 1 per order (got %)', v_quantity;
      END IF;
      v_report_item_count := v_report_item_count + 1;
      IF v_report_item_count > 1 THEN
        RAISE EXCEPTION 'Multiple digital_report items in a single order are not supported';
      END IF;
    END IF;

    v_db_slug := btrim(COALESCE(v_prod.slug, v_prod.product_id, v_prod.id::text));
    v_db_name := btrim(v_prod.name);

    IF btrim(COALESCE(v_item->>'product_type', '')) <> v_prod.type
       OR btrim(COALESCE(v_item->>'product_name', '')) <> v_db_name
       OR btrim(COALESCE(v_item->>'product_slug', '')) <> v_db_slug THEN
      RAISE EXCEPTION 'Concurrent product modification detected: metadata mismatch for product %', v_prod_uuid;
    END IF;

    IF v_prod.price IS NULL OR v_prod.price <= 0
       OR v_unit_price IS NULL OR v_unit_price IS DISTINCT FROM v_prod.price
       OR v_quantity IS NULL OR v_quantity <= 0
       OR v_line_total IS NULL OR v_line_total IS DISTINCT FROM (v_prod.price * v_quantity) THEN
      RAISE EXCEPTION 'Concurrent product modification detected: price or total mismatch for product %', v_prod_uuid;
    END IF;

    PERFORM 1
    FROM public.product_bundle_items pbi
    JOIN public.ebooks e ON e.id = pbi.ebook_id
    WHERE pbi.bundle_product_id = v_prod_uuid
    FOR SHARE OF pbi, e;

    SELECT count(*) INTO v_db_bundle_count
    FROM public.product_bundle_items
    WHERE bundle_product_id = v_prod_uuid;

    IF v_db_bundle_count > 0 OR v_prod.type IN ('bundle', 'digital_bundle') THEN
      IF v_snap IS NULL OR jsonb_typeof(v_snap) <> 'array' THEN
        RAISE EXCEPTION 'Concurrent product modification detected: bundle snapshot required for product %', v_prod_uuid;
      END IF;
      v_snap_count := jsonb_array_length(v_snap);
      SELECT count(*) INTO v_db_active_bundle_match
      FROM public.product_bundle_items pbi
      JOIN public.ebooks e ON e.id = pbi.ebook_id
      WHERE pbi.bundle_product_id = v_prod_uuid
        AND e.is_active = true
        AND NULLIF(btrim(COALESCE(e.storage_path, '')), '') IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(v_snap) AS s
          WHERE (s->>'ebook_id')::uuid = e.id
        );

      IF v_snap_count = 0 OR v_db_bundle_count <> v_snap_count OR v_db_active_bundle_match <> v_snap_count THEN
        RAISE EXCEPTION 'Concurrent product modification detected: bundle mismatch or missing PDF for product %', v_prod_uuid;
      END IF;
    ELSIF v_prod.type = 'digital_ebook' THEN
      SELECT * INTO v_ebook
      FROM public.ebooks e
      WHERE e.product_id = v_prod_uuid
        AND e.is_active = true
        AND NULLIF(btrim(COALESCE(e.storage_path, '')), '') IS NOT NULL
      ORDER BY e.created_at ASC
      LIMIT 1
      FOR SHARE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Concurrent product modification detected: active ebook PDF missing for product %', v_prod_uuid;
      END IF;

      IF v_snap IS NULL OR jsonb_typeof(v_snap) <> 'array' OR jsonb_array_length(v_snap) <> 1
         OR NULLIF(btrim(COALESCE((v_snap->0)->>'ebook_id', '')), '') IS NULL
         OR ((v_snap->0)->>'ebook_id')::uuid IS DISTINCT FROM v_ebook.id THEN
        RAISE EXCEPTION 'Concurrent product modification detected: single ebook snapshot mismatch for product %', v_prod_uuid;
      END IF;
    ELSIF v_snap IS NOT NULL THEN
      RAISE EXCEPTION 'Concurrent product modification detected: unexpected bundle snapshot for product %', v_prod_uuid;
    END IF;

    INSERT INTO public.order_items (
      order_id, product_id, product_slug, product_name, product_type, option_name,
      unit_price, quantity, discount_amount, line_total, bundle_snapshot, fulfillment_status
    ) VALUES (
      v_order_id, v_prod_uuid, v_db_slug, v_db_name, v_prod.type, NULLIF(v_item->>'option_name', ''),
      v_unit_price, v_quantity, 0, v_line_total, v_snap, 'pending'
    );

    v_calc_subtotal := v_calc_subtotal + v_line_total;
    v_item_count := v_item_count + 1;
  END LOOP;

  IF v_has_physical THEN
    RAISE EXCEPTION 'Physical product shipping policy is not yet configured; physical orders are blocked';
  END IF;

  IF NOT v_has_physical AND p_shipping_fee <> 0 THEN
    RAISE EXCEPTION 'Digital-only order must have zero shipping fee';
  END IF;

  IF v_item_count = 0
     OR v_calc_subtotal IS DISTINCT FROM p_subtotal_amount
     OR p_total_amount IS DISTINCT FROM (p_subtotal_amount + p_shipping_fee - p_discount_amount) THEN
    RAISE EXCEPTION 'Order amount consistency verification failed';
  END IF;

  RETURN jsonb_build_object(
    'deduplicated', false,
    'order_id', v_order_id,
    'merchant_uid', p_merchant_uid,
    'payment_status', '결제대기',
    'order_status', 'pending',
    'subtotal_amount', p_subtotal_amount,
    'shipping_fee', p_shipping_fee,
    'total_amount', p_total_amount
  );
END;
$$;

-- ============================================================================
-- 7. 관리자 전용 번들 구성 수정 RPC (부모 products FOR UPDATE + ebooks FOR SHARE)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.replace_product_bundle_items(
  p_bundle_product_id uuid,
  p_ebook_ids uuid[],
  p_admin_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_prod public.products%ROWTYPE;
  v_is_admin boolean := false;
  v_ebook_id uuid;
  v_valid_count integer := 0;
BEGIN
  IF p_bundle_product_id IS NULL OR p_admin_user_id IS NULL THEN
    RAISE EXCEPTION 'bundle_product_id and admin_user_id are required';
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

  -- prepare_order_v2와 잠금 순서 일치: 부모 products FOR UPDATE -> ebooks FOR SHARE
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
  WHERE bundle_product_id = p_bundle_product_id;

  FOREACH v_ebook_id IN ARRAY p_ebook_ids
  LOOP
    INSERT INTO public.product_bundle_items (bundle_product_id, ebook_id)
    VALUES (p_bundle_product_id, v_ebook_id)
    ON CONFLICT (bundle_product_id, ebook_id) DO NOTHING;
  END LOOP;

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'bundle_items_replaced',
    'products',
    p_bundle_product_id::text,
    jsonb_build_object('ebook_count', v_valid_count, 'ebook_ids', to_jsonb(p_ebook_ids)),
    'Admin updated bundle items with parent FOR UPDATE lock'
  );

  RETURN jsonb_build_object(
    'bundle_product_id', p_bundle_product_id,
    'ebook_count', v_valid_count
  );
END;
$$;

-- ============================================================================
-- 8. 관리자 전용 리포트 PDF 업로드 기록 RPC (단건 리포트·결제·권한·고유경로 검증)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.record_report_pdf_upload(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_storage_path text,
  p_server_is_test boolean,
  p_file_sha256 text DEFAULT NULL,
  p_file_size_bytes bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_is_admin boolean := false;
  v_clean_path text := NULLIF(btrim(COALESCE(p_storage_path, '')), '');
  v_next_version integer;
  v_report_item_count integer := 0;
  v_has_paid_payment boolean := false;
  v_has_report_entitlement boolean := false;
BEGIN
  IF p_order_id IS NULL OR p_admin_user_id IS NULL OR v_clean_path IS NULL OR p_server_is_test IS NULL THEN
    RAISE EXCEPTION 'order_id, admin_user_id, storage_path, and server_is_test are required';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;
  IF v_order.is_legacy IS TRUE THEN
    RAISE EXCEPTION 'Cannot upload report PDF for legacy order: %', p_order_id;
  END IF;
  IF v_order.is_test IS NULL OR v_order.is_test IS DISTINCT FROM p_server_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch for order %', p_order_id;
  END IF;
  IF v_order.payment_status IS DISTINCT FROM '결제완료'
     OR v_order.order_status NOT IN ('paid', 'preparing', 'shipped', 'delivered')
     OR v_order.refund_status IS DISTINCT FROM 'none' THEN
    RAISE EXCEPTION 'Order % is not eligible for report upload (payment=%, order=%, refund=%)',
      p_order_id, v_order.payment_status, v_order.order_status, v_order.refund_status;
  END IF;

  SELECT count(*) INTO v_report_item_count
  FROM public.order_items
  WHERE order_id = p_order_id AND product_type = 'digital_report';

  IF v_report_item_count = 0 THEN
    RAISE EXCEPTION 'Order % has no digital_report item', p_order_id;
  END IF;
  IF v_report_item_count > 1 THEN
    RAISE EXCEPTION 'Multiple digital_report items in order % are not supported by single-PDF workflow', p_order_id;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.payments
    WHERE order_id = p_order_id AND status = 'paid' AND is_test = v_order.is_test
  ) INTO v_has_paid_payment;

  SELECT EXISTS (
    SELECT 1 FROM public.user_entitlements
    WHERE order_id = p_order_id AND entitlement_type = 'report' AND status = 'active'
  ) INTO v_has_report_entitlement;

  IF NOT v_has_paid_payment OR NOT v_has_report_entitlement THEN
    RAISE EXCEPTION 'Order % lacks verified paid payment or active report entitlement', p_order_id;
  END IF;

  v_next_version := COALESCE(v_order.report_file_version, 0) + 1;

  -- 주문별·버전별 고유 경로 강제 (다른 고객 파일 참조 및 기존 승인 파일 덮어쓰기 방지)
  IF v_clean_path LIKE '%..%' OR v_clean_path NOT LIKE (p_order_id::text || '/v' || v_next_version::text || '/%') THEN
    RAISE EXCEPTION 'Invalid versioned storage_path: must start with %/v%/', p_order_id, v_next_version;
  END IF;

  -- 새 파일 업로드·교체 시 기존 승인 및 전달 완료 상태는 즉시 초기화되며 자동 승인되지 않음
  UPDATE public.orders
  SET report_file_path = v_clean_path,
      report_file_url = NULL,
      report_uploaded_at = now(),
      report_uploaded_by = p_admin_user_id,
      report_file_version = v_next_version,
      report_review_status = 'pending_review',
      report_approved_at = NULL,
      report_approved_by = NULL,
      report_delivered_at = NULL,
      report_rejected_reason = NULL,
      report_status = '작성중',
      updated_at = now()
  WHERE id = p_order_id;

  INSERT INTO public.report_file_versions (
    order_id, version_no, storage_bucket, storage_path, file_size_bytes, file_sha256, review_status, uploaded_by
  ) VALUES (
    p_order_id, v_next_version, 'report-files', v_clean_path, p_file_size_bytes, NULLIF(btrim(COALESCE(p_file_sha256, '')), ''), 'pending_review', p_admin_user_id
  );

  UPDATE public.order_items
  SET fulfillment_status = 'pending'
  WHERE order_id = p_order_id
    AND product_type = 'digital_report'
    AND fulfillment_status <> 'revoked';

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'report_pdf_uploaded_pending_review',
    'orders',
    p_order_id::text,
    jsonb_build_object('version_no', v_next_version, 'storage_path', v_clean_path, 'report_review_status', 'pending_review'),
    'Report PDF uploaded and awaiting admin approval'
  );

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'version_no', v_next_version,
    'report_review_status', 'pending_review',
    'report_status', '작성중'
  );
END;
$$;

-- ============================================================================
-- 9. 관리자 전용 리포트 검수·승인·반려 RPC (예상 버전 일치 + 환불 동시성 잠금)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.review_and_approve_report(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_decision text,
  p_expected_version integer,
  p_server_is_test boolean,
  p_rejected_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_version_row public.report_file_versions%ROWTYPE;
  v_is_admin boolean := false;
  v_clean_reason text := NULLIF(btrim(COALESCE(p_rejected_reason, '')), '');
  v_report_item_count integer := 0;
  v_has_paid_payment boolean := false;
  v_has_report_entitlement boolean := false;
BEGIN
  IF p_order_id IS NULL OR p_admin_user_id IS NULL OR p_expected_version IS NULL OR p_expected_version <= 0 OR p_server_is_test IS NULL THEN
    RAISE EXCEPTION 'order_id, admin_user_id, positive expected_version, and server_is_test are required';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Invalid decision: % (must be approve or reject)', COALESCE(p_decision, 'NULL');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  -- apply_verified_refund와 동일한 orders 행 잠금으로 환불·승인 경쟁 조건 차단
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;
  IF v_order.is_legacy IS TRUE THEN
    RAISE EXCEPTION 'Cannot review legacy order: %', p_order_id;
  END IF;
  IF v_order.is_test IS NULL OR v_order.is_test IS DISTINCT FROM p_server_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch for order %', p_order_id;
  END IF;
  IF v_order.payment_status IS DISTINCT FROM '결제완료'
     OR v_order.order_status NOT IN ('paid', 'preparing', 'shipped', 'delivered')
     OR v_order.refund_status IS DISTINCT FROM 'none' THEN
    RAISE EXCEPTION 'Cannot review/approve refunded, cancelled, or unpaid order % (payment=%, order=%, refund=%)',
      p_order_id, v_order.payment_status, v_order.order_status, v_order.refund_status;
  END IF;

  IF v_order.report_file_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'Report version mismatch: expected %, current %', p_expected_version, v_order.report_file_version;
  END IF;
  IF NULLIF(btrim(COALESCE(v_order.report_file_path, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Cannot review report without uploaded PDF file for order %', p_order_id;
  END IF;

  SELECT * INTO v_version_row
  FROM public.report_file_versions
  WHERE order_id = p_order_id AND version_no = p_expected_version
  FOR UPDATE;

  IF NOT FOUND OR v_version_row.storage_path IS DISTINCT FROM v_order.report_file_path THEN
    RAISE EXCEPTION 'Report version history and storage_path mismatch for order % version %', p_order_id, p_expected_version;
  END IF;

  SELECT count(*) INTO v_report_item_count
  FROM public.order_items
  WHERE order_id = p_order_id AND product_type = 'digital_report';

  IF v_report_item_count <> 1 THEN
    RAISE EXCEPTION 'Order % must have exactly 1 digital_report item (got %)', p_order_id, v_report_item_count;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.payments
    WHERE order_id = p_order_id AND status = 'paid' AND is_test = v_order.is_test
  ) INTO v_has_paid_payment;

  SELECT EXISTS (
    SELECT 1 FROM public.user_entitlements
    WHERE order_id = p_order_id AND entitlement_type = 'report' AND status = 'active'
  ) INTO v_has_report_entitlement;

  IF NOT v_has_paid_payment OR NOT v_has_report_entitlement THEN
    RAISE EXCEPTION 'Order % lacks verified paid payment or active report entitlement', p_order_id;
  END IF;

  IF p_decision = 'reject' THEN
    IF v_clean_reason IS NULL THEN
      RAISE EXCEPTION 'rejected_reason is required when rejecting report';
    END IF;

    UPDATE public.orders
    SET report_review_status = 'rejected',
        report_approved_at = NULL,
        report_approved_by = NULL,
        report_delivered_at = NULL,
        report_rejected_reason = v_clean_reason,
        report_status = '작성중',
        updated_at = now()
    WHERE id = p_order_id;

    UPDATE public.report_file_versions
    SET review_status = 'rejected',
        reviewed_by = p_admin_user_id,
        reviewed_at = now(),
        rejected_reason = v_clean_reason
    WHERE id = v_version_row.id;

    UPDATE public.order_items
    SET fulfillment_status = 'pending'
    WHERE order_id = p_order_id
      AND product_type = 'digital_report'
      AND fulfillment_status <> 'revoked';

    INSERT INTO public.admin_audit_logs (
      admin_user_id, action, target_table, target_id, after_summary, note
    ) VALUES (
      p_admin_user_id,
      'report_pdf_rejected',
      'orders',
      p_order_id::text,
      jsonb_build_object('version_no', p_expected_version, 'report_review_status', 'rejected'),
      v_clean_reason
    );

    RETURN jsonb_build_object(
      'order_id', p_order_id,
      'version_no', p_expected_version,
      'report_review_status', 'rejected',
      'report_status', '작성중'
    );
  END IF;

  -- approve: 관리자 최종 승인 및 고객 전달 완료
  UPDATE public.orders
  SET report_review_status = 'approved',
      report_approved_at = now(),
      report_approved_by = p_admin_user_id,
      report_rejected_reason = NULL,
      report_delivered_at = now(),
      report_status = '발송완료',
      updated_at = now()
  WHERE id = p_order_id;

  UPDATE public.report_file_versions
  SET review_status = 'approved',
      reviewed_by = p_admin_user_id,
      reviewed_at = now(),
      rejected_reason = NULL
  WHERE id = v_version_row.id;

  UPDATE public.order_items
  SET fulfillment_status = 'sent'
  WHERE order_id = p_order_id
    AND product_type = 'digital_report'
    AND fulfillment_status <> 'revoked';

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'report_pdf_approved_and_delivered',
    'orders',
    p_order_id::text,
    jsonb_build_object('version_no', p_expected_version, 'report_review_status', 'approved', 'report_status', '발송완료'),
    'Admin approved report PDF for customer delivery'
  );

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'version_no', p_expected_version,
    'report_review_status', 'approved',
    'report_status', '발송완료'
  );
END;
$$;

-- ============================================================================
-- 10. 최소 권한 원칙 (prepare_order_v2 및 신규 RPC 모두 service_role 전용)
-- ============================================================================
REVOKE ALL ON FUNCTION public.prepare_order_v2(
  text, text, text, uuid, text, text, text, text, text, integer, integer, integer, integer, boolean,
  text, text, text, text, text, text, text, jsonb, text, text, text, jsonb, text, text, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_order_v2(
  text, text, text, uuid, text, text, text, text, text, integer, integer, integer, integer, boolean,
  text, text, text, text, text, text, text, jsonb, text, text, text, jsonb, text, text, text, text, text
) TO service_role;

REVOKE ALL ON FUNCTION public.replace_product_bundle_items(uuid, uuid[], uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_product_bundle_items(uuid, uuid[], uuid) TO service_role;

REVOKE ALL ON FUNCTION public.record_report_pdf_upload(uuid, uuid, text, boolean, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_report_pdf_upload(uuid, uuid, text, boolean, text, bigint) TO service_role;

REVOKE ALL ON FUNCTION public.review_and_approve_report(uuid, uuid, text, integer, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_and_approve_report(uuid, uuid, text, integer, boolean, text) TO service_role;

COMMIT;
