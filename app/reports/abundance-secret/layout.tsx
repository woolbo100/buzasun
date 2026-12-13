import type { Metadata } from 'next'
import { createBrandMetadata } from '@/lib/seo'

export const metadata: Metadata = createBrandMetadata({
  title: '풍요비첩 | 백도화 시크릿 비첩',
  description: '부의 그릇을 넓히고 풍요의 흐름을 여는 실천 통찰을 담은 백도화 시크릿 비첩, 풍요비첩입니다.',
  path: '/reports/abundance-secret',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}