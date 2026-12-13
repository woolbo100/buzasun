-- ============================================================================
-- MASTER 03 — STEP 16-A-3: 백도화 마케팅 퍼널 이벤트 원장 (034)
-- 주의:
--   - 기존 orders, payments, products, profiles, crm_*, newsletter_*, affiliate_*
--     테이블 및 001~033번 마이그레이션은 일절 변경하지 않는다.
--   - 불필요한 관리자 CTA 설정 테이블은 생성하지 않는다 (Markdown 프론트매터 단일 소스).
--   - 개인정보(이메일·전화번호·이름 등 PII) 컬럼은 저장하지 않으며,
--     익명 방문자 해시(visitor_hash)와 회원 ID(user_id)로만 식별한다.
--   - RLS 활성화 및 PUBLIC/anon/authenticated 직접 접근 전면 차단(service_role 전용).
--   - 향후 자명스쿨 재사용을 위해 brand 컬럼으로 분리한다.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.marketing_funnel_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL DEFAULT 'baekdohwa',
  event_type text NOT NULL
    CHECK (event_type IN (
      'content_view',
      'cta_click',
      'content_share',
      'product_view',
      'add_to_cart',
      'begin_checkout',
      'purchase_complete'
    )),
  visitor_hash text NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  buyer_type text NOT NULL DEFAULT 'guest'
    CHECK (buyer_type IN ('member', 'guest')),
  path text NOT NULL DEFAULT '/',
  content_slug text,
  product_id text,
  cta_id text,
  cta_type text,
  share_method text,
  source_channel text NOT NULL DEFAULT 'direct',
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  utm_term text,
  lumora_test_key text,
  referral_code text,
  referrer_host text,
  order_id uuid,
  amount integer CHECK (amount IS NULL OR amount >= 0),
  dedup_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 동일 주문 구매 완료 및 짧은 시간 내 중복 이벤트 원천 차단
CREATE UNIQUE INDEX IF NOT EXISTS uq_marketing_funnel_events_brand_dedup
  ON public.marketing_funnel_events (brand, dedup_key)
  WHERE dedup_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_marketing_funnel_events_brand_type_time
  ON public.marketing_funnel_events (brand, event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketing_funnel_events_brand_channel_time
  ON public.marketing_funnel_events (brand, source_channel, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketing_funnel_events_brand_content_slug
  ON public.marketing_funnel_events (brand, content_slug, created_at DESC)
  WHERE content_slug IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_marketing_funnel_events_brand_product_id
  ON public.marketing_funnel_events (brand, product_id, created_at DESC)
  WHERE product_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_marketing_funnel_events_order_id
  ON public.marketing_funnel_events (order_id)
  WHERE order_id IS NOT NULL;

-- RLS 활성화 및 권한 최소화 (service_role 전용)
ALTER TABLE public.marketing_funnel_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.marketing_funnel_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.marketing_funnel_events TO service_role;

COMMIT;
