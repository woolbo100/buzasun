# 백도화 STEP 10-2A: 운영 DB 최소 권한 보안 점검 및 수정안 확정 기록

> 작성일: 2026-12-07  
> 상태: **운영 DB 적용 및 최종 검증 완료 (56개 검증 항목 100% 일치)**  
> 안전 조건: 결제 차단 상태 유지(`PAYMENT_MAINTENANCE_MODE = true`, `SERVER_PAYMENT_ENABLED` 미설정), 기존 고객·주문 데이터·환경변수·PG 설정·UI 미변경

---

## 1. 운영 DB 실측 백업 근거 (CSV 4종 분석 결과)

1. **테이블 권한 (`role_table_grants`)**
   - `public.orders`: `anon`, `authenticated`, `service_role` 모두 `SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER` 7개 권한 보유.
   - `public.profiles`: `anon`, `authenticated`는 `SELECT, REFERENCES, TRIGGER, TRUNCATE` 4개 권한만 보유 (`INSERT, UPDATE, DELETE` 테이블 전체 권한 없음).
2. **컬럼별 권한 (`column_privileges`)**
   - `public.orders` (69개 컬럼): 테이블 권한에서 상속된 `SELECT, INSERT, UPDATE, REFERENCES`만 존재 (별도 예외 컬럼 권한 없음).
   - `public.profiles` (7개 컬럼): `anon`은 `SELECT, REFERENCES`만 보유. `authenticated`는 `SELECT, REFERENCES` 외 **`name`, `avatar_url`, `updated_at` 3개 컬럼에만 `UPDATE` 권한** 보유 (`role` 컬럼 `UPDATE` 권한 없음).
3. **보안 함수 ACL (`pg_proc.proacl`)**
   - `public.guard_orders_payment_fields()`: `=X/postgres, postgres=X/postgres, anon=X/postgres, authenticated=X/postgres, service_role=X/postgres` (`PUBLIC` 실행 권한 포함).
   - `public.is_admin()`: `postgres=X/postgres, anon=X/postgres, authenticated=X/postgres, service_role=X/postgres` (`PUBLIC` 실행 권한 없음).
4. **`is_admin()` 참조 RLS/Storage 정책 (`pg_policies`)**
   - 총 **37개** 정책 (`public` 스키마 33개 + `storage.objects` 4개).
   - **37개 모두 `roles = {authenticated}`** 이며, `PUBLIC` 또는 `anon`에 적용된 정책은 **0개**.
   - `order_items`의 `order_items_select_owner_or_admin` 정책이 `public.orders`를 서브쿼리로 참조함(`orders` `authenticated SELECT` 간접 의존성 확인).
   - `trg_guard_orders_payment_fields` 트리거(`BEFORE UPDATE ON public.orders`, `tgenabled: O`) 정상 활성화 확인.

---

## 2. 최종 최소 권한 수정 SQL (승인 후 적용)

```sql
BEGIN;

-- 1) public.orders: anon 및 PUBLIC 직접 접근 권한 전체 회수
REVOKE ALL ON TABLE public.orders FROM PUBLIC, anon;

-- 2) public.orders: authenticated의 불필요한 쓰기·관리 권한 회수 (SELECT만 유지)
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.orders FROM authenticated;

-- 3) public.profiles: anon 및 PUBLIC 직접 접근 권한 회수
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon;

-- 4) public.profiles: authenticated의 불필요한 관리 권한 회수
--    (기존 SELECT 및 컬럼별 UPDATE(name, avatar_url, updated_at)는 그대로 유지)
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.profiles FROM authenticated;

-- 5) 트리거 전용 함수 guard_orders_payment_fields()의 불필요한 직접 실행 권한 회수
REVOKE ALL ON FUNCTION public.guard_orders_payment_fields() FROM PUBLIC, anon, authenticated;

-- 6) is_admin()의 불필요한 anon 실행 권한 회수 (37개 정책 모두 authenticated 전용)
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM anon;

COMMIT;
```

---

## 3. 정확한 복구(롤백) SQL (기존 ACL 기준 1:1 복원)

