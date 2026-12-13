import type { Metadata } from 'next'
import { createBrandMetadata } from '@/lib/seo'

export const metadata: Metadata = createBrandMetadata({
  title: '미스 하이랜더 | 백도화 비밀상점',
  description: '신비롭고 깊이 있는 무드를 연출하는 백도화 비밀상점의 미스 하이랜더입니다.',
  path: '/shop/miss-highlander',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}