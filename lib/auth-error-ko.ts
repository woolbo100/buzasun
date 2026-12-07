/**
 * Supabase Auth 오류 메시지를 고객이 이해하기 쉬운 한국어로 변환합니다.
 */
export function translateAuthErrorToKorean(rawMessage?: string | null): string {
  const msg = (rawMessage || '').trim()
  const lower = msg.toLowerCase()

  if (!msg) return '요청 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.'
  if (lower.includes('invalid login credentials')) {
    return '이메일 또는 비밀번호가 일치하지 않습니다.'
  }
  if (lower.includes('email not confirmed')) {
    return '이메일 인증이 아직 완료되지 않았습니다. 받은편지함에서 인증 링크를 클릭해 주세요.'
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return '이미 가입된 이메일 주소입니다. 로그인 화면에서 로그인해 주세요.'
  }
  if (lower.includes('password should be at least')) {
    return '비밀번호는 최소 6자 이상으로 입력해 주세요.'
  }
  if (lower.includes('unable to validate email address') || lower.includes('invalid email')) {
    return '올바른 이메일 주소 형식으로 입력해 주세요.'
  }
  if (lower.includes('signup is disabled')) {
    return '현재 신규 회원가입이 일시 중단되어 있습니다.'
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.'
  }
  if (lower.includes('network') || lower.includes('fetch')) {
    return '네트워크 연결이 불안정합니다. 잠시 후 다시 시도해 주세요.'
  }

  return msg
}
