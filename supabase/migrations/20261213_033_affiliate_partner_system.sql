-- ============================================================================
-- MASTER 03 — STEP 14-A: 백도화 추천인·인플루언서 파트너 시스템 (033)
-- 주의:
--   - 기존 orders, order_items, payments, products, profiles, crm_*, newsletter_*
--     테이블 및 001~032번 마이그레이션은 일절 변경하지 않는다.
--   - 향후 자명스쿨 재사용을 위해 모든 테이블은 brand 컬럼으로 분리한다.
--   - 주민등록번호 등 민감 고유식별정보 컬럼은 DB에 저장하지 않으며,
--     초기에는 계좌번호 마스킹 정보만 저장한다.
--   - 모든 테이블은 RLS 활성화 및 PUBLIC/anon/authenticated 직접 접근 전면 차단
--     (service_role 전용)으로 보호한다.
-- ============================================================================

BEGIN;

-- 1. 브랜드별 추천인·파트너 정책 설정 (하드코딩 금지, 추후 변경 가능)
CREATE TABLE IF NOT EXISTS public.affiliate_settings (
  brand text PRIMARY KEY DEFAULT 'baekdohwa',
  enabled boolean NOT NULL DEFAULT false,
  default_commission_rate_bps integer NOT NULL DEFAULT 3000
    CHECK (default_commission_rate_bps BETWEEN 0 AND 10000),
  commission_basis text NOT NULL DEFAULT 'net_paid_product'
    CHECK (commission_basis IN ('net_paid_product', 'ex_vat_supply')),
  attribution_window_days integer NOT NULL DEFAULT 30
    CHECK (attribution_window_days BETWEEN 1 AND 365),
  settlement_hold_days integer NOT NULL DEFAULT 30
    CHECK (settlement_hold_days BETWEEN 0 AND 180),
  min_payout_amount integer NOT NULL DEFAULT 10000
    CHECK (min_payout_amount >= 0),
  payout_day_of_month integer NOT NULL DEFAULT 15
    CHECK (payout_day_of_month BETWEEN 1 AND 28),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.affiliate_settings (
  brand,
  enabled,
  default_commission_rate_bps,
  commission_basis,
  attribution_window_days,
  settlement_hold_days,
  min_payout_amount,
  payout_day_of_month
)
VALUES ('baekdohwa', false, 3000, 'net_paid_product', 30, 30, 10000, 15)
ON CONFLICT (brand) DO NOTHING;

-- 2. 제휴 파트너 마스터 (관리자 직접 등록·선정, 세무 유형·세율은 관리자 확인 후 설정)
CREATE TABLE IF NOT EXISTS public.affiliate_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  channel_type text NOT NULL DEFAULT 'instagram'
    CHECK (channel_type IN ('instagram', 'youtube', 'blog', 'threads', 'tiktok', 'community', 'other')),
  channel_url text,
  contact_email text,
  contact_phone text,
  linked_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  referral_code text NOT NULL CHECK (referral_code ~ '^[A-Z0-9_-]{3,32}$'),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'paused', 'ended')),
  default_commission_rate_bps integer
    CHECK (default_commission_rate_bps IS NULL OR default_commission_rate_bps BETWEEN 0 AND 10000),
  -- 세무 유형: 3.3% 일괄 강제 금지 — 관리자 확인 후 유형과 적용 세율(bps)을 명시 설정
  tax_type text NOT NULL DEFAULT 'pending_review'
    CHECK (tax_type IN (
      'pending_review',
      'individual_withholding',
      'business_vat_included',
      'business_vat_separate',
      'tax_exempt'
    )),
  withholding_rate_bps integer
    CHECK (withholding_rate_bps IS NULL OR withholding_rate_bps BETWEEN 0 AND 5000),
  business_vat_rate_bps integer NOT NULL DEFAULT 1000
    CHECK (business_vat_rate_bps BETWEEN 0 AND 3000),
  payout_bank_name text,
  payout_account_holder text,
  payout_account_number_masked text,
  admin_memo text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_affiliate_partners_brand_code UNIQUE (brand, referral_code)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_partners_brand_status
  ON public.affiliate_partners (brand, status, created_at DESC);

