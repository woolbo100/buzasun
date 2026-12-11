-- ============================================================================
-- 백도화(baekdohwa) STEP 04: 고객 취소·반품·환불 신청 및 관리자 처리 (V2)
-- 주의:
-- 1) 기존 운영 데이터(orders, payments, user_entitlements, email_outbox 등)는
--    삭제·초기화·일괄 수정하지 않습니다.
-- 2) 고객 신청 상태(order_claim_requests)와 실제 환불 상태(orders.refund_status)를
--    명확히 분리합니다.
-- 3) 고객 미입금 즉시 취소 RPC는 추가하지 않으며, 모든 고객 요청은 신청→관리자 검토를 거칩니다.
-- 4) 운영 DB 실행은 별도 백업 및 대표자 승인 후 진행합니다.
-- ============================================================================
BEGIN;

-- ============================================================================
-- 1. public.settings: 단순 변심 왕복 반품 배송비 설정 컬럼 추가 (기본 6,000원)
-- ============================================================================
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS return_round_trip_shipping_fee integer NOT NULL DEFAULT 6000;

ALTER TABLE public.settings
  DROP CONSTRAINT IF EXISTS settings_return_round_trip_shipping_fee_check;
ALTER TABLE public.settings
  ADD CONSTRAINT settings_return_round_trip_shipping_fee_check
  CHECK (return_round_trip_shipping_fee >= 0);

-- ============================================================================
-- 2. public.orders: 의도된 부분 환불 완료 상태('partial_refunded') 허용 확장
-- ============================================================================
ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_refund_status_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_refund_status_check
  CHECK (
    refund_status IN (
      'none',
      'requested',
      'processing',
      'partial_review_required',
      'partial_refunded',
      'completed',
      'failed_needs_review'
    )
  );

-- ============================================================================
-- 3. public.order_claim_requests: 고객 취소·반품·환불 신청 전용 테이블
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.order_claim_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_number text NOT NULL UNIQUE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  actor_type text NOT NULL CHECK (actor_type IN ('member', 'guest')),
  requester_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  request_type text NOT NULL CHECK (
    request_type IN ('cancel_unpaid', 'cancel', 'return_refund', 'refund')
  ),
  status text NOT NULL DEFAULT 'requested' CHECK (
    status IN (
      'requested',
      'approved',
      'return_requested',
      'return_received',
      'refund_processing',
      'completed',
      'rejected'
    )
  ),
  reason_category text NOT NULL CHECK (
    reason_category IN (
      'change_of_mind',
      'defect_or_damage',
      'wrong_item',
      'content_mismatch',
      'access_error',
      'duplicate_payment',
      'other'
    )
  ),
  is_seller_fault boolean NOT NULL DEFAULT false,
  reason_detail text,
  target_item_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  order_state_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  policy_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  requested_amount integer NOT NULL DEFAULT 0 CHECK (requested_amount >= 0),
  separate_return_shipping_paid integer NOT NULL DEFAULT 0 CHECK (separate_return_shipping_paid >= 0),
  deducted_shipping_fee integer NOT NULL DEFAULT 0 CHECK (deducted_shipping_fee >= 0),
  shipping_fee_override_reason text,
  approved_refund_amount integer CHECK (approved_refund_amount IS NULL OR approved_refund_amount >= 0),
  actual_refunded_amount integer CHECK (actual_refunded_amount IS NULL OR actual_refunded_amount >= 0),
  refund_bank_name text,
  refund_bank_account text,
  refund_account_holder text,
  refund_bank_account_masked text,
  resolution_type text CHECK (
    resolution_type IS NULL
    OR resolution_type IN ('cancel_only', 'full_refund', 'partial_refund', 'free_exchange')
  ),
  linked_cancel_request_id text,
  linked_refund_bank_reference text,
  reject_reason text,
  admin_memo text,
  handled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  return_received_at timestamptz,
  completed_at timestamptz,
  rejected_at timestamptz,
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 동일 주문에 진행 중인 신청은 동시에 1건만 허용 (중복 신청 DB 레벨 차단)
CREATE UNIQUE INDEX IF NOT EXISTS uq_order_claim_requests_active_order
  ON public.order_claim_requests (order_id)
  WHERE status IN ('requested', 'approved', 'return_requested', 'return_received', 'refund_processing');

