'use client'

import Link from 'next/link'
import { AlertCircle } from 'lucide-react'

export default function InactiveProductBanner() {
  return (
    <div className="fixed top-[72px] left-0 right-0 z-40 px-4 py-3 bg-[#2D0A1E]/95 border-b border-[#C7A97A]/50 shadow-lg">
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
        <div className="flex items-center gap-2.5 text-[#FAF6EE]">
          <AlertCircle className="w-5 h-5 text-[#E6BE8A] shrink-0" />
          <p className="text-sm sm:text-base font-medium break-keep">
            현재 판매하지 않는 상품입니다. 신규 구매 및 장바구니 담기가 제한되어 있습니다.
          </p>
        </div>
        <Link
          href="/shop"
          className="px-4 py-2 rounded-lg bg-[#E6BE8A] text-[#2D0A1E] text-xs sm:text-sm font-bold hover:brightness-110 transition-all shrink-0"
        >
          판매 중인 상품 보기
        </Link>
      </div>
    </div>
  )
}
