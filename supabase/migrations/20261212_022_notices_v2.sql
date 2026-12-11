-- ============================================================================
-- STEP 10: 고객센터 통합 및 공지사항 게시판 (notices)
-- - 신규 테이블 1개 추가 (기존 테이블·데이터 변경 없음)
-- - 공개 조회: 공개 + 게시 기간 내 공지사항만 허용
-- - 쓰기(등록/수정/삭제): 관리자(is_admin()) 및 service_role 전용
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 200),
  content text NOT NULL CHECK (char_length(trim(content)) >= 1),
  image_url text,
  is_pinned boolean NOT NULL DEFAULT false,
  is_published boolean NOT NULL DEFAULT true,
  publish_at timestamptz,
  expire_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notices_publish_window_check CHECK (
    publish_at IS NULL OR expire_at IS NULL OR expire_at > publish_at
  )
);

CREATE INDEX IF NOT EXISTS idx_notices_public_list
  ON public.notices (is_published, is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notices_schedule
  ON public.notices (publish_at, expire_at)
  WHERE is_published = true;

ALTER TABLE public.notices ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.notices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.notices TO anon, authenticated;
GRANT ALL ON TABLE public.notices TO service_role;

DROP POLICY IF EXISTS "notices_public_select" ON public.notices;
CREATE POLICY "notices_public_select"
  ON public.notices
  FOR SELECT
  TO anon, authenticated
  USING (
    (
      is_published = true
      AND (publish_at IS NULL OR publish_at <= now())
      AND (expire_at IS NULL OR expire_at > now())
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "notices_admin_all" ON public.notices;
CREATE POLICY "notices_admin_all"
  ON public.notices
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

COMMIT;