CREATE INDEX IF NOT EXISTS idx_order_claim_requests_order_created
  ON public.order_claim_requests (order_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_claim_requests_status_created
  ON public.order_claim_requests (status, created_at DESC);

-- 최소 권한 RLS: 일반 사용자(anon/authenticated) 직접 접근 차단, service_role 전용 API 경유
REVOKE ALL ON TABLE public.order_claim_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.order_claim_requests TO service_role;
ALTER TABLE public.order_claim_requests ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 4. public.email_outbox: 신규 신청·결정 이메일 3종 CHECK 확장 (기존 10종 보존)
-- ============================================================================
ALTER TABLE public.email_outbox
  DROP CONSTRAINT IF EXISTS email_outbox_email_type_check;
ALTER TABLE public.email_outbox
  ADD CONSTRAINT email_outbox_email_type_check
  CHECK (
    email_type IN (
      'purchase_complete',
      'bank_deposit_guide',
      'report_ready',
      'order_cancelled',
      'refund_complete',
      'shipping_started',
      'member_welcome',
      'admin_new_member',
      'admin_new_order',
      'admin_order_cancelled_or_refunded',
      'claim_received',
      'admin_claim_received',
      'claim_decided'
    )
  );

-- ============================================================================
-- 5. 기존 PG 환불 시작 RPC 보완 (배송비 차감 부분 환불 금액 선택 지원, 하위 호환)
-- ============================================================================
DROP FUNCTION IF EXISTS public.begin_pg_refund_request(uuid, uuid, text, boolean);
DROP FUNCTION IF EXISTS public.begin_pg_refund_request(uuid, uuid, text, boolean, integer, uuid);

CREATE OR REPLACE FUNCTION public.begin_pg_refund_request(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_reason text,
  p_server_is_test boolean,
  p_requested_cancel_amount integer DEFAULT NULL,
  p_claim_id uuid DEFAULT NULL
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
  v_cancelable integer;
  v_target_amount integer;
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

  v_cancelable := v_payment.amount - COALESCE(v_payment.cancelled_amount, 0);
  IF v_cancelable <= 0 THEN
    RAISE EXCEPTION 'Order % has no remaining cancelable amount', p_order_id;
  END IF;

  IF p_requested_cancel_amount IS NOT NULL THEN
    IF p_requested_cancel_amount <= 0 OR p_requested_cancel_amount > v_cancelable THEN
      RAISE EXCEPTION 'Requested cancel amount (%) exceeds cancelable amount (%)', p_requested_cancel_amount, v_cancelable;
    END IF;
    v_target_amount := p_requested_cancel_amount;
  ELSE
    v_target_amount := v_cancelable;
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

  IF p_claim_id IS NOT NULL THEN
    UPDATE public.order_claim_requests
    SET status = 'refund_processing',
        linked_cancel_request_id = v_req_id,
        handled_by = p_admin_user_id,
        updated_at = now()
    WHERE id = p_claim_id
      AND order_id = p_order_id
      AND status IN ('approved', 'return_received', 'refund_processing');
  END IF;

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, before_summary, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'pg_refund_requested',
    'orders',
    p_order_id::text,
    jsonb_build_object('refund_status', v_order.refund_status, 'imp_uid', v_payment.imp_uid),
    jsonb_build_object(
      'refund_status', 'processing',
      'cancel_request_id', v_req_id,
      'target_cancel_amount', v_target_amount,
      'claim_id', p_claim_id
    ),
    v_clean_reason
  );

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'merchant_uid', v_order.merchant_uid,
    'payment_id', v_payment.id,
    'imp_uid', v_payment.imp_uid,
    'amount', v_payment.amount,
    'cancelled_amount', v_payment.cancelled_amount,
    'cancelable_amount', v_cancelable,
    'target_cancel_amount', v_target_amount,
    'cancel_request_id', v_req_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.begin_pg_refund_request(uuid, uuid, text, boolean, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_pg_refund_request(uuid, uuid, text, boolean, integer, uuid) TO service_role;

-- ============================================================================
-- 6. 검증된 PG 환불 반영 RPC 보완
--    - 승인된 의도적 부분 환불(예: 반품 배송비 차감)만 'partial_refunded' 완료 처리
--    - 미승인·예상치 못한 부분 취소는 기존 'partial_review_required' + 권한 보류 유지
-- ============================================================================
DROP FUNCTION IF EXISTS public.apply_verified_refund(uuid, text, integer, integer, boolean, text, uuid, jsonb, text, text, boolean);
DROP FUNCTION IF EXISTS public.apply_verified_refund(uuid, text, integer, integer, boolean, text, uuid, jsonb, text, text, boolean, integer, boolean, uuid);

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
  p_is_test boolean DEFAULT NULL,
  p_expected_partial_amount integer DEFAULT NULL,
  p_is_full_item_return boolean DEFAULT false,
  p_claim_id uuid DEFAULT NULL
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
  v_is_approved_intentional_partial boolean := false;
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

  IF p_source = 'admin' THEN
    IF NULLIF(btrim(COALESCE(p_cancel_request_id, '')), '') IS NULL
       OR v_payment.cancel_request_id IS DISTINCT FROM btrim(p_cancel_request_id) THEN
      RAISE EXCEPTION 'Invalid or stale cancel_request_id: expected %, got %', COALESCE(v_payment.cancel_request_id, 'NULL'), COALESCE(p_cancel_request_id, 'NULL');
    END IF;
  END IF;

  IF v_order.payment_status = '환불완료' OR v_order.order_status = 'refunded' THEN
    IF p_is_partial AND v_order.refund_status = 'completed' THEN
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

  IF p_cancelled_amount < v_payment.cancelled_amount THEN
    RAISE EXCEPTION 'Cancelled amount regression blocked: new=% < existing=%', p_cancelled_amount, v_payment.cancelled_amount;
  END IF;

  -- 부분 취소 분기
  IF p_is_partial THEN
    v_is_approved_intentional_partial :=
      p_source = 'admin'
      AND p_expected_partial_amount IS NOT NULL
      AND p_expected_partial_amount = p_cancelled_amount;

    -- 1) 관리자가 승인·요청한 의도된 부분 환불 (예: 실물 반품 배송비 6,000원 차감)
    IF v_is_approved_intentional_partial THEN
      UPDATE public.orders
      SET payment_status = CASE WHEN p_is_full_item_return THEN '환불완료' ELSE payment_status END,
          order_status = CASE WHEN p_is_full_item_return THEN 'refunded' ELSE order_status END,
          refund_status = 'partial_refunded',
          refund_amount = p_cancelled_amount,
          refund_reason = v_clean_reason,
          refund_completed_at = COALESCE(refund_completed_at, now()),
          refund_processed_by = COALESCE(p_admin_user_id, refund_processed_by),
          updated_at = now()
      WHERE id = p_order_id;

      UPDATE public.payments
      SET status = 'partial_cancelled',
          cancelled_amount = p_cancelled_amount,
          cancel_reason = v_clean_reason,
          cancelled_at = COALESCE(cancelled_at, now()),
          sanitized_payload = COALESCE(p_sanitized_payload, sanitized_payload),
          updated_at = now()
      WHERE id = v_payment.id;

      IF p_is_full_item_return THEN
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
      END IF;

      IF p_claim_id IS NOT NULL THEN
        UPDATE public.order_claim_requests
        SET status = 'completed',
            resolution_type = 'partial_refund',
            actual_refunded_amount = p_cancelled_amount,
            refund_bank_account = NULL,
            completed_at = COALESCE(completed_at, now()),
            handled_by = COALESCE(p_admin_user_id, handled_by),
            updated_at = now()
        WHERE id = p_claim_id
          AND order_id = p_order_id;
      END IF;

      INSERT INTO public.admin_audit_logs (
        admin_user_id, action, target_table, target_id, before_summary, after_summary, note
      ) VALUES (
        p_admin_user_id,
        'order_partial_refund_completed',
        'orders',
        p_order_id::text,
        jsonb_build_object('payment_status', v_order.payment_status, 'refund_status', v_order.refund_status),
        jsonb_build_object(
          'refund_status', 'partial_refunded',
          'refund_amount', p_cancelled_amount,
          'full_item_return', p_is_full_item_return,
          'revoked_entitlements', v_revoked_count,
          'claim_id', p_claim_id
        ),
        v_clean_reason
      );

      RETURN jsonb_build_object(
        'order_id', v_order.id,
        'merchant_uid', v_order.merchant_uid,
        'payment_status', CASE WHEN p_is_full_item_return THEN '환불완료' ELSE v_order.payment_status END,
        'order_status', CASE WHEN p_is_full_item_return THEN 'refunded' ELSE v_order.order_status END,
        'refund_status', 'partial_refunded',
        'refund_amount', p_cancelled_amount,
        'revoked_entitlements', v_revoked_count,
        'idempotent', false
      );
    END IF;

    -- 2) 미승인 또는 예상치 못한 부분 취소 (기존 안전 보류 로직 유지)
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

  IF p_claim_id IS NOT NULL THEN
    UPDATE public.order_claim_requests
    SET status = 'completed',
        resolution_type = 'full_refund',
        actual_refunded_amount = p_cancelled_amount,
        refund_bank_account = NULL,
        completed_at = COALESCE(completed_at, now()),
        handled_by = COALESCE(p_admin_user_id, handled_by),
        updated_at = now()
    WHERE id = p_claim_id
      AND order_id = p_order_id;
  END IF;

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, before_summary, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'order_refund_completed',
    'orders',
    p_order_id::text,
    jsonb_build_object('payment_status', v_order.payment_status, 'order_status', v_order.order_status),
    jsonb_build_object('payment_status', '환불완료', 'order_status', 'refunded', 'refund_amount', p_cancelled_amount, 'revoked_entitlements', v_revoked_count, 'source', p_source, 'claim_id', p_claim_id),
    v_clean_reason
  );

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'merchant_uid', v_order.merchant_uid,
    'payment_status', '환불완료',
    'order_status', 'refunded',
    'refund_status', 'completed',
    'refund_amount', p_cancelled_amount,
    'revoked_entitlements', v_revoked_count,
    'idempotent', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.apply_verified_refund(uuid, text, integer, integer, boolean, text, uuid, jsonb, text, text, boolean, integer, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_verified_refund(uuid, text, integer, integer, boolean, text, uuid, jsonb, text, text, boolean, integer, boolean, uuid) TO service_role;

-- ============================================================================
-- 7. 무통장 입금 완료 주문 환불 확인 RPC 보완 (배송비 차감 부분 환불 선택 지원)
-- ============================================================================
DROP FUNCTION IF EXISTS public.confirm_bank_transfer_refund(uuid, uuid, integer, text, text, boolean);
DROP FUNCTION IF EXISTS public.confirm_bank_transfer_refund(uuid, uuid, integer, text, text, boolean, boolean, boolean, uuid);

CREATE OR REPLACE FUNCTION public.confirm_bank_transfer_refund(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_refund_amount integer,
  p_refund_bank_reference text,
  p_reason text,
  p_server_is_test boolean,
  p_allow_partial boolean DEFAULT false,
  p_is_full_item_return boolean DEFAULT true,
  p_claim_id uuid DEFAULT NULL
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
  v_existing_cancelled integer := 0;
  v_remaining integer := 0;
  v_new_total_refunded integer := 0;
  v_is_partial_result boolean := false;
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

  SELECT * INTO v_payment
  FROM public.payments
  WHERE order_id = p_order_id
    AND payment_channel = 'bank_transfer_manual'
    AND status IN ('paid', 'partial_cancelled')
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Paid manual payment record not found for order %', p_order_id;
  END IF;

  v_existing_cancelled := COALESCE(v_payment.cancelled_amount, 0);
  v_remaining := v_order.total_amount - v_existing_cancelled;

  IF p_refund_amount IS NULL OR p_refund_amount <= 0 THEN
    RAISE EXCEPTION 'Refund amount must be positive (got %)', p_refund_amount;
  END IF;
  IF p_allow_partial IS FALSE AND p_refund_amount <> v_remaining THEN
    RAISE EXCEPTION 'Refund amount mismatch: expected %, got %', v_remaining, p_refund_amount;
  END IF;
  IF p_allow_partial IS TRUE AND p_refund_amount > v_remaining THEN
    RAISE EXCEPTION 'Refund amount (%) exceeds remaining refundable amount (%)', p_refund_amount, v_remaining;
  END IF;

  v_new_total_refunded := v_existing_cancelled + p_refund_amount;
  v_is_partial_result := v_new_total_refunded < v_order.total_amount;

  UPDATE public.orders
  SET payment_status = CASE WHEN (NOT v_is_partial_result OR p_is_full_item_return) THEN '환불완료' ELSE payment_status END,
      order_status = CASE WHEN (NOT v_is_partial_result OR p_is_full_item_return) THEN 'refunded' ELSE order_status END,
      refund_status = CASE WHEN v_is_partial_result THEN 'partial_refunded' ELSE 'completed' END,
      refund_amount = v_new_total_refunded,
      refund_reason = v_clean_reason,
      refund_completed_at = now(),
      refund_processed_by = p_admin_user_id,
      refund_bank_reference = v_clean_ref,
      updated_at = now()
  WHERE id = p_order_id;

  UPDATE public.payments
  SET status = CASE WHEN v_is_partial_result THEN 'partial_cancelled' ELSE 'cancelled' END,
      cancelled_amount = v_new_total_refunded,
      cancel_reason = v_clean_reason,
      cancelled_at = now(),
      refund_bank_reference = v_clean_ref,
      updated_at = now()
  WHERE id = v_payment.id;

  IF (NOT v_is_partial_result OR p_is_full_item_return) THEN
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
  END IF;

  IF p_claim_id IS NOT NULL THEN
    UPDATE public.order_claim_requests
    SET status = 'completed',
        resolution_type = CASE WHEN v_is_partial_result THEN 'partial_refund' ELSE 'full_refund' END,
        actual_refunded_amount = p_refund_amount,
        refund_bank_account = NULL,
        linked_refund_bank_reference = v_clean_ref,
        completed_at = COALESCE(completed_at, now()),
        handled_by = p_admin_user_id,
        updated_at = now()
    WHERE id = p_claim_id
      AND order_id = p_order_id;
  END IF;

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, before_summary, after_summary, note
  ) VALUES (
    p_admin_user_id,
    CASE WHEN v_is_partial_result THEN 'bank_transfer_partial_refund_confirmed' ELSE 'bank_transfer_refund_confirmed' END,
    'orders',
    p_order_id::text,
    jsonb_build_object('payment_status', v_order.payment_status, 'order_status', v_order.order_status),
    jsonb_build_object(
      'payment_status', CASE WHEN (NOT v_is_partial_result OR p_is_full_item_return) THEN '환불완료' ELSE v_order.payment_status END,
      'order_status', CASE WHEN (NOT v_is_partial_result OR p_is_full_item_return) THEN 'refunded' ELSE v_order.order_status END,
      'refund_status', CASE WHEN v_is_partial_result THEN 'partial_refunded' ELSE 'completed' END,
      'refund_amount', p_refund_amount,
      'cumulative_refund_amount', v_new_total_refunded,
      'refund_bank_reference', v_clean_ref,
      'revoked_entitlements', v_revoked_count,
      'claim_id', p_claim_id
    ),
    v_clean_reason
  );

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'merchant_uid', v_order.merchant_uid,
    'payment_status', CASE WHEN (NOT v_is_partial_result OR p_is_full_item_return) THEN '환불완료' ELSE v_order.payment_status END,
    'order_status', CASE WHEN (NOT v_is_partial_result OR p_is_full_item_return) THEN 'refunded' ELSE v_order.order_status END,
    'refund_status', CASE WHEN v_is_partial_result THEN 'partial_refunded' ELSE 'completed' END,
    'refund_amount', p_refund_amount,
    'revoked_entitlements', v_revoked_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_bank_transfer_refund(uuid, uuid, integer, text, text, boolean, boolean, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_bank_transfer_refund(uuid, uuid, integer, text, text, boolean, boolean, boolean, uuid) TO service_role;

-- ============================================================================
-- 8. 동시성 제어 트리거 (환불 신청 접수 ↔ 리포트 승인·전달 / 실물 출고 경쟁 상태 차단)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.lock_order_before_claim_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- 동일 주문에 대해 orders 행 잠금을 획득해 리포트 승인·실물 출고와 직렬화
  PERFORM 1 FROM public.orders WHERE id = NEW.order_id FOR UPDATE;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_lock_order_before_claim_insert ON public.order_claim_requests;
CREATE TRIGGER trg_lock_order_before_claim_insert
  BEFORE INSERT ON public.order_claim_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.lock_order_before_claim_insert();

CREATE OR REPLACE FUNCTION public.block_order_fulfillment_on_active_claim()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_report_delivering boolean := false;
  v_is_shipping_dispatching boolean := false;
  v_has_active_claim boolean := false;
BEGIN
  v_is_report_delivering :=
    (NEW.report_review_status = 'approved' AND OLD.report_review_status IS DISTINCT FROM 'approved')
    OR (NEW.report_status = '발송완료' AND OLD.report_status IS DISTINCT FROM '발송완료');

  v_is_shipping_dispatching :=
    NEW.shipping_status IN ('shipped', 'delivered')
    AND OLD.shipping_status IS DISTINCT FROM NEW.shipping_status;

  IF NOT v_is_report_delivering AND NOT v_is_shipping_dispatching THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.order_claim_requests
    WHERE order_id = NEW.id
      AND status IN ('requested', 'approved', 'return_requested', 'return_received', 'refund_processing')
  ) INTO v_has_active_claim;

  IF v_has_active_claim THEN
    IF v_is_report_delivering THEN
      RAISE EXCEPTION 'ACTIVE_CLAIM_BLOCKS_REPORT_APPROVAL: order % has an active refund/cancel claim', NEW.id;
    END IF;
    IF v_is_shipping_dispatching THEN
      RAISE EXCEPTION 'ACTIVE_CLAIM_BLOCKS_SHIPPING: order % has an active refund/cancel claim', NEW.id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_order_fulfillment_on_active_claim ON public.orders;
CREATE TRIGGER trg_block_order_fulfillment_on_active_claim
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.block_order_fulfillment_on_active_claim();

COMMIT;
