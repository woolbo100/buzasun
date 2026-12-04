-- ============================================================================
-- 백도화(baekdohwa) STEP 03-1: 결제·주문 관리 시스템 2단계 DB 마이그레이션 (최종 보완본)
-- 주의: 로컬 검증용이며, 운영 DB 실행은 별도 승인 후 진행합니다.
-- ============================================================================
BEGIN;

-- ----------------------------------------------------------------------------
-- 1. 기존 orders 테이블 확장 (기존 23건 보존, 테스트/검증 여부는 미확인 상태)
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS merchant_uid text,
  ADD COLUMN IF NOT EXISTS order_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS subtotal_amount integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS shipping_fee integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_amount integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_amount integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_test boolean DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS is_legacy boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS legacy_verification_status text NOT NULL DEFAULT 'unverified',
  ADD COLUMN IF NOT EXISTS bank_name text,
  ADD COLUMN IF NOT EXISTS bank_account text,
  ADD COLUMN IF NOT EXISTS account_holder text,
  ADD COLUMN IF NOT EXISTS depositor_name text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.orders
SET
  merchant_uid = COALESCE(merchant_uid, 'LEGACY-' || replace(id::text, '-', '')),
  order_status = CASE
    WHEN payment_status = '결제완료' THEN 'paid'
    WHEN payment_status = '환불완료' THEN 'refunded'
    ELSE 'pending'
  END,
  payment_method = COALESCE(payment_method, 'legacy'),
  subtotal_amount = CASE WHEN subtotal_amount = 0 THEN COALESCE(amount, 0) ELSE subtotal_amount END,
  total_amount = CASE WHEN total_amount = 0 THEN COALESCE(amount, 0) ELSE total_amount END,
  is_legacy = true
WHERE merchant_uid IS NULL;

ALTER TABLE public.orders ALTER COLUMN merchant_uid SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_merchant_uid_key') THEN
    ALTER TABLE public.orders ADD CONSTRAINT orders_merchant_uid_key UNIQUE (merchant_uid);
  END IF;
