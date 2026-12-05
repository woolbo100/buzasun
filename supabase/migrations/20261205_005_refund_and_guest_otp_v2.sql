-- ============================================================================
-- 백도화(baekdohwa) STEP 04-6: 취소·환불, 구매 권한 회수 및 비회원 OTP 주문 복구
-- 주의: 기존 적용 SQL을 수정하지 않고 신규 보완 마이그레이션으로 작성.
-- 주의: 운영 DB 실행은 별도 승인 후 진행합니다.
-- ============================================================================
BEGIN;

-- 1. orders 테이블 환불·취소 추적 컬럼 추가
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS refund_status text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS refund_reason text,
  ADD COLUMN IF NOT EXISTS refund_amount integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS refund_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS refund_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS refund_processed_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS refund_bank_reference text;

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_refund_status_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_refund_status_check
  CHECK (refund_status IN ('none', 'requested', 'processing', 'partial_review_required', 'completed', 'failed_needs_review'));

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_refund_amount_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_refund_amount_check
  CHECK (refund_amount >= 0);

-- 2. payments 테이블 취소·환불 추적 컬럼 및 은행 환불 참조번호 중복 방지
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS cancel_reason text,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS refund_bank_reference text,
  ADD COLUMN IF NOT EXISTS cancel_request_id text;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_refund_bank_reference
  ON public.payments (refund_bank_reference)
  WHERE refund_bank_reference IS NOT NULL;

-- 3. user_entitlements 상태 제약 보완 (부분 취소 보류용 suspended 추가)
ALTER TABLE public.user_entitlements
  DROP CONSTRAINT IF EXISTS user_entitlements_status_check;
ALTER TABLE public.user_entitlements
  ADD CONSTRAINT user_entitlements_status_check
  CHECK (status IN ('active', 'suspended', 'revoked'));

-- 4. 비회원 OTP 접근 토큰 만료시간 및 광역(이메일·IP·주문) 원자적 레이트 리밋 테이블
ALTER TABLE public.guest_order_verifications
  ADD COLUMN IF NOT EXISTS access_token_expires_at timestamptz;

ALTER TABLE public.guest_order_verifications
  DROP CONSTRAINT IF EXISTS guest_order_verifications_attempts_check;
ALTER TABLE public.guest_order_verifications
  ADD CONSTRAINT guest_order_verifications_attempts_check
  CHECK (attempts >= 0);

ALTER TABLE public.guest_otp_rate_limits
  DROP CONSTRAINT IF EXISTS guest_otp_rate_limits_failed_attempts_check;
ALTER TABLE public.guest_otp_rate_limits
  ADD CONSTRAINT guest_otp_rate_limits_failed_attempts_check
  CHECK (failed_attempts >= 0);

CREATE TABLE IF NOT EXISTS public.guest_otp_scope_rate_limits (
  scope_type text NOT NULL CHECK (scope_type IN ('email', 'ip', 'order', 'email_issue', 'ip_issue', 'email_verify', 'ip_verify')),
  scope_key text NOT NULL,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope_type, scope_key)
);

REVOKE ALL ON TABLE public.guest_otp_scope_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.guest_otp_scope_rate_limits TO service_role;
ALTER TABLE public.guest_otp_scope_rate_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "guest_otp_scope_rl_admin_select" ON public.guest_otp_scope_rate_limits;
CREATE POLICY "guest_otp_scope_rl_admin_select"
  ON public.guest_otp_scope_rate_limits FOR SELECT TO authenticated
  USING (public.is_admin());

-- ============================================================================
-- 5. 미입금 주문 취소 RPC (service_role 전용)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.cancel_unpaid_order(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_reason text,
  p_server_is_test boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_clean_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_is_admin boolean := false;
BEGIN
  IF p_order_id IS NULL OR p_admin_user_id IS NULL THEN
    RAISE EXCEPTION 'order_id and admin_user_id are required';
  END IF;
  IF p_server_is_test IS NULL THEN
    RAISE EXCEPTION 'server_is_test is required';
  END IF;
  IF v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'cancel reason is required';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;
  IF v_order.is_legacy IS TRUE THEN
    RAISE EXCEPTION 'Cannot cancel legacy order: %', p_order_id;
  END IF;
  IF v_order.is_test IS DISTINCT FROM p_server_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch for order %', p_order_id;
  END IF;

  IF v_order.payment_status = '취소완료' AND v_order.order_status = 'cancelled' THEN
    RETURN jsonb_build_object(
      'order_id', v_order.id,
      'merchant_uid', v_order.merchant_uid,
      'payment_status', v_order.payment_status,
      'order_status', v_order.order_status,
      'idempotent', true
    );
  END IF;

  IF v_order.payment_status NOT IN ('결제대기', '결제실패') OR v_order.order_status <> 'pending' THEN
    RAISE EXCEPTION 'Only unpaid pending orders can be cancelled (got % / %)', v_order.payment_status, v_order.order_status;
  END IF;

  IF EXISTS (SELECT 1 FROM public.payments WHERE order_id = p_order_id AND status = 'paid') THEN
    RAISE EXCEPTION 'Order % already has a paid payment record', p_order_id;
  END IF;

  UPDATE public.orders
  SET payment_status = '취소완료',
      order_status = 'cancelled',
      refund_status = 'completed',
      refund_reason = v_clean_reason,
      refund_amount = 0,
      refund_completed_at = now(),
      refund_processed_by = p_admin_user_id,
      updated_at = now()
  WHERE id = p_order_id;

  UPDATE public.order_items
  SET fulfillment_status = 'revoked'
  WHERE order_id = p_order_id AND fulfillment_status <> 'revoked';

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, before_summary, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'unpaid_order_cancelled',
    'orders',
    p_order_id::text,
    jsonb_build_object('payment_status', v_order.payment_status, 'order_status', v_order.order_status),
    jsonb_build_object('payment_status', '취소완료', 'order_status', 'cancelled', 'refund_status', 'completed'),
    v_clean_reason
  );

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'merchant_uid', v_order.merchant_uid,
    'payment_status', '취소완료',
    'order_status', 'cancelled',
    'idempotent', false
  );
