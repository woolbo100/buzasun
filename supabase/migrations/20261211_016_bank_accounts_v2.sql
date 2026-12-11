-- ============================================================================
-- 백도화 STEP 05: 복수 무통장 계좌 관리 (settings.bank_accounts JSONB + 원자적 저장 RPC)
-- - 기존 settings.bank_name / bank_account / account_holder 컬럼 무삭제 유지
-- - 기존 단일 계좌 정보를 최초 기본 계좌로 자동 이관 (멱등)
-- - 계좌 목록 저장 + 기본 계좌 단일 컬럼 동기화를 하나의 원자적 RPC로 처리
-- ============================================================================

-- 1. settings 테이블에 bank_accounts JSONB 컬럼 추가
ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS bank_accounts jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 2. 기존 단일 계좌 데이터를 최초 기본 계좌로 안전 이관 (이미 이관된 행은 건드리지 않음)
UPDATE public.settings
SET bank_accounts = jsonb_build_array(
  jsonb_build_object(
    'id', 'acct-primary',
    'bank_name', btrim(bank_name),
    'bank_account', btrim(bank_account),
    'account_holder', btrim(account_holder),
    'is_active', true,
    'is_default', true,
    'sort_order', 10
  )
)
WHERE (bank_accounts IS NULL OR jsonb_typeof(bank_accounts) <> 'array' OR jsonb_array_length(bank_accounts) = 0)
  AND NULLIF(btrim(COALESCE(bank_name, '')), '') IS NOT NULL
  AND NULLIF(btrim(COALESCE(bank_account, '')), '') IS NOT NULL
  AND NULLIF(btrim(COALESCE(account_holder, '')), '') IS NOT NULL;

