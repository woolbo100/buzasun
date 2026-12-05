-- ============================================================================
-- 백도화(baekdohwa) STEP 05-4: 관리자 리포트 제작 시작·업로드 멱등성·중복 승인 방지 보완
-- 주의: 기존 적용 SQL을 수정하지 않고 신규 보완 마이그레이션으로 작성.
-- 주의: 운영 DB 실행은 별도 승인 후 진행합니다.
-- ============================================================================
BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS uq_report_file_versions_order_path
  ON public.report_file_versions (order_id, storage_path);

-- ============================================================================
-- 1. 관리자 리포트 제작 시작 RPC (접수완료 -> 작성중 / 승인·검수중·반려 보호)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.start_report_writing(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_server_is_test boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_is_admin boolean := false;
  v_report_item_count integer := 0;
  v_has_paid_payment boolean := false;
  v_has_report_entitlement boolean := false;
BEGIN
  IF p_order_id IS NULL OR p_admin_user_id IS NULL OR p_server_is_test IS NULL THEN
    RAISE EXCEPTION 'order_id, admin_user_id, and server_is_test are required';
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
    RAISE EXCEPTION 'Cannot start writing for legacy order: %', p_order_id;
  END IF;
  IF v_order.is_test IS NULL OR v_order.is_test IS DISTINCT FROM p_server_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch for order %', p_order_id;
  END IF;
  IF v_order.payment_status IS DISTINCT FROM '결제완료'
     OR v_order.order_status NOT IN ('paid', 'preparing')
     OR v_order.refund_status IS DISTINCT FROM 'none' THEN
    RAISE EXCEPTION 'Order % is not eligible for report writing', p_order_id;
  END IF;

  SELECT count(*) INTO v_report_item_count
  FROM public.order_items
  WHERE order_id = p_order_id AND product_type = 'digital_report';
  IF v_report_item_count <> 1 THEN
    RAISE EXCEPTION 'Order % must have exactly 1 digital_report item', p_order_id;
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

  -- 이미 승인·발송완료·검수중·반려 상태면 기존 상태를 손상시키지 않도록 차단
  IF v_order.report_status = '발송완료'
     OR v_order.report_review_status IN ('pending_review', 'approved', 'rejected', 'delivered') THEN
    RAISE EXCEPTION 'Order % is already in % (%) state and cannot be reset to writing',
      p_order_id, v_order.report_status, v_order.report_review_status;
  END IF;

  IF v_order.report_status = '작성중' AND v_order.order_status = 'preparing' THEN
    RETURN jsonb_build_object(
      'deduplicated', true,
      'order_id', p_order_id,
      'report_status', v_order.report_status,
      'report_review_status', v_order.report_review_status
    );
  END IF;

  IF v_order.report_status IS DISTINCT FROM '접수완료' THEN
    RAISE EXCEPTION 'Order % report_status % cannot transition to 작성중', p_order_id, v_order.report_status;
  END IF;

  UPDATE public.orders
  SET order_status = 'preparing',
      report_status = '작성중',
      report_review_status = CASE
        WHEN report_review_status = 'not_started' THEN 'writing'
        ELSE report_review_status
      END,
      updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  UPDATE public.order_items
  SET fulfillment_status = CASE WHEN fulfillment_status = 'pending' THEN 'writing' ELSE fulfillment_status END
  WHERE order_id = p_order_id
    AND product_type = 'digital_report'
    AND fulfillment_status <> 'revoked';

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'report_writing_started',
    'orders',
    p_order_id::text,
    jsonb_build_object('order_status', 'preparing', 'report_status', '작성중'),
    'Admin started report production'
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'order_id', p_order_id,
    'report_status', v_order.report_status,
    'report_review_status', v_order.report_review_status
  );
END;
$$;

-- ============================================================================
-- 2. record_report_pdf_upload 보강:
--    - SHA-256 64자리 hex 및 파일 크기(1 ~ 50MB) 필수 검증
--    - 결제·활성 권한 검증 후 동일 현재 버전 storage_path 재시도만 멱등 처리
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
  v_existing_ver public.report_file_versions%ROWTYPE;
  v_is_admin boolean := false;
  v_clean_path text := NULLIF(btrim(COALESCE(p_storage_path, '')), '');
  v_clean_sha text := lower(NULLIF(btrim(COALESCE(p_file_sha256, '')), ''));
  v_next_version integer;
  v_report_item_count integer := 0;
  v_has_paid_payment boolean := false;
  v_has_report_entitlement boolean := false;