-- 3. 파트너별·상품별 수수료 차등 적용 및 제외 규칙
--    (우선순위: 파트너 전용 상품 규칙 > 브랜드 전체 상품 규칙 > 파트너 기본 요율 > 브랜드 기본 요율)
CREATE TABLE IF NOT EXISTS public.affiliate_partner_product_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  partner_id uuid REFERENCES public.affiliate_partners(id) ON DELETE CASCADE,
  product_id text NOT NULL,
  is_excluded boolean NOT NULL DEFAULT false,
  commission_rate_bps integer
    CHECK (commission_rate_bps IS NULL OR commission_rate_bps BETWEEN 0 AND 10000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_affiliate_product_rules_partner
  ON public.affiliate_partner_product_rules (brand, partner_id, product_id)
  WHERE partner_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_affiliate_product_rules_global
  ON public.affiliate_partner_product_rules (brand, product_id)
  WHERE partner_id IS NULL;

-- 4. 추천 링크 유입 클릭 로그
CREATE TABLE IF NOT EXISTS public.affiliate_clicks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  partner_id uuid NOT NULL REFERENCES public.affiliate_partners(id) ON DELETE CASCADE,
  referral_code text NOT NULL,
  visitor_token_hash text NOT NULL,
  landing_path text NOT NULL DEFAULT '/',
  utm_source text,
  utm_medium text,
  utm_campaign text,
  referrer_host text,
  clicked_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_affiliate_clicks_brand_partner_time
  ON public.affiliate_clicks (brand, partner_id, clicked_at DESC);
CREATE INDEX IF NOT EXISTS idx_affiliate_clicks_visitor_hash
  ON public.affiliate_clicks (brand, visitor_token_hash, clicked_at DESC);

-- 5. 회원 귀속 연동 (로그인/회원가입 시 쿠키 추천 정보 서버 동기화 — 만료일 임의 연장 금지)
CREATE TABLE IF NOT EXISTS public.affiliate_user_attributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  partner_id uuid NOT NULL REFERENCES public.affiliate_partners(id) ON DELETE CASCADE,
  referral_code text NOT NULL,
  first_clicked_at timestamptz NOT NULL,
  last_clicked_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_affiliate_user_attributions_brand_user UNIQUE (brand, user_id)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_user_attr_partner_exp
  ON public.affiliate_user_attributions (brand, partner_id, expires_at DESC);

-- 6. 월별 파트너 정산서 (말일 마감 / 익월 15일 수동 계좌이체, 중복 집계·중복 이월 차단)
CREATE TABLE IF NOT EXISTS public.affiliate_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  partner_id uuid NOT NULL REFERENCES public.affiliate_partners(id) ON DELETE RESTRICT,
  settlement_month text NOT NULL CHECK (settlement_month ~ '^\d{4}-\d{2}$'),
  gross_commission_amount integer NOT NULL DEFAULT 0,
  adjustment_amount integer NOT NULL DEFAULT 0,
  carryover_in_amount integer NOT NULL DEFAULT 0,
  net_before_tax_amount integer NOT NULL DEFAULT 0,
  tax_type_snapshot text NOT NULL DEFAULT 'pending_review',
  withholding_rate_bps_snapshot integer NOT NULL DEFAULT 0,
  withholding_tax_amount integer NOT NULL DEFAULT 0,
  vat_amount integer NOT NULL DEFAULT 0,
  net_payable_amount integer NOT NULL DEFAULT 0,
  carryover_out_amount integer NOT NULL DEFAULT 0,
  tax_document_verified boolean NOT NULL DEFAULT false,
  tax_document_type text,
  tax_document_note text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'paid', 'carried_over', 'cancelled')),
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  paid_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  paid_at timestamptz,
  payout_memo text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_affiliate_settlements_brand_partner_month UNIQUE (brand, partner_id, settlement_month)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_settlements_brand_month_status
  ON public.affiliate_settlements (brand, settlement_month DESC, status);