END;
$$;

-- ============================================================================
-- 6. PG 환불 요청 잠금 및 진행 상태 기록 RPC (service_role 전용)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.begin_pg_refund_request(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_reason text,
  p_server_is_test boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_clean_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_is_admin boolean := false;
  v_req_id text := gen_random_uuid()::text;
BEGIN
  IF p_order_id IS NULL OR p_admin_user_id IS NULL THEN
    RAISE EXCEPTION 'order_id and admin_user_id are required';
  END IF;
  IF p_server_is_test IS NULL THEN
    RAISE EXCEPTION 'server_is_test is required';
  END IF;
  IF v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'refund reason is required';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;
  IF v_order.is_legacy IS TRUE THEN
    RAISE EXCEPTION 'Cannot refund legacy order: %', p_order_id;
  END IF;
  IF v_order.is_test IS DISTINCT FROM p_server_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch for order %', p_order_id;
  END IF;
  IF v_order.payment_method NOT IN ('card', 'easy_pay') THEN
    RAISE EXCEPTION 'Only PG orders can use PG refund (got %)', COALESCE(v_order.payment_method, 'NULL');
  END IF;
  IF v_order.payment_status = '환불완료' OR v_order.order_status = 'refunded' THEN
    RAISE EXCEPTION 'Order % is already refunded', p_order_id;
  END IF;
  IF v_order.payment_status <> '결제완료' OR v_order.order_status NOT IN ('paid', 'preparing', 'shipped', 'delivered') THEN
    RAISE EXCEPTION 'Order % is not in paid/fulfilled state (% / %)', p_order_id, v_order.payment_status, v_order.order_status;
  END IF;
  IF v_order.refund_status IN ('processing', 'failed_needs_review') THEN
    RAISE EXCEPTION 'Order % refund_status is %; reconcile with PG before requesting new cancel', p_order_id, v_order.refund_status;
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE order_id = p_order_id
    AND payment_channel = 'pg_portone'
    AND status IN ('paid', 'partial_cancelled')
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND OR v_payment.imp_uid IS NULL OR btrim(v_payment.imp_uid) = '' THEN
    RAISE EXCEPTION 'Verified PG payment with imp_uid not found for order %', p_order_id;
  END IF;

  UPDATE public.orders
  SET refund_status = 'processing',
      refund_reason = v_clean_reason,
      refund_requested_at = COALESCE(refund_requested_at, now()),
      refund_processed_by = p_admin_user_id,
      updated_at = now()
  WHERE id = p_order_id;

  UPDATE public.payments
  SET cancel_request_id = v_req_id,
      updated_at = now()
  WHERE id = v_payment.id;

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, before_summary, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'pg_refund_requested',
    'orders',
    p_order_id::text,
    jsonb_build_object('refund_status', v_order.refund_status, 'imp_uid', v_payment.imp_uid),
    jsonb_build_object('refund_status', 'processing', 'cancel_request_id', v_req_id),
    v_clean_reason
  );

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'merchant_uid', v_order.merchant_uid,
    'payment_id', v_payment.id,
    'imp_uid', v_payment.imp_uid,
    'amount', v_payment.amount,
    'cancelled_amount', v_payment.cancelled_amount,
    'cancelable_amount', v_payment.amount - v_payment.cancelled_amount,
    'cancel_request_id', v_req_id
  );
END;
$$;

-- ============================================================================
-- 7. 검증된 PG 취소·환불 반영 및 구매 권한 회수 RPC (관리자·웹훅 공용, service_role 전용)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.apply_verified_refund(
  p_order_id uuid,
  p_imp_uid text,
  p_cancelled_amount integer,
  p_total_amount integer,
  p_is_partial boolean,
  p_reason text,
  p_admin_user_id uuid,
  p_sanitized_payload jsonb,
  p_source text DEFAULT 'admin',
  p_cancel_request_id text DEFAULT NULL,
  p_is_test boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_clean_reason text := COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'PG 결제 취소 확인');
  v_revoked_count integer := 0;
