import type { Metadata } from 'next'
import { PurchaseConfigPreloadProvider } from '@/components/PurchaseConfigPreloadProvider'
import { getAllPublicProductPurchaseConfigsMap } from '@/lib/server/product-options-addons-service'
import { createBrandMetadata } from '@/lib/seo'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = createBrandMetadata({
  title: '선천코드 리포트 | 백도화 매력학당',
  description:
    '나의 타고난 연애 에너지, 궁합 패턴, 풍요의 흐름을 정밀하게 분석하는 백도화 선천코드 맞춤 리포트 컬렉션입니다.',
  path: '/reports',
  image: '/image/baekdohwa-love-destiny.webp',
})

export default async function ReportsLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const initialConfigs = await getAllPublicProductPurchaseConfigsMap()
  return (
    <PurchaseConfigPreloadProvider initialConfigs={initialConfigs}>
      {children}
    </PurchaseConfigPreloadProvider>
  )
}
