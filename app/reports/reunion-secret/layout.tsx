import type { Metadata } from 'next'
import { createBrandMetadata } from '@/lib/seo'

export const metadata: Metadata = createBrandMetadata({
  title: '재회비첩 | 백도화 시크릿 비첩',
  description: '끊어진 인연의 흐름을 차분히 점검하고 관계 회복의 방향을 찾는 백도화 시크릿 비첩, 재회비첩입니다.',
  path: '/reports/reunion-secret',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}