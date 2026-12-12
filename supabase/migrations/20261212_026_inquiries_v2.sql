-- ============================================================================
-- STEP 10-C: 비공개 1:1 문의 관리 (inquiries + 서버 멱등성 + Supabase 공유 Rate Limit + email_outbox 확장 + settings 알림 스위치)
-- - 기존 주문·결제·회원·공지·배너·팝업·후기·추천상품 테이블 및 데이터 보존
-- - RLS 활성화 + anon/authenticated 직접 테이블 접근 완전 차단 (service_role 전용)
-- - 회원 문의(user_id 필수, password_hash NULL) / 비회원 문의(user_id NULL, password_hash 필수) 무결성 제약
-- - client_request_id 유니크 인덱스로 네트워크 재시도·중복 요청에 의한 문의 중복 등록 방지
-- - inquiry_rate_limits 테이블 + check_inquiry_rate_limit RPC로 Vercel 서버리스 인스턴스 간 요청 제한 공유
-- - email_outbox에 inquiry_id 컬럼 및 문의 이메일 3종 추가 (기존 16종 유지)
-- - settings에 관리자 신규 문의 알림 ON/OFF 스위치(notify_new_inquiry) 추가
-- - 운영 DB 적용은 대표자 승인 후 실행한다.
-- ============================================================================

BEGIN;

-- 1. 비공개 1:1 문의 테이블
CREATE TABLE IF NOT EXISTS public.inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_request_id text CHECK (
    client_request_id IS NULL OR char_length(trim(client_request_id)) BETWEEN 8 AND 100
  ),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  author_type text NOT NULL CHECK (author_type IN ('member', 'guest')),
  category text NOT NULL CHECK (
    category IN (
      'product_service',
      'order_payment',
      'report_ebook',
      'shipping',
      'cancel_refund',
      'other'
    )
  ),
  customer_name text NOT NULL CHECK (char_length(trim(customer_name)) BETWEEN 1 AND 80),
  customer_email text NOT NULL CHECK (char_length(trim(customer_email)) BETWEEN 3 AND 160),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 200),
  content text NOT NULL CHECK (char_length(trim(content)) BETWEEN 1 AND 4000),
  password_hash text,
  privacy_agreed boolean NOT NULL DEFAULT false CHECK (privacy_agreed = true),
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'in_progress', 'answered')),
  admin_reply_draft text,
  admin_reply text,
  answered_at timestamptz,
  answered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  answer_email_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inquiries_author_auth_check CHECK (
    (author_type = 'member' AND password_hash IS NULL)
    OR (author_type = 'guest' AND user_id IS NULL AND password_hash IS NOT NULL AND char_length(password_hash) >= 32)
  ),
  CONSTRAINT inquiries_answered_reply_check CHECK (
    status <> 'answered' OR (admin_reply IS NOT NULL AND char_length(trim(admin_reply)) >= 1)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inquiries_client_request_id
  ON public.inquiries (client_request_id)
  WHERE client_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inquiries_status_created
  ON public.inquiries (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_inquiries_user_created
  ON public.inquiries (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inquiries_guest_email_lower
  ON public.inquiries (lower(customer_email), created_at DESC)
  WHERE author_type = 'guest';

ALTER TABLE public.inquiries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.inquiries FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.inquiries TO service_role;

DROP POLICY IF EXISTS "inquiries_service_all" ON public.inquiries;
CREATE POLICY "inquiries_service_all"
  ON public.inquiries
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 2. Vercel 서버리스 인스턴스 간 공유되는 문의 요청 횟수 제한 테이블 및 원자적 RPC
-- (bucket_key에는 원문 IP/이메일이 아닌 SHA-256 해시만 저장하여 개인정보 미보관)
CREATE TABLE IF NOT EXISTS public.inquiry_rate_limits (
  bucket_key text PRIMARY KEY CHECK (char_length(bucket_key) BETWEEN 8 AND 160),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  request_count integer NOT NULL DEFAULT 1 CHECK (request_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inquiry_rate_limits_updated_at
  ON public.inquiry_rate_limits (updated_at);

ALTER TABLE public.inquiry_rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.inquiry_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.inquiry_rate_limits TO service_role;

DROP POLICY IF EXISTS "inquiry_rate_limits_service_all" ON public.inquiry_rate_limits;
CREATE POLICY "inquiry_rate_limits_service_all"
  ON public.inquiry_rate_limits
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.check_inquiry_rate_limit(
  p_bucket_key text,
  p_max_requests integer,
  p_window_seconds integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_now timestamptz := now();
  v_window interval := make_interval(secs => GREATEST(1, COALESCE(p_window_seconds, 60)));
  v_max integer := GREATEST(1, COALESCE(p_max_requests, 10));
  v_row public.inquiry_rate_limits%ROWTYPE;
  v_retry_after integer := 0;
BEGIN
  IF p_bucket_key IS NULL OR char_length(btrim(p_bucket_key)) < 8 THEN
    RAISE EXCEPTION 'Invalid rate limit bucket key';
  END IF;

  INSERT INTO public.inquiry_rate_limits (bucket_key, window_started_at, request_count, updated_at)
  VALUES (p_bucket_key, v_now, 1, v_now)
  ON CONFLICT (bucket_key) DO UPDATE
  SET
    window_started_at = CASE
      WHEN v_now - public.inquiry_rate_limits.window_started_at >= v_window THEN v_now
      ELSE public.inquiry_rate_limits.window_started_at
    END,
    request_count = CASE
      WHEN v_now - public.inquiry_rate_limits.window_started_at >= v_window THEN 1
      ELSE public.inquiry_rate_limits.request_count + 1
    END,
    updated_at = v_now
  RETURNING * INTO v_row;

  IF v_row.request_count > v_max THEN
    v_retry_after := GREATEST(
      1,
      CEIL(EXTRACT(EPOCH FROM ((v_row.window_started_at + v_window) - v_now)))::integer
    );
    RETURN jsonb_build_object(
      'allowed', false,
      'remaining', 0,
      'retry_after_sec', v_retry_after
    );
  END IF;

  RETURN jsonb_build_object(
    'allowed', true,
    'remaining', GREATEST(0, v_max - v_row.request_count),
    'retry_after_sec', 0
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_inquiry_rate_limit(text, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_inquiry_rate_limit(text, integer, integer)
  TO service_role;

-- 3. email_outbox 확장 (기존 16종 유지 + 문의 3종 추가)
ALTER TABLE public.email_outbox
  ADD COLUMN IF NOT EXISTS inquiry_id uuid REFERENCES public.inquiries(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_email_outbox_inquiry_id
  ON public.email_outbox (inquiry_id, created_at DESC)
  WHERE inquiry_id IS NOT NULL;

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
      'inquiry_answered'
    )
  );

-- 기존 식별자 검증 트리거에 문의 이메일 3종 규칙 추가 (기존 회원·주문 규칙 100% 유지)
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

-- 4. settings 테이블에 관리자 신규 문의 알림 ON/OFF 스위치 추가 (기존 admin_notification_email 재사용)
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS notify_new_inquiry boolean NOT NULL DEFAULT true;

COMMIT;
