import { PurchaseConfigPreloadProvider } from '@/components/PurchaseConfigPreloadProvider'
import { getAllPublicProductPurchaseConfigsMap } from '@/lib/server/product-options-addons-service'

export const dynamic = 'force-dynamic'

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