BEGIN
  IF p_order_id IS NULL OR p_imp_uid IS NULL OR btrim(p_imp_uid) = '' THEN
    RAISE EXCEPTION 'order_id and imp_uid are required';
  END IF;
  IF p_is_partial IS NULL THEN
    RAISE EXCEPTION 'p_is_partial is required';
  END IF;
  IF p_is_test IS NULL THEN
    RAISE EXCEPTION 'p_is_test is required';
  END IF;
  IF p_cancelled_amount IS NULL OR p_total_amount IS NULL OR p_total_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid total_amount: %', p_total_amount;
  END IF;
  IF p_is_partial IS FALSE AND p_cancelled_amount <> p_total_amount THEN
    RAISE EXCEPTION 'Full refund requires cancelled_amount (%) = total_amount (%)', p_cancelled_amount, p_total_amount;
  END IF;
  IF p_is_partial IS TRUE AND (p_cancelled_amount <= 0 OR p_cancelled_amount >= p_total_amount) THEN
    RAISE EXCEPTION 'Partial refund requires 0 < cancelled_amount (%) < total_amount (%)', p_cancelled_amount, p_total_amount;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;
  IF v_order.is_legacy IS TRUE THEN
    RAISE EXCEPTION 'Cannot refund legacy order: %', p_order_id;
  END IF;
  IF v_order.payment_method NOT IN ('card', 'easy_pay') THEN
    RAISE EXCEPTION 'Invalid payment_method for PG refund: %', COALESCE(v_order.payment_method, 'NULL');
  END IF;
  IF v_order.is_test IS DISTINCT FROM p_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch on order %', p_order_id;
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE order_id = p_order_id
    AND imp_uid = p_imp_uid
    AND payment_channel = 'pg_portone'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PG payment record not found for order % and imp_uid %', p_order_id, p_imp_uid;
  END IF;
  IF v_payment.amount <> p_total_amount OR v_payment.amount <> v_order.total_amount THEN
    RAISE EXCEPTION 'Payment amount mismatch: db_payment=%, db_order=%, pg=%', v_payment.amount, v_order.total_amount, p_total_amount;
  END IF;
  IF v_payment.is_test IS DISTINCT FROM p_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch on payment %', v_payment.id;
  END IF;

  -- 관리자 환불 요청은 반드시 cancel_request_id가 존재하고 현재 요청과 일치해야 함 (NULL 우회 및 지연 응답 차단)
  IF p_source = 'admin' THEN
    IF NULLIF(btrim(COALESCE(p_cancel_request_id, '')), '') IS NULL
       OR v_payment.cancel_request_id IS DISTINCT FROM btrim(p_cancel_request_id) THEN
      RAISE EXCEPTION 'Invalid or stale cancel_request_id: expected %, got %', COALESCE(v_payment.cancel_request_id, 'NULL'), COALESCE(p_cancel_request_id, 'NULL');
    END IF;
  END IF;

  -- 이미 전액 환불된 주문에 뒤늦은 부분 취소 웹훅이 도착해도 상태를 덮어쓰지 않고 보존
  IF v_order.payment_status = '환불완료' OR v_order.order_status = 'refunded' THEN
    IF p_is_partial THEN
      INSERT INTO public.admin_audit_logs (
        admin_user_id, action, target_table, target_id, after_summary, note
      ) VALUES (
        p_admin_user_id,
        'partial_cancel_ignored_after_full_refund',
        'orders',
        p_order_id::text,
        jsonb_build_object('cancelled_amount', p_cancelled_amount, 'source', p_source),
        v_clean_reason
      );
      RETURN jsonb_build_object(
        'order_id', v_order.id,
        'merchant_uid', v_order.merchant_uid,
        'payment_status', v_order.payment_status,
        'order_status', v_order.order_status,
        'refund_status', v_order.refund_status,
        'ignored', true,
        'reason', 'ALREADY_FULL_REFUNDED'
      );
    END IF;
    RETURN jsonb_build_object(
      'order_id', v_order.id,
      'merchant_uid', v_order.merchant_uid,
      'payment_status', v_order.payment_status,
      'order_status', v_order.order_status,
      'refund_status', v_order.refund_status,
      'idempotent', true
    );
  END IF;

  -- 기존 누적 취소 금액보다 작은 값으로 상태가 역행하지 않도록 차단
  IF p_cancelled_amount < v_payment.cancelled_amount THEN
    RAISE EXCEPTION 'Cancelled amount regression blocked: new=% < existing=%', p_cancelled_amount, v_payment.cancelled_amount;
  END IF;

  -- 부분 취소: 전체 환불로 오기록하지 않고 관리자 확인 필요 상태 + 접근 보류(suspended)
  IF p_is_partial THEN
    IF v_payment.status = 'partial_cancelled' AND v_payment.cancelled_amount = p_cancelled_amount AND v_order.refund_status = 'partial_review_required' THEN
      RETURN jsonb_build_object(
        'order_id', v_order.id,
        'merchant_uid', v_order.merchant_uid,
        'payment_status', v_order.payment_status,
        'order_status', v_order.order_status,
        'refund_status', v_order.refund_status,
        'idempotent', true
      );
    END IF;
    UPDATE public.orders
    SET refund_status = 'partial_review_required',
        refund_amount = p_cancelled_amount,
        refund_reason = v_clean_reason,
        refund_processed_by = COALESCE(p_admin_user_id, refund_processed_by),
        updated_at = now()
    WHERE id = p_order_id;

    UPDATE public.payments
    SET status = 'partial_cancelled',
        cancelled_amount = p_cancelled_amount,
        cancel_reason = v_clean_reason,
        sanitized_payload = COALESCE(p_sanitized_payload, sanitized_payload),
        updated_at = now()
    WHERE id = v_payment.id;

    UPDATE public.user_entitlements
    SET status = 'suspended',
        revoke_reason = 'PARTIAL_CANCEL_REVIEW_REQUIRED'
    WHERE order_id = p_order_id
      AND status = 'active';
    GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

    INSERT INTO public.admin_audit_logs (
      admin_user_id, action, target_table, target_id, before_summary, after_summary, note
    ) VALUES (
      p_admin_user_id,
      'partial_cancel_review_required',
      'orders',
      p_order_id::text,
      jsonb_build_object('payment_status', v_order.payment_status, 'refund_status', v_order.refund_status),
      jsonb_build_object('refund_status', 'partial_review_required', 'cancelled_amount', p_cancelled_amount, 'suspended_entitlements', v_revoked_count, 'source', p_source),
      v_clean_reason
    );

    RETURN jsonb_build_object(
      'order_id', v_order.id,
      'merchant_uid', v_order.merchant_uid,
      'payment_status', v_order.payment_status,
      'order_status', v_order.order_status,
      'refund_status', 'partial_review_required',
      'affected_entitlements', v_revoked_count
    );
  END IF;

  -- 전액 취소·환불
  UPDATE public.orders
  SET payment_status = '환불완료',
      order_status = 'refunded',
      refund_status = 'completed',
      refund_amount = p_cancelled_amount,
      refund_reason = v_clean_reason,
      refund_completed_at = COALESCE(refund_completed_at, now()),
      refund_processed_by = COALESCE(p_admin_user_id, refund_processed_by),
      updated_at = now()
  WHERE id = p_order_id;

  UPDATE public.payments
  SET status = 'cancelled',
      cancelled_amount = p_cancelled_amount,
      cancel_reason = v_clean_reason,
      cancelled_at = COALESCE(cancelled_at, now()),
      sanitized_payload = COALESCE(p_sanitized_payload, sanitized_payload),
      updated_at = now()
  WHERE id = v_payment.id;

  UPDATE public.user_entitlements
  SET status = 'revoked',
      revoked_at = now(),
      revoke_reason = v_clean_reason
  WHERE order_id = p_order_id
    AND status IN ('active', 'suspended');
  GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

  UPDATE public.order_items
  SET fulfillment_status = 'revoked'
  WHERE order_id = p_order_id
    AND fulfillment_status <> 'revoked';

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, before_summary, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'order_refund_completed',
    'orders',
    p_order_id::text,
    jsonb_build_object('payment_status', v_order.payment_status, 'order_status', v_order.order_status),
    jsonb_build_object('payment_status', '환불완료', 'order_status', 'refunded', 'refund_amount', p_cancelled_amount, 'revoked_entitlements', v_revoked_count, 'source', p_source),
    v_clean_reason
  );

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'merchant_uid', v_order.merchant_uid,
    'payment_status', '환불완료',
    'order_status', 'refunded',
    'refund_status', 'completed',
    'revoked_entitlements', v_revoked_count,
    'idempotent', false
  );
