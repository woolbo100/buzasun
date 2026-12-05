-- ============================================================================
-- 백도화(baekdohwa) STEP 05-5: 고객 다운로드 링크 발급 기록 테이블 및 최소 권한 RLS
-- 주의: signed URL 원문, 접근 토큰, 고객 출생 정보 등 개인·비밀정보 저장 금지
-- 주의: 운영 DB 실행은 별도 승인 후 진행합니다.
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.download_link_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_item_id uuid REFERENCES public.order_items(id) ON DELETE SET NULL,
  entitlement_id uuid REFERENCES public.user_entitlements(id) ON DELETE SET NULL,
  asset_type text NOT NULL CHECK (asset_type IN ('ebook', 'report')),
  ebook_id uuid REFERENCES public.ebooks(id) ON DELETE SET NULL,
  file_version text,
  actor_type text NOT NULL CHECK (actor_type IN ('member', 'guest')),
  status text NOT NULL CHECK (status IN ('issued', 'failed')),
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_download_link_logs_order_id
  ON public.download_link_logs (order_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_download_link_logs_entitlement_id
  ON public.download_link_logs (entitlement_id, created_at DESC);

REVOKE ALL ON TABLE public.download_link_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.download_link_logs TO authenticated;
GRANT ALL ON TABLE public.download_link_logs TO service_role;
ALTER TABLE public.download_link_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "download_link_logs_admin_select" ON public.download_link_logs;
CREATE POLICY "download_link_logs_admin_select"
  ON public.download_link_logs FOR SELECT TO authenticated
  USING (public.is_admin());

COMMIT;
