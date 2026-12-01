'use client'

import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'

export function useProductActiveStatus(productSlug: string) {
  const [isActive, setIsActive] = useState<boolean>(true)
  const [dbProduct, setDbProduct] = useState<any>(null)
  const [checked, setChecked] = useState<boolean>(false)

  useEffect(() => {
    if (!productSlug) return
    let cancelled = false

    async function checkStatus() {
      try {
        const { data, error } = await supabase
          .from('products')
          .select('id, slug, product_id, is_active, price, options, main_image')
          .or(`slug.eq."${productSlug}",product_id.eq."${productSlug}"`)
          .maybeSingle()

        if (!cancelled && !error && data) {
          setDbProduct(data)
          setIsActive(data.is_active !== false)
        }
      } catch (err) {
        console.error('Failed to check product active status:', err)
      } finally {
        if (!cancelled) setChecked(true)
      }
    }

    checkStatus()
    return () => {
      cancelled = true
    }
  }, [productSlug])

  return { isActive, dbProduct, checked }
}