END;
$$;

-- ============================================================================
-- 8. PG 응답 불명확 시 관리자 확인 필요 상태 분리 RPC (service_role 전용)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.mark_refund_needs_review(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_reason text,
  p_error_detail text,
  p_cancel_request_id text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_current_req_id text;
  v_clean_req_id text := NULLIF(btrim(COALESCE(p_cancel_request_id, '')), '');
BEGIN
  IF p_order_id IS NULL OR v_clean_req_id IS NULL THEN
    RETURN;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT cancel_request_id INTO v_current_req_id
  FROM public.payments
  WHERE order_id = p_order_id AND payment_channel = 'pg_portone'
  ORDER BY created_at DESC LIMIT 1
  FOR UPDATE;

  IF v_current_req_id IS DISTINCT FROM v_clean_req_id THEN
    RETURN;
  END IF;

  UPDATE public.orders
  SET refund_status = 'failed_needs_review',
      refund_reason = COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), refund_reason),
      refund_processed_by = COALESCE(p_admin_user_id, refund_processed_by),
      updated_at = now()
  WHERE id = p_order_id
    AND payment_status = '결제완료';

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'pg_refund_needs_review',
    'orders',
    p_order_id::text,
    jsonb_build_object('refund_status', 'failed_needs_review', 'error', left(COALESCE(p_error_detail, ''), 300)),
    p_reason
  );
END;
$$;

