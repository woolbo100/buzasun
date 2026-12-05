'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'

export default function MyOrdersRedirectPage() {
  const router = useRouter()

  useEffect(() => {
    router.replace('/mypage?tab=orders')
  }, [router])

  return (
    <div className="min-h-screen bg-[#F7F1E5] flex flex-col items-center justify-center gap-3 text-[#4A2E23]">
      <Loader2 className="w-8 h-8 text-[#6B1D2F] animate-spin" />
      <p className="text-sm">주문 내역으로 이동하는 중입니다...</p>
    </div>
  )
}
