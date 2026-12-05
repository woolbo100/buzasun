-- ============================================================================
-- 백도화(baekdohwa) STEP 04-4: PortOne V1 웹훅 이벤트 상태·잠금 토큰·실제 취소 검증
-- 주의: 운영 DB 실행은 별도 승인 후 진행합니다.
-- ============================================================================
BEGIN;

ALTER TABLE public.payment_webhook_events
  ADD COLUMN IF NOT EXISTS processing_status text NOT NULL DEFAULT 'processing',
  ADD COLUMN IF NOT EXISTS claim_token uuid,
  ADD COLUMN IF NOT EXISTS locked_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS verified_cancel boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS verified_cancel_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 기존 이벤트 데이터가 있는 경우 processed=true 이벤트가 processing으로 오분류되지 않도록 백필
UPDATE public.payment_webhook_events
SET processing_status = 'completed'
WHERE processed = true AND processing_status = 'processing';

UPDATE public.payment_webhook_events
SET processing_status = 'failed'
WHERE processed = false AND error_message IS NOT NULL AND processing_status = 'processing';

ALTER TABLE public.payment_webhook_events
  DROP CONSTRAINT IF EXISTS payment_webhook_events_processing_status_check;
ALTER TABLE public.payment_webhook_events
  ADD CONSTRAINT payment_webhook_events_processing_status_check
  CHECK (processing_status IN ('processing', 'completed', 'failed'));

CREATE INDEX IF NOT EXISTS idx_webhook_imp_uid_verified_cancel
  ON public.payment_webhook_events (imp_uid, verified_cancel)
  WHERE verified_cancel = true;

-- 원자적 웹훅 이벤트 선점 RPC (claim_token 발급으로 이전 작업의 지연 덮어쓰기 방지)
CREATE OR REPLACE FUNCTION public.claim_payment_webhook_event(
  p_imp_uid text,
  p_merchant_uid text,
  p_status text,
  p_payload_hash text,
  p_sanitized_payload jsonb,
  p_stale_lock_seconds integer DEFAULT 120
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.payment_webhook_events%ROWTYPE;
  v_inserted_id uuid;
  v_claim_token uuid;
  v_attempt_count integer;
  v_has_verified_cancel boolean := false;
BEGIN
  IF p_payload_hash IS NULL OR btrim(p_payload_hash) = '' THEN
    RAISE EXCEPTION 'payload_hash is required';
  END IF;

  v_claim_token := gen_random_uuid();

  INSERT INTO public.payment_webhook_events (
    imp_uid, merchant_uid, status, payload_hash, sanitized_payload,
    processing_status, processed, claim_token, locked_at, attempt_count
  )
  VALUES (
    NULLIF(btrim(COALESCE(p_imp_uid, '')), ''),
    NULLIF(btrim(COALESCE(p_merchant_uid, '')), ''),
    NULLIF(btrim(COALESCE(p_status, '')), ''),
    p_payload_hash,
    COALESCE(p_sanitized_payload, '{}'::jsonb),
    'processing',
    false,
    v_claim_token,
    now(),
    1
  )
  ON CONFLICT (payload_hash) DO NOTHING
  RETURNING id, attempt_count INTO v_inserted_id, v_attempt_count;

  IF v_inserted_id IS NULL THEN
    SELECT * INTO v_row
    FROM public.payment_webhook_events
    WHERE payload_hash = p_payload_hash
    FOR UPDATE;

    IF v_row.processing_status = 'completed' THEN
      RETURN jsonb_build_object('action', 'skip_completed', 'event_id', v_row.id);
    END IF;

    IF v_row.processing_status = 'processing'
       AND v_row.locked_at > now() - make_interval(secs => GREATEST(30, COALESCE(p_stale_lock_seconds, 120))) THEN
      RETURN jsonb_build_object('action', 'skip_in_progress', 'event_id', v_row.id);
    END IF;

    v_attempt_count := v_row.attempt_count + 1;
    UPDATE public.payment_webhook_events
    SET processing_status = 'processing',
        processed = false,
        claim_token = v_claim_token,
        locked_at = now(),
        attempt_count = v_attempt_count,
        error_message = NULL,
        updated_at = now()
    WHERE id = v_row.id;

    v_inserted_id := v_row.id;
  END IF;

  -- PortOne API 재조회로 실제 취소가 검증된(verified_cancel = true) 이력만 조회
  IF p_imp_uid IS NOT NULL AND btrim(p_imp_uid) <> '' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.payment_webhook_events
      WHERE imp_uid = btrim(p_imp_uid)
        AND verified_cancel = true
    ) INTO v_has_verified_cancel;
  END IF;

  RETURN jsonb_build_object(
    'action', 'process',
    'event_id', v_inserted_id,
    'claim_token', v_claim_token,
    'attempt_count', v_attempt_count,
    'has_verified_cancel', v_has_verified_cancel
  );