-- ============================================================================
-- 9. 무통장 입금 완료 주문 환불 확인 및 권한 회수 RPC (service_role 전용)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.confirm_bank_transfer_refund(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_refund_amount integer,
  p_refund_bank_reference text,
  p_reason text,
  p_server_is_test boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_clean_ref text := NULLIF(btrim(COALESCE(p_refund_bank_reference, '')), '');
  v_clean_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_is_admin boolean := false;
  v_revoked_count integer := 0;
BEGIN
  IF p_order_id IS NULL OR p_admin_user_id IS NULL THEN
    RAISE EXCEPTION 'order_id and admin_user_id are required';
  END IF;
  IF p_server_is_test IS NULL THEN
    RAISE EXCEPTION 'server_is_test is required';
  END IF;
  IF v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'refund reason is required';
  END IF;
  IF v_clean_ref IS NULL THEN
    RAISE EXCEPTION 'refund_bank_reference is required';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;
  IF v_order.is_legacy IS TRUE THEN
    RAISE EXCEPTION 'Cannot refund legacy order: %', p_order_id;
  END IF;
  IF v_order.payment_method IS DISTINCT FROM 'bank_transfer_manual' THEN
    RAISE EXCEPTION 'Only bank_transfer_manual orders can use manual bank refund (got %)', COALESCE(v_order.payment_method, 'NULL');
  END IF;
  IF v_order.is_test IS DISTINCT FROM p_server_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch for order %', p_order_id;
  END IF;
  IF v_order.payment_status IN ('환불완료', '취소완료') OR v_order.order_status IN ('refunded', 'cancelled') THEN
    RAISE EXCEPTION 'Order % is already refunded or cancelled', p_order_id;
  END IF;
  IF v_order.payment_status <> '결제완료' OR v_order.order_status NOT IN ('paid', 'preparing', 'shipped', 'delivered') THEN
    RAISE EXCEPTION 'Bank transfer order % must be paid before refund confirmation (% / %)', p_order_id, v_order.payment_status, v_order.order_status;
  END IF;
  IF p_refund_amount IS NULL OR p_refund_amount <= 0 OR p_refund_amount <> v_order.total_amount THEN
    RAISE EXCEPTION 'Refund amount mismatch: expected %, got %', v_order.total_amount, p_refund_amount;
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE order_id = p_order_id
    AND payment_channel = 'bank_transfer_manual'
    AND status = 'paid'
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Paid manual payment record not found for order %', p_order_id;
  END IF;

  UPDATE public.orders
  SET payment_status = '환불완료',
      order_status = 'refunded',
      refund_status = 'completed',
      refund_amount = p_refund_amount,
      refund_reason = v_clean_reason,
      refund_completed_at = now(),
      refund_processed_by = p_admin_user_id,
      refund_bank_reference = v_clean_ref,
      updated_at = now()
  WHERE id = p_order_id;

  UPDATE public.payments
  SET status = 'cancelled',
      cancelled_amount = p_refund_amount,
      cancel_reason = v_clean_reason,
      cancelled_at = now(),
      refund_bank_reference = v_clean_ref,
      updated_at = now()
  WHERE id = v_payment.id;

  UPDATE public.user_entitlements
  SET status = 'revoked',
      revoked_at = now(),
      revoke_reason = v_clean_reason
  WHERE order_id = p_order_id
    AND status IN ('active', 'suspended');
  GET DIAGNOSTICS v_revoked_count = ROW_COUNT;

  UPDATE public.order_items
  SET fulfillment_status = 'revoked'
  WHERE order_id = p_order_id
    AND fulfillment_status <> 'revoked';

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, before_summary, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'bank_transfer_refund_confirmed',
    'orders',
    p_order_id::text,
    jsonb_build_object('payment_status', v_order.payment_status, 'order_status', v_order.order_status),
    jsonb_build_object('payment_status', '환불완료', 'order_status', 'refunded', 'refund_amount', p_refund_amount, 'refund_bank_reference', v_clean_ref, 'revoked_entitlements', v_revoked_count),
    v_clean_reason
  );

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'merchant_uid', v_order.merchant_uid,
    'payment_status', '환불완료',
    'order_status', 'refunded',
    'refund_status', 'completed',
    'revoked_entitlements', v_revoked_count
  );
END;
$$;

