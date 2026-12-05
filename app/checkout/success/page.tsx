'use client'

import { Suspense, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Navigation from '@/components/Navigation'
import Footer from '@/components/Footer'

function CheckoutSuccessRedirect() {
  const router = useRouter()
  const searchParams = useSearchParams()

  useEffect(() => {
    const merchantUid = (searchParams.get('merchant_uid') || '').trim()
    if (merchantUid) {
      router.replace(`/order-success?merchant_uid=${encodeURIComponent(merchantUid)}`)
    } else {
      router.replace('/mypage')
    }
  }, [router, searchParams])

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4">
      <p className="text-[#6E2334] text-[16px] font-medium animate-pulse">
        서버 검증된 주문 확인 페이지로 이동하고 있습니다...
      </p>
    </div>
  )
}

export default function CheckoutSuccessPage() {
  return (
    <main className="min-h-screen bg-[#F7F3EB] text-[#2B211E]">
      <Navigation />
      <div className="h-[68px] md:h-[72px] w-full bg-[#24131E] border-b border-[#C7A97A]/35" />
      <Suspense
        fallback={
          <div className="min-h-[60vh] flex items-center justify-center">
            <p className="text-[#6E2334]">확인 중입니다...</p>
          </div>
        }
      >
        <CheckoutSuccessRedirect />
      </Suspense>
      <Footer />
    </main>
  )
}
