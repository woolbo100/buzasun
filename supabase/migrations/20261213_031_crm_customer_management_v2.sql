-- ============================================================================
-- MASTER 03 — STEP 12: 백도화 CRM 고객 관리 시스템 (031)
-- 주의:
--   - 기존 profiles, orders, order_items, payments, coupons, user_entitlements,
--     email_outbox 테이블 및 001~030번 마이그레이션은 일절 변경하지 않는다.
--   - 신규 CRM 테이블 8종만 추가하며, 모든 테이블은 RLS 활성화 및
--     PUBLIC/anon/authenticated 직접 접근 차단(service_role 전용)으로 보호한다.
--   - 모든 CRM 테이블에 brand 컬럼(기본값 'baekdohwa')을 두어 향후 자명스쿨 등
--     타 브랜드 데이터와 안전하게 분리한다.
-- ============================================================================

BEGIN;

-- 1. 마케팅 수신 동의 현재 상태 (고객 본인의 동의·철회 결과만 저장)
CREATE TABLE IF NOT EXISTS public.crm_marketing_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  customer_key text NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  email text NOT NULL,
  channel text NOT NULL DEFAULT 'email',
  status text NOT NULL CHECK (status IN ('agreed', 'declined', 'withdrawn')),
  consent_source text NOT NULL DEFAULT 'mypage',
  consent_version text NOT NULL DEFAULT 'v1.0-2026-12',
  agreed_at timestamptz,
  withdrawn_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_crm_marketing_consents_brand_key_channel UNIQUE (brand, customer_key, channel)
);

CREATE INDEX IF NOT EXISTS idx_crm_marketing_consents_brand_status
  ON public.crm_marketing_consents (brand, channel, status);
CREATE INDEX IF NOT EXISTS idx_crm_marketing_consents_user_id
  ON public.crm_marketing_consents (user_id) WHERE user_id IS NOT NULL;

-- 2. 마케팅 수신 동의·철회 증빙 이력 (Append-only)
CREATE TABLE IF NOT EXISTS public.crm_marketing_consent_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  customer_key text NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  email text NOT NULL,
  channel text NOT NULL DEFAULT 'email',
  previous_status text NOT NULL DEFAULT 'no_history'
    CHECK (previous_status IN ('no_history', 'agreed', 'declined', 'withdrawn')),
  new_status text NOT NULL CHECK (new_status IN ('agreed', 'declined', 'withdrawn')),
  consent_source text NOT NULL DEFAULT 'mypage',
  consent_version text NOT NULL DEFAULT 'v1.0-2026-12',
  acted_by text NOT NULL DEFAULT 'customer'
    CHECK (acted_by IN ('customer', 'system_withdrawal')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_marketing_consent_logs_key_created
  ON public.crm_marketing_consent_logs (brand, customer_key, created_at DESC);

-- 3. 관리자 등록 고객 태그 마스터
CREATE TABLE IF NOT EXISTS public.crm_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 40),
  color text NOT NULL DEFAULT 'plum'
    CHECK (color IN ('plum', 'rose', 'gold', 'emerald', 'sky', 'amber', 'slate')),
  description text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_crm_tags_brand_name UNIQUE (brand, name)
);

-- 4. 고객별 복수 태그 연결
CREATE TABLE IF NOT EXISTS public.crm_customer_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  customer_key text NOT NULL,
  tag_id uuid NOT NULL REFERENCES public.crm_tags(id) ON DELETE CASCADE,
  assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_crm_customer_tags_brand_key_tag UNIQUE (brand, customer_key, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_crm_customer_tags_key
  ON public.crm_customer_tags (brand, customer_key);
CREATE INDEX IF NOT EXISTS idx_crm_customer_tags_tag
  ON public.crm_customer_tags (tag_id);

-- 5. 관리자 고객 메모 (민감정보 저장 금지 안내 대상)
CREATE TABLE IF NOT EXISTS public.crm_customer_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  customer_key text NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_crm_customer_notes_brand_key UNIQUE (brand, customer_key)
);

-- 6. 저장된 동적 세그먼트 조건 (명단 고정 복제 금지, 조건 JSONB 저장)
CREATE TABLE IF NOT EXISTS public.crm_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  description text,
  filters jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_system boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_segments_brand_created
  ON public.crm_segments (brand, created_at DESC);

-- 7. 고객 유입 경로 및 UTM / 추천인 코드 연동 정보 (원본 전체 URL·토큰 저장 금지)
CREATE TABLE IF NOT EXISTS public.crm_attributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  customer_key text NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  first_channel text NOT NULL DEFAULT 'unknown',
  last_channel text NOT NULL DEFAULT 'unknown',
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  utm_term text,
  referral_code text,
  campaign_key text,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_crm_attributions_brand_key UNIQUE (brand, customer_key)
);

CREATE INDEX IF NOT EXISTS idx_crm_attributions_brand_channel
  ON public.crm_attributions (brand, first_channel, last_channel);

-- 8. CRM CSV 내보내기 감사 이력
CREATE TABLE IF NOT EXISTS public.crm_export_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  admin_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  export_type text NOT NULL CHECK (export_type IN ('filtered', 'segment', 'marketing_agreed')),
  segment_id uuid REFERENCES public.crm_segments(id) ON DELETE SET NULL,
  filter_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  row_count integer NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_export_logs_brand_created
  ON public.crm_export_logs (brand, created_at DESC);

