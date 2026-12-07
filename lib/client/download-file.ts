/**
 * 서명된 비공개 Storage URL을 Blob으로 받아 브라우저에서 한글 파일명이 깨지지 않고 저장되도록 다운로드한다.
 */
export async function downloadSignedPdf(signedUrl: string, fileName: string): Promise<void> {
  try {
    const res = await fetch(signedUrl)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const blob = await res.blob()
    const blobUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = blobUrl
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000)
  } catch {
    const opened = window.open(signedUrl, '_blank', 'noopener,noreferrer')
    if (!opened) {
      window.location.href = signedUrl
    }
  }
}