END;
$$;

-- claim_token이 일치하는 현재 처리 중 작업만 결과 갱신 (실제 취소 검증 시 동일 orders 행을 먼저 FOR UPDATE 잠금해 교착 방지 및 직렬화)
DROP FUNCTION IF EXISTS public.finish_payment_webhook_event(uuid, uuid, text, text, boolean);

CREATE OR REPLACE FUNCTION public.finish_payment_webhook_event(
  p_event_id uuid,
  p_claim_token uuid,
  p_processing_status text,
  p_error_message text DEFAULT NULL,
  p_verified_cancel boolean DEFAULT false,
  p_order_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated integer;
  v_order_payment_status text;
  v_order_merchant_uid text;
  v_event_merchant_uid text;
  v_order_already_paid boolean := false;
BEGIN
  IF p_processing_status NOT IN ('completed', 'failed') THEN
    RAISE EXCEPTION 'Invalid processing_status: %', p_processing_status;
  END IF;
  IF p_claim_token IS NULL THEN
    RAISE EXCEPTION 'claim_token is required';
  END IF;

  -- apply_verified_payment와 동일한 잠금 순서(orders -> payment_webhook_events) 유지
  IF p_verified_cancel IS TRUE THEN
    IF p_order_id IS NULL THEN
      RAISE EXCEPTION 'order_id is required when verified_cancel is true';
    END IF;

    SELECT merchant_uid INTO v_event_merchant_uid
    FROM public.payment_webhook_events
    WHERE id = p_event_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Webhook event not found: %', p_event_id;
    END IF;

    SELECT payment_status, merchant_uid INTO v_order_payment_status, v_order_merchant_uid
    FROM public.orders
    WHERE id = p_order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order not found for verified_cancel: %', p_order_id;
    END IF;
    IF v_order_merchant_uid IS DISTINCT FROM v_event_merchant_uid THEN
      RAISE EXCEPTION 'merchant_uid mismatch for verified_cancel: order %, event %', v_order_merchant_uid, v_event_merchant_uid;
    END IF;

    IF v_order_payment_status = '결제완료' THEN
      v_order_already_paid := true;
    END IF;
  END IF;

  UPDATE public.payment_webhook_events
  SET processing_status = p_processing_status,
      processed = (p_processing_status = 'completed'),
      processed_at = CASE WHEN p_processing_status = 'completed' THEN now() ELSE processed_at END,
      error_message = p_error_message,
      verified_cancel = CASE WHEN p_verified_cancel IS TRUE THEN true ELSE verified_cancel END,
      verified_cancel_at = CASE WHEN p_verified_cancel IS TRUE THEN COALESCE(verified_cancel_at, now()) ELSE verified_cancel_at END,
      updated_at = now()
  WHERE id = p_event_id
    AND processing_status = 'processing'
    AND claim_token = p_claim_token;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN jsonb_build_object(
    'updated', (v_updated > 0),
    'stale_claim', (v_updated = 0),
    'order_already_paid', v_order_already_paid
  );
END;
$$;

-- apply_verified_payment 내부에도 verified_cancel 동시성 차단 보강 (브라우저/웹훅 공통 보호)
CREATE OR REPLACE FUNCTION public.apply_verified_payment(
  p_order_id uuid,
  p_imp_uid text,
  p_merchant_uid text,
  p_pg_provider text,
  p_pay_method text,
  p_paid_amount integer,
  p_is_test boolean,
  p_sanitized_payload jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_existing_payment public.payments%ROWTYPE;
  v_inserted_payment_id uuid;
  v_items_count integer;
  v_items_sum integer;
BEGIN
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'order_id must not be null';
  END IF;
  IF p_imp_uid IS NULL OR btrim(p_imp_uid) = ''
     OR p_merchant_uid IS NULL OR btrim(p_merchant_uid) = '' THEN
    RAISE EXCEPTION 'imp_uid and merchant_uid must not be null or empty';
  END IF;
  IF p_pg_provider IS NULL OR btrim(p_pg_provider) = '' THEN
    RAISE EXCEPTION 'pg_provider must not be null or empty';
  END IF;
  IF p_pay_method IS NULL OR p_pay_method NOT IN ('card', 'easy_pay') THEN
    RAISE EXCEPTION 'Invalid pay_method: %', COALESCE(p_pay_method, 'NULL');
  END IF;
  IF p_paid_amount IS NULL OR p_paid_amount <= 0 THEN
    RAISE EXCEPTION 'paid_amount must be a positive integer';
  END IF;
  IF p_is_test IS NULL THEN
    RAISE EXCEPTION 'is_test must not be null';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;

  IF v_order.is_legacy IS TRUE THEN
    RAISE EXCEPTION 'Cannot confirm payment for legacy order: %', p_order_id;
  END IF;
  IF v_order.payment_status IN ('환불완료', '취소완료')
     OR v_order.order_status IN ('cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Cannot confirm payment for cancelled/refunded order: %', p_order_id;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.payment_webhook_events
    WHERE imp_uid = p_imp_uid AND verified_cancel = true
  ) THEN
    RAISE EXCEPTION 'Cannot confirm payment after verified cancellation for imp_uid %', p_imp_uid;
  END IF;
  IF v_order.payment_method IS NULL OR v_order.payment_method = 'bank_transfer_manual' THEN
    RAISE EXCEPTION 'Cannot confirm card/easy_pay payment for order with payment_method=%', COALESCE(v_order.payment_method, 'NULL');
  END IF;
  IF v_order.payment_method = 'easy_pay' AND p_pay_method <> 'easy_pay' THEN
    RAISE EXCEPTION 'Payment method mismatch: order requires easy_pay, got %', p_pay_method;
  END IF;
  IF v_order.payment_method = 'card' AND p_pay_method NOT IN ('card', 'easy_pay') THEN
    RAISE EXCEPTION 'Payment method mismatch: order requires card/easy_pay, got %', p_pay_method;
  END IF;

  IF v_order.merchant_uid IS DISTINCT FROM p_merchant_uid THEN
    RAISE EXCEPTION 'merchant_uid mismatch: expected %, got %', v_order.merchant_uid, p_merchant_uid;
  END IF;
  IF v_order.is_test IS NULL OR v_order.is_test IS DISTINCT FROM p_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch for order %: expected %, got %', p_order_id, v_order.is_test, p_is_test;
  END IF;

  SELECT * INTO v_existing_payment FROM public.payments WHERE imp_uid = p_imp_uid FOR UPDATE;
  IF FOUND THEN
    IF v_existing_payment.order_id <> p_order_id THEN
      RAISE EXCEPTION 'imp_uid % is already linked to another order %', p_imp_uid, v_existing_payment.order_id;
    END IF;
    IF v_existing_payment.status IN ('cancelled', 'partial_cancelled') THEN
      RAISE EXCEPTION 'Cannot overwrite cancelled/refunded payment %', p_imp_uid;
    END IF;
    IF v_existing_payment.is_test IS DISTINCT FROM p_is_test THEN
      RAISE EXCEPTION 'Test/live mode mismatch for existing payment %', p_imp_uid;
    END IF;
  END IF;

  IF v_order.payment_status = '결제완료' THEN
    IF v_order.order_status <> 'paid' THEN
      RAISE EXCEPTION 'Order % has inconsistent payment_status/order_status', p_order_id;
    END IF;
    SELECT * INTO v_existing_payment
    FROM public.payments
    WHERE order_id = p_order_id AND status = 'paid'
    LIMIT 1;
    IF NOT FOUND
       OR v_existing_payment.imp_uid IS DISTINCT FROM p_imp_uid
       OR v_existing_payment.merchant_uid IS DISTINCT FROM p_merchant_uid
       OR v_existing_payment.amount IS DISTINCT FROM p_paid_amount
       OR v_existing_payment.pay_method IS DISTINCT FROM p_pay_method
       OR v_existing_payment.is_test IS DISTINCT FROM p_is_test THEN
      RAISE EXCEPTION 'Idempotency mismatch on already-paid order %', p_order_id;
    END IF;
    RETURN;
  END IF;

  IF v_order.payment_status <> '결제대기' OR v_order.order_status <> 'pending' THEN
    RAISE EXCEPTION 'Invalid order status transition from (%, %) for order %', v_order.payment_status, v_order.order_status, p_order_id;
  END IF;

  IF v_order.subtotal_amount IS NULL OR v_order.shipping_fee IS NULL
     OR v_order.discount_amount IS NULL OR v_order.total_amount IS NULL THEN
    RAISE EXCEPTION 'Order % has NULL amount fields', p_order_id;
  END IF;
  IF v_order.total_amount IS DISTINCT FROM (v_order.subtotal_amount + v_order.shipping_fee - v_order.discount_amount) THEN
    RAISE EXCEPTION 'Order % amount formula inconsistency', p_order_id;
  END IF;

  SELECT count(*), COALESCE(SUM(line_total), 0)
  INTO v_items_count, v_items_sum
  FROM public.order_items
  WHERE order_id = p_order_id;

  IF v_items_count = 0 THEN
    RAISE EXCEPTION 'Order % has no order_items', p_order_id;
  END IF;
  IF v_items_sum IS DISTINCT FROM v_order.subtotal_amount THEN
    RAISE EXCEPTION 'order_items sum % does not match subtotal_amount %', v_items_sum, v_order.subtotal_amount;
  END IF;
  IF v_order.total_amount IS DISTINCT FROM p_paid_amount THEN
    RAISE EXCEPTION 'Amount mismatch: expected %, got %', v_order.total_amount, p_paid_amount;
  END IF;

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

  INSERT INTO public.payments (
    order_id, imp_uid, merchant_uid, pg_provider, pay_method, status, amount, verified_at, is_test, sanitized_payload
  )
  VALUES (
    p_order_id, p_imp_uid, p_merchant_uid, p_pg_provider, p_pay_method, 'paid', p_paid_amount, now(), p_is_test, p_sanitized_payload
  )
  ON CONFLICT (imp_uid) DO NOTHING
  RETURNING id INTO v_inserted_payment_id;

  IF v_inserted_payment_id IS NULL THEN
    SELECT * INTO v_existing_payment FROM public.payments WHERE imp_uid = p_imp_uid FOR UPDATE;
    IF v_existing_payment.order_id <> p_order_id THEN
      RAISE EXCEPTION 'Concurrent payment conflict: imp_uid % already claimed by order %', p_imp_uid, v_existing_payment.order_id;
    END IF;
    IF v_existing_payment.status IN ('cancelled', 'partial_cancelled') THEN
      RAISE EXCEPTION 'Cannot overwrite cancelled/refunded payment %', p_imp_uid;
    END IF;
    UPDATE public.payments
    SET status = 'paid',
        pg_provider = p_pg_provider,
        pay_method = p_pay_method,
        amount = p_paid_amount,
        is_test = p_is_test,
        sanitized_payload = p_sanitized_payload,
        verified_at = now(),
        updated_at = now()
    WHERE imp_uid = p_imp_uid AND order_id = p_order_id;
  END IF;

  PERFORM set_config('app.allow_payment_mutation', 'on', true);

  UPDATE public.orders
  SET payment_status = '결제완료',
      order_status = 'paid',
      payment_method = p_pay_method,
      is_test = p_is_test,
      report_status = CASE
        WHEN EXISTS (SELECT 1 FROM public.order_items oi WHERE oi.order_id = p_order_id AND oi.product_type = 'digital_report')
        THEN COALESCE(NULLIF(btrim(report_status), ''), '접수완료')
        ELSE report_status
      END,
      updated_at = now()
  WHERE id = p_order_id;

  UPDATE public.order_items
  SET fulfillment_status = 'ready'
  WHERE order_id = p_order_id
    AND product_type IN ('digital_ebook', 'bundle', 'digital_bundle');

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
END;
$$;

REVOKE ALL ON FUNCTION public.claim_payment_webhook_event(text, text, text, text, jsonb, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_payment_webhook_event(text, text, text, text, jsonb, integer) TO service_role;

REVOKE ALL ON FUNCTION public.finish_payment_webhook_event(uuid, uuid, text, text, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_payment_webhook_event(uuid, uuid, text, text, boolean, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.apply_verified_payment(uuid, text, text, text, text, integer, boolean, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_verified_payment(uuid, text, text, text, text, integer, boolean, jsonb) TO service_role;

COMMIT;
