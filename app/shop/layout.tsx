import type { Metadata } from 'next'
import { PurchaseConfigPreloadProvider } from '@/components/PurchaseConfigPreloadProvider'
import { getAllPublicProductPurchaseConfigsMap } from '@/lib/server/product-options-addons-service'
import { createBrandMetadata } from '@/lib/seo'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = createBrandMetadata({
  title: '비밀상점 | 백도화 매력학당',
  description:
    '일상의 매력과 에너지를 깨우는 백도화 비밀상점. 시그니처 뷰티·향기·오브제 컬렉션을 만나보세요.',
  path: '/shop',
  image: '/image/shop-hero.png',
})

export default async function ShopLayout({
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
