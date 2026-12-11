-- ============================================================================
-- STEP 08: 회원 정보·기본 배송지·계정 상태 및 회원 보안 이메일 확장 (021)
-- - 기존 public.profiles 컬럼(id, email, name, avatar_url, role, created_at, updated_at)
--   및 기존 가입 트리거(on_auth_user_created / handle_new_user), 기존 RLS·외래키를 그대로 보존한다.
-- - 누락된 연락처·기본 배송지·계정 상태 컬럼만 최소 범위로 추가한다.
-- - 일반 회원(authenticated) 및 비회원(anon)의 role, email, account_status, withdrawn_at
--   직접 수정 권한을 차단하여 권한 승격·이메일 무단 변조·탈퇴 상태 조작을 방지한다.
-- - email_outbox에 회원 보안 알림 이메일 3종(member_email_changed, member_password_changed,
--   member_withdrawn)을 추가한다.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. public.profiles 누락 컬럼 안전 추가 (기존 데이터·트리거 보존)
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS zipcode text,
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS detail_address text,
  ADD COLUMN IF NOT EXISTS default_receiver_name text,
  ADD COLUMN IF NOT EXISTS default_receiver_phone text,
  ADD COLUMN IF NOT EXISTS default_delivery_note text,
  ADD COLUMN IF NOT EXISTS shipping_address_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS withdrawn_at timestamptz;

-- 계정 상태 CHECK 제약 (중복 실행 안전)
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_account_status_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_account_status_check
  CHECK (account_status IN ('active', 'withdrawn'));

-- 관리자 회원 목록·상태 필터 조회 성능용 인덱스
CREATE INDEX IF NOT EXISTS idx_profiles_account_status_created_at
  ON public.profiles (account_status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. 컬럼별 권한 및 보안 방어 (기존 정책 유지 + 신규 보안 컬럼 직접 수정 차단)
--    - 프로필 INSERT/DELETE는 기존대로 anon/authenticated 차단 유지
--    - 민감 컬럼(role, email, account_status, withdrawn_at)은 service_role 전용
--    - 일반 회원의 기본 정보·배송지 변경은 서버 API(service_role + 화이트리스트 검증)로 처리
-- ----------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
-- 기존 운영 DB의 일반 회원 허용 컬럼(name, avatar_url, updated_at) 권한만 유지
-- (role, email, account_status, withdrawn_at 및 기타 민감 컬럼 직접 수정 원천 차단)
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (name, avatar_url, updated_at) ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.profiles TO service_role;

-- ----------------------------------------------------------------------------
-- 3. public.email_outbox 회원 보안 알림 3종 확장 (기존 13종 + 신규 3종 = 16종)
-- ----------------------------------------------------------------------------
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
      'member_withdrawn'
    )
  );

-- 회원 단위 이메일(order_id IS NULL, user_id IS NOT NULL) 허용 목록에 보안 알림 3종 추가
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
    'member_withdrawn'
  ) THEN
    IF NEW.user_id IS NULL THEN
      RAISE EXCEPTION 'email_outbox: user_id is required for %', NEW.email_type;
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