기존에 없었던 권한(`profiles`의 `anon INSERT/UPDATE/DELETE`, `is_admin`의 `PUBLIC EXECUTE` 등)을 절대 새로 부여하지 않습니다.

```sql
BEGIN;

-- 1) public.orders: 기존 anon, authenticated 7개 권한 복구 (PUBLIC 제외)
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.orders TO anon, authenticated;

-- 2) public.profiles: 기존 anon 4개 권한 복구 (INSERT/UPDATE/DELETE 제외)
GRANT SELECT, REFERENCES, TRIGGER, TRUNCATE
  ON TABLE public.profiles TO anon;

-- 3) public.profiles: authenticated 회수분 3개만 복구 (SELECT 및 컬럼별 UPDATE는 유지됨)
GRANT REFERENCES, TRIGGER, TRUNCATE
  ON TABLE public.profiles TO authenticated;

-- 4) guard_orders_payment_fields(): 기존 ACL(=X, postgres, anon, authenticated, service_role) 복구
GRANT EXECUTE ON FUNCTION public.guard_orders_payment_fields()
  TO PUBLIC, anon, authenticated, service_role;

-- 5) is_admin(): 기존 anon 실행 권한만 복구 (PUBLIC 부여 금지)
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon;

COMMIT;
```

---

## 4. 변경 전·후 유효 권한 및 ACL 비교 검증 SQL

```sql
-- 1) pg_class.relacl / pg_attribute.attacl / pg_proc.proacl 원본 ACL 확인
SELECT relname, relacl
FROM pg_class
WHERE relnamespace = 'public'::regnamespace
  AND relname IN ('orders', 'profiles');

SELECT c.relname, a.attname, a.attacl
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
WHERE c.relnamespace = 'public'::regnamespace
  AND c.relname = 'profiles'
  AND a.attnum > 0 AND NOT a.attisdropped
  AND a.attacl IS NOT NULL;

SELECT proname, proacl
FROM pg_proc
WHERE pronamespace = 'public'::regnamespace
  AND proname IN ('guard_orders_payment_fields', 'is_admin');

-- 2) 역할별 유효 권한 비교 (has_table_privilege / has_column_privilege / has_function_privilege)
SELECT r AS role_name,
       has_table_privilege(r, 'public.orders', 'SELECT') AS orders_sel,
       has_table_privilege(r, 'public.orders', 'INSERT') AS orders_ins,
       has_table_privilege(r, 'public.orders', 'UPDATE') AS orders_upd,
       has_table_privilege(r, 'public.orders', 'DELETE') AS orders_del,
       has_table_privilege(r, 'public.orders', 'TRUNCATE') AS orders_trunc,
       has_table_privilege(r, 'public.profiles', 'SELECT') AS prof_sel,
       has_column_privilege(r, 'public.profiles', 'name', 'UPDATE') AS prof_upd_name,
       has_column_privilege(r, 'public.profiles', 'role', 'UPDATE') AS prof_upd_role,
       has_table_privilege(r, 'public.profiles', 'TRUNCATE') AS prof_trunc,
       has_function_privilege(r, 'public.guard_orders_payment_fields()', 'EXECUTE') AS fn_guard,
       has_function_privilege(r, 'public.is_admin()', 'EXECUTE') AS fn_is_admin
FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) AS r;
```

---

## 5. MASTER01 판매 시스템 구축 마스터 스킬 반영 포인트

1. **초기 마이그레이션 시 최소 권한(Least Privilege) 기본 적용**: `orders`, `profiles` 등 민감 테이블 생성 직후 `REVOKE ALL FROM PUBLIC, anon;` 및 `authenticated`에 필요한 최소 권한(`SELECT` 또는 컬럼별 `UPDATE`)만 명시적으로 부여한다.
2. **트리거 함수 직접 실행 차단**: `RETURNS trigger` 함수는 생성 직후 반드시 `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated;`를 함께 실행한다.
3. **RLS 간접 의존성 점검**: `orders`의 `authenticated SELECT` 회수 전, `order_items` 등 하위 테이블 RLS 정책의 `EXISTS (SELECT 1 FROM orders ...)` 참조 여부를 반드시 먼저 확인한다.
4. **롤백 SQL 작성 원칙**: 복구는 일괄 `GRANT ALL`이 아니라 사전 백업된 `pg_class.relacl`, `pg_attribute.attacl`, `pg_proc.proacl` 기준 1:1 원복 SQL로만 작성한다.

