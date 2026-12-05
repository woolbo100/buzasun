import { createSupabaseAdminClient, getAuthenticatedServerUser } from './supabase-admin'

if (typeof window !== 'undefined') {
  throw new Error('lib/server/admin-auth must only be used on the server')
}

export class AdminAuthError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/**
 * 브라우저 전달값을 신뢰하지 않고 서버 세션 + DB profiles.role='admin'을 직접 검증한다.
 */
export async function requireAdminUser(request?: Request): Promise<{ id: string; email?: string }> {
  const user = await getAuthenticatedServerUser(request)
  if (!user) {
    throw new AdminAuthError(401, 'UNAUTHORIZED', '관리자 로그인이 필요합니다.')
  }

  const admin = createSupabaseAdminClient()
  const { data, error } = await admin
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle()

  if (error) {
    throw new Error(`Failed to verify admin role: ${error.message}`)
  }
  if (!data || data.role !== 'admin') {
    throw new AdminAuthError(403, 'FORBIDDEN_ADMIN_ONLY', '관리자 권한이 필요합니다.')
  }

  return user
}