-- 3. 원자적 계좌 목록 저장 및 기본 계좌 동기화 RPC
CREATE OR REPLACE FUNCTION public.save_admin_bank_accounts(
  p_admin_user_id uuid,
  p_settings_id uuid,
  p_bank_accounts jsonb,
  p_payment_notice text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_admin boolean := false;
  v_settings public.settings%ROWTYPE;
  v_elem jsonb;
  v_id text;
  v_bank_name text;
  v_bank_account text;
  v_account_holder text;
  v_is_active boolean;
  v_is_default boolean;
  v_sort_order integer;
  v_seen_ids text[] := ARRAY[]::text[];
  v_active_count integer := 0;
  v_default_count integer := 0;
  v_default_bank_name text;
  v_default_bank_account text;
  v_default_account_holder text;
  v_normalized jsonb := '[]'::jsonb;
  v_sorted jsonb := '[]'::jsonb;
  v_clean_notice text;
BEGIN
  IF p_admin_user_id IS NULL OR p_settings_id IS NULL THEN
    RAISE EXCEPTION 'admin_user_id and settings_id are required';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_admin_user_id AND role = 'admin'
  ) INTO v_is_admin;
  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Unauthorized admin user: %', p_admin_user_id;
  END IF;

  IF p_bank_accounts IS NULL OR jsonb_typeof(p_bank_accounts) <> 'array' THEN
    RAISE EXCEPTION 'bank_accounts must be a JSON array';
  END IF;

  IF jsonb_array_length(p_bank_accounts) = 0 OR jsonb_array_length(p_bank_accounts) > 20 THEN
    RAISE EXCEPTION 'bank_accounts must contain between 1 and 20 items';
  END IF;

  SELECT * INTO v_settings FROM public.settings WHERE id = p_settings_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Settings row not found: %', p_settings_id;
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_bank_accounts)
  LOOP
    IF jsonb_typeof(v_elem) <> 'object' THEN
      RAISE EXCEPTION 'Each bank account item must be an object';
    END IF;

    v_id := btrim(COALESCE(v_elem->>'id', ''));
    v_bank_name := btrim(COALESCE(v_elem->>'bank_name', ''));
    v_bank_account := btrim(COALESCE(v_elem->>'bank_account', ''));
    v_account_holder := btrim(COALESCE(v_elem->>'account_holder', ''));
    v_is_active := COALESCE((v_elem->>'is_active')::boolean, false);
    v_is_default := COALESCE((v_elem->>'is_default')::boolean, false);
    v_sort_order := GREATEST(0, COALESCE((v_elem->>'sort_order')::integer, 100));

    IF v_id = '' OR char_length(v_id) > 64 OR v_id !~ '^[a-zA-Z0-9_-]+$' THEN
      RAISE EXCEPTION 'Invalid bank account id: %', v_id;
    END IF;

    IF v_id = ANY(v_seen_ids) THEN
      RAISE EXCEPTION 'Duplicate bank account id: %', v_id;
    END IF;
    v_seen_ids := array_append(v_seen_ids, v_id);

    IF v_bank_name = '' OR char_length(v_bank_name) > 60 THEN
      RAISE EXCEPTION 'Invalid bank_name for account %', v_id;
    END IF;
    IF v_bank_account = '' OR char_length(v_bank_account) > 80 THEN
      RAISE EXCEPTION 'Invalid bank_account for account %', v_id;
    END IF;
    IF v_account_holder = '' OR char_length(v_account_holder) > 60 THEN
      RAISE EXCEPTION 'Invalid account_holder for account %', v_id;
    END IF;

    IF v_is_default AND NOT v_is_active THEN
      RAISE EXCEPTION 'Default bank account (%) must be active', v_id;
    END IF;

    IF v_is_active THEN
      v_active_count := v_active_count + 1;
    END IF;

    IF v_is_default THEN
      v_default_count := v_default_count + 1;
      v_default_bank_name := v_bank_name;
      v_default_bank_account := v_bank_account;
      v_default_account_holder := v_account_holder;
    END IF;

    v_normalized := v_normalized || jsonb_build_array(
      jsonb_build_object(
        'id', v_id,
        'bank_name', v_bank_name,
        'bank_account', v_bank_account,
        'account_holder', v_account_holder,
        'is_active', v_is_active,
        'is_default', v_is_default,
        'sort_order', v_sort_order
      )
    );
  END LOOP;

  IF v_active_count < 1 THEN
    RAISE EXCEPTION 'At least one active bank account is required';
  END IF;

  IF v_default_count <> 1 THEN
    RAISE EXCEPTION 'Exactly one active default bank account is required (found %)', v_default_count;
  END IF;

  -- sort_order 오름차순으로 정렬하여 저장
  SELECT COALESCE(jsonb_agg(item ORDER BY (item->>'sort_order')::integer ASC, (item->>'id') ASC), '[]'::jsonb)
  INTO v_sorted
  FROM jsonb_array_elements(v_normalized) AS item;

  v_clean_notice := CASE
    WHEN p_payment_notice IS NULL THEN v_settings.payment_notice
    ELSE btrim(p_payment_notice)
  END;

  UPDATE public.settings
  SET bank_accounts = v_sorted,
      bank_name = v_default_bank_name,
      bank_account = v_default_bank_account,
      account_holder = v_default_account_holder,
      payment_notice = v_clean_notice,
      updated_at = now()
  WHERE id = p_settings_id;

  INSERT INTO public.admin_audit_logs (
    admin_user_id, action, target_table, target_id, after_summary, note
  ) VALUES (
    p_admin_user_id,
    'bank_accounts_updated',
    'settings',
    p_settings_id::text,
    jsonb_build_object(
      'total_count', jsonb_array_length(v_sorted),
      'active_count', v_active_count,
      'default_bank_name', v_default_bank_name
    ),
    'Updated bank_accounts and synced default account fields'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'settings_id', p_settings_id,
    'bank_accounts', v_sorted,
    'bank_name', v_default_bank_name,
    'bank_account', v_default_bank_account,
    'account_holder', v_default_account_holder,
    'payment_notice', v_clean_notice
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_admin_bank_accounts(uuid, uuid, jsonb, text)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.save_admin_bank_accounts(uuid, uuid, jsonb, text)
  TO service_role;