-- ============================================================================
-- RLS 활성화 및 권한 최소화 (PUBLIC / anon / authenticated 직접 접근 전면 차단)
-- 모든 CRM 조회·수정·내보내기는 서버 검증(requireAdminUser 또는 getAuthenticatedServerUser)
-- 후 service_role 클라이언트를 통해서만 수행한다.
-- ============================================================================
ALTER TABLE public.crm_marketing_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_marketing_consent_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_customer_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_customer_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_export_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.crm_marketing_consents FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.crm_marketing_consent_logs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.crm_tags FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.crm_customer_tags FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.crm_customer_notes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.crm_segments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.crm_attributions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.crm_export_logs FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.crm_marketing_consents TO service_role;
GRANT ALL ON TABLE public.crm_marketing_consent_logs TO service_role;
GRANT ALL ON TABLE public.crm_tags TO service_role;
GRANT ALL ON TABLE public.crm_customer_tags TO service_role;
GRANT ALL ON TABLE public.crm_customer_notes TO service_role;
GRANT ALL ON TABLE public.crm_segments TO service_role;
GRANT ALL ON TABLE public.crm_attributions TO service_role;
GRANT ALL ON TABLE public.crm_export_logs TO service_role;

-- ============================================================================
-- 9. 마케팅 수신 동의 상태 + 증빙 로그 원자적 저장 RPC (service_role 전용)
--    동의 상태(crm_marketing_consents)와 증빙 이력(crm_marketing_consent_logs)을
--    단일 트랜잭션으로 함께 저장하여 둘 중 하나만 기록되는 불일치를 원천 차단한다.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.record_crm_marketing_consent(
  p_brand text,
  p_customer_key text,
  p_user_id uuid,
  p_email text,
  p_agreed boolean,
  p_source text,
  p_version text
)
RETURNS TABLE (
  status text,
  previous_status text,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_brand text := COALESCE(NULLIF(btrim(p_brand), ''), 'baekdohwa');
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_source text := COALESCE(NULLIF(btrim(p_source), ''), 'mypage');
  v_version text := COALESCE(NULLIF(btrim(p_version), ''), 'v1.0-2026-12');
  v_prev_status text := 'no_history';
  v_prev_email text := NULL;
  v_prev_agreed_at timestamptz := NULL;
  v_next_status text;
  v_now timestamptz := now();
BEGIN
  IF p_customer_key IS NULL OR btrim(p_customer_key) = '' THEN
    RAISE EXCEPTION 'customer_key is required';
  END IF;
  IF v_email = '' OR position('@' IN v_email) = 0 THEN
    RAISE EXCEPTION 'valid email is required';
  END IF;

  SELECT c.status, c.email, c.agreed_at
    INTO v_prev_status, v_prev_email, v_prev_agreed_at
    FROM public.crm_marketing_consents c
   WHERE c.brand = v_brand
     AND c.customer_key = p_customer_key
     AND c.channel = 'email'
   FOR UPDATE;

  IF NOT FOUND THEN
    v_prev_status := 'no_history';
  END IF;

  IF p_agreed THEN
    v_next_status := 'agreed';
  ELSIF v_prev_status = 'agreed' THEN
    v_next_status := 'withdrawn';
  ELSE
    v_next_status := 'declined';
  END IF;

  INSERT INTO public.crm_marketing_consents (
    brand,
    customer_key,
    user_id,
    email,
    channel,
    status,
    consent_source,
    consent_version,
    agreed_at,
    withdrawn_at,
    created_at,
    updated_at
  )
  VALUES (
    v_brand,
    p_customer_key,
    p_user_id,
    v_email,
    'email',
    v_next_status,
    v_source,
    v_version,
    CASE WHEN p_agreed THEN v_now ELSE v_prev_agreed_at END,
    CASE WHEN v_next_status = 'withdrawn' THEN v_now ELSE NULL END,
    v_now,
    v_now
  )
  ON CONFLICT (brand, customer_key, channel)
  DO UPDATE SET
    user_id = EXCLUDED.user_id,
    email = EXCLUDED.email,
    status = EXCLUDED.status,
    consent_source = EXCLUDED.consent_source,
    consent_version = EXCLUDED.consent_version,
    agreed_at = CASE WHEN p_agreed THEN v_now ELSE public.crm_marketing_consents.agreed_at END,
    withdrawn_at = CASE WHEN v_next_status = 'withdrawn' THEN v_now ELSE NULL END,
    updated_at = v_now;

  -- 상태가 바뀌었거나 이메일이 변경된 뒤 재동의한 경우 증빙 로그를 원자적으로 기록
  IF v_prev_status IS DISTINCT FROM v_next_status OR lower(COALESCE(v_prev_email, '')) IS DISTINCT FROM v_email THEN
    INSERT INTO public.crm_marketing_consent_logs (
      brand,
      customer_key,
      user_id,
      email,
      channel,
      previous_status,
      new_status,
      consent_source,
      consent_version,
      acted_by,
      created_at
    )
    VALUES (
      v_brand,
      p_customer_key,
      p_user_id,
      v_email,
      'email',
      v_prev_status,
      v_next_status,
      v_source,
      v_version,
      'customer',
      v_now
    );
  END IF;

  RETURN QUERY SELECT v_next_status, v_prev_status, v_now;
END;
$$;

REVOKE ALL ON FUNCTION public.record_crm_marketing_consent(text, text, uuid, text, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_crm_marketing_consent(text, text, uuid, text, boolean, text, text) TO service_role;

COMMIT;
