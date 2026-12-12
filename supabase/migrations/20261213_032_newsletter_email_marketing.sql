-- ============================================================================
-- MASTER 03 — STEP 13: 백도화 뉴스레터 및 이메일 마케팅 시스템 (032)
-- 주의:
--   - 기존 profiles, orders, payments, coupons, email_outbox, crm_* 테이블 및
--     001~031번 마이그레이션은 일절 변경하지 않는다.
--   - 회원의 마케팅 수신 동의는 기존 crm_marketing_consents가 단일 진실 공급원이며,
--     본 마이그레이션은 뉴스레터 구독/더블옵트인/수신차단(suppression)/템플릿/
--     캠페인/수신자별 발송이력/웹훅 이벤트 전용 테이블 6개만 추가한다.
--   - 모든 테이블은 brand='baekdohwa' 분리, RLS 활성화,
--     PUBLIC/anon/authenticated 직접 접근 전면 차단(service_role 전용)으로 보호한다.
-- ============================================================================

BEGIN;

-- 1. 뉴스레터 구독자 및 발송 차단(Suppression) 상태
CREATE TABLE IF NOT EXISTS public.newsletter_subscribers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  email text NOT NULL,
  subscriber_type text NOT NULL DEFAULT 'guest'
    CHECK (subscriber_type IN ('member', 'guest')),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending_confirmation'
    CHECK (status IN ('pending_confirmation', 'active', 'unsubscribed', 'bounced', 'complained')),
  source text NOT NULL DEFAULT 'homepage',
  utm_source text,
  utm_medium text,
  utm_campaign text,
  confirm_token_hash text,
  confirm_expires_at timestamptz,
  subscribed_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  suppression_reason text,
  last_reconfirmed_at timestamptz,
  next_reconfirm_due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_newsletter_subscribers_brand_email UNIQUE (brand, email)
);

