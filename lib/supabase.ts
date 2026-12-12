import { createBrowserClient } from '@supabase/ssr';

// .env.local에 저장한 주소와 키를 가져옵니다.
const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'public-anon-placeholder';

// @supabase/ssr 브라우저 클라이언트를 사용해 PKCE code_verifier와 세션을 쿠키로 동기화합니다.
// (서버 /auth/callback 라우트의 exchangeCodeForSession과 정확히 연동되어 구글·카카오 소셜 로그인을 지원)
export const supabase = createBrowserClient(supabaseUrl, supabaseAnonKey);
