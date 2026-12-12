'use client'

import { createContext, useContext, type ReactNode } from 'react'
import type { PublicPurchaseConfig } from '@/hooks/useProductPurchaseConfig'

const PurchaseConfigPreloadContext = createContext<Record<string, PublicPurchaseConfig>>({})

export function PurchaseConfigPreloadProvider({
  initialConfigs,
  children,
}: {
  initialConfigs: Record<string, PublicPurchaseConfig>
  children: ReactNode
}) {
  return (
    <PurchaseConfigPreloadContext.Provider value={initialConfigs}>
      {children}
    </PurchaseConfigPreloadContext.Provider>
  )
}

export function usePreloadedPurchaseConfig(slug: string | null | undefined): PublicPurchaseConfig | null {
  const map = useContext(PurchaseConfigPreloadContext)
  if (!slug || !map) return null
  const clean = slug.trim()
  if (!clean) return null
  return map[clean] || map[clean.toLowerCase()] || null
}
