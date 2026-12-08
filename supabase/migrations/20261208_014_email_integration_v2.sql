-- ============================================================================
-- 백도화 STEP 7: 이메일 통합(배송출발/회원환영/관리자알림/알림설정) 스키마 확장
-- 주의: 기존 주문/결제/이메일 발송 이력/회원 데이터를 삭제하거나 초기화하지 않습니다.
--       운영 DB 실행 전 백업(scratch/backup_pre_step7.json) 완료 후 적용합니다.
-- ============================================================================
BEGIN;

-- 1. public.email_outbox: order_id NULL 허용 + user_id 추가 (탈퇴 시 이력 보존 위해 ON DELETE SET NULL)
ALTER TABLE public.email_outbox
  ALTER COLUMN order_id DROP NOT NULL;

ALTER TABLE public.email_outbox
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- 2. email_type 허용 목록 확장 (기존 5종 + 신규 5종 = 총 10종)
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
      'admin_order_cancelled_or_refunded'
    )
  );

-- 3. 이메일 유형별 필수 식별자 검증 트리거 (INSERT 시점 검증, 회원 탈퇴 시 ON DELETE SET NULL 보존)
CREATE OR REPLACE FUNCTION public.enforce_email_outbox_identifiers()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.email_type IN ('member_welcome', 'admin_new_member') THEN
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

DROP TRIGGER IF EXISTS trg_enforce_email_outbox_identifiers ON public.email_outbox;
CREATE TRIGGER trg_enforce_email_outbox_identifiers
  BEFORE INSERT ON public.email_outbox
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_email_outbox_identifiers();

-- 4. 회원 이메일 중복 방지 유니크 인덱스 및 조회 인덱스
CREATE UNIQUE INDEX IF NOT EXISTS uq_email_outbox_user_type
  ON public.email_outbox (user_id, email_type)
  WHERE user_id IS NOT NULL
    AND email_type IN ('member_welcome', 'admin_new_member');

CREATE INDEX IF NOT EXISTS idx_email_outbox_user_id
  ON public.email_outbox (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

-- 5. public.settings: 관리자 알림 수신 이메일 및 3종 알림 ON/OFF 컬럼 추가
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS admin_notification_email text,
  ADD COLUMN IF NOT EXISTS notify_new_member boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_new_order boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notify_order_cancel_refund boolean NOT NULL DEFAULT true;

UPDATE public.settings
SET admin_notification_email = COALESCE(
  NULLIF(btrim(admin_notification_email), ''),
  NULLIF(btrim(admin_email), ''),
  'buzasun@naver.com'
)
WHERE admin_notification_email IS NULL OR btrim(admin_notification_email) = '';

COMMIT;

-- ============================================================================
-- 롤백 참고 (필요 시에만 수동 실행):
-- DROP TRIGGER IF EXISTS trg_enforce_email_outbox_identifiers ON public.email_outbox;
-- DROP FUNCTION IF EXISTS public.enforce_email_outbox_identifiers();
-- DROP INDEX IF EXISTS uq_email_outbox_user_type;
-- DROP INDEX IF EXISTS idx_email_outbox_user_id;
-- ALTER TABLE public.settings
--   DROP COLUMN IF EXISTS admin_notification_email,
--   DROP COLUMN IF EXISTS notify_new_member,
--   DROP COLUMN IF EXISTS notify_new_order,
--   DROP COLUMN IF EXISTS notify_order_cancel_refund;
-- ============================================================================
