-- ============================================================================
-- MASTER 02 — STEP 09: 쿠폰 관리 시스템 (027)
-- 대상:
--   1. public.coupons (쿠폰 마스터)
--   2. public.user_coupons (회원 발급 쿠폰)
--   3. public.coupon_redemptions (주문별 쿠폰 예약·확정·해제·복원 스냅샷)
--   4. public.orders 최소 확장 (coupon_id, coupon_snapshot)
--   5. 원자적 쿠폰 예약/확정/해제/복원 RPC 함수 (service_role 전용)
-- 주의:
--   - 기존 주문·결제·상품·회원·이메일 데이터 및 기존 RPC 시그니처는 변경하지 않음
--   - 모든 쿠폰 테이블 RLS 활성화 및 anon/authenticated 직접 접근 전면 차단
-- ============================================================================

BEGIN;

-- 1. 쿠폰 마스터 테이블
CREATE TABLE IF NOT EXISTS public.coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  code text,
  description text,
  discount_type text NOT NULL CHECK (discount_type IN ('fixed', 'percent')),
  discount_value integer NOT NULL CHECK (discount_value > 0),
  max_discount_amount integer CHECK (max_discount_amount IS NULL OR max_discount_amount > 0),
  min_order_amount integer NOT NULL DEFAULT 0 CHECK (min_order_amount >= 0),
  issue_type text NOT NULL CHECK (issue_type IN ('code', 'signup_auto', 'first_purchase', 'repurchase', 'direct')),
  target_audience text NOT NULL DEFAULT 'member' CHECK (target_audience IN ('member', 'all')),
  apply_scope text NOT NULL DEFAULT 'all' CHECK (apply_scope IN ('all', 'products', 'product_types')),
  applicable_product_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  applicable_product_types text[] NOT NULL DEFAULT ARRAY[]::text[],
  allow_sale_overlap boolean NOT NULL DEFAULT false,
  allow_bundle boolean NOT NULL DEFAULT false,
  allow_addon boolean NOT NULL DEFAULT false,
  total_quantity integer CHECK (total_quantity IS NULL OR total_quantity > 0),
  per_user_limit integer NOT NULL DEFAULT 1 CHECK (per_user_limit > 0),
  validity_type text NOT NULL DEFAULT 'fixed_period' CHECK (validity_type IN ('fixed_period', 'days_after_issue')),
  starts_at timestamptz,
  ends_at timestamptz,
  valid_days integer CHECK (valid_days IS NULL OR valid_days > 0),
  restore_on_full_cancel boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  is_archived boolean NOT NULL DEFAULT false,
  campaign_tag text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_coupons_percent_range CHECK (
    discount_type <> 'percent' OR (discount_value >= 1 AND discount_value <= 100)
  ),
  CONSTRAINT chk_coupons_fixed_period CHECK (
    validity_type <> 'fixed_period' OR (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
  ),
  CONSTRAINT chk_coupons_days_after_issue CHECK (
    validity_type <> 'days_after_issue' OR (valid_days IS NOT NULL AND valid_days >= 1)
  ),
  CONSTRAINT chk_coupons_guest_only_code CHECK (
    target_audience <> 'all' OR issue_type = 'code'
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_coupons_code_upper
  ON public.coupons (upper(btrim(code)))
  WHERE code IS NOT NULL AND btrim(code) <> '';

CREATE INDEX IF NOT EXISTS idx_coupons_active_issue_type
  ON public.coupons (is_active, is_archived, issue_type, created_at DESC);

-- 2. 회원 발급 쿠폰 테이블
CREATE TABLE IF NOT EXISTS public.user_coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id uuid NOT NULL REFERENCES public.coupons(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL,
  issue_source text NOT NULL DEFAULT 'direct'
    CHECK (issue_source IN ('signup_auto', 'direct', 'repurchase', 'campaign', 'code_claim')),
  status text NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'reserved', 'used', 'expired', 'revoked')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  reserved_order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  used_order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  used_at timestamptz,
  restored_at timestamptz,
  issued_by uuid,
  memo text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 신규 회원가입 자동 발급 중복 방지 (동일 쿠폰 + 동일 회원 1회만 발급)
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_coupons_signup_auto
  ON public.user_coupons (coupon_id, user_id)
  WHERE issue_source = 'signup_auto';

CREATE INDEX IF NOT EXISTS idx_user_coupons_user_status
  ON public.user_coupons (user_id, status, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_coupons_coupon_status
  ON public.user_coupons (coupon_id, status);

-- 3. 주문별 쿠폰 사용/예약/복원 스냅샷 테이블 (주문당 쿠폰 1개 강제)
CREATE TABLE IF NOT EXISTS public.coupon_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  coupon_id uuid NOT NULL REFERENCES public.coupons(id) ON DELETE RESTRICT,
  user_coupon_id uuid REFERENCES public.user_coupons(id) ON DELETE SET NULL,
  user_id uuid,
  buyer_type text NOT NULL CHECK (buyer_type IN ('member', 'guest')),
  customer_email text,
  status text NOT NULL CHECK (status IN ('reserved', 'used', 'released', 'restored')),
  coupon_name_snapshot text NOT NULL,
  coupon_code_snapshot text,
  discount_type_snapshot text NOT NULL CHECK (discount_type_snapshot IN ('fixed', 'percent')),
  discount_value_snapshot integer NOT NULL CHECK (discount_value_snapshot > 0),
  discount_amount integer NOT NULL CHECK (discount_amount >= 0),
  final_total_amount integer NOT NULL CHECK (final_total_amount > 0),
  item_allocations jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_first_purchase boolean NOT NULL DEFAULT false,
  is_repurchase boolean NOT NULL DEFAULT false,
  reserved_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  released_at timestamptz,
  restored_at timestamptz,
  release_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_coupon_status
  ON public.coupon_redemptions (coupon_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_user_coupon
  ON public.coupon_redemptions (user_id, coupon_id, status)
  WHERE user_id IS NOT NULL;

-- 4. 기존 orders 테이블 최소 확장 (기존 주문 데이터 100% 보존)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS coupon_id uuid REFERENCES public.coupons(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS coupon_snapshot jsonb;

CREATE INDEX IF NOT EXISTS idx_orders_coupon_id
  ON public.orders (coupon_id)
  WHERE coupon_id IS NOT NULL;

-- 5. RLS 및 최소 접근 권한 (anon / authenticated 직접 접근 전면 차단, service_role 전용)
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupon_redemptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.coupons FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.user_coupons FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.coupon_redemptions FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.coupons TO service_role;
GRANT ALL ON TABLE public.user_coupons TO service_role;
GRANT ALL ON TABLE public.coupon_redemptions TO service_role;

-- 6. 원자적 쿠폰 예약 RPC (동시 주문 수량 초과·중복 사용 방지)
CREATE OR REPLACE FUNCTION public.reserve_coupon_for_order(
  p_order_id uuid,
  p_coupon_id uuid,
  p_user_coupon_id uuid,
  p_user_id uuid,
  p_buyer_type text,
  p_customer_email text,
  p_discount_amount integer,
  p_final_total_amount integer,
  p_item_allocations jsonb,
  p_is_first_purchase boolean,
  p_is_repurchase boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_coupon public.coupons%ROWTYPE;
  v_uc public.user_coupons%ROWTYPE;
  v_existing public.coupon_redemptions%ROWTYPE;
  v_active_total_count integer := 0;
  v_user_active_count integer := 0;
  v_snapshot jsonb;
  v_now timestamptz := now();
BEGIN
  -- 멱등성: 동일 주문에 이미 예약/확정된 기록이 있으면 그대로 반환
  SELECT * INTO v_existing
  FROM public.coupon_redemptions
  WHERE order_id = p_order_id;

  IF FOUND THEN
    IF v_existing.coupon_id = p_coupon_id AND v_existing.status IN ('reserved', 'used') THEN
      RETURN jsonb_build_object(
        'ok', true,
        'deduplicated', true,
        'redemption_id', v_existing.id,
        'status', v_existing.status
      );
    END IF;
    RAISE EXCEPTION 'COUPON_ALREADY_BOUND: order already has a coupon redemption';
  END IF;

  -- 쿠폰 행 락 (동시 주문 수량 초과 방지)
  SELECT * INTO v_coupon
  FROM public.coupons
  WHERE id = p_coupon_id
  FOR UPDATE;

  IF NOT FOUND OR v_coupon.is_active IS NOT TRUE OR v_coupon.is_archived IS TRUE THEN
    RAISE EXCEPTION 'COUPON_INACTIVE: coupon is not active';
  END IF;

  IF v_coupon.validity_type = 'fixed_period' THEN
    IF v_coupon.starts_at IS NOT NULL AND v_now < v_coupon.starts_at THEN
      RAISE EXCEPTION 'COUPON_NOT_STARTED: coupon period has not started';
    END IF;
    IF v_coupon.ends_at IS NOT NULL AND v_now >= v_coupon.ends_at THEN
      RAISE EXCEPTION 'COUPON_EXPIRED: coupon period has ended';
    END IF;
  END IF;

  -- 첫 구매 전용 쿠폰: 서로 다른 첫 구매 쿠폰을 사용한 동시 주문에서도 중복 적용 원천 차단
  IF v_coupon.issue_type = 'first_purchase' AND p_user_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('bdh_first_purchase_coupon:' || p_user_id::text));

    IF EXISTS (
      SELECT 1
      FROM public.coupon_redemptions cr
      JOIN public.coupons c ON c.id = cr.coupon_id
      WHERE cr.user_id = p_user_id
        AND c.issue_type = 'first_purchase'
        AND cr.status IN ('reserved', 'used')
    ) THEN
      RAISE EXCEPTION 'FIRST_PURCHASE_COUPON_ALREADY_USED: user already has an active or used first-purchase coupon';
    END IF;
  END IF;

  -- 총 사용 가능 수량 제한 검사 (예약 + 사용 완료 합계)
  IF v_coupon.total_quantity IS NOT NULL THEN
    SELECT count(*) INTO v_active_total_count
    FROM public.coupon_redemptions
    WHERE coupon_id = p_coupon_id
      AND status IN ('reserved', 'used');

    IF v_active_total_count >= v_coupon.total_quantity THEN
      RAISE EXCEPTION 'COUPON_QUANTITY_EXHAUSTED: coupon quantity limit reached';
    END IF;
  END IF;

  -- 회원별 사용 횟수 제한 검사 (예약 + 사용 완료 합계)
  IF p_buyer_type = 'member' AND p_user_id IS NOT NULL THEN
    SELECT count(*) INTO v_user_active_count
    FROM public.coupon_redemptions
    WHERE coupon_id = p_coupon_id
      AND user_id = p_user_id
      AND status IN ('reserved', 'used');

    IF v_user_active_count >= v_coupon.per_user_limit THEN
      RAISE EXCEPTION 'COUPON_USER_LIMIT_REACHED: user coupon usage limit reached';
    END IF;
  END IF;

  -- 발급된 개별 user_coupon이 지정된 경우 행 락 후 상태 전이
  IF p_user_coupon_id IS NOT NULL THEN
    SELECT * INTO v_uc
    FROM public.user_coupons
    WHERE id = p_user_coupon_id
    FOR UPDATE;

    IF NOT FOUND OR v_uc.coupon_id <> p_coupon_id OR v_uc.user_id IS DISTINCT FROM p_user_id THEN
      RAISE EXCEPTION 'USER_COUPON_NOT_FOUND: user coupon ownership mismatch';
    END IF;

    IF v_uc.status <> 'available' THEN
      RAISE EXCEPTION 'USER_COUPON_UNAVAILABLE: user coupon status is %', v_uc.status;
    END IF;

    IF v_uc.expires_at IS NOT NULL AND v_now >= v_uc.expires_at THEN
      UPDATE public.user_coupons
      SET status = 'expired', updated_at = v_now
      WHERE id = v_uc.id;
      RAISE EXCEPTION 'COUPON_EXPIRED: user coupon has expired';
    END IF;

    UPDATE public.user_coupons
    SET status = 'reserved',
        reserved_order_id = p_order_id,
        updated_at = v_now
    WHERE id = v_uc.id;
  END IF;

  INSERT INTO public.coupon_redemptions (
    order_id,
    coupon_id,
    user_coupon_id,
    user_id,
    buyer_type,
    customer_email,
    status,
    coupon_name_snapshot,
    coupon_code_snapshot,
    discount_type_snapshot,
    discount_value_snapshot,
    discount_amount,
    final_total_amount,
    item_allocations,
    is_first_purchase,
    is_repurchase,
    reserved_at,
    updated_at
  ) VALUES (
    p_order_id,
    p_coupon_id,
    p_user_coupon_id,
    p_user_id,
    p_buyer_type,
    p_customer_email,
    'reserved',
    v_coupon.name,
    v_coupon.code,
    v_coupon.discount_type,
    v_coupon.discount_value,
    p_discount_amount,
    p_final_total_amount,
    COALESCE(p_item_allocations, '[]'::jsonb),
    COALESCE(p_is_first_purchase, false),
    COALESCE(p_is_repurchase, false),
    v_now,
    v_now
  )
  RETURNING * INTO v_existing;

  v_snapshot := jsonb_build_object(
    'couponId', v_coupon.id,
    'userCouponId', p_user_coupon_id,
    'name', v_coupon.name,
    'code', v_coupon.code,
    'discountType', v_coupon.discount_type,
    'discountValue', v_coupon.discount_value,
    'discountAmount', p_discount_amount,
    'finalTotalAmount', p_final_total_amount,
    'itemAllocations', COALESCE(p_item_allocations, '[]'::jsonb)
  );

  UPDATE public.orders
  SET coupon_id = v_coupon.id,
      coupon_snapshot = v_snapshot
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'ok', true,
    'deduplicated', false,
    'redemption_id', v_existing.id,
    'status', v_existing.status
  );
END;
$$;

-- 7. 결제 승인/입금 확인 시 쿠폰 사용 확정 RPC (멱등성 보장)
CREATE OR REPLACE FUNCTION public.confirm_coupon_for_order(
  p_order_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_red public.coupon_redemptions%ROWTYPE;
  v_now timestamptz := now();
BEGIN
  SELECT * INTO v_red
  FROM public.coupon_redemptions
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true, 'changed', false, 'reason', 'no_coupon');
  END IF;

  IF v_red.status = 'used' THEN
    RETURN jsonb_build_object('ok', true, 'changed', false, 'status', 'used');
  END IF;

  IF v_red.status <> 'reserved' THEN
    RETURN jsonb_build_object('ok', false, 'changed', false, 'status', v_red.status);
  END IF;

  UPDATE public.coupon_redemptions
  SET status = 'used',
      confirmed_at = v_now,
      updated_at = v_now
  WHERE id = v_red.id;

  IF v_red.user_coupon_id IS NOT NULL THEN
    UPDATE public.user_coupons
    SET status = 'used',
        used_order_id = p_order_id,
        used_at = v_now,
        updated_at = v_now
    WHERE id = v_red.user_coupon_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'changed', true, 'status', 'used');
END;
$$;

-- 8. 결제 실패 / 미입금 주문 취소 시 쿠폰 예약 해제 RPC
CREATE OR REPLACE FUNCTION public.release_coupon_for_order(
  p_order_id uuid,
  p_reason text DEFAULT 'payment_cancelled'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_red public.coupon_redemptions%ROWTYPE;
  v_uc public.user_coupons%ROWTYPE;
  v_order_status text;
  v_payment_status text;
  v_now timestamptz := now();
  v_next_uc_status text;
BEGIN
  -- 이미 결제 승인 완료된 주문은 어떤 경로로도 예약 해제 불가 (이중 방어)
  SELECT order_status, payment_status INTO v_order_status, v_payment_status
  FROM public.orders
  WHERE id = p_order_id
  FOR SHARE;

  IF v_order_status IN ('paid', 'completed') OR v_payment_status = '결제완료' THEN
    RETURN jsonb_build_object('ok', false, 'changed', false, 'reason', 'already_paid');
  END IF;

  SELECT * INTO v_red
  FROM public.coupon_redemptions
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true, 'changed', false, 'reason', 'no_coupon');
  END IF;

  IF v_red.status = 'released' THEN
    RETURN jsonb_build_object('ok', true, 'changed', false, 'status', 'released');
  END IF;

  -- 이미 사용 확정된 쿠폰은 예약 해제하지 않음 (전액 환불 복원 경로 사용)
  IF v_red.status <> 'reserved' THEN
    RETURN jsonb_build_object('ok', false, 'changed', false, 'status', v_red.status);
  END IF;

  UPDATE public.coupon_redemptions
  SET status = 'released',
      released_at = v_now,
      release_reason = left(COALESCE(NULLIF(btrim(p_reason), ''), 'payment_cancelled'), 200),
      updated_at = v_now
  WHERE id = v_red.id;

  IF v_red.user_coupon_id IS NOT NULL THEN
    SELECT * INTO v_uc
    FROM public.user_coupons
    WHERE id = v_red.user_coupon_id
    FOR UPDATE;

    IF FOUND AND v_uc.status = 'reserved' THEN
      v_next_uc_status := CASE
        WHEN v_uc.expires_at IS NOT NULL AND v_now >= v_uc.expires_at THEN 'expired'
        ELSE 'available'
      END;

      UPDATE public.user_coupons
      SET status = v_next_uc_status,
          reserved_order_id = NULL,
          updated_at = v_now
      WHERE id = v_uc.id;
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'changed', true, 'status', 'released');
END;
$$;

-- 9. 전액 취소/전액 환불 완료 시 쿠폰 복원 RPC (유효기간 잔여 + 복원 허용 쿠폰만 복원)
CREATE OR REPLACE FUNCTION public.restore_coupon_on_full_refund(
  p_order_id uuid,
  p_reason text DEFAULT 'full_refund'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_red public.coupon_redemptions%ROWTYPE;
  v_coupon public.coupons%ROWTYPE;
  v_uc public.user_coupons%ROWTYPE;
  v_now timestamptz := now();
  v_is_expired boolean := false;
BEGIN
  SELECT * INTO v_red
  FROM public.coupon_redemptions
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true, 'restored', false, 'reason', 'no_coupon');
  END IF;

  IF v_red.status = 'restored' THEN
    RETURN jsonb_build_object('ok', true, 'restored', false, 'reason', 'already_restored');
  END IF;

  IF v_red.status = 'reserved' THEN
    RETURN public.release_coupon_for_order(p_order_id, p_reason);
  END IF;

  IF v_red.status <> 'used' THEN
    RETURN jsonb_build_object('ok', true, 'restored', false, 'reason', 'not_used');
  END IF;

  SELECT * INTO v_coupon
  FROM public.coupons
  WHERE id = v_red.coupon_id;

  IF NOT FOUND OR v_coupon.restore_on_full_cancel IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', true, 'restored', false, 'reason', 'restore_disabled');
  END IF;

  -- 유효기간 만료 여부 확인 (만료 쿠폰은 자동 재발급하지 않음)
  IF v_coupon.validity_type = 'fixed_period' AND v_coupon.ends_at IS NOT NULL AND v_now >= v_coupon.ends_at THEN
    v_is_expired := true;
  END IF;

  IF v_red.user_coupon_id IS NOT NULL THEN
    SELECT * INTO v_uc
    FROM public.user_coupons
    WHERE id = v_red.user_coupon_id
    FOR UPDATE;

    IF FOUND AND v_uc.expires_at IS NOT NULL AND v_now >= v_uc.expires_at THEN
      v_is_expired := true;
    END IF;
  END IF;

  IF v_is_expired THEN
    RETURN jsonb_build_object('ok', true, 'restored', false, 'reason', 'expired');
  END IF;

  UPDATE public.coupon_redemptions
  SET status = 'restored',
      restored_at = v_now,
      release_reason = left(COALESCE(NULLIF(btrim(p_reason), ''), 'full_refund'), 200),
      updated_at = v_now
  WHERE id = v_red.id;

  IF v_red.user_coupon_id IS NOT NULL AND v_uc.id IS NOT NULL THEN
    UPDATE public.user_coupons
    SET status = 'available',
        reserved_order_id = NULL,
        used_order_id = NULL,
        used_at = NULL,
        restored_at = v_now,
        updated_at = v_now
    WHERE id = v_uc.id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'restored', true, 'status', 'restored');
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_coupon_for_order(uuid, uuid, uuid, uuid, text, text, integer, integer, jsonb, boolean, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_coupon_for_order(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_coupon_for_order(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.restore_coupon_on_full_refund(uuid, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.reserve_coupon_for_order(uuid, uuid, uuid, uuid, text, text, integer, integer, jsonb, boolean, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_coupon_for_order(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_coupon_for_order(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.restore_coupon_on_full_refund(uuid, text) TO service_role;

COMMIT;
