# 백도화 STEP 7: 이메일 통합 개선 및 후속 검토 기록

> 작업일: 2026-12-08  
> 상태: 코드·빌드·5분 Cron 배포 완료 (`main` @ `692ba8c`, 운영 DB SQL `20261208_014_email_integration_v2.sql` 적용 대기)

## 1. 추후 회원 관리 작업 검토 항목 (보류 사항)
- **일반 이메일 회원가입(`provider === 'email'`) 환영 이메일 및 신규 회원 알림 보류**:
  - 현재 백도화는 일반 회원가입 시 이메일 인증이 비활성화되어 있어, `email_confirmed_at` 값만으로는 실제 이메일 소유권이 보장되지 않음.
  - 타인의 이메일 주소를 입력한 반복 가입·스팸 발송 악용을 방지하고 기존 인증 정책을 임의로 변경하지 않기 위해, 현재 `member_welcome` 및 `admin_new_member` 발송 대상은 **OAuth 제공자가 이메일 소유권을 검증한 소셜 최초 가입(`google`, `kakao`)으로만 제한**함.
  - 추후 회원 관리·인증 개편 작업에서 이메일 소유권 검증(이메일 인증 활성화 또는 가입 후 인증 절차) 도입 시 일반 회원가입 환영 이메일 발송 재개를 검토할 것.

## 2. DB 마이그레이션 및 운영 설정 참고
- 마이그레이션 파일: [supabase/migrations/20261208_014_email_integration_v2.sql](supabase/migrations/20261208_014_email_integration_v2.sql) (`BEGIN;` ~ `COMMIT;` 트랜잭션 적용)
- Cron 주기: [vercel.json](vercel.json) (`*/5 * * * *`, Vercel Pro 적용 완료)