-- ============================================================================
-- 10. 비회원 OTP 발급·검증·접근토큰·회원전환 원자적 RPC (service_role 전용)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.issue_guest_order_otp(
  p_merchant_uid text,
  p_normalized_email text,
  p_ip_hash text,
  p_otp_hash text,
  p_ttl_seconds integer DEFAULT 600,
  p_cooldown_seconds integer DEFAULT 60,
  p_max_issues_per_window integer DEFAULT 5,
  p_max_scope_per_window integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_rl public.guest_otp_rate_limits%ROWTYPE;
  v_ip_count integer;
  v_email_count integer;
  v_clean_uid text := NULLIF(btrim(COALESCE(p_merchant_uid, '')), '');
  v_clean_email text := NULLIF(lower(btrim(COALESCE(p_normalized_email, ''))), '');
  v_clean_ip text := NULLIF(btrim(COALESCE(p_ip_hash, '')), '');
  v_last_created timestamptz;
BEGIN
  IF v_clean_uid IS NULL OR v_clean_email IS NULL OR v_clean_ip IS NULL OR p_otp_hash IS NULL THEN
    RAISE EXCEPTION 'merchant_uid, email, ip_hash, and otp_hash are required';
  END IF;

  -- 1) IP / 이메일 단위 원자적 횟수 제한 (발급 전용 카운터: 존재하지 않는 주문번호 우회 차단)
  INSERT INTO public.guest_otp_scope_rate_limits (scope_type, scope_key, window_started_at, attempt_count, updated_at)
  VALUES ('ip_issue', v_clean_ip, now(), 1, now())
  ON CONFLICT (scope_type, scope_key) DO UPDATE
  SET window_started_at = CASE
        WHEN guest_otp_scope_rate_limits.window_started_at + interval '10 minutes' <= now() THEN now()
        ELSE guest_otp_scope_rate_limits.window_started_at
      END,
      attempt_count = CASE
        WHEN guest_otp_scope_rate_limits.window_started_at + interval '10 minutes' <= now() THEN 1
        ELSE guest_otp_scope_rate_limits.attempt_count + 1
      END,
      updated_at = now()
  RETURNING attempt_count INTO v_ip_count;

  IF v_ip_count > p_max_scope_per_window THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'IP_RATE_LIMITED', 'should_send', false);
  END IF;

  INSERT INTO public.guest_otp_scope_rate_limits (scope_type, scope_key, window_started_at, attempt_count, updated_at)
  VALUES ('email_issue', v_clean_email, now(), 1, now())
  ON CONFLICT (scope_type, scope_key) DO UPDATE
  SET window_started_at = CASE
        WHEN guest_otp_scope_rate_limits.window_started_at + interval '10 minutes' <= now() THEN now()
        ELSE guest_otp_scope_rate_limits.window_started_at
      END,
      attempt_count = CASE
        WHEN guest_otp_scope_rate_limits.window_started_at + interval '10 minutes' <= now() THEN 1
        ELSE guest_otp_scope_rate_limits.attempt_count + 1
      END,
      updated_at = now()
  RETURNING attempt_count INTO v_email_count;

  IF v_email_count > p_max_scope_per_window THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'EMAIL_RATE_LIMITED', 'should_send', false);
  END IF;

  -- 2) 주문 조회 (일관된 잠금 순서: orders -> guest_otp_rate_limits -> guest_order_verifications)
  SELECT * INTO v_order
  FROM public.orders
  WHERE merchant_uid = v_clean_uid
  FOR UPDATE;

  IF NOT FOUND
     OR v_order.is_legacy IS TRUE
     OR v_order.user_id IS NOT NULL
     OR lower(btrim(COALESCE(v_order.customer_email, ''))) IS DISTINCT FROM v_clean_email THEN
    RETURN jsonb_build_object('allowed', true, 'should_send', false, 'reason', 'NO_MATCH_MASKED');
  END IF;

  -- 3) (email, order_id) 단위 재발송 대기 및 발급 횟수 원자적 제한
  SELECT * INTO v_rl
  FROM public.guest_otp_rate_limits
  WHERE email = v_clean_email AND order_id = v_order.id
  FOR UPDATE;

  IF FOUND THEN
    IF v_rl.locked_until IS NOT NULL AND v_rl.locked_until > now() THEN
      RETURN jsonb_build_object('allowed', false, 'reason', 'ORDER_LOCKED', 'should_send', false);
    END IF;

    SELECT max(created_at) INTO v_last_created
    FROM public.guest_order_verifications
    WHERE email = v_clean_email AND order_id = v_order.id;

    IF v_last_created IS NOT NULL AND v_last_created + make_interval(secs => p_cooldown_seconds) > now() THEN
      RETURN jsonb_build_object('allowed', false, 'reason', 'COOLDOWN_ACTIVE', 'should_send', false);
    END IF;

    IF v_rl.window_started_at + interval '10 minutes' <= now() THEN
      UPDATE public.guest_otp_rate_limits
      SET window_started_at = now(), issued_count = 1, failed_attempts = 0, locked_until = NULL
      WHERE email = v_clean_email AND order_id = v_order.id;
    ELSIF v_rl.issued_count >= p_max_issues_per_window THEN
      RETURN jsonb_build_object('allowed', false, 'reason', 'ISSUE_LIMIT_EXCEEDED', 'should_send', false);
    ELSE
      UPDATE public.guest_otp_rate_limits
      SET issued_count = issued_count + 1
      WHERE email = v_clean_email AND order_id = v_order.id;
    END IF;
  ELSE
    INSERT INTO public.guest_otp_rate_limits (email, order_id, window_started_at, issued_count, failed_attempts)
    VALUES (v_clean_email, v_order.id, now(), 1, 0);
  END IF;

  -- 4) 재발송 시 이전 미인증 OTP 즉시 무효화
  UPDATE public.guest_order_verifications
  SET expires_at = now()
  WHERE email = v_clean_email
    AND order_id = v_order.id
    AND verified_at IS NULL
    AND expires_at > now();

  INSERT INTO public.guest_order_verifications (
    email, order_id, otp_hash, attempts, expires_at
  ) VALUES (
    v_clean_email, v_order.id, p_otp_hash, 0, now() + make_interval(secs => p_ttl_seconds)
  );

  RETURN jsonb_build_object(
    'allowed', true,
    'should_send', true,
    'order_id', v_order.id,
    'merchant_uid', v_order.merchant_uid,
    'email', v_clean_email
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.invalidate_pending_guest_otp(
  p_merchant_uid text,
  p_normalized_email text,
  p_otp_hash text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order_id uuid;
BEGIN
  IF p_otp_hash IS NULL OR btrim(p_otp_hash) = '' THEN
    RETURN;
  END IF;
  SELECT id INTO v_order_id FROM public.orders WHERE merchant_uid = btrim(COALESCE(p_merchant_uid, '')) LIMIT 1;
  IF v_order_id IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.guest_order_verifications
  SET expires_at = now()
  WHERE order_id = v_order_id
    AND email = lower(btrim(COALESCE(p_normalized_email, '')))
    AND otp_hash = p_otp_hash
    AND verified_at IS NULL
    AND expires_at > now();
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_guest_order_otp(
  p_merchant_uid text,
  p_normalized_email text,
  p_ip_hash text,
  p_otp_hash text,
  p_access_token_hash text,
  p_max_attempts integer DEFAULT 5,
  p_token_ttl_seconds integer DEFAULT 1800,
  p_max_scope_per_window integer DEFAULT 15
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_rl public.guest_otp_rate_limits%ROWTYPE;
  v_verif public.guest_order_verifications%ROWTYPE;
  v_ip_count integer;
  v_email_count integer;
  v_clean_uid text := NULLIF(btrim(COALESCE(p_merchant_uid, '')), '');
  v_clean_email text := NULLIF(lower(btrim(COALESCE(p_normalized_email, ''))), '');
  v_clean_ip text := NULLIF(btrim(COALESCE(p_ip_hash, '')), '');
  v_next_failed integer;
BEGIN
  IF v_clean_uid IS NULL OR v_clean_email IS NULL OR v_clean_ip IS NULL OR p_otp_hash IS NULL OR p_access_token_hash IS NULL THEN
    RETURN jsonb_build_object('verified', false, 'reason', 'INVALID_INPUT');
  END IF;

  -- 1) 검증 전용 IP / 이메일 광역 횟수 제한 (존재하지 않는 주문번호 반복 검증 차단)
  INSERT INTO public.guest_otp_scope_rate_limits (scope_type, scope_key, window_started_at, attempt_count, updated_at)
  VALUES ('ip_verify', v_clean_ip, now(), 1, now())
  ON CONFLICT (scope_type, scope_key) DO UPDATE
  SET window_started_at = CASE
        WHEN guest_otp_scope_rate_limits.window_started_at + interval '10 minutes' <= now() THEN now()
        ELSE guest_otp_scope_rate_limits.window_started_at
      END,
      attempt_count = CASE
        WHEN guest_otp_scope_rate_limits.window_started_at + interval '10 minutes' <= now() THEN 1
        ELSE guest_otp_scope_rate_limits.attempt_count + 1
      END,
      updated_at = now()
  RETURNING attempt_count INTO v_ip_count;

  IF v_ip_count > p_max_scope_per_window THEN
    RETURN jsonb_build_object('verified', false, 'reason', 'IP_VERIFY_RATE_LIMITED');
  END IF;

  INSERT INTO public.guest_otp_scope_rate_limits (scope_type, scope_key, window_started_at, attempt_count, updated_at)
  VALUES ('email_verify', v_clean_email, now(), 1, now())
  ON CONFLICT (scope_type, scope_key) DO UPDATE
  SET window_started_at = CASE
        WHEN guest_otp_scope_rate_limits.window_started_at + interval '10 minutes' <= now() THEN now()
        ELSE guest_otp_scope_rate_limits.window_started_at
      END,
      attempt_count = CASE
        WHEN guest_otp_scope_rate_limits.window_started_at + interval '10 minutes' <= now() THEN 1
        ELSE guest_otp_scope_rate_limits.attempt_count + 1
      END,
      updated_at = now()
  RETURNING attempt_count INTO v_email_count;

  IF v_email_count > p_max_scope_per_window THEN
    RETURN jsonb_build_object('verified', false, 'reason', 'EMAIL_VERIFY_RATE_LIMITED');
  END IF;

  -- 2) 일관된 잠금 순서: orders -> guest_otp_rate_limits -> guest_order_verifications
  SELECT * INTO v_order
  FROM public.orders
  WHERE merchant_uid = v_clean_uid
  FOR UPDATE;

  IF NOT FOUND
     OR v_order.is_legacy IS TRUE
     OR v_order.user_id IS NOT NULL
     OR lower(btrim(COALESCE(v_order.customer_email, ''))) IS DISTINCT FROM v_clean_email THEN
    RETURN jsonb_build_object('verified', false, 'reason', 'INVALID_OR_EXPIRED');
  END IF;

  SELECT * INTO v_rl
  FROM public.guest_otp_rate_limits
  WHERE email = v_clean_email AND order_id = v_order.id
  FOR UPDATE;

  IF FOUND AND v_rl.locked_until IS NOT NULL AND v_rl.locked_until > now() THEN
    RETURN jsonb_build_object('verified', false, 'reason', 'LOCKED');
  END IF;

  SELECT * INTO v_verif
  FROM public.guest_order_verifications
  WHERE email = v_clean_email
    AND order_id = v_order.id
    AND verified_at IS NULL
    AND expires_at > now()
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('verified', false, 'reason', 'INVALID_OR_EXPIRED');
  END IF;

  IF v_verif.attempts >= p_max_attempts THEN
    RETURN jsonb_build_object('verified', false, 'reason', 'MAX_ATTEMPTS');
  END IF;

  IF v_verif.otp_hash IS DISTINCT FROM p_otp_hash THEN
    UPDATE public.guest_order_verifications
    SET attempts = attempts + 1,
        expires_at = CASE WHEN attempts + 1 >= p_max_attempts THEN now() ELSE expires_at END
    WHERE id = v_verif.id;

    IF v_rl.email IS NOT NULL THEN
      v_next_failed := COALESCE(v_rl.failed_attempts, 0) + 1;
      UPDATE public.guest_otp_rate_limits
      SET failed_attempts = v_next_failed,
          locked_until = CASE WHEN v_next_failed >= p_max_attempts THEN now() + interval '15 minutes' ELSE locked_until END
      WHERE email = v_clean_email AND order_id = v_order.id;
    END IF;

    RETURN jsonb_build_object('verified', false, 'reason', 'INVALID_OR_EXPIRED');
  END IF;

  UPDATE public.guest_order_verifications
  SET verified_at = now(),
      access_token_hash = p_access_token_hash,
      access_token_expires_at = now() + make_interval(secs => p_token_ttl_seconds)
  WHERE id = v_verif.id;

  IF v_rl.email IS NOT NULL THEN
    UPDATE public.guest_otp_rate_limits
    SET failed_attempts = 0, locked_until = NULL
    WHERE email = v_clean_email AND order_id = v_order.id;
  END IF;

  RETURN jsonb_build_object(
    'verified', true,
    'order_id', v_order.id,
    'merchant_uid', v_order.merchant_uid
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_guest_order_to_member(
  p_merchant_uid text,
  p_access_token_hash text,
  p_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_verif public.guest_order_verifications%ROWTYPE;
  v_updated_entitlements integer := 0;
BEGIN
  IF p_merchant_uid IS NULL OR p_access_token_hash IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'merchant_uid, access_token_hash, and user_id are required';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE merchant_uid = btrim(p_merchant_uid)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;
  IF v_order.is_legacy IS TRUE THEN
    RAISE EXCEPTION 'Cannot claim legacy order';
  END IF;
  IF v_order.user_id IS NOT NULL THEN
    IF v_order.user_id = p_user_id THEN
      RETURN jsonb_build_object('claimed', true, 'order_id', v_order.id, 'idempotent', true);
    END IF;
    RAISE EXCEPTION 'Order already belongs to another member';
  END IF;

  SELECT * INTO v_verif
  FROM public.guest_order_verifications
  WHERE order_id = v_order.id
    AND access_token_hash = p_access_token_hash
    AND verified_at IS NOT NULL
    AND used_at IS NULL
    AND access_token_expires_at > now()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Valid guest verification token required';
  END IF;

  UPDATE public.orders
  SET user_id = p_user_id,
      updated_at = now()
  WHERE id = v_order.id;

  UPDATE public.order_security_meta
  SET user_id = p_user_id,
      buyer_type = 'member',
      guest_proof_hash = NULL,
      guest_access_token_hash = NULL
  WHERE order_id = v_order.id;

  UPDATE public.user_entitlements
  SET user_id = p_user_id
  WHERE order_id = v_order.id
    AND user_id IS NULL;
  GET DIAGNOSTICS v_updated_entitlements = ROW_COUNT;

  -- 해당 주문의 모든 기존 비회원 OTP 및 접근 토큰 전체 무효화
  UPDATE public.guest_order_verifications
  SET used_at = COALESCE(used_at, now()),
      expires_at = LEAST(expires_at, now()),
      access_token_expires_at = now()
  WHERE order_id = v_order.id;

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, before_summary, after_summary, note
  ) VALUES (
    NULL,
    'guest_order_claimed_by_member',
    'orders',
    v_order.id::text,
    jsonb_build_object('buyer_type', 'guest', 'user_id', NULL),
    jsonb_build_object('buyer_type', 'member', 'user_id', p_user_id, 'updated_entitlements', v_updated_entitlements),
    'OTP verified guest-to-member order claim'
  );

  RETURN jsonb_build_object(
    'claimed', true,
    'order_id', v_order.id,
    'updated_entitlements', v_updated_entitlements,
    'idempotent', false
  );
END;
$$;

-- ============================================================================
-- 11. 최소 권한 원칙 (신규 RPC 모두 service_role 전용)
-- ============================================================================
REVOKE ALL ON FUNCTION public.cancel_unpaid_order(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_unpaid_order(uuid, uuid, text, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.begin_pg_refund_request(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_pg_refund_request(uuid, uuid, text, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.apply_verified_refund(uuid, text, integer, integer, boolean, text, uuid, jsonb, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_verified_refund(uuid, text, integer, integer, boolean, text, uuid, jsonb, text, text, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.mark_refund_needs_review(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_refund_needs_review(uuid, uuid, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.confirm_bank_transfer_refund(uuid, uuid, integer, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_bank_transfer_refund(uuid, uuid, integer, text, text, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.issue_guest_order_otp(text, text, text, text, integer, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_guest_order_otp(text, text, text, text, integer, integer, integer, integer) TO service_role;

REVOKE ALL ON FUNCTION public.invalidate_pending_guest_otp(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invalidate_pending_guest_otp(text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.verify_guest_order_otp(text, text, text, text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_guest_order_otp(text, text, text, text, text, integer, integer, integer) TO service_role;

REVOKE ALL ON FUNCTION public.claim_guest_order_to_member(text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_guest_order_to_member(text, text, uuid) TO service_role;

COMMIT;
