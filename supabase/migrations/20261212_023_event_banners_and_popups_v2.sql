-- ============================================================================
-- STEP 10-B: 비밀상점 이벤트 배너(event_banners) 및 이벤트 팝업(event_popups)
-- - 기존 테이블 및 Storage 정책 변경 없음 (신규 테이블 2개만 추가)
-- - 공개 조회: 활성화(is_active = true) + 게시 기간 내 항목만 허용
-- - 쓰기(등록/수정/삭제): 관리자 API(service_role + requireAdminUser) 전용
-- - 동시 등록/수정 시에도 활성 게시 기간 중복이 발생하지 않도록 DB 트리거(트랜잭션 락) 적용
-- ============================================================================

BEGIN;

-- 1. 비밀상점 전용 이벤트 배너 테이블
CREATE TABLE IF NOT EXISTS public.event_banners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 150),
  pc_image_url text NOT NULL CHECK (char_length(trim(pc_image_url)) >= 1),
  mobile_image_url text,
  alt_text text NOT NULL CHECK (char_length(trim(alt_text)) BETWEEN 1 AND 200),
  link_url text,
  is_active boolean NOT NULL DEFAULT true,
  start_at timestamptz,
  end_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_banners_schedule_check CHECK (
    start_at IS NULL OR end_at IS NULL OR end_at > start_at
  )
);

CREATE INDEX IF NOT EXISTS idx_event_banners_active_schedule
  ON public.event_banners (is_active, start_at, end_at, created_at DESC);

ALTER TABLE public.event_banners ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.event_banners FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.event_banners TO anon, authenticated;
GRANT ALL ON TABLE public.event_banners TO service_role;

DROP POLICY IF EXISTS "event_banners_public_select" ON public.event_banners;
CREATE POLICY "event_banners_public_select"
  ON public.event_banners
  FOR SELECT
  TO anon, authenticated
  USING (
    (
      is_active = true
      AND (start_at IS NULL OR start_at <= now())
      AND (end_at IS NULL OR end_at > now())
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "event_banners_service_all" ON public.event_banners;
CREATE POLICY "event_banners_service_all"
  ON public.event_banners
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 동시 요청 포함 활성 배너 게시 기간 중복 방지 트리거
CREATE OR REPLACE FUNCTION public.prevent_overlapping_active_event_banners()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_conflict_name text;
BEGIN
  IF NEW.is_active IS NOT TRUE THEN
    RETURN NEW;
  END IF;

  -- 동일 테이블 활성 배너 쓰기를 트랜잭션 단위로 직렬화하여 동시 등록 경합 차단
  PERFORM pg_advisory_xact_lock(hashtext('public.event_banners:active_window'));

  SELECT b.name
    INTO v_conflict_name
  FROM public.event_banners b
  WHERE b.is_active = true
    AND (NEW.id IS NULL OR b.id <> NEW.id)
    AND COALESCE(b.start_at, '-infinity'::timestamptz) < COALESCE(NEW.end_at, 'infinity'::timestamptz)
    AND COALESCE(NEW.start_at, '-infinity'::timestamptz) < COALESCE(b.end_at, 'infinity'::timestamptz)
  LIMIT 1;

  IF v_conflict_name IS NOT NULL THEN
    RAISE EXCEPTION '활성 게시 기간이 기존 배너(%)와 겹칩니다.', v_conflict_name
      USING ERRCODE = '23P01';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_overlapping_active_event_banners ON public.event_banners;
CREATE TRIGGER trg_prevent_overlapping_active_event_banners
  BEFORE INSERT OR UPDATE ON public.event_banners
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_overlapping_active_event_banners();

-- 2. 이벤트 팝업 테이블
CREATE TABLE IF NOT EXISTS public.event_popups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 150),
  pc_image_url text NOT NULL CHECK (char_length(trim(pc_image_url)) >= 1),
  mobile_image_url text,
  alt_text text NOT NULL CHECK (char_length(trim(alt_text)) BETWEEN 1 AND 200),
  link_url text,
  target_pages text NOT NULL DEFAULT 'both' CHECK (target_pages IN ('main', 'shop', 'both')),
  hide_today_enabled boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  start_at timestamptz,
  end_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT event_popups_schedule_check CHECK (
    start_at IS NULL OR end_at IS NULL OR end_at > start_at
  )
);

CREATE INDEX IF NOT EXISTS idx_event_popups_active_schedule
  ON public.event_popups (is_active, target_pages, start_at, end_at, created_at DESC);

ALTER TABLE public.event_popups ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.event_popups FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.event_popups TO anon, authenticated;
GRANT ALL ON TABLE public.event_popups TO service_role;

DROP POLICY IF EXISTS "event_popups_public_select" ON public.event_popups;
CREATE POLICY "event_popups_public_select"
  ON public.event_popups
  FOR SELECT
  TO anon, authenticated
  USING (
    (
      is_active = true
      AND (start_at IS NULL OR start_at <= now())
      AND (end_at IS NULL OR end_at > now())
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "event_popups_service_all" ON public.event_popups;
CREATE POLICY "event_popups_service_all"
  ON public.event_popups
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- 동시 요청 포함 동일 노출 대상 활성 팝업 게시 기간 중복 방지 트리거
CREATE OR REPLACE FUNCTION public.prevent_overlapping_active_event_popups()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_conflict_name text;
BEGIN
  IF NEW.is_active IS NOT TRUE THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('public.event_popups:active_window'));

  SELECT p.name
    INTO v_conflict_name
  FROM public.event_popups p
  WHERE p.is_active = true
    AND (NEW.id IS NULL OR p.id <> NEW.id)
    AND (
      p.target_pages = 'both'
      OR NEW.target_pages = 'both'
      OR p.target_pages = NEW.target_pages
    )
    AND COALESCE(p.start_at, '-infinity'::timestamptz) < COALESCE(NEW.end_at, 'infinity'::timestamptz)
    AND COALESCE(NEW.start_at, '-infinity'::timestamptz) < COALESCE(p.end_at, 'infinity'::timestamptz)
  LIMIT 1;

  IF v_conflict_name IS NOT NULL THEN
    RAISE EXCEPTION '동일 노출 대상에서 활성 게시 기간이 기존 팝업(%)와 겹칩니다.', v_conflict_name
      USING ERRCODE = '23P01';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_overlapping_active_event_popups ON public.event_popups;
CREATE TRIGGER trg_prevent_overlapping_active_event_popups
  BEFORE INSERT OR UPDATE ON public.event_popups
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_overlapping_active_event_popups();

COMMIT;