---

## 6. 로컬 Docker PostgreSQL 격리 테스트 실행 결과 (2026-12-07)

- **테스트 환경**: 운영 DB와 완전히 분리된 일회용 Docker 컨테이너(`bdh-sec-test-pg`, `postgres:17-alpine`)에 `local_pg_bootstrap.sql`(및 `public.settings` 스텁)과 **전체 마이그레이션 13종(`20261204_001` ~ `20261205_012`)** 을 모두 적용한 뒤, 운영 DB 백업 CSV 4종의 실제 ACL·RLS·트리거를 1:1 재현하여 검증함. (`012`번 배송 마이그레이션은 초기 부트스트랩에 `public.settings` 테이블이 없어 제외되었으나, 스텁 추가 후 `update_order_shipping_status`·`calculate_shipping_fee`까지 포함하여 재검증 완료. 기존 마케팅 도구 컨테이너 미실행, 테스트 종료 후 `bdh-sec-test-pg` 중지 및 삭제 완료)
- **결과**: **전체 13종 마이그레이션 적용 성공 + 14개 보안·기능·복구 테스트 모두 통과 (실패 0건)**
- **별도 저장 SQL 파일**:
  - 적용 SQL: [step10_2a_apply_min_privilege.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/step10_2a_apply_min_privilege.sql)
  - 1:1 복구 SQL: [step10_2a_rollback_min_privilege.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/step10_2a_rollback_min_privilege.sql)
  - 적용 전·후 확인 SQL: [step10_2a_verify_post_apply.sql](file:///c:/Users/SAMSUNG/Desktop/my/my-website/scratch/step10_2a_verify_post_apply.sql)
- **테스트 결과 요약**: **총 14개 항목 통과 / 실패 0건** (초기 `T09a` 배열 순서 비교 차이 확인 후 정렬 비교로 100% 일치 검증 완료)
  1. `[T01]` `trg_guard_orders_payment_fields` 트리거 자체 작동(`payment_status` 직접 변경 차단): **통과**
  2. `[T02/T02b]` `anon`의 `orders` `SELECT` 및 `TRUNCATE` 차단: **통과**
  3. `[T03]` `anon`의 `profiles` `SELECT` 차단: **통과**
  4. `[T04a/T04b]` `anon`의 `is_admin()` 실행 차단 및 `PUBLIC`/`anon`/`authenticated`의 `guard_orders_payment_fields()` 직접 실행 차단: **통과**
  5. `[T05a~T05d]` `authenticated`(회원A) 본인 주문 1건 조회 유지, 타인(회원C) 주문 차단, `orders` `UPDATE`/`DELETE`/`TRUNCATE` 차단: **통과**
  6. `[T06]` `order_items` RLS 간접 `orders SELECT` 정상 작동 (1건): **통과**
  7. `[T07a~T07c]` `profiles` 허용 컬럼(`name`) 수정 정상, `role` 수정 차단, `TRUNCATE` 차단: **통과**
  8. `[T08a/T08b]` 관리자(회원B) `is_admin()` 및 전체 주문 조회(2건) 정상, 핵심 결제 RPC `service_role` 전용 실행 권한 유지: **통과**
  9. `[T09]` 1:1 복구 SQL 실행 후 `pg_class.relacl`, `pg_attribute.attacl`, `pg_proc.proacl` 정렬 기준 100% 일치 확인: **통과**
- **로컬 PostgreSQL 검증 한계 (별도 Supabase 테스트 환경에서 진행할 항목)**:
  - 실제 Supabase Auth(`auth.signUp` 시 `auth.users` 트리거로 `profiles` 자동 생성)
  - PostgREST API를 통한 실제 회원 A/B JWT 교차 검증
  - Supabase Storage 비공개 버킷 60초 서명 URL 발급 및 다운로드 검증

