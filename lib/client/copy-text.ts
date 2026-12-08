/**
 * 브라우저 클립보드에 텍스트를 안전하게 복사한다.
 * 복사에 성공한 경우에만 true를 반환한다.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  const clean = (text || '').trim()
  if (!clean || typeof window === 'undefined') return false

  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(clean)
      return true
    }
  } catch {
    // fallback 시도
  }

  try {
    const textarea = document.createElement('textarea')
    textarea.value = clean
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.left = '-9999px'
    textarea.style.top = '-9999px'
    document.body.appendChild(textarea)
    textarea.select()
    textarea.setSelectionRange(0, clean.length)
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return Boolean(ok)
  } catch {
    return false
  }
}
