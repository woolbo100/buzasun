import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { cookies } from 'next/headers'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/supabase-admin must only be used on the server')
}

function getSupabaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!url || url.includes('placeholder')) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL is not configured')
  }
  return url
}

function getSupabaseAnonKey(): string {
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!key || key.includes('placeholder')) {
    throw new Error('NEXT_PUBLIC_SUPABASE_ANON_KEY is not configured')
  }
  return key
}

function getSupabaseSecretKey(): string {
  const key = process.env.SUPABASE_SECRET_KEY
  if (!key) {
    throw new Error('SUPABASE_SECRET_KEY is not configured')
  }
  return key
}

/**
 * RLS를 우회하는 서버 전용 Supabase 관리자 클라이언트(service_role / sb_secret_).
 * 절대 클라이언트 컴포넌트나 브라우저로 전달하지 않는다.
 */
export function createSupabaseAdminClient(): SupabaseClient {
  return createClient(getSupabaseUrl(), getSupabaseSecretKey(), {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
    },
  })
}

/**
 * 현재 요청의 쿠키 또는 Authorization Bearer 토큰을 기반으로
 * 인증된 사용자(회원) 정보를 안전하게 조회한다.
 */
export async function getAuthenticatedServerUser(request?: Request): Promise<{
  id: string
  email?: string
} | null> {
  const url = getSupabaseUrl()
  const anonKey = getSupabaseAnonKey()

  // 1) Authorization: Bearer <jwt> 헤더가 있으면 우선 검증
  const authHeader = request?.headers.get('authorization') || ''
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim()
    if (token) {
      const tokenClient = createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
      const { data, error } = await tokenClient.auth.getUser(token)
      if (!error && data.user) {
        return { id: data.user.id, email: data.user.email }
      }
    }
  }

  // 2) Next.js 쿠키(@supabase/ssr) 기반 세션 검증
  const cookieStore = cookies()
  const ssrClient = createServerClient(url, anonKey, {
    cookies: {
      get(name: string) {
        return cookieStore.get(name)?.value
      },
      set(name: string, value: string, options: CookieOptions) {
        try {
          cookieStore.set({ name, value, ...options })
        } catch {
          // Route Handler / Server Component 읽기 컨텍스트 예외 무시
        }
      },
      remove(name: string, options: CookieOptions) {
        try {
          cookieStore.delete({ name, ...options })
        } catch {
          // 무시
        }
      },
    },
  })

  const { data, error } = await ssrClient.auth.getUser()
  if (error || !data.user) {
    return null
  }
  return { id: data.user.id, email: data.user.email }
}
