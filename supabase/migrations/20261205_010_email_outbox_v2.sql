-- ============================================================================
-- 백도화(baekdohwa) STEP 05-6: 트랜잭션 이메일 발송 대기열(Outbox) 및 원자적 처리 RPC
-- 주의: OTP 평문, signed URL, 출생정보, 본문 전체 저장 금지
-- 주의: 운영 DB 실행은 별도 승인 후 진행합니다.
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  email_type text NOT NULL CHECK (
    email_type IN (
      'purchase_complete',
      'bank_deposit_guide',
      'report_ready',
      'order_cancelled',
      'refund_complete'
    )
  ),
  recipient_email text NOT NULL,
  is_test boolean NOT NULL DEFAULT false,
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  report_version_no integer,
  idempotency_key text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN (
      'pending',
      'processing',
      'accepted_by_provider',
      'retry_waiting',
      'provider_unconfigured',
      'failed_permanent',
      'failed_needs_review',
      'cancelled'
    )
  ),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  processing_claim_token uuid,
  processing_started_at timestamptz,
  first_attempted_at timestamptz,
  provider_message_id text,
  error_code text,
  error_message text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_email_outbox_order_id
  ON public.email_outbox (order_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_outbox_due
  ON public.email_outbox (status, next_retry_at);

REVOKE ALL ON TABLE public.email_outbox FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.email_outbox TO authenticated;
GRANT ALL ON TABLE public.email_outbox TO service_role;
ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "email_outbox_admin_select" ON public.email_outbox;
CREATE POLICY "email_outbox_admin_select"
  ON public.email_outbox FOR SELECT TO authenticated
  USING (public.is_admin());

-- ============================================================================
-- 1. 동시 작업자 중복 발송 방지용 원자적 선점 RPC (FOR UPDATE SKIP LOCKED)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.claim_email_outbox_jobs(
  p_limit integer DEFAULT 10,
  p_target_job_id uuid DEFAULT NULL,
  p_stale_lock_seconds integer DEFAULT 300
)
RETURNS SETOF public.email_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_safe_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 10), 50));
  v_safe_stale integer := GREATEST(60, COALESCE(p_stale_lock_seconds, 300));
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT eo.id
    FROM public.email_outbox eo
    WHERE (p_target_job_id IS NULL OR eo.id = p_target_job_id)
      AND (
        (
          eo.status IN ('pending', 'retry_waiting', 'provider_unconfigured')
          AND eo.next_retry_at <= now()
        )
        OR (
          eo.status = 'processing'
          AND eo.processing_started_at IS NOT NULL
          AND eo.processing_started_at < (now() - make_interval(secs => v_safe_stale))
        )
      )
    ORDER BY eo.created_at ASC
    LIMIT v_safe_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.email_outbox eo
  SET status = 'processing',
      processing_claim_token = gen_random_uuid(),
      processing_started_at = now(),
      first_attempted_at = COALESCE(eo.first_attempted_at, now()),
      updated_at = now()
  FROM due
  WHERE eo.id = due.id
  RETURNING eo.*;
END;
$$;

-- ============================================================================
-- 2. 선점 토큰 검증 후 발송 결과/재시도 상태 기록 RPC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.finish_email_outbox_job(
  p_job_id uuid,
  p_claim_token uuid,
  p_status text,
  p_attempt_count integer,
  p_next_retry_at timestamptz DEFAULT NULL,
  p_provider_message_id text DEFAULT NULL,
  p_error_code text DEFAULT NULL,
  p_error_message text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated integer := 0;
BEGIN
  IF p_job_id IS NULL OR p_claim_token IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.email_outbox
  SET status = p_status,
      attempt_count = GREATEST(0, COALESCE(p_attempt_count, attempt_count)),
      next_retry_at = COALESCE(p_next_retry_at, next_retry_at),
      provider_message_id = COALESCE(NULLIF(btrim(COALESCE(p_provider_message_id, '')), ''), provider_message_id),
      error_code = NULLIF(btrim(COALESCE(p_error_code, '')), ''),
      error_message = LEFT(NULLIF(btrim(COALESCE(p_error_message, '')), ''), 300),
      sent_at = CASE WHEN p_status = 'accepted_by_provider' THEN now() ELSE sent_at END,
      processing_claim_token = NULL,
      processing_started_at = NULL,
      updated_at = now()
  WHERE id = p_job_id
    AND processing_claim_token = p_claim_token;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_email_outbox_jobs(integer, uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_email_outbox_jobs(integer, uuid, integer) TO service_role;

REVOKE ALL ON FUNCTION public.finish_email_outbox_job(uuid, uuid, text, integer, timestamptz, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_email_outbox_job(uuid, uuid, text, integer, timestamptz, text, text, text) TO service_role;

COMMIT;
