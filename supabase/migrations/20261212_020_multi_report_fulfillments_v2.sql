-- ============================================================================
-- 백도화(baekdohwa) STEP 02-1: 동일 인물 복수 리포트 구매 및 독립 제작·전달 구조 (V2)
--
-- 핵심 원칙:
-- 1) 기존 001~019 마이그레이션은 수정·재실행하지 않으며, 기존 데이터·파일·권한을 보존합니다.
-- 2) order_item_id 기준 public.report_fulfillments 테이블로 리포트별 독립 제작·검수·승인·전달을 관리합니다.
-- 3) user_entitlements(entitlement_type='report', status='active') 트리거로 카드·웹훅·무통장
--    모든 결제 승인 경로에서 자동으로 report_fulfillments를 멱등 생성합니다.
-- 4) settings.multi_report_purchase_enabled (기본 false)로 DB 레벨 판매 활성화를 분리 제어합니다.
-- 5) order_claim_requests.target_order_item_id로 전체 주문 vs 특정 리포트 환불 신청 차단을 구분합니다.
-- 6) 운영 DB 실행은 별도 백업 및 대표자 승인 후 진행합니다.
-- ============================================================================
BEGIN;

-- ============================================================================
-- 0. 안전한 text -> jsonb 변환 헬퍼 (운영 DB orders.partner_info가 text 타입인 환경 호환)
--    - NULL / 빈 문자열 -> NULL
--    - 정상 JSON 문자열 / 이중 인코딩 JSON 문자열 -> jsonb 객체
--    - 일반 비-JSON 레거시 문자열 -> {"raw_text": "..."} 로 손실 없이 보존
-- ============================================================================
CREATE OR REPLACE FUNCTION public.safe_to_jsonb(p_raw text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_trimmed text := NULLIF(btrim(COALESCE(p_raw, '')), '');
  v_parsed jsonb;
BEGIN
  IF v_trimmed IS NULL THEN
    RETURN NULL;
  END IF;
  BEGIN
    v_parsed := v_trimmed::jsonb;
    IF jsonb_typeof(v_parsed) = 'string' THEN
      BEGIN
        RETURN (v_parsed #>> '{}')::jsonb;
      EXCEPTION WHEN OTHERS THEN
        RETURN jsonb_build_object('raw_text', v_trimmed);
      END;
    END IF;
    RETURN v_parsed;
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('raw_text', v_trimmed);
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.safe_to_jsonb(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.safe_to_jsonb(text) TO service_role;

-- ============================================================================
-- 1. public.products: 궁합 등 상대방 출생정보 필요 여부 컬럼 추가 (안 A)
-- ============================================================================
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS requires_partner_info boolean NOT NULL DEFAULT false;

-- 기존 궁합 리포트 상품 안전 백필 (특정 상품명 하드코딩이 아닌 초기 데이터 이관용)
UPDATE public.products
SET requires_partner_info = true
WHERE type = 'digital_report'
  AND requires_partner_info = false
  AND (
    lower(COALESCE(slug, '')) LIKE '%compatibility%'
    OR lower(COALESCE(product_id, '')) LIKE '%compatibility%'
    OR COALESCE(name, '') LIKE '%궁합%'
  );

-- ============================================================================
-- 2. public.settings: 복수 리포트 판매 활성화 제어 컬럼 (기본 false = 안전 모드)
-- ============================================================================
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS multi_report_purchase_enabled boolean NOT NULL DEFAULT false;

-- ============================================================================
-- 3. public.report_fulfillments: 개별 리포트 상품(order_item_id) 단위 독립 제작 관리
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.report_fulfillments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  order_item_id uuid NOT NULL UNIQUE REFERENCES public.order_items(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id),
  product_slug text NOT NULL,
  product_name text NOT NULL,
  requires_partner_info boolean NOT NULL DEFAULT false,
  birth_info_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  partner_info_snapshot jsonb,
  report_status text NOT NULL DEFAULT '접수완료' CHECK (
    report_status IN ('접수완료', '작성중', '발송완료')
  ),
  review_status text NOT NULL DEFAULT 'not_started' CHECK (
    review_status IN ('not_started', 'writing', 'pending_review', 'rejected', 'approved', 'delivered')
  ),
  file_version integer NOT NULL DEFAULT 0 CHECK (file_version >= 0),
  file_path text,
  uploaded_at timestamptz,
  uploaded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  rejected_reason text,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_report_fulfillments_order_created
  ON public.report_fulfillments (order_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_report_fulfillments_review_status
  ON public.report_fulfillments (review_status, created_at DESC);

-- 출생정보·제작상태 등 내부 정보는 공개 조회 차단 (인증된 서버 API 경유 전용)
REVOKE ALL ON TABLE public.report_fulfillments FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.report_fulfillments TO service_role;
ALTER TABLE public.report_fulfillments ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- 4. report_file_versions / delivery_assets / report_data 에 fulfillment_id 추가
-- ============================================================================
ALTER TABLE public.report_file_versions
  ADD COLUMN IF NOT EXISTS fulfillment_id uuid REFERENCES public.report_fulfillments(id) ON DELETE CASCADE;

-- 기존 (order_id, version_no) 단일 리포트 제약이 있으면 레거시 부분 유니크로 교체
ALTER TABLE public.report_file_versions
  DROP CONSTRAINT IF EXISTS report_file_versions_order_id_version_no_key;
DROP INDEX IF EXISTS public.uq_report_file_versions_order_ver;
DROP INDEX IF EXISTS public.report_file_versions_order_id_version_no_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_report_file_versions_legacy_order_ver
  ON public.report_file_versions (order_id, version_no)
  WHERE fulfillment_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_report_file_versions_fulfillment_ver
  ON public.report_file_versions (fulfillment_id, version_no)
  WHERE fulfillment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_report_file_versions_fulfillment_desc
  ON public.report_file_versions (fulfillment_id, version_no DESC)
  WHERE fulfillment_id IS NOT NULL;

ALTER TABLE public.delivery_assets
  ADD COLUMN IF NOT EXISTS fulfillment_id uuid REFERENCES public.report_fulfillments(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_delivery_assets_fulfillment_sort
  ON public.delivery_assets (fulfillment_id, sort_order ASC, created_at ASC)
  WHERE owner_type = 'report' AND fulfillment_id IS NOT NULL;

-- report_data 테이블이 존재하는 경우 fulfillment_id 독립 저장 확장
DO $$
BEGIN
  IF to_regclass('public.report_data') IS NOT NULL THEN
    ALTER TABLE public.report_data
      ADD COLUMN IF NOT EXISTS fulfillment_id uuid REFERENCES public.report_fulfillments(id) ON DELETE CASCADE;

    -- 기존 order_id 단독 유니크 제약을 부분 유니크로 전환하여 복수 리포트 덮어쓰기 방지
    ALTER TABLE public.report_data DROP CONSTRAINT IF EXISTS report_data_order_id_key;
    DROP INDEX IF EXISTS public.report_data_order_id_key;
    DROP INDEX IF EXISTS public.uq_report_data_order_id;

    CREATE UNIQUE INDEX IF NOT EXISTS uq_report_data_legacy_order
      ON public.report_data (order_id)
      WHERE fulfillment_id IS NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS uq_report_data_fulfillment
      ON public.report_data (fulfillment_id)
      WHERE fulfillment_id IS NOT NULL;
  END IF;
END $$;

-- ============================================================================
-- 5. order_claim_requests: 특정 상품 환불 신청 대상 식별 (target_order_item_id)
-- ============================================================================
ALTER TABLE public.order_claim_requests
  ADD COLUMN IF NOT EXISTS target_order_item_id uuid REFERENCES public.order_items(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_claim_requests_target_item
  ON public.order_claim_requests (order_id, target_order_item_id)
  WHERE target_order_item_id IS NOT NULL;

-- 기존 주문당 1건 유니크 인덱스를 전체 주문/상품별 조합 안전 제약으로 확장
DROP INDEX IF EXISTS public.uq_order_claim_requests_active_order;

CREATE UNIQUE INDEX IF NOT EXISTS uq_order_claim_requests_active_whole_order
  ON public.order_claim_requests (order_id)
  WHERE target_order_item_id IS NULL
    AND status IN ('requested', 'approved', 'return_requested', 'return_received', 'refund_processing');

CREATE UNIQUE INDEX IF NOT EXISTS uq_order_claim_requests_active_item
  ON public.order_claim_requests (order_id, target_order_item_id)
  WHERE target_order_item_id IS NOT NULL
    AND status IN ('requested', 'approved', 'return_requested', 'return_received', 'refund_processing');

-- ============================================================================
-- 6. 결제 승인 시 report_fulfillments 자동 멱등 생성 트리거 (카드·웹훅·무통장 공통)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.sync_report_fulfillment_on_entitlement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_item public.order_items%ROWTYPE;
  v_requires_partner boolean := false;
  v_birth_snap jsonb;
  v_partner_snap jsonb := NULL;
BEGIN
  IF NEW.entitlement_type IS DISTINCT FROM 'report'
     OR NEW.status IS DISTINCT FROM 'active'
     OR NEW.order_item_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id;
  IF NOT FOUND OR v_order.is_legacy IS TRUE THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_item FROM public.order_items WHERE id = NEW.order_item_id;
  IF NOT FOUND OR v_item.order_id IS DISTINCT FROM NEW.order_id OR v_item.product_type IS DISTINCT FROM 'digital_report' THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(p.requires_partner_info, false)
  INTO v_requires_partner
  FROM public.products p
  WHERE p.id = v_item.product_id;

  v_birth_snap := jsonb_build_object(
    'birth_date', v_order.birth_date,
    'birth_time', v_order.birth_time,
    'gender', v_order.gender
  );

  -- 궁합 리포트(requires_partner_info = true)에만 상대방 출생정보 스냅샷 연결 (개별 리포트 격리)
  IF v_requires_partner THEN
    v_partner_snap := public.safe_to_jsonb(v_order.partner_info::text);
  END IF;

  INSERT INTO public.report_fulfillments (
    order_id,
    order_item_id,
    product_id,
    product_slug,
    product_name,
    requires_partner_info,
    birth_info_snapshot,
    partner_info_snapshot,
    report_status,
    review_status
  ) VALUES (
    v_order.id,
    v_item.id,
    v_item.product_id,
    COALESCE(NULLIF(btrim(v_item.product_slug), ''), v_item.product_id::text),
    COALESCE(NULLIF(btrim(v_item.product_name), ''), '맞춤 리포트'),
    v_requires_partner,
    v_birth_snap,
    v_partner_snap,
    '접수완료',
    'not_started'
  )
  ON CONFLICT (order_item_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_report_fulfillment_on_entitlement ON public.user_entitlements;
CREATE TRIGGER trg_sync_report_fulfillment_on_entitlement
  AFTER INSERT OR UPDATE OF status ON public.user_entitlements
  FOR EACH ROW
  WHEN (NEW.entitlement_type = 'report' AND NEW.status = 'active' AND NEW.order_item_id IS NOT NULL)
  EXECUTE FUNCTION public.sync_report_fulfillment_on_entitlement();

-- ============================================================================
-- 7. 기존 단일 리포트 주문 안전한 1:1 백필 (멱등, 레거시/미결제/환불 상태 보존)
-- ============================================================================
INSERT INTO public.report_fulfillments (
  order_id,
  order_item_id,
  product_id,
  product_slug,
  product_name,
  requires_partner_info,
  birth_info_snapshot,
  partner_info_snapshot,
  report_status,
  review_status,
  file_version,
  file_path,
  uploaded_at,
  uploaded_by,
  approved_at,
  approved_by,
  rejected_reason,
  delivered_at,
  created_at,
  updated_at
)
SELECT
  o.id,
  oi.id,
  oi.product_id,
  COALESCE(NULLIF(btrim(oi.product_slug), ''), oi.product_id::text),
  COALESCE(NULLIF(btrim(oi.product_name), ''), '맞춤 리포트'),
  COALESCE(p.requires_partner_info, false),
  jsonb_build_object(
    'birth_date', o.birth_date,
    'birth_time', o.birth_time,
    'gender', o.gender
  ),
  CASE WHEN COALESCE(p.requires_partner_info, false) THEN public.safe_to_jsonb(o.partner_info::text) ELSE NULL END,
  CASE
    WHEN o.report_status IN ('접수완료', '작성중', '발송완료') THEN o.report_status
    ELSE '접수완료'
  END,
  CASE
    WHEN o.report_review_status IN ('not_started', 'writing', 'pending_review', 'rejected', 'approved', 'delivered')
    THEN o.report_review_status
    ELSE 'not_started'
  END,
  GREATEST(0, COALESCE(o.report_file_version, 0)),
  o.report_file_path,
  o.report_uploaded_at,
  o.report_uploaded_by,
  o.report_approved_at,
  o.report_approved_by,
  o.report_rejected_reason,
  o.report_delivered_at,
  o.created_at,
  COALESCE(o.updated_at, o.created_at)
FROM public.orders o
JOIN public.order_items oi
  ON oi.order_id = o.id
 AND oi.product_type = 'digital_report'
LEFT JOIN public.products p
  ON p.id = oi.product_id
WHERE o.is_legacy = false
  AND (
    -- 결제완료 주문이거나 이미 제작/권한 이력이 존재하는 주문만 백필 (미입금 대기 주문 제외)
    o.payment_status = '결제완료'
    OR EXISTS (
      SELECT 1 FROM public.user_entitlements ue
      WHERE ue.order_item_id = oi.id AND ue.entitlement_type = 'report'
    )
    OR COALESCE(o.report_file_version, 0) > 0
  )
  AND (
    SELECT count(*) FROM public.order_items oi2
    WHERE oi2.order_id = o.id AND oi2.product_type = 'digital_report'
  ) = 1
ON CONFLICT (order_item_id) DO NOTHING;

-- 기존 단일 리포트의 report_file_versions / delivery_assets / report_data 를 백필된 fulfillment_id에 안전 연결
UPDATE public.report_file_versions rfv
SET fulfillment_id = rf.id
FROM public.report_fulfillments rf
WHERE rfv.order_id = rf.order_id
  AND rfv.fulfillment_id IS NULL
  AND (SELECT count(*) FROM public.report_fulfillments rf2 WHERE rf2.order_id = rf.order_id) = 1;

UPDATE public.delivery_assets da
SET fulfillment_id = rf.id
FROM public.report_fulfillments rf
WHERE da.owner_type = 'report'
  AND da.order_id = rf.order_id
  AND da.fulfillment_id IS NULL
  AND (SELECT count(*) FROM public.report_fulfillments rf2 WHERE rf2.order_id = rf.order_id) = 1;

DO $$
BEGIN
  IF to_regclass('public.report_data') IS NOT NULL THEN
    UPDATE public.report_data rd
    SET fulfillment_id = rf.id
    FROM public.report_fulfillments rf
    WHERE rd.order_id = rf.order_id
      AND rd.fulfillment_id IS NULL
      AND (SELECT count(*) FROM public.report_fulfillments rf2 WHERE rf2.order_id = rf.order_id) = 1;
  END IF;
END $$;

-- ============================================================================
-- 8. STEP 04 동시성 제어 트리거 확장 (전체 주문 + 특정 리포트 상품별 차단 호환)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.lock_order_before_claim_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_item_exists boolean := false;
  v_has_conflicting_active boolean := false;
BEGIN
  -- 동일 주문에 대해 orders 행 잠금을 획득해 리포트 승인·파일확정·실물 출고와 직렬화
  PERFORM 1 FROM public.orders WHERE id = NEW.order_id FOR UPDATE;

  IF NEW.target_order_item_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.order_items
      WHERE id = NEW.target_order_item_id
        AND order_id = NEW.order_id
    ) INTO v_item_exists;
    IF NOT v_item_exists THEN
      RAISE EXCEPTION 'INVALID_CLAIM_TARGET_ITEM: order_item % does not belong to order %', NEW.target_order_item_id, NEW.order_id;
    END IF;

    -- 이미 전체 주문 활성 신청이 있으면 상품별 중복 신청 차단
    SELECT EXISTS (
      SELECT 1 FROM public.order_claim_requests
      WHERE order_id = NEW.order_id
        AND target_order_item_id IS NULL
        AND status IN ('requested', 'approved', 'return_requested', 'return_received', 'refund_processing')
    ) INTO v_has_conflicting_active;
    IF v_has_conflicting_active THEN
      RAISE EXCEPTION 'CONFLICTING_ACTIVE_WHOLE_ORDER_CLAIM: order % already has an active whole-order claim', NEW.order_id;
    END IF;
  ELSE
    -- 전체 주문 신청 시 이미 진행 중인 상품별 신청이 있으면 중복 신청 차단
    SELECT EXISTS (
      SELECT 1 FROM public.order_claim_requests
      WHERE order_id = NEW.order_id
        AND target_order_item_id IS NOT NULL
        AND status IN ('requested', 'approved', 'return_requested', 'return_received', 'refund_processing')
    ) INTO v_has_conflicting_active;
    IF v_has_conflicting_active THEN
      RAISE EXCEPTION 'CONFLICTING_ACTIVE_ITEM_CLAIM: order % already has an active item-level claim', NEW.order_id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 기존 orders 트리거 유지·보강: 전체 주문 신청은 기존과 동일하게 전부 차단,
-- 상품별 리포트 신청은 해당 상품 외 실물 출고나 타 리포트 동기화를 불필요하게 막지 않음
CREATE OR REPLACE FUNCTION public.block_order_fulfillment_on_active_claim()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_report_delivering boolean := false;
  v_is_shipping_dispatching boolean := false;
  v_has_whole_claim boolean := false;
  v_has_any_shipping_claim boolean := false;
  v_report_count integer := 0;
  v_has_single_report_claim boolean := false;
BEGIN
  v_is_report_delivering :=
    (NEW.report_review_status = 'approved' AND OLD.report_review_status IS DISTINCT FROM 'approved')
    OR (NEW.report_status = '발송완료' AND OLD.report_status IS DISTINCT FROM '발송완료');

  v_is_shipping_dispatching :=
    NEW.shipping_status IN ('shipped', 'delivered')
    AND OLD.shipping_status IS DISTINCT FROM NEW.shipping_status;

  IF NOT v_is_report_delivering AND NOT v_is_shipping_dispatching THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.order_claim_requests
    WHERE order_id = NEW.id
      AND target_order_item_id IS NULL
      AND status IN ('requested', 'approved', 'return_requested', 'return_received', 'refund_processing')
  ) INTO v_has_whole_claim;

  IF v_has_whole_claim THEN
    IF v_is_report_delivering THEN
      RAISE EXCEPTION 'ACTIVE_CLAIM_BLOCKS_REPORT_APPROVAL: order % has an active refund/cancel claim', NEW.id;
    END IF;
    IF v_is_shipping_dispatching THEN
      RAISE EXCEPTION 'ACTIVE_CLAIM_BLOCKS_SHIPPING: order % has an active refund/cancel claim', NEW.id;
    END IF;
  END IF;

  IF v_is_report_delivering THEN
    SELECT count(*) INTO v_report_count
    FROM public.order_items
    WHERE order_id = NEW.id AND product_type = 'digital_report';

    -- 단일 리포트 주문에서는 해당 리포트 상품 신청도 주문 레벨 승인 차단
    IF v_report_count <= 1 THEN
      SELECT EXISTS (
        SELECT 1 FROM public.order_claim_requests
        WHERE order_id = NEW.id
          AND status IN ('requested', 'approved', 'return_requested', 'return_received', 'refund_processing')
      ) INTO v_has_single_report_claim;
      IF v_has_single_report_claim THEN
        RAISE EXCEPTION 'ACTIVE_CLAIM_BLOCKS_REPORT_APPROVAL: order % has an active refund/cancel claim', NEW.id;
      END IF;
    END IF;
  END IF;

  IF v_is_shipping_dispatching THEN
    SELECT EXISTS (
      SELECT 1 FROM public.order_claim_requests c
      LEFT JOIN public.order_items oi ON oi.id = c.target_order_item_id
      WHERE c.order_id = NEW.id
        AND c.status IN ('requested', 'approved', 'return_requested', 'return_received', 'refund_processing')
        AND (c.target_order_item_id IS NULL OR oi.product_type = 'physical')
    ) INTO v_has_any_shipping_claim;
    IF v_has_any_shipping_claim THEN
      RAISE EXCEPTION 'ACTIVE_CLAIM_BLOCKS_SHIPPING: order % has an active physical/order claim', NEW.id;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- 신규 report_fulfillments 전용 동시성 차단 트리거 (전체 주문 신청 OR 해당 order_item_id 신청 시 차단)
CREATE OR REPLACE FUNCTION public.block_report_fulfillment_on_active_claim()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_delivering_or_uploading boolean := false;
  v_has_blocking_claim boolean := false;
BEGIN
  v_is_delivering_or_uploading :=
    (NEW.review_status IN ('approved', 'delivered') AND OLD.review_status IS DISTINCT FROM NEW.review_status)
    OR (NEW.report_status = '발송완료' AND OLD.report_status IS DISTINCT FROM '발송완료')
    OR (NEW.file_version IS DISTINCT FROM OLD.file_version);

  IF NOT v_is_delivering_or_uploading THEN
    RETURN NEW;
  END IF;

  -- orders 행 잠금과 직렬화하여 동시 환불 신청과의 경쟁 상태 원천 차단
  PERFORM 1 FROM public.orders WHERE id = NEW.order_id FOR UPDATE;

  SELECT EXISTS (
    SELECT 1 FROM public.order_claim_requests
    WHERE order_id = NEW.order_id
      AND status IN ('requested', 'approved', 'return_requested', 'return_received', 'refund_processing')
      AND (target_order_item_id IS NULL OR target_order_item_id = NEW.order_item_id)
  ) INTO v_has_blocking_claim;

  IF v_has_blocking_claim THEN
    RAISE EXCEPTION 'ACTIVE_CLAIM_BLOCKS_REPORT_FULFILLMENT: fulfillment % (order_item %) is blocked by active claim',
      NEW.id, NEW.order_item_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_report_fulfillment_on_active_claim ON public.report_fulfillments;
CREATE TRIGGER trg_block_report_fulfillment_on_active_claim
  BEFORE UPDATE ON public.report_fulfillments
  FOR EACH ROW
  EXECUTE FUNCTION public.block_report_fulfillment_on_active_claim();

-- ============================================================================
-- 9. prepare_order_v2 보완 (기존 37-인자 시그니처 100% 유지)
--    - settings.multi_report_purchase_enabled = false 이면 기존 1주문 1리포트 제한 유지
--    - true 이면 서로 다른 product_id 리포트 복수 구매 허용, 동일 product_id 중복 차단
--    - requires_partner_info = true 인 리포트 포함 시 partner_info 필수 검증
-- ============================================================================
CREATE OR REPLACE FUNCTION public.prepare_order_v2(
  p_merchant_uid text,
  p_idempotency_key text,
  p_request_hash text,
  p_user_id uuid,
  p_buyer_type text,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_payment_method text,
  p_subtotal_amount integer,
  p_shipping_fee integer,
  p_discount_amount integer,
  p_total_amount integer,
  p_is_test boolean,
  p_product_id text,
  p_product_name text,
  p_product_title text,
  p_payment_name text,
  p_birth_date text,
  p_birth_time text,
  p_gender text,
  p_partner_info jsonb,
  p_shipping_memo text,
  p_guest_proof_hash text,
  p_guest_access_token_hash text,
  p_items jsonb,
  p_depositor_name text DEFAULT NULL,
  p_bank_name text DEFAULT NULL,
  p_bank_account text DEFAULT NULL,
  p_account_holder text DEFAULT NULL,
  p_bank_payment_notice text DEFAULT NULL,
  p_receiver_name text DEFAULT NULL,
  p_receiver_phone text DEFAULT NULL,
  p_zipcode text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_detail_address text DEFAULT NULL,
  p_delivery_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing_meta public.order_security_meta%ROWTYPE;
  v_existing_order public.orders%ROWTYPE;
  v_order_id uuid;
  v_item jsonb;
  v_prod public.products%ROWTYPE;
  v_prod_uuid uuid;
  v_effective_price integer;
  v_base_item_price integer;
  v_option_id uuid;
  v_option_delta integer;
  v_opt public.product_options%ROWTYPE;
  v_opt_total_count integer := 0;
  v_has_required_opt boolean := false;
  v_is_addon boolean := false;
  v_parent_product_id uuid;
  v_addon_id uuid;
  v_addon public.product_addons%ROWTYPE;
  v_has_parent_base boolean := false;
  v_original_unit_price integer;
  v_expected_unit_price integer;
  v_unit_price integer;
  v_quantity integer;
  v_line_total integer;
  v_calc_subtotal integer := 0;
  v_physical_subtotal integer := 0;
  v_has_physical boolean := false;
  v_report_item_count integer := 0;
  v_report_product_ids uuid[] := ARRAY[]::uuid[];
  v_requires_partner_any boolean := false;
  v_multi_report_enabled boolean := false;
  v_db_slug text;
  v_db_name text;
  v_snap jsonb;
  v_snap_count integer;
  v_db_bundle_count integer;
  v_db_active_bundle_match integer;
  v_settings_physical_enabled boolean;
  v_settings_base_fee integer;
  v_settings_free_threshold integer;
  v_settings_free_enabled boolean;
  v_settings_shipping_notice text;
  v_expected_shipping_fee integer := 0;
  v_clean_receiver_name text;
  v_clean_receiver_phone text;
  v_clean_zipcode text;
  v_clean_address text;
  v_clean_detail_address text;
  v_clean_delivery_note text;
  v_addon_total_qty integer := 0;
BEGIN
  IF p_merchant_uid IS NULL OR btrim(p_merchant_uid) = '' THEN
    RAISE EXCEPTION 'merchant_uid is required';
  END IF;
  IF p_idempotency_key IS NULL OR btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'idempotency_key is required';
  END IF;
  IF p_request_hash IS NULL OR btrim(p_request_hash) = '' THEN
    RAISE EXCEPTION 'request_hash is required';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN ('card', 'easy_pay', 'bank_transfer_manual') THEN
    RAISE EXCEPTION 'Invalid payment_method';
  END IF;
  IF p_payment_method = 'bank_transfer_manual' THEN
    IF NULLIF(btrim(COALESCE(p_depositor_name, '')), '') IS NULL
       OR NULLIF(btrim(COALESCE(p_bank_name, '')), '') IS NULL
       OR NULLIF(btrim(COALESCE(p_bank_account, '')), '') IS NULL
       OR NULLIF(btrim(COALESCE(p_account_holder, '')), '') IS NULL THEN
      RAISE EXCEPTION 'Bank transfer requires depositor_name and valid bank account snapshot';
    END IF;
  END IF;
  IF p_subtotal_amount IS NULL OR p_shipping_fee IS NULL OR p_discount_amount IS NULL OR p_total_amount IS NULL THEN
    RAISE EXCEPTION 'Amount fields must not be null';
  END IF;
  IF p_subtotal_amount <= 0 OR p_shipping_fee < 0 OR p_discount_amount <> 0 OR p_total_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid amount, zero-won order, or unsupported discount';
  END IF;
  IF p_is_test IS NULL THEN
    RAISE EXCEPTION 'is_test must not be null';
  END IF;
  IF p_buyer_type = 'member' THEN
    IF p_user_id IS NULL OR p_guest_proof_hash IS NOT NULL THEN
      RAISE EXCEPTION 'Invalid member ownership parameters';
    END IF;
  ELSIF p_buyer_type = 'guest' THEN
    IF p_user_id IS NOT NULL OR p_guest_proof_hash IS NULL OR btrim(p_guest_proof_hash) = ''
       OR p_guest_access_token_hash IS NULL OR btrim(p_guest_access_token_hash) = '' THEN
      RAISE EXCEPTION 'Invalid guest ownership parameters';
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid buyer_type';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'p_items must be a non-empty jsonb array';
  END IF;

  -- settings에서 복수 리포트 판매 활성화 여부 조회 (기본 false)
  SELECT COALESCE(multi_report_purchase_enabled, false)
  INTO v_multi_report_enabled
  FROM public.settings
  ORDER BY created_at DESC
  LIMIT 1;
  v_multi_report_enabled := COALESCE(v_multi_report_enabled, false);

  SELECT * INTO v_existing_meta
  FROM public.order_security_meta
  WHERE idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_meta.buyer_type <> p_buyer_type THEN
      RAISE EXCEPTION 'Forbidden: idempotency_key buyer_type mismatch';
    END IF;
    IF p_buyer_type = 'member' AND v_existing_meta.user_id IS DISTINCT FROM p_user_id THEN
      RAISE EXCEPTION 'Forbidden: idempotency_key belongs to another user';
    END IF;
    IF p_buyer_type = 'guest' AND v_existing_meta.guest_proof_hash IS DISTINCT FROM p_guest_proof_hash THEN
      RAISE EXCEPTION 'Forbidden: guest proof mismatch';
    END IF;
    IF v_existing_meta.request_hash IS DISTINCT FROM p_request_hash THEN
      RAISE EXCEPTION 'Conflict: idempotency_key already used with different payload';
    END IF;

    SELECT * INTO v_existing_order FROM public.orders WHERE id = v_existing_meta.order_id;
    IF v_existing_order.is_test IS NULL OR v_existing_order.is_test IS DISTINCT FROM p_is_test THEN
      RAISE EXCEPTION 'Conflict: existing order test/live mode mismatch';
    END IF;
    RETURN jsonb_build_object(
      'deduplicated', true,
      'order_id', v_existing_order.id,
      'merchant_uid', v_existing_order.merchant_uid,
      'payment_status', v_existing_order.payment_status,
      'order_status', v_existing_order.order_status,
      'subtotal_amount', v_existing_order.subtotal_amount,
      'shipping_fee', v_existing_order.shipping_fee,
      'total_amount', v_existing_order.total_amount
    );
  END IF;

  INSERT INTO public.orders (
    merchant_uid, user_id, buyer_type, customer_name, customer_email, customer_phone,
    product_id, product_name, product_title, payment_name,
    amount, subtotal_amount, shipping_fee, discount_amount, total_amount,
    payment_status, order_status, payment_method, is_test,
    depositor_name, bank_name, bank_account, account_holder, bank_payment_notice,
    birth_date, birth_time, gender, partner_info, shipping_memo, is_legacy
  ) VALUES (
    p_merchant_uid, p_user_id, p_buyer_type, p_customer_name, p_customer_email, p_customer_phone,
    CASE
      WHEN NULLIF(btrim(COALESCE(p_product_id, '')), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN NULLIF(btrim(p_product_id), '')::uuid
      ELSE ((p_items->0)->>'product_id')::uuid
    END,
    p_product_name, p_product_title, p_payment_name,
    p_total_amount, p_subtotal_amount, p_shipping_fee, p_discount_amount, p_total_amount,
    '결제대기', 'pending', p_payment_method, p_is_test,
    NULLIF(btrim(COALESCE(p_depositor_name, '')), ''),
    NULLIF(btrim(COALESCE(p_bank_name, '')), ''),
    NULLIF(btrim(COALESCE(p_bank_account, '')), ''),
    NULLIF(btrim(COALESCE(p_account_holder, '')), ''),
    NULLIF(btrim(COALESCE(p_bank_payment_notice, '')), ''),
    p_birth_date, p_birth_time, p_gender, p_partner_info, p_shipping_memo, false
  )
  RETURNING id INTO v_order_id;

  BEGIN
    INSERT INTO public.order_security_meta (
      order_id, idempotency_key, request_hash, buyer_type, user_id, guest_proof_hash, guest_access_token_hash
    ) VALUES (
      v_order_id, p_idempotency_key, p_request_hash, p_buyer_type, p_user_id, p_guest_proof_hash, p_guest_access_token_hash
    );
  EXCEPTION WHEN unique_violation THEN
    DELETE FROM public.orders WHERE id = v_order_id;

    SELECT * INTO v_existing_meta
    FROM public.order_security_meta
    WHERE idempotency_key = p_idempotency_key
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Concurrent idempotency conflict retry required';
    END IF;
    IF v_existing_meta.buyer_type <> p_buyer_type THEN
      RAISE EXCEPTION 'Forbidden: idempotency_key buyer_type mismatch';
    END IF;
    IF p_buyer_type = 'member' AND v_existing_meta.user_id IS DISTINCT FROM p_user_id THEN
      RAISE EXCEPTION 'Forbidden: idempotency_key belongs to another user';
    END IF;
    IF p_buyer_type = 'guest' AND v_existing_meta.guest_proof_hash IS DISTINCT FROM p_guest_proof_hash THEN
      RAISE EXCEPTION 'Forbidden: guest proof mismatch';
    END IF;
    IF v_existing_meta.request_hash IS DISTINCT FROM p_request_hash THEN
      RAISE EXCEPTION 'Conflict: idempotency_key already used with different payload';
    END IF;

    SELECT * INTO v_existing_order FROM public.orders WHERE id = v_existing_meta.order_id;
    IF v_existing_order.is_test IS NULL OR v_existing_order.is_test IS DISTINCT FROM p_is_test THEN
      RAISE EXCEPTION 'Conflict: existing order test/live mode mismatch';
    END IF;
    RETURN jsonb_build_object(
      'deduplicated', true,
      'order_id', v_existing_order.id,
      'merchant_uid', v_existing_order.merchant_uid,
      'payment_status', v_existing_order.payment_status,
      'order_status', v_existing_order.order_status,
      'subtotal_amount', v_existing_order.subtotal_amount,
      'shipping_fee', v_existing_order.shipping_fee,
      'total_amount', v_existing_order.total_amount
    );
  END;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_prod_uuid := (v_item->>'product_id')::uuid;
    v_unit_price := (v_item->>'unit_price')::integer;
    v_quantity := (v_item->>'quantity')::integer;
    v_line_total := (v_item->>'line_total')::integer;
    v_option_id := CASE
      WHEN NULLIF(btrim(COALESCE(v_item->>'option_id', '')), '') IS NOT NULL
      THEN (v_item->>'option_id')::uuid
      ELSE NULL
    END;
    v_option_delta := COALESCE((v_item->>'option_price_delta')::integer, 0);
    v_is_addon := COALESCE((v_item->>'is_addon')::boolean, false);
    v_parent_product_id := CASE
      WHEN NULLIF(btrim(COALESCE(v_item->>'parent_product_id', '')), '') IS NOT NULL
      THEN (v_item->>'parent_product_id')::uuid
      ELSE NULL
    END;
    v_addon_id := CASE
      WHEN NULLIF(btrim(COALESCE(v_item->>'addon_id', '')), '') IS NOT NULL
      THEN (v_item->>'addon_id')::uuid
      ELSE NULL
    END;
    v_original_unit_price := CASE
      WHEN NULLIF(btrim(COALESCE(v_item->>'original_unit_price', '')), '') IS NOT NULL
      THEN (v_item->>'original_unit_price')::integer
      ELSE NULL
    END;
    v_snap := CASE
      WHEN v_item->'bundle_snapshot' IS NULL OR v_item->'bundle_snapshot' = 'null'::jsonb
      THEN NULL
      ELSE v_item->'bundle_snapshot'
    END;

    SELECT * INTO v_prod FROM public.products WHERE id = v_prod_uuid FOR SHARE;
    IF NOT FOUND OR v_prod.is_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Concurrent product modification detected: product % unavailable', v_prod_uuid;
    END IF;

    IF v_prod.type = 'digital_report' THEN
      IF v_quantity IS NULL OR v_quantity <> 1 THEN
        RAISE EXCEPTION 'Digital report quantity must be 1 per report item (got %)', v_quantity;
      END IF;
      IF v_prod_uuid = ANY(v_report_product_ids) THEN
        RAISE EXCEPTION 'Duplicate digital_report product % in a single order is not allowed', v_prod_uuid;
      END IF;
      v_report_product_ids := array_append(v_report_product_ids, v_prod_uuid);
      v_report_item_count := v_report_item_count + 1;
      IF v_report_item_count > 1 AND NOT v_multi_report_enabled THEN
        RAISE EXCEPTION 'Multiple digital_report items in a single order are currently disabled';
      END IF;
      IF COALESCE(v_prod.requires_partner_info, false) THEN
        v_requires_partner_any := true;
      END IF;
    END IF;

    v_db_slug := btrim(COALESCE(v_prod.slug, v_prod.product_id, v_prod.id::text));
    v_db_name := btrim(v_prod.name);

    IF btrim(COALESCE(v_item->>'product_type', '')) <> v_prod.type
       OR btrim(COALESCE(v_item->>'product_name', '')) <> v_db_name
       OR btrim(COALESCE(v_item->>'product_slug', '')) <> v_db_slug THEN
      RAISE EXCEPTION 'Concurrent product modification detected: metadata mismatch for product %', v_prod_uuid;
    END IF;

    v_effective_price := public.effective_product_price(
      v_prod.price,
      v_prod.sale_price,
      v_prod.is_sale_active,
      v_prod.sale_start_at,
      v_prod.sale_end_at,
      now()
    );

    -- 1) 기본 상품 vs 추가 구매 상품 단가 및 단독/연쇄/분할 수량 우회 차단 검증
    IF v_is_addon THEN
      IF v_parent_product_id IS NULL OR v_parent_product_id = v_prod_uuid THEN
        RAISE EXCEPTION 'Invalid addon parent_product_id for product %', v_prod_uuid;
      END IF;

      SELECT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_items) AS base_el
        WHERE (base_el->>'product_id')::uuid = v_parent_product_id
          AND COALESCE((base_el->>'is_addon')::boolean, false) = false
      ) INTO v_has_parent_base;

      IF NOT v_has_parent_base THEN
        RAISE EXCEPTION 'Addon product % requires active base product % in the same order', v_prod_uuid, v_parent_product_id;
      END IF;

      SELECT * INTO v_addon
      FROM public.product_addons
      WHERE base_product_id = v_parent_product_id
        AND addon_product_id = v_prod_uuid
        AND is_active = true
      FOR SHARE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Active addon mapping not found for base % -> addon %', v_parent_product_id, v_prod_uuid;
      END IF;
      IF v_addon_id IS NOT NULL AND v_addon_id <> v_addon.id THEN
        RAISE EXCEPTION 'Addon ID mismatch for product %', v_prod_uuid;
      END IF;
      IF v_quantity IS NULL OR v_quantity <= 0 OR v_quantity > v_addon.max_quantity THEN
        RAISE EXCEPTION 'Addon quantity (%) exceeds max_quantity (%) for product %', v_quantity, v_addon.max_quantity, v_prod_uuid;
      END IF;

      SELECT COALESCE(SUM((el->>'quantity')::integer), 0)
      INTO v_addon_total_qty
      FROM jsonb_array_elements(p_items) AS el
      WHERE COALESCE((el->>'is_addon')::boolean, false) = true
        AND (el->>'product_id')::uuid = v_prod_uuid
        AND (el->>'parent_product_id')::uuid = v_parent_product_id;

      IF v_addon_total_qty > v_addon.max_quantity THEN
        RAISE EXCEPTION 'Total addon quantity (%) exceeds max_quantity (%) for base % -> addon %', v_addon_total_qty, v_addon.max_quantity, v_parent_product_id, v_prod_uuid;
      END IF;

      v_addon_id := v_addon.id;
      v_base_item_price := v_addon.addon_price;
    ELSE
      v_base_item_price := v_effective_price;
    END IF;

    -- 2) 상품 옵션 검증
    SELECT count(*), COALESCE(bool_or(is_required), false)
    INTO v_opt_total_count, v_has_required_opt
    FROM public.product_options
    WHERE product_id = v_prod_uuid;

    IF v_opt_total_count > 0 THEN
      IF v_option_id IS NOT NULL THEN
        SELECT * INTO v_opt
        FROM public.product_options
        WHERE id = v_option_id
          AND product_id = v_prod_uuid
          AND is_active = true
        FOR SHARE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Invalid or inactive product option % for product %', v_option_id, v_prod_uuid;
        END IF;
        IF v_opt.stock_quantity IS NOT NULL AND v_opt.stock_quantity < v_quantity THEN
          RAISE EXCEPTION 'Option % is out of stock for product %', v_option_id, v_prod_uuid;
        END IF;
        IF v_option_delta IS DISTINCT FROM v_opt.additional_price THEN
          RAISE EXCEPTION 'Option additional_price mismatch for option %', v_option_id;
        END IF;
      ELSIF v_has_required_opt THEN
        RAISE EXCEPTION 'Required product option missing for product %', v_prod_uuid;
      ELSIF v_option_delta <> 0 THEN
        RAISE EXCEPTION 'Non-zero option_price_delta without option_id for product %', v_prod_uuid;
      END IF;
    ELSE
      IF v_option_id IS NOT NULL OR v_option_delta <> 0 THEN
        RAISE EXCEPTION 'Unexpected option_id or option_price_delta for product % without product_options', v_prod_uuid;
      END IF;
    END IF;

    v_expected_unit_price := v_base_item_price + v_option_delta;

    IF v_expected_unit_price IS NULL OR v_expected_unit_price <= 0
       OR v_unit_price IS NULL OR v_unit_price IS DISTINCT FROM v_expected_unit_price
       OR v_quantity IS NULL OR v_quantity <= 0
       OR v_line_total IS NULL OR v_line_total IS DISTINCT FROM (v_expected_unit_price * v_quantity) THEN
      RAISE EXCEPTION 'Concurrent product modification detected: price or total mismatch for product %', v_prod_uuid;
    END IF;

    IF v_prod.type = 'physical' THEN
      v_has_physical := true;
      v_physical_subtotal := v_physical_subtotal + v_line_total;
    END IF;

    PERFORM 1
    FROM public.product_bundle_items pbi
    JOIN public.ebooks e ON e.id = pbi.ebook_id
    WHERE pbi.bundle_product_id = v_prod_uuid
    FOR SHARE OF pbi, e;

    SELECT count(*) INTO v_db_bundle_count
    FROM public.product_bundle_items
    WHERE bundle_product_id = v_prod_uuid;

    IF v_db_bundle_count > 0 OR v_prod.type IN ('bundle', 'digital_bundle') THEN
      IF v_snap IS NULL OR jsonb_typeof(v_snap) <> 'array' THEN
        RAISE EXCEPTION 'Concurrent product modification detected: bundle snapshot required for product %', v_prod_uuid;
      END IF;
      v_snap_count := jsonb_array_length(v_snap);
      SELECT count(*) INTO v_db_active_bundle_match
      FROM public.product_bundle_items pbi
      JOIN public.ebooks e ON e.id = pbi.ebook_id
      WHERE pbi.bundle_product_id = v_prod_uuid
        AND e.is_active = true
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(v_snap) AS elem
          WHERE (elem->>'ebook_id')::uuid = e.id
            AND (elem->>'slug') = e.slug
            AND (elem->>'title') = e.title
            AND COALESCE(elem->>'version', '') = COALESCE(e.version, '')
        );
      IF v_db_bundle_count = 0 OR v_snap_count <> v_db_bundle_count OR v_db_active_bundle_match <> v_db_bundle_count THEN
        RAISE EXCEPTION 'Concurrent product modification detected: bundle mapping mismatch for product %', v_prod_uuid;
      END IF;
    ELSIF v_prod.type = 'digital_ebook' THEN
      IF v_snap IS NULL OR jsonb_typeof(v_snap) <> 'array' OR jsonb_array_length(v_snap) <> 1 THEN
        RAISE EXCEPTION 'Concurrent product modification detected: ebook snapshot required for product %', v_prod_uuid;
      END IF;
      PERFORM 1
      FROM public.ebooks e
      WHERE e.product_id = v_prod_uuid
        AND e.is_active = true
        AND e.id = ((v_snap->0)->>'ebook_id')::uuid
        AND e.slug = ((v_snap->0)->>'slug')
        AND e.title = ((v_snap->0)->>'title')
        AND COALESCE(e.version, '') = COALESCE((v_snap->0)->>'version', '')
      FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Concurrent product modification detected: ebook mapping mismatch for product %', v_prod_uuid;
      END IF;
    END IF;

    v_calc_subtotal := v_calc_subtotal + v_line_total;

    INSERT INTO public.order_items (
      order_id, product_id, product_slug, product_name, product_type,
      option_name, option_id, option_price_delta,
      is_addon, parent_product_id, addon_id, original_unit_price,
      unit_price, quantity, line_total, bundle_snapshot, fulfillment_status
    ) VALUES (
      v_order_id, v_prod_uuid, v_db_slug, v_db_name, v_prod.type,
      NULLIF(btrim(COALESCE(v_item->>'option_name', '')), ''),
      v_option_id,
      v_option_delta,
      v_is_addon,
      v_parent_product_id,
      v_addon_id,
      COALESCE(v_original_unit_price, v_effective_price),
      v_unit_price, v_quantity, v_line_total, v_snap, 'pending'
    );
  END LOOP;

  -- 궁합 리포트(requires_partner_info = true) 포함 시 상대방 정보 필수 검증
  IF v_requires_partner_any THEN
    IF p_partner_info IS NULL
       OR jsonb_typeof(p_partner_info) <> 'object'
       OR NULLIF(btrim(COALESCE(p_partner_info->>'birthDate', p_partner_info->>'partnerBirthDate', '')), '') IS NULL THEN
      RAISE EXCEPTION 'Partner birth info is required for compatibility report orders';
    END IF;
  END IF;

  IF v_has_physical THEN
    SELECT
      COALESCE(physical_sales_enabled, false),
      COALESCE(shipping_base_fee, 3000),
      COALESCE(free_shipping_threshold, 50000),
      COALESCE(free_shipping_enabled, true),
      shipping_notice
    INTO
      v_settings_physical_enabled,
      v_settings_base_fee,
      v_settings_free_threshold,
      v_settings_free_enabled,
      v_settings_shipping_notice
    FROM public.settings
    ORDER BY created_at DESC
    LIMIT 1;

    IF NOT FOUND OR v_settings_physical_enabled IS NOT TRUE THEN
      RAISE EXCEPTION 'Physical product sales are currently disabled';
    END IF;

    v_clean_receiver_name := NULLIF(btrim(COALESCE(p_receiver_name, '')), '');
    v_clean_receiver_phone := regexp_replace(COALESCE(p_receiver_phone, ''), '[^0-9]', '', 'g');
    v_clean_zipcode := regexp_replace(COALESCE(p_zipcode, ''), '\s+', '', 'g');
    v_clean_address := NULLIF(btrim(COALESCE(p_address, '')), '');
    v_clean_detail_address := NULLIF(btrim(COALESCE(p_detail_address, '')), '');
    v_clean_delivery_note := NULLIF(btrim(COALESCE(p_delivery_note, '')), '');

    IF v_clean_receiver_name IS NULL
       OR length(v_clean_receiver_phone) < 9
       OR length(v_clean_receiver_phone) > 12
       OR v_clean_zipcode !~ '^[0-9]{5}$'
       OR v_clean_address IS NULL THEN
      RAISE EXCEPTION 'Valid shipping address (receiver_name, receiver_phone, 5-digit zipcode, address) is required for physical orders';
    END IF;

    IF v_clean_zipcode ~ '^(63[0-9]{3}|402[0-9]{2})$'
       OR v_clean_address ~ '(제주|울릉|도서산간)' THEN
      RAISE EXCEPTION 'Jeju and remote island shipping areas are not currently supported';
    END IF;

    IF v_settings_free_enabled AND v_physical_subtotal >= v_settings_free_threshold THEN
      v_expected_shipping_fee := 0;
    ELSE
      v_expected_shipping_fee := GREATEST(0, v_settings_base_fee);
    END IF;

    IF p_shipping_fee IS DISTINCT FROM v_expected_shipping_fee THEN
      RAISE EXCEPTION 'Shipping fee mismatch: expected %, got %', v_expected_shipping_fee, p_shipping_fee;
    END IF;

    UPDATE public.orders
    SET receiver_name = v_clean_receiver_name,
        receiver_phone = v_clean_receiver_phone,
        zipcode = v_clean_zipcode,
        address = v_clean_address,
        detail_address = v_clean_detail_address,
        delivery_note = v_clean_delivery_note,
        shipping_status = 'pending',
        shipping_policy_snapshot = jsonb_build_object(
          'baseFee', v_settings_base_fee,
          'freeShippingThreshold', v_settings_free_threshold,
          'freeShippingEnabled', v_settings_free_enabled,
          'appliedShippingFee', v_expected_shipping_fee,
          'physicalSubtotal', v_physical_subtotal,
          'notice', v_settings_shipping_notice
        )
    WHERE id = v_order_id;
  ELSE
    IF p_shipping_fee <> 0 THEN
      RAISE EXCEPTION 'Digital-only order must have zero shipping_fee (got %)', p_shipping_fee;
    END IF;
  END IF;

  IF v_calc_subtotal IS DISTINCT FROM p_subtotal_amount
     OR (v_calc_subtotal + p_shipping_fee - p_discount_amount) IS DISTINCT FROM p_total_amount THEN
    RAISE EXCEPTION 'Concurrent product modification detected: order total mismatch';
  END IF;

  RETURN jsonb_build_object(
    'deduplicated', false,
    'order_id', v_order_id,
    'merchant_uid', p_merchant_uid,
    'payment_status', '결제대기',
    'order_status', 'pending',
    'subtotal_amount', p_subtotal_amount,
    'shipping_fee', p_shipping_fee,
    'total_amount', p_total_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.prepare_order_v2(
  text, text, text, uuid, text, text, text, text, text, integer, integer, integer, integer, boolean,
  text, text, text, text, text, text, text, jsonb, text, text, text, jsonb,
  text, text, text, text, text, text, text, text, text, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_order_v2(
  text, text, text, uuid, text, text, text, text, text, integer, integer, integer, integer, boolean,
  text, text, text, text, text, text, text, jsonb, text, text, text, jsonb,
  text, text, text, text, text, text, text, text, text, text, text
) TO service_role;

-- ============================================================================
-- 10. 리포트 제작·업로드·검수·복수파일 RPC 4종 확장 (p_fulfillment_id DEFAULT NULL 하위 호환)
-- ============================================================================
DROP FUNCTION IF EXISTS public.start_report_writing(uuid, uuid, boolean);
DROP FUNCTION IF EXISTS public.start_report_writing(uuid, uuid, boolean, uuid);

CREATE OR REPLACE FUNCTION public.start_report_writing(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_server_is_test boolean,
  p_fulfillment_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_fulfillment public.report_fulfillments%ROWTYPE;
  v_is_admin boolean := false;
  v_fulfillment_count integer := 0;
  v_has_paid_payment boolean := false;
  v_has_report_entitlement boolean := false;
BEGIN
  IF p_order_id IS NULL OR p_admin_user_id IS NULL OR p_server_is_test IS NULL THEN
    RAISE EXCEPTION 'order_id, admin_user_id, and server_is_test are required';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;
  IF v_order.is_legacy IS TRUE THEN
    RAISE EXCEPTION 'Cannot start writing for legacy order: %', p_order_id;
  END IF;
  IF v_order.is_test IS NULL OR v_order.is_test IS DISTINCT FROM p_server_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch for order %', p_order_id;
  END IF;
  IF v_order.payment_status IS DISTINCT FROM '결제완료'
     OR v_order.order_status NOT IN ('paid', 'preparing', 'shipped', 'delivered')
     OR v_order.refund_status IS DISTINCT FROM 'none' THEN
    RAISE EXCEPTION 'Order % is not eligible for report writing', p_order_id;
  END IF;

  SELECT count(*) INTO v_fulfillment_count
  FROM public.report_fulfillments
  WHERE order_id = p_order_id;

  IF p_fulfillment_id IS NOT NULL THEN
    SELECT * INTO v_fulfillment
    FROM public.report_fulfillments
    WHERE id = p_fulfillment_id AND order_id = p_order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Report fulfillment % not found in order %', p_fulfillment_id, p_order_id;
    END IF;
  ELSE
    IF v_fulfillment_count = 0 THEN
      RAISE EXCEPTION 'Order % has no report_fulfillments', p_order_id;
    ELSIF v_fulfillment_count > 1 THEN
      RAISE EXCEPTION 'Ambiguous multi-report order %: fulfillment_id is required', p_order_id;
    END IF;
    SELECT * INTO v_fulfillment
    FROM public.report_fulfillments
    WHERE order_id = p_order_id
    FOR UPDATE;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.payments
    WHERE order_id = p_order_id AND status = 'paid' AND is_test = v_order.is_test
  ) INTO v_has_paid_payment;
  SELECT EXISTS (
    SELECT 1 FROM public.user_entitlements
    WHERE order_id = p_order_id
      AND order_item_id = v_fulfillment.order_item_id
      AND entitlement_type = 'report'
      AND status = 'active'
  ) INTO v_has_report_entitlement;
  IF NOT v_has_paid_payment OR NOT v_has_report_entitlement THEN
    RAISE EXCEPTION 'Order % fulfillment % lacks verified paid payment or active report entitlement', p_order_id, v_fulfillment.id;
  END IF;

  IF v_fulfillment.report_status = '발송완료'
     OR v_fulfillment.review_status IN ('pending_review', 'approved', 'rejected', 'delivered') THEN
    RAISE EXCEPTION 'Fulfillment % is already in % (%) state and cannot be reset to writing',
      v_fulfillment.id, v_fulfillment.report_status, v_fulfillment.review_status;
  END IF;

  IF v_fulfillment.report_status = '작성중' AND v_fulfillment.review_status = 'writing' THEN
    RETURN jsonb_build_object(
      'deduplicated', true,
      'order_id', p_order_id,
      'fulfillment_id', v_fulfillment.id,
      'report_status', v_fulfillment.report_status,
      'report_review_status', v_fulfillment.review_status
    );
  END IF;

  IF v_fulfillment.report_status IS DISTINCT FROM '접수완료' THEN
    RAISE EXCEPTION 'Fulfillment % report_status % cannot transition to 작성중', v_fulfillment.id, v_fulfillment.report_status;
  END IF;

  UPDATE public.report_fulfillments
  SET report_status = '작성중',
      review_status = CASE WHEN review_status = 'not_started' THEN 'writing' ELSE review_status END,
      updated_at = now()
  WHERE id = v_fulfillment.id
  RETURNING * INTO v_fulfillment;

  UPDATE public.order_items
  SET fulfillment_status = CASE WHEN fulfillment_status = 'pending' THEN 'writing' ELSE fulfillment_status END
  WHERE id = v_fulfillment.order_item_id
    AND fulfillment_status <> 'revoked';

  -- 단일 리포트 주문은 orders.report_* 하위 호환 동기화
  PERFORM set_config('app.allow_payment_mutation', 'on', true);
  IF v_fulfillment_count = 1 THEN
    UPDATE public.orders
    SET order_status = CASE WHEN order_status = 'paid' THEN 'preparing' ELSE order_status END,
        report_status = '작성중',
        report_review_status = CASE WHEN report_review_status = 'not_started' THEN 'writing' ELSE report_review_status END,
        updated_at = now()
    WHERE id = p_order_id;
  ELSE
    UPDATE public.orders
    SET order_status = CASE WHEN order_status = 'paid' THEN 'preparing' ELSE order_status END,
        report_status = CASE WHEN report_status = '접수완료' THEN '작성중' ELSE report_status END,
        updated_at = now()
    WHERE id = p_order_id;
  END IF;

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'report_writing_started',
    'report_fulfillments',
    v_fulfillment.id::text,
    jsonb_build_object('order_id', p_order_id, 'fulfillment_id', v_fulfillment.id, 'report_status', '작성중'),
    'Admin started report production'
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'order_id', p_order_id,
    'fulfillment_id', v_fulfillment.id,
    'report_status', v_fulfillment.report_status,
    'report_review_status', v_fulfillment.review_status
  );
END;
$$;

DROP FUNCTION IF EXISTS public.record_report_pdf_upload(uuid, uuid, text, boolean, text, bigint);
DROP FUNCTION IF EXISTS public.record_report_pdf_upload(uuid, uuid, text, boolean, text, bigint, uuid);

CREATE OR REPLACE FUNCTION public.record_report_pdf_upload(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_storage_path text,
  p_server_is_test boolean,
  p_file_sha256 text DEFAULT NULL,
  p_file_size_bytes bigint DEFAULT NULL,
  p_fulfillment_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_fulfillment public.report_fulfillments%ROWTYPE;
  v_existing_ver public.report_file_versions%ROWTYPE;
  v_is_admin boolean := false;
  v_clean_path text := NULLIF(btrim(COALESCE(p_storage_path, '')), '');
  v_clean_sha text := lower(NULLIF(btrim(COALESCE(p_file_sha256, '')), ''));
  v_next_version integer;
  v_fulfillment_count integer := 0;
  v_has_paid_payment boolean := false;
  v_has_report_entitlement boolean := false;
BEGIN
  IF p_order_id IS NULL OR p_admin_user_id IS NULL OR v_clean_path IS NULL OR p_server_is_test IS NULL THEN
    RAISE EXCEPTION 'order_id, admin_user_id, storage_path, and server_is_test are required';
  END IF;
  IF v_clean_sha IS NULL OR v_clean_sha !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Valid 64-character hex file_sha256 is required';
  END IF;
  IF p_file_size_bytes IS NULL OR p_file_size_bytes <= 0 OR p_file_size_bytes > 52428800 THEN
    RAISE EXCEPTION 'file_size_bytes must be between 1 and 52428800 bytes';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;
  IF v_order.is_legacy IS TRUE THEN
    RAISE EXCEPTION 'Cannot upload report PDF for legacy order: %', p_order_id;
  END IF;
  IF v_order.is_test IS NULL OR v_order.is_test IS DISTINCT FROM p_server_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch for order %', p_order_id;
  END IF;
  IF v_order.payment_status IS DISTINCT FROM '결제완료'
     OR v_order.order_status NOT IN ('paid', 'preparing', 'shipped', 'delivered')
     OR v_order.refund_status IS DISTINCT FROM 'none' THEN
    RAISE EXCEPTION 'Order % is not eligible for report upload (payment=%, order=%, refund=%)',
      p_order_id, v_order.payment_status, v_order.order_status, v_order.refund_status;
  END IF;

  SELECT count(*) INTO v_fulfillment_count
  FROM public.report_fulfillments
  WHERE order_id = p_order_id;

  IF p_fulfillment_id IS NOT NULL THEN
    SELECT * INTO v_fulfillment
    FROM public.report_fulfillments
    WHERE id = p_fulfillment_id AND order_id = p_order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Report fulfillment % not found in order %', p_fulfillment_id, p_order_id;
    END IF;
  ELSE
    IF v_fulfillment_count = 0 THEN
      RAISE EXCEPTION 'Order % has no report_fulfillments', p_order_id;
    ELSIF v_fulfillment_count > 1 THEN
      RAISE EXCEPTION 'Ambiguous multi-report order %: fulfillment_id is required', p_order_id;
    END IF;
    SELECT * INTO v_fulfillment
    FROM public.report_fulfillments
    WHERE order_id = p_order_id
    FOR UPDATE;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.payments
    WHERE order_id = p_order_id AND status = 'paid' AND is_test = v_order.is_test
  ) INTO v_has_paid_payment;
  SELECT EXISTS (
    SELECT 1 FROM public.user_entitlements
    WHERE order_id = p_order_id
      AND order_item_id = v_fulfillment.order_item_id
      AND entitlement_type = 'report'
      AND status = 'active'
  ) INTO v_has_report_entitlement;
  IF NOT v_has_paid_payment OR NOT v_has_report_entitlement THEN
    RAISE EXCEPTION 'Order % fulfillment % lacks verified paid payment or active report entitlement', p_order_id, v_fulfillment.id;
  END IF;

  -- 동일 storage_path 멱등 재시도 처리
  SELECT * INTO v_existing_ver
  FROM public.report_file_versions
  WHERE order_id = p_order_id
    AND fulfillment_id = v_fulfillment.id
    AND storage_path = v_clean_path
  LIMIT 1;

  IF v_existing_ver.id IS NOT NULL THEN
    IF v_existing_ver.version_no IS DISTINCT FROM v_fulfillment.file_version
       OR v_fulfillment.file_path IS DISTINCT FROM v_clean_path THEN
      RAISE EXCEPTION 'Stale version commit retry rejected for fulfillment % (path version %, current %)',
        v_fulfillment.id, v_existing_ver.version_no, v_fulfillment.file_version;
    END IF;
    IF v_existing_ver.file_sha256 IS DISTINCT FROM v_clean_sha
       OR v_existing_ver.file_size_bytes IS DISTINCT FROM p_file_size_bytes THEN
      RAISE EXCEPTION 'Idempotency mismatch for already-registered storage_path %', v_clean_path;
    END IF;
    RETURN jsonb_build_object(
      'deduplicated', true,
      'order_id', p_order_id,
      'fulfillment_id', v_fulfillment.id,
      'version_no', v_existing_ver.version_no,
      'report_review_status', v_fulfillment.review_status,
      'report_status', v_fulfillment.report_status
    );
  END IF;

  v_next_version := COALESCE(v_fulfillment.file_version, 0) + 1;

  -- 복수 리포트 경로({orderId}/{fulfillmentId}/v{n}/...) 또는 단일 구경로({orderId}/v{n}/...) 허용
  IF v_clean_path LIKE '%..%'
     OR (
       v_clean_path NOT LIKE (p_order_id::text || '/' || v_fulfillment.id::text || '/v' || v_next_version::text || '/%')
       AND NOT (v_fulfillment_count = 1 AND v_clean_path LIKE (p_order_id::text || '/v' || v_next_version::text || '/%'))
     ) THEN
    RAISE EXCEPTION 'Invalid versioned storage_path for fulfillment % version %', v_fulfillment.id, v_next_version;
  END IF;

  UPDATE public.report_fulfillments
  SET file_path = v_clean_path,
      uploaded_at = now(),
      uploaded_by = p_admin_user_id,
      file_version = v_next_version,
      review_status = 'pending_review',
      approved_at = NULL,
      approved_by = NULL,
      delivered_at = NULL,
      rejected_reason = NULL,
      report_status = '작성중',
      updated_at = now()
  WHERE id = v_fulfillment.id;

  INSERT INTO public.report_file_versions (
    order_id, fulfillment_id, version_no, storage_bucket, storage_path, file_size_bytes, file_sha256, review_status, uploaded_by
  ) VALUES (
    p_order_id, v_fulfillment.id, v_next_version, 'report-files', v_clean_path, p_file_size_bytes, v_clean_sha, 'pending_review', p_admin_user_id
  );

  UPDATE public.order_items
  SET fulfillment_status = 'pending'
  WHERE id = v_fulfillment.order_item_id
    AND fulfillment_status <> 'revoked';

  PERFORM set_config('app.allow_payment_mutation', 'on', true);
  IF v_fulfillment_count = 1 THEN
    UPDATE public.orders
    SET order_status = CASE WHEN order_status = 'paid' THEN 'preparing' ELSE order_status END,
        report_file_path = v_clean_path,
        report_file_url = NULL,
        report_uploaded_at = now(),
        report_uploaded_by = p_admin_user_id,
        report_file_version = v_next_version,
        report_review_status = 'pending_review',
        report_approved_at = NULL,
        report_approved_by = NULL,
        report_delivered_at = NULL,
        report_rejected_reason = NULL,
        report_status = '작성중',
        updated_at = now()
    WHERE id = p_order_id;
  ELSE
    UPDATE public.orders
    SET order_status = CASE WHEN order_status = 'paid' THEN 'preparing' ELSE order_status END,
        updated_at = now()
    WHERE id = p_order_id;
  END IF;

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'report_pdf_uploaded_pending_review',
    'report_fulfillments',
    v_fulfillment.id::text,
    jsonb_build_object('order_id', p_order_id, 'fulfillment_id', v_fulfillment.id, 'version_no', v_next_version, 'storage_path', v_clean_path, 'report_review_status', 'pending_review'),
    'Report PDF uploaded and awaiting admin approval'
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'order_id', p_order_id,
    'fulfillment_id', v_fulfillment.id,
    'version_no', v_next_version,
    'report_review_status', 'pending_review',
    'report_status', '작성중'
  );
END;
$$;

DROP FUNCTION IF EXISTS public.review_and_approve_report(uuid, uuid, text, integer, boolean, text);
DROP FUNCTION IF EXISTS public.review_and_approve_report(uuid, uuid, text, integer, boolean, text, uuid);

CREATE OR REPLACE FUNCTION public.review_and_approve_report(
  p_order_id uuid,
  p_admin_user_id uuid,
  p_decision text,
  p_expected_version integer,
  p_server_is_test boolean,
  p_rejected_reason text DEFAULT NULL,
  p_fulfillment_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_fulfillment public.report_fulfillments%ROWTYPE;
  v_version_row public.report_file_versions%ROWTYPE;
  v_is_admin boolean := false;
  v_clean_reason text := NULLIF(btrim(COALESCE(p_rejected_reason, '')), '');
  v_fulfillment_count integer := 0;
  v_has_paid_payment boolean := false;
  v_has_report_entitlement boolean := false;
BEGIN
  IF p_order_id IS NULL OR p_admin_user_id IS NULL OR p_expected_version IS NULL OR p_expected_version <= 0 OR p_server_is_test IS NULL THEN
    RAISE EXCEPTION 'order_id, admin_user_id, positive expected_version, and server_is_test are required';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Invalid decision: % (must be approve or reject)', COALESCE(p_decision, 'NULL');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found: %', p_order_id;
  END IF;
  IF v_order.is_legacy IS TRUE THEN
    RAISE EXCEPTION 'Cannot review legacy order: %', p_order_id;
  END IF;
  IF v_order.is_test IS NULL OR v_order.is_test IS DISTINCT FROM p_server_is_test THEN
    RAISE EXCEPTION 'Test/live mode mismatch for order %', p_order_id;
  END IF;
  IF v_order.payment_status IS DISTINCT FROM '결제완료'
     OR v_order.order_status NOT IN ('paid', 'preparing', 'shipped', 'delivered')
     OR v_order.refund_status IS DISTINCT FROM 'none' THEN
    RAISE EXCEPTION 'Cannot review/approve refunded, cancelled, or unpaid order % (payment=%, order=%, refund=%)',
      p_order_id, v_order.payment_status, v_order.order_status, v_order.refund_status;
  END IF;

  SELECT count(*) INTO v_fulfillment_count
  FROM public.report_fulfillments
  WHERE order_id = p_order_id;

  IF p_fulfillment_id IS NOT NULL THEN
    SELECT * INTO v_fulfillment
    FROM public.report_fulfillments
    WHERE id = p_fulfillment_id AND order_id = p_order_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Report fulfillment % not found in order %', p_fulfillment_id, p_order_id;
    END IF;
  ELSE
    IF v_fulfillment_count = 0 THEN
      RAISE EXCEPTION 'Order % has no report_fulfillments', p_order_id;
    ELSIF v_fulfillment_count > 1 THEN
      RAISE EXCEPTION 'Ambiguous multi-report order %: fulfillment_id is required', p_order_id;
    END IF;
    SELECT * INTO v_fulfillment
    FROM public.report_fulfillments
    WHERE order_id = p_order_id
    FOR UPDATE;
  END IF;

  IF v_fulfillment.file_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'Report version mismatch: expected %, current %', p_expected_version, v_fulfillment.file_version;
  END IF;
  IF NULLIF(btrim(COALESCE(v_fulfillment.file_path, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Cannot review report without uploaded PDF file for fulfillment %', v_fulfillment.id;
  END IF;

  SELECT * INTO v_version_row
  FROM public.report_file_versions
  WHERE fulfillment_id = v_fulfillment.id AND version_no = p_expected_version
  FOR UPDATE;

  IF NOT FOUND OR v_version_row.storage_path IS DISTINCT FROM v_fulfillment.file_path THEN
    RAISE EXCEPTION 'Report version history and storage_path mismatch for fulfillment % version %', v_fulfillment.id, p_expected_version;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.payments
    WHERE order_id = p_order_id AND status = 'paid' AND is_test = v_order.is_test
  ) INTO v_has_paid_payment;
  SELECT EXISTS (
    SELECT 1 FROM public.user_entitlements
    WHERE order_id = p_order_id
      AND order_item_id = v_fulfillment.order_item_id
      AND entitlement_type = 'report'
      AND status = 'active'
  ) INTO v_has_report_entitlement;
  IF NOT v_has_paid_payment OR NOT v_has_report_entitlement THEN
    RAISE EXCEPTION 'Order % fulfillment % lacks verified paid payment or active report entitlement', p_order_id, v_fulfillment.id;
  END IF;

  IF p_decision = 'approve' THEN
    IF v_fulfillment.review_status = 'approved' AND v_version_row.review_status = 'approved' THEN
      RETURN jsonb_build_object(
        'deduplicated', true,
        'already_approved', true,
        'order_id', p_order_id,
        'fulfillment_id', v_fulfillment.id,
        'version_no', p_expected_version,
        'report_review_status', 'approved',
        'report_status', v_fulfillment.report_status
      );
    END IF;

    IF v_fulfillment.review_status IS DISTINCT FROM 'pending_review'
       OR v_version_row.review_status IS DISTINCT FROM 'pending_review' THEN
      RAISE EXCEPTION 'Only pending_review report version can be approved (fulfillment=%, version=%)',
        v_fulfillment.review_status, v_version_row.review_status;
    END IF;

    UPDATE public.report_fulfillments
    SET review_status = 'approved',
        approved_at = now(),
        approved_by = p_admin_user_id,
        rejected_reason = NULL,
        delivered_at = now(),
        report_status = '발송완료',
        updated_at = now()
    WHERE id = v_fulfillment.id;

    UPDATE public.report_file_versions
    SET review_status = 'approved',
        reviewed_by = p_admin_user_id,
        reviewed_at = now(),
        rejected_reason = NULL
    WHERE id = v_version_row.id;

    UPDATE public.order_items
    SET fulfillment_status = 'sent'
    WHERE id = v_fulfillment.order_item_id
      AND fulfillment_status <> 'revoked';

    IF v_fulfillment_count = 1 THEN
      PERFORM set_config('app.allow_payment_mutation', 'on', true);
      UPDATE public.orders
      SET report_review_status = 'approved',
          report_approved_at = now(),
          report_approved_by = p_admin_user_id,
          report_rejected_reason = NULL,
          report_delivered_at = now(),
          report_status = '발송완료',
          updated_at = now()
      WHERE id = p_order_id;
    END IF;

    INSERT INTO public.admin_audit_logs (
      admin_user_id, action, target_table, target_id, after_summary, note
    ) VALUES (
      p_admin_user_id,
      'report_pdf_approved_and_delivered',
      'report_fulfillments',
      v_fulfillment.id::text,
      jsonb_build_object('order_id', p_order_id, 'fulfillment_id', v_fulfillment.id, 'version_no', p_expected_version, 'report_review_status', 'approved', 'report_status', '발송완료'),
      'Admin approved report PDF for customer delivery'
    );

    RETURN jsonb_build_object(
      'deduplicated', false,
      'already_approved', false,
      'order_id', p_order_id,
      'fulfillment_id', v_fulfillment.id,
      'version_no', p_expected_version,
      'report_review_status', 'approved',
      'report_status', '발송완료'
    );
  END IF;

  -- reject 분기
  IF v_fulfillment.review_status = 'approved' OR v_version_row.review_status = 'approved' THEN
    RAISE EXCEPTION 'Cannot reject already-approved report version %; upload a new version to replace it', p_expected_version;
  END IF;
  IF v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'rejected_reason is required when rejecting report';
  END IF;

  IF v_fulfillment.review_status = 'rejected' AND v_version_row.review_status = 'rejected' THEN
    RETURN jsonb_build_object(
      'deduplicated', true,
      'already_approved', false,
      'order_id', p_order_id,
      'fulfillment_id', v_fulfillment.id,
      'version_no', p_expected_version,
      'report_review_status', 'rejected',
      'report_status', v_fulfillment.report_status
    );
  END IF;

  IF v_fulfillment.review_status IS DISTINCT FROM 'pending_review'
     OR v_version_row.review_status IS DISTINCT FROM 'pending_review' THEN
    RAISE EXCEPTION 'Only pending_review report version can be rejected (fulfillment=%, version=%)',
      v_fulfillment.review_status, v_version_row.review_status;
  END IF;

  UPDATE public.report_fulfillments
  SET review_status = 'rejected',
      approved_at = NULL,
      approved_by = NULL,
      delivered_at = NULL,
      rejected_reason = v_clean_reason,
      report_status = '작성중',
      updated_at = now()
  WHERE id = v_fulfillment.id;

  UPDATE public.report_file_versions
  SET review_status = 'rejected',
      reviewed_by = p_admin_user_id,
      reviewed_at = now(),
      rejected_reason = v_clean_reason
  WHERE id = v_version_row.id;

  UPDATE public.order_items
  SET fulfillment_status = 'pending'
  WHERE id = v_fulfillment.order_item_id
    AND fulfillment_status <> 'revoked';

  IF v_fulfillment_count = 1 THEN
    PERFORM set_config('app.allow_payment_mutation', 'on', true);
    UPDATE public.orders
    SET report_review_status = 'rejected',
        report_approved_at = NULL,
        report_approved_by = NULL,
        report_delivered_at = NULL,
        report_rejected_reason = v_clean_reason,
        report_status = '작성중',
        updated_at = now()
    WHERE id = p_order_id;
  END IF;

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'report_pdf_rejected',
    'report_fulfillments',
    v_fulfillment.id::text,
    jsonb_build_object('order_id', p_order_id, 'fulfillment_id', v_fulfillment.id, 'version_no', p_expected_version, 'report_review_status', 'rejected'),
    v_clean_reason
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'already_approved', false,
    'order_id', p_order_id,
    'fulfillment_id', v_fulfillment.id,
    'version_no', p_expected_version,
    'report_review_status', 'rejected',
    'report_status', '작성중'
  );
END;
$$;

-- save_delivery_asset_version: p_fulfillment_id DEFAULT NULL 지원 (STEP 01 복수 파일 독립 관리)
DROP FUNCTION IF EXISTS public.save_delivery_asset_version(text, uuid, uuid, uuid, text, integer, boolean, integer, text, text, text, bigint, text, text, boolean);
DROP FUNCTION IF EXISTS public.save_delivery_asset_version(text, uuid, uuid, uuid, text, integer, boolean, integer, text, text, text, bigint, text, text, boolean, uuid);

CREATE OR REPLACE FUNCTION public.save_delivery_asset_version(
  p_owner_type text,
  p_owner_id uuid,
  p_asset_id uuid,
  p_admin_user_id uuid,
  p_display_name text,
  p_sort_order integer,
  p_is_active boolean,
  p_expected_version_no integer,
  p_storage_path text,
  p_file_ext text,
  p_mime_type text,
  p_file_size_bytes bigint,
  p_file_sha256 text,
  p_note text DEFAULT NULL,
  p_server_is_test boolean DEFAULT NULL,
  p_fulfillment_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_admin boolean := false;
  v_clean_owner_type text := lower(btrim(COALESCE(p_owner_type, '')));
  v_clean_name text := btrim(COALESCE(p_display_name, ''));
  v_clean_path text := NULLIF(btrim(COALESCE(p_storage_path, '')), '');
  v_clean_ext text := lower(btrim(COALESCE(p_file_ext, '')));
  v_clean_mime text := lower(btrim(COALESCE(p_mime_type, '')));
  v_clean_sha text := lower(btrim(COALESCE(p_file_sha256, '')));
  v_clean_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_bucket text;
  v_ebook public.ebooks%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_fulfillment public.report_fulfillments%ROWTYPE;
  v_fulfillment_count integer := 0;
  v_resolved_fulfillment_id uuid := NULL;
  v_asset public.delivery_assets%ROWTYPE;
  v_existing_ver public.delivery_asset_versions%ROWTYPE;
  v_has_paid_payment boolean := false;
  v_has_report_entitlement boolean := false;
  v_next_version integer := 1;
  v_sort_order integer := GREATEST(0, COALESCE(p_sort_order, 100));
  v_is_active boolean := COALESCE(p_is_active, true);
BEGIN
  IF p_owner_id IS NULL OR p_asset_id IS NULL OR p_admin_user_id IS NULL THEN
    RAISE EXCEPTION 'owner_id, asset_id, and admin_user_id are required';
  END IF;
  IF v_clean_owner_type NOT IN ('ebook', 'report') THEN
    RAISE EXCEPTION 'Invalid owner_type: %', p_owner_type;
  END IF;
  IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 120 THEN
    RAISE EXCEPTION 'display_name must be between 1 and 120 characters';
  END IF;
  IF v_clean_path IS NULL OR position('..' in v_clean_path) > 0 OR left(v_clean_path, 1) = '/' THEN
    RAISE EXCEPTION 'Invalid storage_path';
  END IF;
  IF v_clean_ext NOT IN ('pdf', 'zip', 'png', 'jpg', 'jpeg', 'webp') THEN
    RAISE EXCEPTION 'Unsupported file extension: %', p_file_ext;
  END IF;
  IF v_clean_mime = '' THEN
    RAISE EXCEPTION 'mime_type is required';
  END IF;
  IF p_file_size_bytes IS NULL OR p_file_size_bytes <= 0 OR p_file_size_bytes > 52428800 THEN
    RAISE EXCEPTION 'file_size_bytes must be between 1 and 52428800 bytes';
  END IF;
  IF v_clean_sha !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Valid 64-character hex file_sha256 is required';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  IF v_clean_owner_type = 'ebook' THEN
    v_bucket := 'ebooks-private';
    SELECT * INTO v_ebook FROM public.ebooks WHERE id = p_owner_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Ebook not found: %', p_owner_id;
    END IF;
    IF v_ebook.product_id IS NULL THEN
      RAISE EXCEPTION 'Ebook product_id is missing: %', p_owner_id;
    END IF;
  ELSE
    v_bucket := 'report-files';
    IF p_server_is_test IS NULL THEN
      RAISE EXCEPTION 'server_is_test is required for report assets';
    END IF;

    SELECT * INTO v_order FROM public.orders WHERE id = p_owner_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order not found: %', p_owner_id;
    END IF;
    IF v_order.is_legacy THEN
      RAISE EXCEPTION 'Legacy order is not eligible for report asset upload';
    END IF;
    IF v_order.is_test IS DISTINCT FROM p_server_is_test THEN
      RAISE EXCEPTION 'Order test/live mode mismatch';
    END IF;
    IF v_order.payment_status IS DISTINCT FROM '결제완료'
       OR v_order.order_status NOT IN ('paid', 'preparing', 'shipped', 'delivered')
       OR v_order.refund_status IS DISTINCT FROM 'none' THEN
      RAISE EXCEPTION 'Order % is not eligible for report asset upload', p_owner_id;
    END IF;

    SELECT count(*)::integer INTO v_fulfillment_count
    FROM public.report_fulfillments
    WHERE order_id = p_owner_id;

    IF p_fulfillment_id IS NOT NULL THEN
      SELECT * INTO v_fulfillment
      FROM public.report_fulfillments
      WHERE id = p_fulfillment_id AND order_id = p_owner_id
      FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Report fulfillment % not found in order %', p_fulfillment_id, p_owner_id;
      END IF;
      v_resolved_fulfillment_id := v_fulfillment.id;
    ELSE
      IF v_fulfillment_count = 0 THEN
        RAISE EXCEPTION 'Order % has no report_fulfillments', p_owner_id;
      ELSIF v_fulfillment_count > 1 THEN
        RAISE EXCEPTION 'Ambiguous multi-report order %: fulfillment_id is required for report asset upload', p_owner_id;
      END IF;
      SELECT * INTO v_fulfillment
      FROM public.report_fulfillments
      WHERE order_id = p_owner_id
      FOR UPDATE;
      v_resolved_fulfillment_id := v_fulfillment.id;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.payments
      WHERE order_id = p_owner_id AND status = 'paid' AND is_test = p_server_is_test
    ) INTO v_has_paid_payment;
    IF NOT v_has_paid_payment THEN
      RAISE EXCEPTION 'Order % has no verified paid payment', p_owner_id;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.user_entitlements
      WHERE order_id = p_owner_id
        AND order_item_id = v_fulfillment.order_item_id
        AND entitlement_type = 'report'
        AND status = 'active'
    ) INTO v_has_report_entitlement;
    IF NOT v_has_report_entitlement THEN
      RAISE EXCEPTION 'Order % fulfillment % has no active report entitlement', p_owner_id, v_fulfillment.id;
    END IF;
  END IF;

  SELECT * INTO v_asset FROM public.delivery_assets WHERE id = p_asset_id FOR UPDATE;

  IF FOUND THEN
    IF v_asset.owner_type <> v_clean_owner_type
       OR (v_clean_owner_type = 'ebook' AND v_asset.ebook_id IS DISTINCT FROM p_owner_id)
       OR (v_clean_owner_type = 'report' AND (v_asset.order_id IS DISTINCT FROM p_owner_id OR (v_asset.fulfillment_id IS NOT NULL AND v_asset.fulfillment_id IS DISTINCT FROM v_resolved_fulfillment_id))) THEN
      RAISE EXCEPTION 'Asset % does not belong to owner %', p_asset_id, p_owner_id;
    END IF;

    SELECT * INTO v_existing_ver
    FROM public.delivery_asset_versions
    WHERE asset_id = p_asset_id AND storage_path = v_clean_path
    LIMIT 1;

    IF FOUND THEN
      IF v_existing_ver.file_sha256 IS DISTINCT FROM v_clean_sha
         OR v_existing_ver.file_size_bytes IS DISTINCT FROM p_file_size_bytes THEN
        RAISE EXCEPTION 'Idempotency mismatch for already-registered storage_path %', v_clean_path;
      END IF;
      RETURN jsonb_build_object(
        'deduplicated', true,
        'asset_id', v_asset.id,
        'owner_type', v_asset.owner_type,
        'fulfillment_id', v_asset.fulfillment_id,
        'version_no', v_existing_ver.version_no,
        'storage_path', v_existing_ver.storage_path
      );
    END IF;

    IF p_expected_version_no IS NOT NULL AND v_asset.current_version_no IS DISTINCT FROM p_expected_version_no THEN
      RAISE EXCEPTION 'Asset version conflict: expected %, current %', p_expected_version_no, v_asset.current_version_no;
    END IF;

    v_next_version := v_asset.current_version_no + 1;
  ELSE
    IF p_expected_version_no IS NOT NULL AND p_expected_version_no <> 0 THEN
      RAISE EXCEPTION 'New asset must have expected_version_no = 0';
    END IF;
    v_next_version := 1;
  END IF;

  IF v_clean_owner_type = 'ebook' THEN
    IF v_clean_path NOT LIKE (p_owner_id::text || '/assets/' || p_asset_id::text || '/v' || v_next_version::text || '/%') THEN
      RAISE EXCEPTION 'Invalid ebook asset storage_path prefix';
    END IF;
  ELSE
    IF v_clean_path NOT LIKE (p_owner_id::text || '/' || v_resolved_fulfillment_id::text || '/assets/' || p_asset_id::text || '/v' || v_next_version::text || '/%')
       AND NOT (v_fulfillment_count = 1 AND v_clean_path NOT LIKE '%..%' AND v_clean_path LIKE (p_owner_id::text || '/assets/' || p_asset_id::text || '/v' || v_next_version::text || '/%')) THEN
      RAISE EXCEPTION 'Invalid report asset storage_path prefix';
    END IF;
  END IF;

  IF FOUND THEN
    UPDATE public.delivery_assets
    SET display_name = v_clean_name,
        sort_order = v_sort_order,
        is_active = v_is_active,
        fulfillment_id = COALESCE(fulfillment_id, v_resolved_fulfillment_id),
        current_version_no = v_next_version,
        storage_bucket = v_bucket,
        storage_path = v_clean_path,
        file_ext = v_clean_ext,
        mime_type = v_clean_mime,
        file_size_bytes = p_file_size_bytes,
        file_sha256 = v_clean_sha,
        uploaded_by = p_admin_user_id,
        uploaded_at = now(),
        updated_at = now()
    WHERE id = p_asset_id;
  ELSE
    INSERT INTO public.delivery_assets (
      id, owner_type, ebook_id, order_id, fulfillment_id,
      display_name, sort_order, is_active, current_version_no,
      storage_bucket, storage_path, file_ext, mime_type,
      file_size_bytes, file_sha256, uploaded_by, uploaded_at
    ) VALUES (
      p_asset_id,
      v_clean_owner_type,
      CASE WHEN v_clean_owner_type = 'ebook' THEN p_owner_id ELSE NULL END,
      CASE WHEN v_clean_owner_type = 'report' THEN p_owner_id ELSE NULL END,
      v_resolved_fulfillment_id,
      v_clean_name, v_sort_order, v_is_active, v_next_version,
      v_bucket, v_clean_path, v_clean_ext, v_clean_mime,
      p_file_size_bytes, v_clean_sha, p_admin_user_id, now()
    );
  END IF;

  INSERT INTO public.delivery_asset_versions (
    asset_id, version_no, storage_bucket, storage_path, file_ext, mime_type,
    file_size_bytes, file_sha256, uploaded_by, note
  ) VALUES (
    p_asset_id, v_next_version, v_bucket, v_clean_path, v_clean_ext, v_clean_mime,
    p_file_size_bytes, v_clean_sha, p_admin_user_id, v_clean_note
  );

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    CASE WHEN v_next_version = 1 THEN 'delivery_asset_created' ELSE 'delivery_asset_replaced' END,
    'delivery_assets',
    p_asset_id::text,
    jsonb_build_object(
      'owner_type', v_clean_owner_type,
      'owner_id', p_owner_id,
      'fulfillment_id', v_resolved_fulfillment_id,
      'display_name', v_clean_name,
      'version_no', v_next_version,
      'file_ext', v_clean_ext
    ),
    COALESCE(v_clean_note, 'Admin saved delivery asset version')
  );

  RETURN jsonb_build_object(
    'deduplicated', false,
    'asset_id', p_asset_id,
    'owner_type', v_clean_owner_type,
    'fulfillment_id', v_resolved_fulfillment_id,
    'version_no', v_next_version,
    'storage_path', v_clean_path
  );
END;
$$;

-- 4개 함수 모두 service_role 전용 실행 권한 명시적 부여 (PUBLIC/anon/authenticated 차단)
REVOKE ALL ON FUNCTION public.start_report_writing(uuid, uuid, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_report_writing(uuid, uuid, boolean, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.record_report_pdf_upload(uuid, uuid, text, boolean, text, bigint, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_report_pdf_upload(uuid, uuid, text, boolean, text, bigint, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.review_and_approve_report(uuid, uuid, text, integer, boolean, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_and_approve_report(uuid, uuid, text, integer, boolean, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.save_delivery_asset_version(text, uuid, uuid, uuid, text, integer, boolean, integer, text, text, text, bigint, text, text, boolean, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_delivery_asset_version(text, uuid, uuid, uuid, text, integer, boolean, integer, text, text, text, bigint, text, text, boolean, uuid) TO service_role;

COMMIT;
