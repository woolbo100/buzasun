-- ============================================================================
-- 백도화(baekdohwa) STEP 04-5: 무통장 입금 계좌 스냅샷·입금 확인 전용 RPC
-- 주의: 기존 적용 SQL을 수정하지 않고 신규 보완 마이그레이션으로 작성.
-- 주의: 운영 DB 실행은 별도 승인 후 진행합니다.
-- ============================================================================
BEGIN;

-- 1. orders 테이블에 무통장 안내 문구 스냅샷 및 입금 확인 이력 컬럼 추가
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS bank_payment_notice text,
  ADD COLUMN IF NOT EXISTS deposit_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS deposit_confirmed_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS deposit_confirmed_amount integer,
  ADD COLUMN IF NOT EXISTS deposit_confirm_memo text;

-- 2. payments 테이블에 결제 채널 구분 및 은행 거래 참조번호 중복 방지 인덱스 추가
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS payment_channel text NOT NULL DEFAULT 'pg_portone',
  ADD COLUMN IF NOT EXISTS bank_reference text;

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS payments_payment_channel_check;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_payment_channel_check
  CHECK (payment_channel IN ('pg_portone', 'bank_transfer_manual'));

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS payments_channel_imp_uid_check;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_channel_imp_uid_check
  CHECK (
    (payment_channel = 'pg_portone' AND imp_uid IS NOT NULL AND btrim(imp_uid) <> '')
    OR
    (payment_channel = 'bank_transfer_manual' AND imp_uid IS NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_bank_reference
  ON public.payments (bank_reference)
  WHERE bank_reference IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_manual_order_paid
  ON public.payments (order_id)
  WHERE payment_channel = 'bank_transfer_manual' AND status = 'paid';

-- 3. prepare_order_v2 보완: 무통장 입금 시 계좌 스냅샷 및 입금자명 필수 저장
DROP FUNCTION IF EXISTS public.prepare_order_v2(
  text, text, text, uuid, text, text, text, text, text, integer, integer, integer, integer, boolean,
  text, text, text, text, text, text, text, jsonb, text, text, text, jsonb
);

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
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing_meta public.order_security_meta%ROWTYPE;
  v_existing_order public.orders%ROWTYPE;
  v_order_id uuid;
  v_item jsonb;
  v_item_count integer := 0;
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
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(v_snap) AS s
          WHERE (s->>'ebook_id')::uuid = e.id
        );

      IF v_snap_count = 0 OR v_db_bundle_count <> v_snap_count OR v_db_active_bundle_match <> v_snap_count THEN
        RAISE EXCEPTION 'Concurrent product modification detected: bundle mismatch for product %', v_prod_uuid;
      END IF;
    ELSIF v_prod.type = 'digital_ebook' THEN
      SELECT * INTO v_ebook
      FROM public.ebooks e
      WHERE e.product_id = v_prod_uuid AND e.is_active = true
      ORDER BY e.created_at ASC
      LIMIT 1
      FOR SHARE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Concurrent product modification detected: active ebook missing for product %', v_prod_uuid;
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

-- 4. 무통장 입금 승인 전용 원자적 RPC (service_role 전용)
DROP FUNCTION IF EXISTS public.confirm_bank_transfer_deposit(uuid, uuid, integer, text, text);

CREATE OR REPLACE FUNCTION public.confirm_bank_transfer_deposit(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_confirmed_amount integer,
  p_confirm_memo text DEFAULT NULL,
  p_bank_reference text DEFAULT NULL,
  p_confirmed_depositor_name text DEFAULT NULL,
  p_server_is_test boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_existing_payment public.payments%ROWTYPE;
  v_admin_role text;
  v_items_count integer;
  v_items_sum integer;
  v_clean_ref text;
  v_clean_memo text;
  v_clean_depositor text;
BEGIN
  IF p_order_id IS NULL OR p_admin_user_id IS NULL THEN
    RAISE EXCEPTION 'order_id and admin_user_id are required';
  END IF;
  IF p_confirmed_amount IS NULL OR p_confirmed_amount <= 0 THEN
    RAISE EXCEPTION 'confirmed_amount must be a positive integer';
  END IF;
  IF p_server_is_test IS NULL THEN
    RAISE EXCEPTION 'server_is_test must not be null';
  END IF;

  -- DB profiles 테이블에서 실제 관리자 권한 재검증
  SELECT role INTO v_admin_role FROM public.profiles WHERE id = p_admin_user_id;
  IF v_admin_role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Forbidden: user % is not an admin', p_admin_user_id;
  END IF;

  v_clean_ref := NULLIF(btrim(COALESCE(p_bank_reference, '')), '');
  v_clean_memo := NULLIF(btrim(COALESCE(p_confirm_memo, '')), '');
  v_clean_depositor := NULLIF(btrim(COALESCE(p_confirmed_depositor_name, '')), '');

  IF v_clean_depositor IS NULL THEN
    RAISE EXCEPTION 'confirmed_depositor_name is required';
  END IF;

  -- 1) 동일 주문 행 잠금
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;

  IF v_order.is_legacy IS TRUE THEN
    RAISE EXCEPTION 'Cannot confirm manual deposit for legacy order: %', p_order_id;
  END IF;
  IF v_order.payment_method IS DISTINCT FROM 'bank_transfer_manual' THEN
    RAISE EXCEPTION 'Only bank_transfer_manual orders can be manually confirmed (got %)', COALESCE(v_order.payment_method, 'NULL');
  END IF;
  IF v_order.payment_status IN ('환불완료', '취소완료')
     OR v_order.order_status IN ('cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Cannot confirm deposit for cancelled/refunded order: %', p_order_id;
  END IF;
  IF v_order.is_test IS NULL THEN
    RAISE EXCEPTION 'Order % has NULL is_test flag', p_order_id;
  END IF;
  IF v_order.is_test IS DISTINCT FROM p_server_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch for order %: expected %, got %', p_order_id, v_order.is_test, p_server_is_test;
  END IF;
  IF btrim(COALESCE(v_order.depositor_name, '')) IS DISTINCT FROM v_clean_depositor THEN
    RAISE EXCEPTION 'Depositor name mismatch: expected %, got %', COALESCE(v_order.depositor_name, 'NULL'), v_clean_depositor;
  END IF;

  -- 2) 이미 결제완료된 무통장 주문은 동일 금액·채널 기록이 있을 때만 멱등 반환
  IF v_order.payment_status = '결제완료' THEN
    IF v_order.order_status <> 'paid' THEN
      RAISE EXCEPTION 'Inconsistent paid state for order %', p_order_id;
    END IF;
    SELECT * INTO v_existing_payment
    FROM public.payments
    WHERE order_id = p_order_id
      AND payment_channel = 'bank_transfer_manual'
      AND status = 'paid'
    LIMIT 1;
    IF NOT FOUND OR v_existing_payment.amount IS DISTINCT FROM p_confirmed_amount THEN
      RAISE EXCEPTION 'Idempotency mismatch on already-paid bank order %', p_order_id;
    END IF;
    RETURN jsonb_build_object(
      'deduplicated', true,
      'order_id', v_order.id,
      'merchant_uid', v_order.merchant_uid,
      'payment_status', v_order.payment_status,
      'order_status', v_order.order_status
    );
  END IF;

  IF v_order.payment_status <> '결제대기' OR v_order.order_status <> 'pending' THEN
    RAISE EXCEPTION 'Invalid order status transition from (%, %) for order %', v_order.payment_status, v_order.order_status, p_order_id;
  END IF;

  -- 3) 주문 금액, 항목 합계, 실제 입금 금액 일치 검증
  SELECT count(*), COALESCE(SUM(line_total), 0)
  INTO v_items_count, v_items_sum
  FROM public.order_items
  WHERE order_id = p_order_id;

  IF v_items_count = 0 THEN
    RAISE EXCEPTION 'Order % has no order_items', p_order_id;
  END IF;
  IF v_items_sum IS DISTINCT FROM v_order.subtotal_amount
     OR v_order.total_amount IS DISTINCT FROM (v_order.subtotal_amount + v_order.shipping_fee - v_order.discount_amount) THEN
    RAISE EXCEPTION 'Order % amount consistency verification failed', p_order_id;
  END IF;
  IF v_order.total_amount IS DISTINCT FROM p_confirmed_amount THEN
    RAISE EXCEPTION 'Deposit amount mismatch: expected %, got %', v_order.total_amount, p_confirmed_amount;
  END IF;

  -- 전자책/번들 스냅샷 검증
  IF EXISTS (
    SELECT 1 FROM public.order_items oi
    WHERE oi.order_id = p_order_id
      AND (
        (oi.bundle_snapshot IS NULL AND oi.product_type IN ('digital_ebook', 'bundle', 'digital_bundle'))
        OR (oi.bundle_snapshot IS NOT NULL AND oi.product_type NOT IN ('digital_ebook', 'bundle', 'digital_bundle'))
        OR (oi.bundle_snapshot IS NOT NULL AND (
          jsonb_typeof(oi.bundle_snapshot) <> 'array'
          OR jsonb_array_length(oi.bundle_snapshot) = 0
          OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(oi.bundle_snapshot) AS s
            WHERE NULLIF(btrim(COALESCE(s->>'ebook_id', '')), '') IS NULL
               OR (s->>'ebook_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
               OR NOT EXISTS (SELECT 1 FROM public.ebooks e WHERE e.id = (s->>'ebook_id')::uuid)
          )
        ))
      )
  ) THEN
    RAISE EXCEPTION 'Missing or invalid ebook/bundle snapshot in order %', p_order_id;
  END IF;

  -- 4) 무통장 입금 확인 기록 생성 (imp_uid=NULL, payment_channel='bank_transfer_manual')
  INSERT INTO public.payments (
    order_id, imp_uid, merchant_uid, pg_provider, pay_method, payment_channel,
    bank_reference, status, amount, verified_at, is_test, sanitized_payload
  ) VALUES (
    p_order_id,
    NULL,
    v_order.merchant_uid,
    'bank_transfer_manual',
    'bank_transfer_manual',
    'bank_transfer_manual',
    v_clean_ref,
    'paid',
    p_confirmed_amount,
    now(),
    v_order.is_test,
    jsonb_build_object(
      'channel', 'bank_transfer_manual',
      'confirmed_by', p_admin_user_id,
      'confirmed_amount', p_confirmed_amount,
      'depositor_name', v_order.depositor_name,
      'bank_reference', v_clean_ref
    )
  );

  -- 5) 주문 결제완료 처리
  PERFORM set_config('app.allow_payment_mutation', 'on', true);

  UPDATE public.orders
  SET payment_status = '결제완료',
      order_status = 'paid',
      deposit_confirmed_at = now(),
      deposit_confirmed_by = p_admin_user_id,
      deposit_confirmed_amount = p_confirmed_amount,
      deposit_confirm_memo = v_clean_memo,
      report_status = CASE
        WHEN EXISTS (SELECT 1 FROM public.order_items oi WHERE oi.order_id = p_order_id AND oi.product_type = 'digital_report')
        THEN COALESCE(NULLIF(btrim(report_status), ''), '접수완료')
        ELSE report_status
      END,
      updated_at = now()
  WHERE id = p_order_id;

  -- 6) 전자책·번들 제공 상태 ready 갱신 (리포트는 pending 유지)
  UPDATE public.order_items
  SET fulfillment_status = 'ready'
  WHERE order_id = p_order_id
    AND product_type IN ('digital_ebook', 'bundle', 'digital_bundle');

  -- 7) 구매 권한 부여 (스냅샷 기반 전자책 + 리포트 구매 사실)
  INSERT INTO public.user_entitlements (user_id, order_id, order_item_id, product_id, ebook_id, entitlement_type, status)
  SELECT v_order.user_id, v_order.id, oi.id, oi.product_id, (snap->>'ebook_id')::uuid, 'ebook', 'active'
  FROM public.order_items oi,
       jsonb_array_elements(oi.bundle_snapshot) AS snap
  WHERE oi.order_id = p_order_id
    AND oi.bundle_snapshot IS NOT NULL
  ON CONFLICT (order_item_id, entitlement_type, ebook_id) WHERE ebook_id IS NOT NULL DO NOTHING;

  INSERT INTO public.user_entitlements (user_id, order_id, order_item_id, product_id, ebook_id, entitlement_type, status)
  SELECT v_order.user_id, v_order.id, oi.id, oi.product_id, NULL, 'report', 'active'
  FROM public.order_items oi
  WHERE oi.order_id = p_order_id
    AND oi.product_type = 'digital_report'
  ON CONFLICT (order_item_id, entitlement_type) WHERE ebook_id IS NULL DO NOTHING;

  -- 8) 관리자 감사 로그 기록
  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, before_summary, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'bank_deposit_confirmed',
    'orders',
    p_order_id::text,
    jsonb_build_object(
      'payment_status', v_order.payment_status,
      'order_status', v_order.order_status
    ),
    jsonb_build_object(
      'merchant_uid', v_order.merchant_uid,
      'payment_status', '결제완료',
      'order_status', 'paid',
      'confirmed_amount', p_confirmed_amount,
      'depositor_name', v_order.depositor_name,
      'bank_reference', v_clean_ref,
      'is_test', v_order.is_test
    ),
    v_clean_memo
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'order_id', v_order.id,
    'merchant_uid', v_order.merchant_uid,
    'payment_status', '결제완료',
    'order_status', 'paid'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.prepare_order_v2(
  text, text, text, uuid, text, text, text, text, text, integer, integer, integer, integer, boolean,
  text, text, text, text, text, text, text, jsonb, text, text, text, jsonb,
  text, text, text, text, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.prepare_order_v2(
  text, text, text, uuid, text, text, text, text, text, integer, integer, integer, integer, boolean,
  text, text, text, text, text, text, text, jsonb, text, text, text, jsonb,
  text, text, text, text, text
) TO service_role;

REVOKE ALL ON FUNCTION public.confirm_bank_transfer_deposit(uuid, uuid, integer, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_bank_transfer_deposit(uuid, uuid, integer, text, text, text, boolean) TO service_role;

COMMIT;