END $$;

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_status_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_status_check
  CHECK (payment_status IN ('결제대기', '결제완료', '결제실패', '환불완료', '취소완료'));

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_order_status_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_order_status_check
  CHECK (order_status IN ('pending', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled', 'refunded'));

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_payment_method_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_method_check
  CHECK (payment_method IS NULL OR payment_method IN ('card', 'easy_pay', 'bank_transfer_manual', 'legacy'));

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_legacy_verification_status_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_legacy_verification_status_check
  CHECK (legacy_verification_status IN ('unverified', 'verified_paid', 'verified_test', 'unmatched'));

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_amount_consistency_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_amount_consistency_check
  CHECK (
    subtotal_amount >= 0
    AND shipping_fee >= 0
    AND discount_amount >= 0
    AND total_amount >= 0
    AND total_amount = subtotal_amount + shipping_fee - discount_amount
  );

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON public.orders (user_id);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON public.orders (created_at DESC);

-- orders 직접 UPDATE로 payment_status 및 금액/주문번호 우회 변경 차단 트리거
CREATE OR REPLACE FUNCTION public.guard_orders_payment_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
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
     OR NEW.merchant_uid IS DISTINCT FROM OLD.merchant_uid THEN
    RAISE EXCEPTION 'Direct modification of payment, order_status, user_id, is_test, or amount fields is prohibited; use verified server API';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_orders_payment_fields ON public.orders;
CREATE TRIGGER trg_guard_orders_payment_fields
BEFORE UPDATE ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.guard_orders_payment_fields();

-- ----------------------------------------------------------------------------
-- 2. order_items (주문 당시 묶음 구성 스냅샷 bundle_snapshot 포함)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  product_slug text,
  product_name text NOT NULL,
  product_type text NOT NULL,
  option_name text,
  unit_price integer NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  discount_amount integer NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  line_total integer NOT NULL CHECK (line_total >= 0),
  bundle_snapshot jsonb,
  fulfillment_status text NOT NULL DEFAULT 'pending'
    CHECK (fulfillment_status IN ('pending', 'ready', 'writing', 'sent', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items (order_id);

-- ----------------------------------------------------------------------------
-- 3. payments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  imp_uid text UNIQUE,
  merchant_uid text NOT NULL,
  pg_provider text,
  pay_method text,
  status text NOT NULL CHECK (status IN ('ready', 'paid', 'failed', 'cancelled', 'partial_cancelled')),
  amount integer NOT NULL CHECK (amount >= 0),
  cancelled_amount integer NOT NULL DEFAULT 0,
  verified_at timestamptz,
  is_test boolean NOT NULL DEFAULT false,
  fail_reason text,
  sanitized_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_cancelled_amount_check CHECK (cancelled_amount >= 0 AND cancelled_amount <= amount)
);
CREATE INDEX IF NOT EXISTS idx_payments_order_id ON public.payments (order_id);
CREATE INDEX IF NOT EXISTS idx_payments_merchant_uid ON public.payments (merchant_uid);

-- ----------------------------------------------------------------------------
-- 4. payment_webhook_events
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  imp_uid text,
  merchant_uid text,
  status text,
  payload_hash text UNIQUE NOT NULL,
  sanitized_payload jsonb NOT NULL,
  processed boolean NOT NULL DEFAULT false,
  processed_at timestamptz,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_webhook_imp_uid ON public.payment_webhook_events (imp_uid);
CREATE INDEX IF NOT EXISTS idx_webhook_merchant_uid ON public.payment_webhook_events (merchant_uid);

-- ----------------------------------------------------------------------------
-- 5. ebooks & product_bundle_items (임의 묶음 매핑 자동 시드 제거, 관리자 확정 등록)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ebooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  title text NOT NULL,
  version text NOT NULL DEFAULT '1.0',
  storage_bucket text NOT NULL DEFAULT 'ebooks-private',
  storage_path text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_bundle_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bundle_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  ebook_id uuid NOT NULL REFERENCES public.ebooks(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bundle_product_id, ebook_id)
);

-- ----------------------------------------------------------------------------
-- 6. user_entitlements (ebook_id NULL 리포트 권한 중복 방지용 부분 유니크 인덱스)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_item_id uuid NOT NULL REFERENCES public.order_items(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  ebook_id uuid REFERENCES public.ebooks(id) ON DELETE SET NULL,
  entitlement_type text NOT NULL CHECK (entitlement_type IN ('ebook', 'report')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoke_reason text
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_entitlements_ebook
  ON public.user_entitlements (order_item_id, entitlement_type, ebook_id)
  WHERE ebook_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_entitlements_report
  ON public.user_entitlements (order_item_id, entitlement_type)
  WHERE ebook_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_entitlements_user_active ON public.user_entitlements (user_id, ebook_id, status);
CREATE INDEX IF NOT EXISTS idx_entitlements_order_id ON public.user_entitlements (order_id);

-- ----------------------------------------------------------------------------
-- 7. 비회원 OTP 인증 및 주문·이메일 단위 발급/시도 제한 테이블
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.guest_otp_rate_limits (
  email text NOT NULL,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  issued_count integer NOT NULL DEFAULT 1 CHECK (issued_count >= 1 AND issued_count <= 5),
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0 AND failed_attempts <= 5),
  locked_until timestamptz,
  PRIMARY KEY (email, order_id)
);

CREATE TABLE IF NOT EXISTS public.guest_order_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  otp_hash text NOT NULL,
  access_token_hash text UNIQUE,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 5),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_guest_verif_order_email ON public.guest_order_verifications (order_id, email);

-- ----------------------------------------------------------------------------
-- 8. admin_audit_logs
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_table text NOT NULL,
  target_id text NOT NULL,
  before_summary jsonb,
  after_summary jsonb,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_target ON public.admin_audit_logs (target_table, target_id);

-- ----------------------------------------------------------------------------
-- 9. ebooks-private bucket & storage policy
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('ebooks-private', 'ebooks-private', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "storage_ebooks_private_admin_all" ON storage.objects;
CREATE POLICY "storage_ebooks_private_admin_all"
ON storage.objects FOR ALL TO authenticated
USING (bucket_id = 'ebooks-private' AND public.is_admin())
WITH CHECK (bucket_id = 'ebooks-private' AND public.is_admin());

-- ----------------------------------------------------------------------------
-- 10. GRANT 최소 권한 + RLS
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.order_items FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.payments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.payment_webhook_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ebooks FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.product_bundle_items FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.user_entitlements FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.guest_otp_rate_limits FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.guest_order_verifications FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.admin_audit_logs FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.order_items TO authenticated;
GRANT SELECT ON TABLE public.payments TO authenticated;
GRANT SELECT ON TABLE public.payment_webhook_events TO authenticated;
GRANT SELECT (id, slug, product_id, title, version, is_active, created_at, updated_at) ON TABLE public.ebooks TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.ebooks TO authenticated;
GRANT SELECT ON TABLE public.product_bundle_items TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.product_bundle_items TO authenticated;
GRANT SELECT ON TABLE public.user_entitlements TO authenticated;
GRANT SELECT ON TABLE public.guest_otp_rate_limits TO authenticated;
GRANT SELECT ON TABLE public.guest_order_verifications TO authenticated;
GRANT SELECT ON TABLE public.admin_audit_logs TO authenticated;

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ebooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_bundle_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_otp_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_order_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "order_items_select_owner_or_admin" ON public.order_items;
CREATE POLICY "order_items_select_owner_or_admin"
ON public.order_items FOR SELECT TO authenticated
USING (public.is_admin() OR EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_items.order_id AND o.user_id = auth.uid()));

DROP POLICY IF EXISTS "payments_admin_select" ON public.payments;
CREATE POLICY "payments_admin_select" ON public.payments FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "webhooks_admin_select" ON public.payment_webhook_events;
CREATE POLICY "webhooks_admin_select" ON public.payment_webhook_events FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "guest_otp_rl_admin_select" ON public.guest_otp_rate_limits;
CREATE POLICY "guest_otp_rl_admin_select" ON public.guest_otp_rate_limits FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "guest_verif_admin_select" ON public.guest_order_verifications;
CREATE POLICY "guest_verif_admin_select" ON public.guest_order_verifications FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "audit_logs_admin_select" ON public.admin_audit_logs;
CREATE POLICY "audit_logs_admin_select" ON public.admin_audit_logs FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "ebooks_public_select" ON public.ebooks;
DROP POLICY IF EXISTS "ebooks_anon_select" ON public.ebooks;
CREATE POLICY "ebooks_anon_select"
ON public.ebooks FOR SELECT TO anon USING (is_active = true);

DROP POLICY IF EXISTS "ebooks_auth_select" ON public.ebooks;
CREATE POLICY "ebooks_auth_select"
ON public.ebooks FOR SELECT TO authenticated USING (is_active = true OR public.is_admin());

DROP POLICY IF EXISTS "ebooks_admin_write" ON public.ebooks;
CREATE POLICY "ebooks_admin_write" ON public.ebooks FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "bundle_items_public_select" ON public.product_bundle_items;
CREATE POLICY "bundle_items_public_select" ON public.product_bundle_items FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "bundle_items_admin_write" ON public.product_bundle_items;
CREATE POLICY "bundle_items_admin_write" ON public.product_bundle_items FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "entitlements_select_owner_or_admin" ON public.user_entitlements;
CREATE POLICY "entitlements_select_owner_or_admin"
ON public.user_entitlements FOR SELECT TO authenticated USING ((auth.uid() = user_id) OR public.is_admin());

-- ----------------------------------------------------------------------------
-- 11. 원자적 결제 확정 RPC (service_role 전용, 검증 강화)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_verified_payment(
  p_order_id uuid, p_imp_uid text, p_merchant_uid text, p_pg_provider text,
  p_pay_method text, p_paid_amount integer, p_is_test boolean, p_sanitized_payload jsonb
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_existing_payment_order_id uuid;
  v_inserted_payment_id uuid;
  v_existing_paid_imp_uid text;
  v_items_sum integer;
BEGIN
  -- 0) imp_uid / merchant_uid NULL 및 빈 문자열 차단
  IF p_imp_uid IS NULL OR btrim(p_imp_uid) = ''
     OR p_merchant_uid IS NULL OR btrim(p_merchant_uid) = '' THEN
    RAISE EXCEPTION 'imp_uid and merchant_uid must not be null or empty';
  END IF;

  -- 1) 주문 행 잠금
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;

  -- 2) merchant_uid 일치 검증
  IF v_order.merchant_uid <> p_merchant_uid THEN
    RAISE EXCEPTION 'merchant_uid mismatch: expected %, got %', v_order.merchant_uid, p_merchant_uid;
  END IF;

  -- 3) 취소·환불된 주문의 결제완료 재전환 차단
  IF v_order.payment_status IN ('환불완료', '취소완료')
     OR v_order.order_status IN ('cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Cannot confirm payment for cancelled/refunded order: %', p_order_id;
  END IF;

  -- 4) 동일 imp_uid가 다른 주문에 이미 연결되어 있는지 차단
  SELECT order_id INTO v_existing_payment_order_id
  FROM public.payments WHERE imp_uid = p_imp_uid;
  IF FOUND AND v_existing_payment_order_id <> p_order_id THEN
    RAISE EXCEPTION 'imp_uid % is already linked to another order %', p_imp_uid, v_existing_payment_order_id;
  END IF;

  -- 5) 이미 결제완료된 주문은 실제 동일 결제 기록(payments.status='paid')이 있는 경우에만 멱등 반환
  IF v_order.payment_status = '결제완료' THEN
    SELECT imp_uid INTO v_existing_paid_imp_uid
    FROM public.payments WHERE order_id = p_order_id AND status = 'paid' LIMIT 1;
    IF v_existing_paid_imp_uid IS NULL OR v_existing_paid_imp_uid <> p_imp_uid THEN
      RAISE EXCEPTION 'Order % already paid without matching payment record %', p_order_id, p_imp_uid;
    END IF;
    RETURN;
  END IF;

  -- 6) 주문 상품 합계, 최종 결제 금액 및 묶음 스냅샷 필수 검증
  SELECT COALESCE(SUM(line_total), 0) INTO v_items_sum
  FROM public.order_items WHERE order_id = p_order_id;
  IF v_items_sum <> v_order.subtotal_amount THEN
    RAISE EXCEPTION 'order_items sum % does not match subtotal_amount %', v_items_sum, v_order.subtotal_amount;
  END IF;
  IF v_order.total_amount <> p_paid_amount THEN
    RAISE EXCEPTION 'Amount mismatch: expected %, got %', v_order.total_amount, p_paid_amount;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.order_items oi
    WHERE oi.order_id = p_order_id
      AND oi.bundle_snapshot IS NULL
      AND EXISTS (SELECT 1 FROM public.product_bundle_items pbi WHERE pbi.bundle_product_id = oi.product_id)
  ) THEN
    RAISE EXCEPTION 'Missing bundle_snapshot for bundle order_item in order %', p_order_id;
  END IF;

  -- 7) 결제 기록 원자적 삽입 (동시 요청 시 동일 imp_uid 덮어쓰기 방지)
  INSERT INTO public.payments (order_id, imp_uid, merchant_uid, pg_provider, pay_method, status, amount, verified_at, is_test, sanitized_payload)
  VALUES (p_order_id, p_imp_uid, p_merchant_uid, p_pg_provider, p_pay_method, 'paid', p_paid_amount, now(), p_is_test, p_sanitized_payload)
  ON CONFLICT (imp_uid) DO NOTHING
  RETURNING id INTO v_inserted_payment_id;

  IF v_inserted_payment_id IS NULL THEN
    SELECT order_id INTO v_existing_payment_order_id
    FROM public.payments WHERE imp_uid = p_imp_uid;
    IF v_existing_payment_order_id <> p_order_id THEN
      RAISE EXCEPTION 'Concurrent payment conflict: imp_uid % already claimed by order %', p_imp_uid, v_existing_payment_order_id;
    END IF;
    UPDATE public.payments SET status = 'paid', verified_at = now(), updated_at = now()
    WHERE imp_uid = p_imp_uid AND order_id = p_order_id;
  END IF;

  PERFORM set_config('app.allow_payment_mutation', 'on', true);

  UPDATE public.orders
  SET payment_status = '결제완료', order_status = 'paid', payment_method = COALESCE(p_pay_method, payment_method), is_test = p_is_test, updated_at = now()
  WHERE id = p_order_id;

  -- 8) 단품 전자책 권한 부여
  INSERT INTO public.user_entitlements (user_id, order_id, order_item_id, product_id, ebook_id, entitlement_type, status)
  SELECT v_order.user_id, v_order.id, oi.id, oi.product_id, e.id, 'ebook', 'active'
  FROM public.order_items oi JOIN public.ebooks e ON e.product_id = oi.product_id
  WHERE oi.order_id = p_order_id
  ON CONFLICT (order_item_id, entitlement_type, ebook_id) WHERE ebook_id IS NOT NULL DO NOTHING;

  -- 9) 묶음 상품: 주문 당시 bundle_snapshot만 사용 (현재 product_bundle_items로 대체 금지)
  INSERT INTO public.user_entitlements (user_id, order_id, order_item_id, product_id, ebook_id, entitlement_type, status)
  SELECT v_order.user_id, v_order.id, oi.id, oi.product_id, (snap->>'ebook_id')::uuid, 'ebook', 'active'
  FROM public.order_items oi,
       jsonb_array_elements(oi.bundle_snapshot) AS snap
  WHERE oi.order_id = p_order_id
    AND oi.bundle_snapshot IS NOT NULL
  ON CONFLICT (order_item_id, entitlement_type, ebook_id) WHERE ebook_id IS NOT NULL DO NOTHING;

  -- 10) 리포트 권한 부여 (ebook_id IS NULL 중복 방지 인덱스 적용)
  INSERT INTO public.user_entitlements (user_id, order_id, order_item_id, product_id, ebook_id, entitlement_type, status)
  SELECT v_order.user_id, v_order.id, oi.id, oi.product_id, NULL, 'report', 'active'
  FROM public.order_items oi
  LEFT JOIN public.ebooks e ON e.product_id = oi.product_id
  WHERE oi.order_id = p_order_id
    AND oi.bundle_snapshot IS NULL
    AND e.id IS NULL
    AND oi.product_type = 'digital_report'
  ON CONFLICT (order_item_id, entitlement_type) WHERE ebook_id IS NULL DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_verified_payment(uuid, text, text, text, text, integer, boolean, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_verified_payment(uuid, text, text, text, text, integer, boolean, jsonb) TO service_role;

COMMIT;
