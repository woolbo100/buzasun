import { PurchaseConfigPreloadProvider } from '@/components/PurchaseConfigPreloadProvider'
import { getAllPublicProductPurchaseConfigsMap } from '@/lib/server/product-options-addons-service'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: '비밀상점 | 백도화 매력학당',
  description: '선택받은 사람만 들어가는 비밀 공간',
}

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
