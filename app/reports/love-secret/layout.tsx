import type { Metadata } from 'next'
import { createBrandMetadata } from '@/lib/seo'

export const metadata: Metadata = createBrandMetadata({
  title: '연애비급 | 백도화 시크릿 비첩',
  description: '끌림의 구조와 관계의 흐름을 깊이 있게 풀어낸 백도화 시크릿 비첩, 연애비급입니다.',
  path: '/reports/love-secret',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}