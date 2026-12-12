-- ============================================================================
-- MASTER 02 — STEP 09-B: 특정 회원 쿠폰 발급 안내 이메일 유형 추가 (028)
-- 대상:
--   1. public.email_outbox 의 email_type CHECK 제약조건에 'coupon_issued' 추가
--      (기존 주문·회원·문의 19종 100% 유지)
--   2. public.enforce_email_outbox_identifiers() 트리거에 'coupon_issued' 규칙 추가
--      (user_id 필수, order_id NULL)
-- 주의:
--   - 기존 email_outbox 데이터 및 027 쿠폰 테이블·RPC는 변경하지 않음
-- ============================================================================

BEGIN;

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
      'claim_decided',
      'member_email_changed',
      'member_password_changed',
      'member_withdrawn',
      'inquiry_received',
      'admin_new_inquiry',
      'inquiry_answered',
      'coupon_issued'
    )
  );

CREATE OR REPLACE FUNCTION public.enforce_email_outbox_identifiers()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email_type IN (
    'member_welcome',
    'admin_new_member',
    'member_email_changed',
    'member_password_changed',
    'member_withdrawn',
    'coupon_issued'
  ) THEN
    IF NEW.user_id IS NULL THEN
      RAISE EXCEPTION 'email_outbox: user_id is required for %', NEW.email_type;
    END IF;
    IF NEW.order_id IS NOT NULL THEN
      RAISE EXCEPTION 'email_outbox: order_id must be NULL for %', NEW.email_type;
    END IF;
  ELSIF NEW.email_type IN (
    'inquiry_received',
    'admin_new_inquiry',
    'inquiry_answered'
  ) THEN
    IF NEW.inquiry_id IS NULL THEN
      RAISE EXCEPTION 'email_outbox: inquiry_id is required for %', NEW.email_type;
    END IF;
    IF NEW.order_id IS NOT NULL THEN
      RAISE EXCEPTION 'email_outbox: order_id must be NULL for %', NEW.email_type;
    END IF;
  ELSE
    IF NEW.order_id IS NULL THEN
      RAISE EXCEPTION 'email_outbox: order_id is required for %', NEW.email_type;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMIT;
