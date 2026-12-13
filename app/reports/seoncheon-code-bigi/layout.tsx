import type { Metadata } from 'next'
import { createBrandMetadata } from '@/lib/seo'

export const metadata: Metadata = createBrandMetadata({
  title: '선천코드 비기 | 백도화 매력학당',
  description: '타고난 기질과 운명의 결을 해석하여 삶의 방향을 제시하는 백도화 선천코드 비기입니다.',
  path: '/reports/seoncheon-code-bigi',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}