-- 7. 주문별 추천 귀속 및 수수료 스냅샷 원장 (동일 주문 중복 귀속·정산 원천 차단 + 오류 재처리 지원)
CREATE TABLE IF NOT EXISTS public.affiliate_order_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  order_id uuid NOT NULL,
  merchant_uid text,
  partner_id uuid NOT NULL REFERENCES public.affiliate_partners(id) ON DELETE RESTRICT,
  referral_code_snapshot text NOT NULL,
  buyer_type text NOT NULL DEFAULT 'guest' CHECK (buyer_type IN ('member', 'guest')),
  is_self_referral_blocked boolean NOT NULL DEFAULT false,
  self_referral_reason text,
  commission_basis_snapshot text NOT NULL DEFAULT 'net_paid_product',
  policy_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  order_subtotal_amount integer NOT NULL DEFAULT 0 CHECK (order_subtotal_amount >= 0),
  order_discount_amount integer NOT NULL DEFAULT 0 CHECK (order_discount_amount >= 0),
  order_shipping_fee integer NOT NULL DEFAULT 0 CHECK (order_shipping_fee >= 0),
  eligible_product_amount integer NOT NULL DEFAULT 0 CHECK (eligible_product_amount >= 0),
  refunded_eligible_amount integer NOT NULL DEFAULT 0 CHECK (refunded_eligible_amount >= 0),
  cumulative_refunded_amount integer NOT NULL DEFAULT 0 CHECK (cumulative_refunded_amount >= 0),
  net_commissionable_amount integer NOT NULL DEFAULT 0 CHECK (net_commissionable_amount >= 0),
  applied_rate_summary jsonb NOT NULL DEFAULT '[]'::jsonb,
  original_commission_amount integer NOT NULL DEFAULT 0 CHECK (original_commission_amount >= 0),
  commission_amount integer NOT NULL DEFAULT 0 CHECK (commission_amount >= 0),
  is_dispute_hold boolean NOT NULL DEFAULT false,
  dispute_hold_reason text,
  status text NOT NULL DEFAULT 'tracked_unpaid'
    CHECK (status IN (
      'tracked_unpaid',
      'pending_hold',
      'eligible',
      'approved',
      'paid',
      'cancelled',
      'adjusted'
    )),
  sync_error_code text,
  sync_error_message text,
  paid_at timestamptz,
  hold_until_at timestamptz,
  settlement_id uuid REFERENCES public.affiliate_settlements(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_affiliate_order_commissions_order UNIQUE (order_id)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_brand_partner_status
  ON public.affiliate_order_commissions (brand, partner_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_hold_until
  ON public.affiliate_order_commissions (brand, status, hold_until_at);
CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_settlement
  ON public.affiliate_order_commissions (settlement_id)
  WHERE settlement_id IS NOT NULL;

-- 8. 지급 완료 후 환불 차감(Clawback) · 반환 요청 · 수동 조정 불변 원장
CREATE TABLE IF NOT EXISTS public.affiliate_commission_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  partner_id uuid NOT NULL REFERENCES public.affiliate_partners(id) ON DELETE RESTRICT,
  origin_commission_id uuid REFERENCES public.affiliate_order_commissions(id) ON DELETE SET NULL,
  order_id uuid,
  idempotency_key text NOT NULL,
  adjustment_type text NOT NULL
    CHECK (adjustment_type IN ('post_payout_full_refund', 'post_payout_partial_refund', 'manual_adjustment')),
  amount integer NOT NULL,
  reason text NOT NULL,
  recovery_status text NOT NULL DEFAULT 'pending_offset'
    CHECK (recovery_status IN ('pending_offset', 'offset_applied', 'return_requested', 'returned', 'written_off')),
  return_requested_at timestamptz,
  applied_settlement_id uuid REFERENCES public.affiliate_settlements(id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_affiliate_adjustments_brand_idempotency UNIQUE (brand, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_adjustments_partner_unapplied
  ON public.affiliate_commission_adjustments (brand, partner_id, created_at DESC)
  WHERE applied_settlement_id IS NULL;

-- 9. 추천인 연동 실패 이벤트 기록 및 안전 재처리 원장 (비차단 훅 실패 유실 방지)
CREATE TABLE IF NOT EXISTS public.affiliate_sync_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  event_type text NOT NULL
    CHECK (event_type IN (
      'order_prepared',
      'payment_confirmed',
      'refund_reconcile',
      'unpaid_cancelled',
      'claim_hold',
      'user_attribution_sync'
    )),
  order_id uuid,
  merchant_uid text,
  idempotency_key text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'retrying', 'resolved', 'abandoned')),
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count >= 0),
  last_error_code text,
  last_error_message text,
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_affiliate_sync_events_brand_idem UNIQUE (brand, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_sync_events_pending
  ON public.affiliate_sync_events (brand, status, next_retry_at ASC)
  WHERE status IN ('pending', 'retrying');

-- ============================================================================
-- 불변 이력 보호 트리거 (지급 완료된 정산서 금액 수정/삭제 및 조정 원장 금액 수정/삭제 차단)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.prevent_immutable_affiliate_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'affiliate_settlements' THEN
    IF TG_OP = 'DELETE' AND OLD.status = 'paid' THEN
      RAISE EXCEPTION '지급 완료된 정산서는 삭제할 수 없습니다.';
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.status = 'paid' THEN
      IF NEW.gross_commission_amount IS DISTINCT FROM OLD.gross_commission_amount
        OR NEW.adjustment_amount IS DISTINCT FROM OLD.adjustment_amount
        OR NEW.net_payable_amount IS DISTINCT FROM OLD.net_payable_amount
        OR NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION '지급 완료된 정산서의 금액 및 상태는 변경할 수 없습니다.';
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'affiliate_commission_adjustments' THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION '수수료 조정 원장은 삭제할 수 없습니다.';
    END IF;
    IF TG_OP = 'UPDATE' AND (NEW.amount IS DISTINCT FROM OLD.amount OR NEW.adjustment_type IS DISTINCT FROM OLD.adjustment_type) THEN
      RAISE EXCEPTION '수수료 조정 원장의 금액 및 유형은 변경할 수 없습니다.';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_affiliate_settlements ON public.affiliate_settlements;
CREATE TRIGGER trg_immutable_affiliate_settlements
  BEFORE UPDATE OR DELETE ON public.affiliate_settlements
  FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_affiliate_mutation();

DROP TRIGGER IF EXISTS trg_immutable_affiliate_adjustments ON public.affiliate_commission_adjustments;
CREATE TRIGGER trg_immutable_affiliate_adjustments
  BEFORE UPDATE OR DELETE ON public.affiliate_commission_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_affiliate_mutation();

-- ============================================================================
-- RLS 활성화 및 권한 최소화 (PUBLIC / anon / authenticated 직접 접근 전면 차단)
-- ============================================================================
ALTER TABLE public.affiliate_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_partner_product_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_clicks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_user_attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_order_commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_commission_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_sync_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.affiliate_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.affiliate_partners FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.affiliate_partner_product_rules FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.affiliate_clicks FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.affiliate_user_attributions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.affiliate_settlements FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.affiliate_order_commissions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.affiliate_commission_adjustments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.affiliate_sync_events FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.affiliate_settings TO service_role;
GRANT ALL ON TABLE public.affiliate_partners TO service_role;
GRANT ALL ON TABLE public.affiliate_partner_product_rules TO service_role;
GRANT ALL ON TABLE public.affiliate_clicks TO service_role;
GRANT ALL ON TABLE public.affiliate_user_attributions TO service_role;
GRANT ALL ON TABLE public.affiliate_settlements TO service_role;
GRANT ALL ON TABLE public.affiliate_order_commissions TO service_role;
GRANT ALL ON TABLE public.affiliate_commission_adjustments TO service_role;
GRANT ALL ON TABLE public.affiliate_sync_events TO service_role;

COMMIT;
