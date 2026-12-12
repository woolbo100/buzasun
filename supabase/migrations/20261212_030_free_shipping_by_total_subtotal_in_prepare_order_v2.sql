-- ============================================================================
-- [지금 실행할 030번 마이그레이션 SQL]
-- 무료배송 기준 통일: prepare_order_v2 전체 상품 합계(v_calc_subtotal) 기준 적용 (030)
-- 기준 원본: 20261212_prepare_order_v2_before_030.csv (029번 적용 완료된 실제 운영 DB 원문)
-- 변경 내용 (최소 범위):
--   - 기존: IF v_settings_free_enabled AND v_physical_subtotal >= v_settings_free_threshold THEN
--   - 변경: IF v_settings_free_enabled AND v_calc_subtotal >= v_settings_free_threshold THEN
--   - 스냅샷: shipping_policy_snapshot에 'orderSubtotal', v_calc_subtotal 기록 추가
-- 유지 사항:
--   - 기존 함수 시그니처, SECURITY DEFINER, SET search_path TO '' 100% 유지
--   - 029번 쿠폰 할인 허용 조건(p_discount_amount < 0 OR p_discount_amount >= p_subtotal_amount) 유지
--   - 디지털 단독 주문 배송비 0원 검증 유지
--   - PUBLIC / anon / authenticated 실행 권한 차단, service_role 전용 실행 권한 유지
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.prepare_order_v2(p_merchant_uid text, p_idempotency_key text, p_request_hash text, p_user_id uuid, p_buyer_type text, p_customer_name text, p_customer_email text, p_customer_phone text, p_payment_method text, p_subtotal_amount integer, p_shipping_fee integer, p_discount_amount integer, p_total_amount integer, p_is_test boolean, p_product_id text, p_product_name text, p_product_title text, p_payment_name text, p_birth_date text, p_birth_time text, p_gender text, p_partner_info jsonb, p_shipping_memo text, p_guest_proof_hash text, p_guest_access_token_hash text, p_items jsonb, p_depositor_name text DEFAULT NULL::text, p_bank_name text DEFAULT NULL::text, p_bank_account text DEFAULT NULL::text, p_account_holder text DEFAULT NULL::text, p_bank_payment_notice text DEFAULT NULL::text, p_receiver_name text DEFAULT NULL::text, p_receiver_phone text DEFAULT NULL::text, p_zipcode text DEFAULT NULL::text, p_address text DEFAULT NULL::text, p_detail_address text DEFAULT NULL::text, p_delivery_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_existing_meta public.order_security_meta%ROWTYPE;
  v_existing_order public.orders%ROWTYPE;
  v_order_id uuid;
  v_item jsonb;
  v_prod public.products%ROWTYPE;
  v_prod_uuid uuid;
  v_effective_price integer;
  v_base_item_price integer;
  v_option_id uuid;
  v_option_delta integer;
  v_opt public.product_options%ROWTYPE;
  v_opt_total_count integer := 0;
  v_has_required_opt boolean := false;
  v_is_addon boolean := false;
  v_parent_product_id uuid;
  v_addon_id uuid;
  v_addon public.product_addons%ROWTYPE;
  v_has_parent_base boolean := false;
  v_original_unit_price integer;
  v_expected_unit_price integer;
  v_unit_price integer;
  v_quantity integer;
  v_line_total integer;
  v_calc_subtotal integer := 0;
  v_physical_subtotal integer := 0;
  v_has_physical boolean := false;
  v_report_item_count integer := 0;
  v_report_product_ids uuid[] := ARRAY[]::uuid[];
  v_requires_partner_any boolean := false;
  v_multi_report_enabled boolean := false;
  v_db_slug text;
  v_db_name text;
  v_snap jsonb;
  v_snap_count integer;
  v_db_bundle_count integer;
  v_db_active_bundle_match integer;
  v_settings_physical_enabled boolean;
  v_settings_base_fee integer;
  v_settings_free_threshold integer;
  v_settings_free_enabled boolean;
  v_settings_shipping_notice text;
  v_expected_shipping_fee integer := 0;
  v_clean_receiver_name text;
  v_clean_receiver_phone text;
  v_clean_zipcode text;
  v_clean_address text;
  v_clean_detail_address text;
  v_clean_delivery_note text;
  v_addon_total_qty integer := 0;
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
  IF p_subtotal_amount <= 0 OR p_shipping_fee < 0 OR p_discount_amount < 0 OR p_discount_amount >= p_subtotal_amount OR p_total_amount <= 0 THEN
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
    RAISE EXCEPTION 'p_items must be a non-empty jsonb array';
  END IF;

  -- settings에서 복수 리포트 판매 활성화 여부 조회 (기본 false)
  SELECT COALESCE(multi_report_purchase_enabled, false)
  INTO v_multi_report_enabled
  FROM public.settings
  ORDER BY created_at DESC
  LIMIT 1;
  v_multi_report_enabled := COALESCE(v_multi_report_enabled, false);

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
    CASE
      WHEN NULLIF(btrim(COALESCE(p_product_id, '')), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN NULLIF(btrim(p_product_id), '')::uuid
      ELSE ((p_items->0)->>'product_id')::uuid
    END,
    p_product_name, p_product_title, p_payment_name,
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
    v_option_id := CASE
      WHEN NULLIF(btrim(COALESCE(v_item->>'option_id', '')), '') IS NOT NULL
      THEN (v_item->>'option_id')::uuid
      ELSE NULL
    END;
    v_option_delta := COALESCE((v_item->>'option_price_delta')::integer, 0);
    v_is_addon := COALESCE((v_item->>'is_addon')::boolean, false);
    v_parent_product_id := CASE
      WHEN NULLIF(btrim(COALESCE(v_item->>'parent_product_id', '')), '') IS NOT NULL
      THEN (v_item->>'parent_product_id')::uuid
      ELSE NULL
    END;
    v_addon_id := CASE
      WHEN NULLIF(btrim(COALESCE(v_item->>'addon_id', '')), '') IS NOT NULL
      THEN (v_item->>'addon_id')::uuid
      ELSE NULL
    END;
    v_original_unit_price := CASE
      WHEN NULLIF(btrim(COALESCE(v_item->>'original_unit_price', '')), '') IS NOT NULL
      THEN (v_item->>'original_unit_price')::integer
      ELSE NULL
    END;
    v_snap := CASE
      WHEN v_item->'bundle_snapshot' IS NULL OR v_item->'bundle_snapshot' = 'null'::jsonb
      THEN NULL
      ELSE v_item->'bundle_snapshot'
    END;

    SELECT * INTO v_prod FROM public.products WHERE id = v_prod_uuid FOR SHARE;
    IF NOT FOUND OR v_prod.is_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Concurrent product modification detected: product % unavailable', v_prod_uuid;
    END IF;

    IF v_prod.type = 'digital_report' THEN
      IF v_quantity IS NULL OR v_quantity <> 1 THEN
        RAISE EXCEPTION 'Digital report quantity must be 1 per report item (got %)', v_quantity;
      END IF;
      IF v_prod_uuid = ANY(v_report_product_ids) THEN
        RAISE EXCEPTION 'Duplicate digital_report product % in a single order is not allowed', v_prod_uuid;
      END IF;
      v_report_product_ids := array_append(v_report_product_ids, v_prod_uuid);
      v_report_item_count := v_report_item_count + 1;
      IF v_report_item_count > 1 AND NOT v_multi_report_enabled THEN
        RAISE EXCEPTION 'Multiple digital_report items in a single order are currently disabled';
      END IF;
      IF COALESCE(v_prod.requires_partner_info, false) THEN
        v_requires_partner_any := true;
      END IF;
    END IF;

    v_db_slug := btrim(COALESCE(v_prod.slug, v_prod.product_id, v_prod.id::text));
    v_db_name := btrim(v_prod.name);

    IF btrim(COALESCE(v_item->>'product_type', '')) <> v_prod.type
       OR btrim(COALESCE(v_item->>'product_name', '')) <> v_db_name
       OR btrim(COALESCE(v_item->>'product_slug', '')) <> v_db_slug THEN
      RAISE EXCEPTION 'Concurrent product modification detected: metadata mismatch for product %', v_prod_uuid;
    END IF;

    v_effective_price := public.effective_product_price(
      v_prod.price,
      v_prod.sale_price,
      v_prod.is_sale_active,
      v_prod.sale_start_at,
      v_prod.sale_end_at,
      now()
    );

    -- 1) 기본 상품 vs 추가 구매 상품 단가 및 단독/연쇄/분할 수량 우회 차단 검증
    IF v_is_addon THEN
      IF v_parent_product_id IS NULL OR v_parent_product_id = v_prod_uuid THEN
        RAISE EXCEPTION 'Invalid addon parent_product_id for product %', v_prod_uuid;
      END IF;

      SELECT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_items) AS base_el
        WHERE (base_el->>'product_id')::uuid = v_parent_product_id
          AND COALESCE((base_el->>'is_addon')::boolean, false) = false
      ) INTO v_has_parent_base;

      IF NOT v_has_parent_base THEN
        RAISE EXCEPTION 'Addon product % requires active base product % in the same order', v_prod_uuid, v_parent_product_id;
      END IF;

      SELECT * INTO v_addon
      FROM public.product_addons
      WHERE base_product_id = v_parent_product_id
        AND addon_product_id = v_prod_uuid
        AND is_active = true
      FOR SHARE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Active addon mapping not found for base % -> addon %', v_parent_product_id, v_prod_uuid;
      END IF;
      IF v_addon_id IS NOT NULL AND v_addon_id <> v_addon.id THEN
        RAISE EXCEPTION 'Addon ID mismatch for product %', v_prod_uuid;
      END IF;
      IF v_quantity IS NULL OR v_quantity <= 0 OR v_quantity > v_addon.max_quantity THEN
        RAISE EXCEPTION 'Addon quantity (%) exceeds max_quantity (%) for product %', v_quantity, v_addon.max_quantity, v_prod_uuid;
      END IF;

      SELECT COALESCE(SUM((el->>'quantity')::integer), 0)
      INTO v_addon_total_qty
      FROM jsonb_array_elements(p_items) AS el
      WHERE COALESCE((el->>'is_addon')::boolean, false) = true
        AND (el->>'product_id')::uuid = v_prod_uuid
        AND (el->>'parent_product_id')::uuid = v_parent_product_id;

      IF v_addon_total_qty > v_addon.max_quantity THEN
        RAISE EXCEPTION 'Total addon quantity (%) exceeds max_quantity (%) for base % -> addon %', v_addon_total_qty, v_addon.max_quantity, v_parent_product_id, v_prod_uuid;
      END IF;

      v_addon_id := v_addon.id;
      v_base_item_price := v_addon.addon_price;
    ELSE
      v_base_item_price := v_effective_price;
    END IF;

    -- 2) 상품 옵션 검증
    SELECT count(*), COALESCE(bool_or(is_required), false)
    INTO v_opt_total_count, v_has_required_opt
    FROM public.product_options
    WHERE product_id = v_prod_uuid;

    IF v_opt_total_count > 0 THEN
      IF v_option_id IS NOT NULL THEN
        SELECT * INTO v_opt
        FROM public.product_options
        WHERE id = v_option_id
          AND product_id = v_prod_uuid
          AND is_active = true
        FOR SHARE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Invalid or inactive product option % for product %', v_option_id, v_prod_uuid;
        END IF;
        IF v_opt.stock_quantity IS NOT NULL AND v_opt.stock_quantity < v_quantity THEN
          RAISE EXCEPTION 'Option % is out of stock for product %', v_option_id, v_prod_uuid;
        END IF;
        IF v_option_delta IS DISTINCT FROM v_opt.additional_price THEN
          RAISE EXCEPTION 'Option additional_price mismatch for option %', v_option_id;
        END IF;
      ELSIF v_has_required_opt THEN
        RAISE EXCEPTION 'Required product option missing for product %', v_prod_uuid;
      ELSIF v_option_delta <> 0 THEN
        RAISE EXCEPTION 'Non-zero option_price_delta without option_id for product %', v_prod_uuid;
      END IF;
    ELSE
      IF v_option_id IS NOT NULL OR v_option_delta <> 0 THEN
        RAISE EXCEPTION 'Unexpected option_id or option_price_delta for product % without product_options', v_prod_uuid;
      END IF;
    END IF;

    v_expected_unit_price := v_base_item_price + v_option_delta;

    IF v_expected_unit_price IS NULL OR v_expected_unit_price <= 0
       OR v_unit_price IS NULL OR v_unit_price IS DISTINCT FROM v_expected_unit_price
       OR v_quantity IS NULL OR v_quantity <= 0
       OR v_line_total IS NULL OR v_line_total IS DISTINCT FROM (v_expected_unit_price * v_quantity) THEN
      RAISE EXCEPTION 'Concurrent product modification detected: price or total mismatch for product %', v_prod_uuid;
    END IF;

    IF v_prod.type = 'physical' THEN
      v_has_physical := true;
      v_physical_subtotal := v_physical_subtotal + v_line_total;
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
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(v_snap) AS elem
          WHERE (elem->>'ebook_id')::uuid = e.id
            AND (elem->>'slug') = e.slug
            AND (elem->>'title') = e.title
            AND COALESCE(elem->>'version', '') = COALESCE(e.version, '')
        );
      IF v_db_bundle_count = 0 OR v_snap_count <> v_db_bundle_count OR v_db_active_bundle_match <> v_db_bundle_count THEN
        RAISE EXCEPTION 'Concurrent product modification detected: bundle mapping mismatch for product %', v_prod_uuid;
      END IF;
    ELSIF v_prod.type = 'digital_ebook' THEN
      IF v_snap IS NULL OR jsonb_typeof(v_snap) <> 'array' OR jsonb_array_length(v_snap) <> 1 THEN
        RAISE EXCEPTION 'Concurrent product modification detected: ebook snapshot required for product %', v_prod_uuid;
      END IF;
      PERFORM 1
      FROM public.ebooks e
      WHERE e.product_id = v_prod_uuid
        AND e.is_active = true
        AND e.id = ((v_snap->0)->>'ebook_id')::uuid
        AND e.slug = ((v_snap->0)->>'slug')
        AND e.title = ((v_snap->0)->>'title')
        AND COALESCE(e.version, '') = COALESCE((v_snap->0)->>'version', '')
      FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Concurrent product modification detected: ebook mapping mismatch for product %', v_prod_uuid;
      END IF;
    END IF;

    v_calc_subtotal := v_calc_subtotal + v_line_total;

    INSERT INTO public.order_items (
      order_id, product_id, product_slug, product_name, product_type,
      option_name, option_id, option_price_delta,
      is_addon, parent_product_id, addon_id, original_unit_price,
      unit_price, quantity, line_total, bundle_snapshot, fulfillment_status
    ) VALUES (
      v_order_id, v_prod_uuid, v_db_slug, v_db_name, v_prod.type,
      NULLIF(btrim(COALESCE(v_item->>'option_name', '')), ''),
      v_option_id,
      v_option_delta,
      v_is_addon,
      v_parent_product_id,
      v_addon_id,
      COALESCE(v_original_unit_price, v_effective_price),
      v_unit_price, v_quantity, v_line_total, v_snap, 'pending'
    );
  END LOOP;

  -- 궁합 리포트(requires_partner_info = true) 포함 시 상대방 정보 필수 검증
  IF v_requires_partner_any THEN
    IF p_partner_info IS NULL
       OR jsonb_typeof(p_partner_info) <> 'object'
       OR NULLIF(btrim(COALESCE(p_partner_info->>'birthDate', p_partner_info->>'partnerBirthDate', '')), '') IS NULL THEN
      RAISE EXCEPTION 'Partner birth info is required for compatibility report orders';
    END IF;
  END IF;

  IF v_has_physical THEN
    SELECT
      COALESCE(physical_sales_enabled, false),
      COALESCE(shipping_base_fee, 3000),
      COALESCE(free_shipping_threshold, 50000),
      COALESCE(free_shipping_enabled, true),
      shipping_notice
    INTO
      v_settings_physical_enabled,
      v_settings_base_fee,
      v_settings_free_threshold,
      v_settings_free_enabled,
      v_settings_shipping_notice
    FROM public.settings
    ORDER BY created_at DESC
    LIMIT 1;

    IF NOT FOUND OR v_settings_physical_enabled IS NOT TRUE THEN
      RAISE EXCEPTION 'Physical product sales are currently disabled';
    END IF;

    v_clean_receiver_name := NULLIF(btrim(COALESCE(p_receiver_name, '')), '');
    v_clean_receiver_phone := regexp_replace(COALESCE(p_receiver_phone, ''), '[^0-9]', '', 'g');
    v_clean_zipcode := regexp_replace(COALESCE(p_zipcode, ''), '\s+', '', 'g');
    v_clean_address := NULLIF(btrim(COALESCE(p_address, '')), '');
    v_clean_detail_address := NULLIF(btrim(COALESCE(p_detail_address, '')), '');
    v_clean_delivery_note := NULLIF(btrim(COALESCE(p_delivery_note, '')), '');

    IF v_clean_receiver_name IS NULL
       OR length(v_clean_receiver_phone) < 9
       OR length(v_clean_receiver_phone) > 12
       OR v_clean_zipcode !~ '^[0-9]{5}$'
       OR v_clean_address IS NULL THEN
      RAISE EXCEPTION 'Valid shipping address (receiver_name, receiver_phone, 5-digit zipcode, address) is required for physical orders';
    END IF;

    IF v_clean_zipcode ~ '^(63[0-9]{3}|402[0-9]{2})$'
       OR v_clean_address ~ '(제주|울릉|도서산간)' THEN
      RAISE EXCEPTION 'Jeju and remote island shipping areas are not currently supported';
    END IF;

    IF v_settings_free_enabled AND v_calc_subtotal >= v_settings_free_threshold THEN
      v_expected_shipping_fee := 0;
    ELSE
      v_expected_shipping_fee := GREATEST(0, v_settings_base_fee);
    END IF;

    IF p_shipping_fee IS DISTINCT FROM v_expected_shipping_fee THEN
      RAISE EXCEPTION 'Shipping fee mismatch: expected %, got %', v_expected_shipping_fee, p_shipping_fee;
    END IF;

    UPDATE public.orders
    SET receiver_name = v_clean_receiver_name,
        receiver_phone = v_clean_receiver_phone,
        zipcode = v_clean_zipcode,
        address = v_clean_address,
        detail_address = v_clean_detail_address,
        delivery_note = v_clean_delivery_note,
        shipping_status = 'pending',
        shipping_policy_snapshot = jsonb_build_object(
          'baseFee', v_settings_base_fee,
          'freeShippingThreshold', v_settings_free_threshold,
          'freeShippingEnabled', v_settings_free_enabled,
          'appliedShippingFee', v_expected_shipping_fee,
          'orderSubtotal', v_calc_subtotal,
          'physicalSubtotal', v_physical_subtotal,
          'notice', v_settings_shipping_notice
        )
    WHERE id = v_order_id;
  ELSE
    IF p_shipping_fee <> 0 THEN
      RAISE EXCEPTION 'Digital-only order must have zero shipping_fee (got %)', p_shipping_fee;
    END IF;
  END IF;

  IF v_calc_subtotal IS DISTINCT FROM p_subtotal_amount
     OR (v_calc_subtotal + p_shipping_fee - p_discount_amount) IS DISTINCT FROM p_total_amount THEN
    RAISE EXCEPTION 'Concurrent product modification detected: order total mismatch';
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
$function$;

REVOKE ALL ON FUNCTION public.prepare_order_v2(
  text, text, text, uuid, text, text, text, text, text,
  integer, integer, integer, integer, boolean,
  text, text, text, text, text, text, text, jsonb, text, text, text, jsonb,
  text, text, text, text, text, text, text, text, text, text, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.prepare_order_v2(
  text, text, text, uuid, text, text, text, text, text,
  integer, integer, integer, integer, boolean,
  text, text, text, text, text, text, text, jsonb, text, text, text, jsonb,
  text, text, text, text, text, text, text, text, text, text, text
) TO service_role;

COMMIT;