CREATE INDEX IF NOT EXISTS idx_newsletter_subscribers_brand_status
  ON public.newsletter_subscribers (brand, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_newsletter_subscribers_user_id
  ON public.newsletter_subscribers (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_newsletter_subscribers_reconfirm
  ON public.newsletter_subscribers (brand, next_reconfirm_due_at)
  WHERE status = 'active' AND next_reconfirm_due_at IS NOT NULL;

-- 2. 사용자 지정 및 복제된 뉴스레터 템플릿 (ROYAL REVERIE 블록/색상 프리셋)
CREATE TABLE IF NOT EXISTS public.newsletter_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  base_preset_key text NOT NULL DEFAULT 'secret_letter',
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  description text,
  theme jsonb NOT NULL DEFAULT '{}'::jsonb,
  blocks jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_newsletter_templates_brand_created
  ON public.newsletter_templates (brand, created_at DESC);

-- 3. 뉴스레터 캠페인 (작성·예약·발송 스냅샷 관리)
CREATE TABLE IF NOT EXISTS public.newsletter_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  internal_title text NOT NULL CHECK (char_length(btrim(internal_title)) BETWEEN 1 AND 120),
  subject text NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 1 AND 200),
  preheader text NOT NULL DEFAULT '',
  sender_name text NOT NULL DEFAULT '백도화의 비밀편지',
  template_key text NOT NULL DEFAULT 'secret_letter',
  theme jsonb NOT NULL DEFAULT '{}'::jsonb,
  blocks jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_config jsonb NOT NULL DEFAULT '{"type":"all_active"}'::jsonb,
  utm_campaign text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'scheduled', 'sending', 'paused', 'sent', 'cancelled')),
  scheduled_at timestamptz,
  send_requested_at timestamptz,
  sent_at timestamptz,
  frozen_subject text,
  frozen_html text,
  frozen_text text,
  target_total_count integer NOT NULL DEFAULT 0 CHECK (target_total_count >= 0),
  eligible_count integer NOT NULL DEFAULT 0 CHECK (eligible_count >= 0),
  excluded_count integer NOT NULL DEFAULT 0 CHECK (excluded_count >= 0),
  sent_count integer NOT NULL DEFAULT 0 CHECK (sent_count >= 0),
  delivered_count integer NOT NULL DEFAULT 0 CHECK (delivered_count >= 0),
  failed_count integer NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  bounced_count integer NOT NULL DEFAULT 0 CHECK (bounced_count >= 0),
  complained_count integer NOT NULL DEFAULT 0 CHECK (complained_count >= 0),
  opened_count integer NOT NULL DEFAULT 0 CHECK (opened_count >= 0),
  clicked_count integer NOT NULL DEFAULT 0 CHECK (clicked_count >= 0),
  unsubscribed_count integer NOT NULL DEFAULT 0 CHECK (unsubscribed_count >= 0),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_newsletter_campaigns_brand_status
  ON public.newsletter_campaigns (brand, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_newsletter_campaigns_scheduled
  ON public.newsletter_campaigns (brand, scheduled_at)
  WHERE status = 'scheduled';

-- 4. 캠페인 수신자별 개별 발송 및 멱등성 기록 (중복 발송 원천 차단)
CREATE TABLE IF NOT EXISTS public.newsletter_campaign_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  campaign_id uuid NOT NULL REFERENCES public.newsletter_campaigns(id) ON DELETE CASCADE,
  email text NOT NULL,
  customer_key text,
  subscriber_type text NOT NULL DEFAULT 'guest'
    CHECK (subscriber_type IN ('member', 'guest')),
  idempotency_key text NOT NULL,
  provider_message_id text,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN (
      'queued', 'sent', 'delivered', 'failed', 'bounced',
      'complained', 'skipped_unsubscribed', 'cancelled'
    )),
  error_code text,
  error_message text,
  sent_at timestamptz,
  delivered_at timestamptz,
  opened_at timestamptz,
  clicked_at timestamptz,
  unsubscribed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_newsletter_campaign_recipients_campaign_email UNIQUE (campaign_id, email),
  CONSTRAINT uq_newsletter_campaign_recipients_idempotency UNIQUE (idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_newsletter_recipients_campaign_status
  ON public.newsletter_campaign_recipients (campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_newsletter_recipients_provider_msg
  ON public.newsletter_campaign_recipients (provider_message_id)
  WHERE provider_message_id IS NOT NULL;

-- 5. Resend 웹훅 이벤트 로그 (중복 수신 방지)
CREATE TABLE IF NOT EXISTS public.newsletter_email_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  provider text NOT NULL DEFAULT 'resend',
  provider_event_id text NOT NULL,
  provider_message_id text,
  campaign_id uuid REFERENCES public.newsletter_campaigns(id) ON DELETE SET NULL,
  recipient_email text,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_newsletter_email_events_provider_event UNIQUE (provider, provider_event_id)
);

CREATE INDEX IF NOT EXISTS idx_newsletter_email_events_campaign
  ON public.newsletter_email_events (campaign_id, event_type, occurred_at DESC);

-- 6. 뉴스레터 구독 확인 · 수신 거부 · 테스트 발송 감사 로그 (Append-only)
CREATE TABLE IF NOT EXISTS public.newsletter_action_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  action_type text NOT NULL CHECK (action_type IN (
    'subscribe_requested',
    'subscribe_confirmed',
    'unsubscribed',
    'reconfirmed',
    'test_sent',
    'campaign_send_requested',
    'campaign_paused',
    'campaign_cancelled',
    'suppression_applied'
  )),
  email text,
  campaign_id uuid REFERENCES public.newsletter_campaigns(id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_newsletter_action_logs_brand_created
  ON public.newsletter_action_logs (brand, created_at DESC);

-- ============================================================================
-- RLS 활성화 및 권한 최소화 (PUBLIC / anon / authenticated 직접 접근 전면 차단)
-- ============================================================================
ALTER TABLE public.newsletter_subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_campaign_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_email_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_action_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.newsletter_subscribers FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.newsletter_templates FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.newsletter_campaigns FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.newsletter_campaign_recipients FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.newsletter_email_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.newsletter_action_logs FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.newsletter_subscribers TO service_role;
GRANT ALL ON TABLE public.newsletter_templates TO service_role;
GRANT ALL ON TABLE public.newsletter_campaigns TO service_role;
GRANT ALL ON TABLE public.newsletter_campaign_recipients TO service_role;
GRANT ALL ON TABLE public.newsletter_email_events TO service_role;
GRANT ALL ON TABLE public.newsletter_action_logs TO service_role;

COMMIT;
