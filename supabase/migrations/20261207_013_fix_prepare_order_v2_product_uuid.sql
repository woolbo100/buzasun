-- Migration: Fix orders.product_id uuid cast in prepare_order_v2 (2026-12-07)
-- Preserves function signature, SECURITY DEFINER, search_path='', and service_role-only permissions.

-- ============================================================================
DROP FUNCTION IF EXISTS public.prepare_order_v2(text, text, text, uuid, text, text, text, text, text, integer, integer, integer, integer, boolean, text, text, text, text, text, text, text, jsonb, text, text, text, jsonb, text, text, text, text, text);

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
  p_bank_payment_notice text DEFAULT NULL,
  p_receiver_name text DEFAULT NULL,
  p_receiver_phone text DEFAULT NULL,
  p_zipcode text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_detail_address text DEFAULT NULL,
  p_delivery_note text DEFAULT NULL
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
  v_physical_subtotal integer := 0;
  v_has_physical boolean := false;
  v_prod public.products%ROWTYPE;
  v_ebook public.ebooks%ROWTYPE;
  v_unit_price integer;
  v_effective_price integer;
  v_quantity integer;
  v_line_total integer;
  v_prod_uuid uuid;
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
  v_settings_notice text;
  v_expected_shipping_fee integer := 0;
  v_clean_receiver_name text;
  v_clean_receiver_phone text;
  v_clean_zipcode text;
  v_clean_address text;
  v_clean_detail_address text;
  v_clean_delivery_note text;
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

    v_effective_price := public.effective_product_price(
      v_prod.price,
      v_prod.sale_price,
      v_prod.is_sale_active,
      v_prod.sale_start_at,
      v_prod.sale_end_at,
      now()
    );

    IF v_effective_price IS NULL OR v_effective_price <= 0
       OR v_unit_price IS NULL OR v_unit_price IS DISTINCT FROM v_effective_price
       OR v_quantity IS NULL OR v_quantity <= 0
       OR v_line_total IS NULL OR v_line_total IS DISTINCT FROM (v_effective_price * v_quantity) THEN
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
    SELECT
      physical_sales_enabled,
      shipping_base_fee,
      free_shipping_threshold,
      free_shipping_enabled,
      shipping_notice
    INTO
      v_settings_physical_enabled,
      v_settings_base_fee,
      v_settings_free_threshold,
      v_settings_free_enabled,
      v_settings_notice
    FROM public.settings
    ORDER BY created_at DESC
    LIMIT 1
    FOR SHARE;

    IF NOT FOUND OR v_settings_physical_enabled IS NOT TRUE THEN
      RAISE EXCEPTION 'Physical product sales are currently disabled';
    END IF;

    v_clean_receiver_name := NULLIF(btrim(COALESCE(p_receiver_name, '')), '');
    v_clean_receiver_phone := NULLIF(btrim(COALESCE(p_receiver_phone, '')), '');
    v_clean_zipcode := NULLIF(btrim(COALESCE(p_zipcode, '')), '');
    v_clean_address := NULLIF(btrim(COALESCE(p_address, '')), '');
    v_clean_detail_address := NULLIF(btrim(COALESCE(p_detail_address, '')), '');
    v_clean_delivery_note := NULLIF(btrim(COALESCE(p_delivery_note, '')), '');

    IF v_clean_receiver_name IS NULL OR v_clean_zipcode IS NULL OR v_clean_address IS NULL THEN
      RAISE EXCEPTION 'Shipping address (receiver_name, zipcode, address) is required for physical orders';
    END IF;

    IF v_clean_zipcode ~ '^(63[0-9]{3}|402[0-9]{2})$'
       OR v_clean_address ~ '(제주|울릉|도서산간)' THEN
      RAISE EXCEPTION 'Remote/Jeju area shipping is currently unavailable until regional shipping policy is finalized';
    END IF;

    IF v_settings_base_fee < 0 OR v_settings_free_threshold < 0 THEN
      RAISE EXCEPTION 'Invalid shipping policy configuration';
    END IF;

    v_expected_shipping_fee := public.calculate_shipping_fee(
      v_physical_subtotal,
      v_settings_base_fee,
      v_settings_free_threshold,
      v_settings_free_enabled
    );

    IF p_shipping_fee IS DISTINCT FROM v_expected_shipping_fee THEN
      RAISE EXCEPTION 'Shipping fee mismatch (expected %, got %)', v_expected_shipping_fee, p_shipping_fee;
    END IF;

    UPDATE public.orders
    SET
      receiver_name = v_clean_receiver_name,
      receiver_phone = COALESCE(v_clean_receiver_phone, NULLIF(btrim(COALESCE(p_customer_phone, '')), '')),
      zipcode = v_clean_zipcode,
      address = v_clean_address,
      detail_address = v_clean_detail_address,
      delivery_note = v_clean_delivery_note,
      shipping_status = 'pending',
      shipping_policy_snapshot = jsonb_build_object(
        'physical_sales_enabled', v_settings_physical_enabled,
        'shipping_base_fee', v_settings_base_fee,
        'free_shipping_threshold', v_settings_free_threshold,
        'free_shipping_enabled', v_settings_free_enabled,
        'shipping_notice', v_settings_notice,
        'physical_subtotal', v_physical_subtotal,
        'applied_shipping_fee', v_expected_shipping_fee
      )
    WHERE id = v_order_id;
  ELSE
    IF p_shipping_fee <> 0 THEN
      RAISE EXCEPTION 'Digital-only order must have zero shipping fee';
    END IF;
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

REVOKE ALL ON FUNCTION public.prepare_order_v2(text, text, text, uuid, text, text, text, text, text, integer, integer, integer, integer, boolean, text, text, text, text, text, text, text, jsonb, text, text, text, jsonb, text, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_order_v2(text, text, text, uuid, text, text, text, text, text, integer, integer, integer, integer, boolean, text, text, text, text, text, text, text, jsonb, text, text, text, jsonb, text, text, text, text, text, text, text, text, text, text, text) TO service_role;