BEGIN
  IF p_order_id IS NULL OR p_admin_user_id IS NULL OR v_clean_path IS NULL OR p_server_is_test IS NULL THEN
    RAISE EXCEPTION 'order_id, admin_user_id, storage_path, and server_is_test are required';
  END IF;
  IF v_clean_sha IS NULL OR v_clean_sha !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Valid 64-character hex file_sha256 is required';
  END IF;
  IF p_file_size_bytes IS NULL OR p_file_size_bytes <= 0 OR p_file_size_bytes > 52428800 THEN
    RAISE EXCEPTION 'file_size_bytes must be between 1 and 52428800 bytes';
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

  -- 응답 유실 등으로 동일 storage_path commit 재시도 시, 현재 최신 버전일 때만 멱등 반환
  SELECT * INTO v_existing_ver
  FROM public.report_file_versions
  WHERE order_id = p_order_id
    AND storage_path = v_clean_path
  LIMIT 1;

  IF v_existing_ver.id IS NOT NULL THEN
    IF v_existing_ver.version_no IS DISTINCT FROM v_order.report_file_version
       OR v_order.report_file_path IS DISTINCT FROM v_clean_path THEN
      RAISE EXCEPTION 'Stale version commit retry rejected for order % (path version %, current %)',
        p_order_id, v_existing_ver.version_no, v_order.report_file_version;
    END IF;
    IF v_existing_ver.file_sha256 IS DISTINCT FROM v_clean_sha
       OR v_existing_ver.file_size_bytes IS DISTINCT FROM p_file_size_bytes THEN
      RAISE EXCEPTION 'Idempotency mismatch for already-registered storage_path %', v_clean_path;
    END IF;
    RETURN jsonb_build_object(
      'deduplicated', true,
      'order_id', p_order_id,
      'version_no', v_existing_ver.version_no,
      'report_review_status', v_order.report_review_status,
      'report_status', v_order.report_status
    );
  END IF;

  v_next_version := COALESCE(v_order.report_file_version, 0) + 1;

  IF v_clean_path LIKE '%..%' OR v_clean_path NOT LIKE (p_order_id::text || '/v' || v_next_version::text || '/%') THEN
    RAISE EXCEPTION 'Invalid versioned storage_path: must start with %/v%/', p_order_id, v_next_version;
  END IF;

  UPDATE public.orders
  SET order_status = CASE WHEN order_status = 'paid' THEN 'preparing' ELSE order_status END,
      report_file_path = v_clean_path,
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
    p_order_id, v_next_version, 'report-files', v_clean_path, p_file_size_bytes, v_clean_sha, 'pending_review', p_admin_user_id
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
    'deduplicated', false,
    'order_id', p_order_id,
    'version_no', v_next_version,
    'report_review_status', 'pending_review',
    'report_status', '작성중'
  );
END;
$$;

-- ============================================================================
-- 3. review_and_approve_report 보강:
--    - 승인된 버전에 대한 뒤늦은 반려 차단
--    - 반려된 버전에 대한 직접 승인 차단 (새 버전 등록 필수)
--    - 동일 승인 및 동일 반려 요청 재시도 멱등 처리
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

  IF p_decision = 'approve' THEN
    IF v_order.report_review_status = 'approved' AND v_version_row.review_status = 'approved' THEN
      RETURN jsonb_build_object(
        'deduplicated', true,
        'already_approved', true,
        'order_id', p_order_id,
        'version_no', p_expected_version,
        'report_review_status', 'approved',
        'report_status', v_order.report_status
      );
    END IF;

    IF v_order.report_review_status IS DISTINCT FROM 'pending_review'
       OR v_version_row.review_status IS DISTINCT FROM 'pending_review' THEN
      RAISE EXCEPTION 'Only pending_review report version can be approved (order=%, version=%)',
        v_order.report_review_status, v_version_row.review_status;
    END IF;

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
      'deduplicated', false,
      'already_approved', false,
      'order_id', p_order_id,
      'version_no', p_expected_version,
      'report_review_status', 'approved',
      'report_status', '발송완료'
    );
  END IF;

  -- reject 분기: 이미 승인된 버전은 반려 불가, 이미 반려된 동일 버전은 멱등 처리
  IF v_order.report_review_status = 'approved' OR v_version_row.review_status = 'approved' THEN
    RAISE EXCEPTION 'Cannot reject already-approved report version %; upload a new version to replace it', p_expected_version;
  END IF;

  IF v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'rejected_reason is required when rejecting report';
  END IF;

  IF v_order.report_review_status = 'rejected' AND v_version_row.review_status = 'rejected' THEN
    RETURN jsonb_build_object(
      'deduplicated', true,
      'already_approved', false,
      'order_id', p_order_id,
      'version_no', p_expected_version,
      'report_review_status', 'rejected',
      'report_status', v_order.report_status
    );
  END IF;

  IF v_order.report_review_status IS DISTINCT FROM 'pending_review'
     OR v_version_row.review_status IS DISTINCT FROM 'pending_review' THEN
    RAISE EXCEPTION 'Only pending_review report version can be rejected (order=%, version=%)',
      v_order.report_review_status, v_version_row.review_status;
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
    'deduplicated', false,
    'already_approved', false,
    'order_id', p_order_id,
    'version_no', p_expected_version,
    'report_review_status', 'rejected',
    'report_status', '작성중'
  );
END;
$$;

-- ============================================================================
-- 4. 3개 함수 모두 service_role 전용 권한 명시적 재확인
-- ============================================================================
REVOKE ALL ON FUNCTION public.start_report_writing(uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_report_writing(uuid, uuid, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.record_report_pdf_upload(uuid, uuid, text, boolean, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_report_pdf_upload(uuid, uuid, text, boolean, text, bigint) TO service_role;

REVOKE ALL ON FUNCTION public.review_and_approve_report(uuid, uuid, text, integer, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_and_approve_report(uuid, uuid, text, integer, boolean, text) TO service_role;

COMMIT;
