import type { Metadata } from 'next'
import { createBrandMetadata } from '@/lib/seo'

export const metadata: Metadata = createBrandMetadata({
  title: '프리미엄 책갈피 | 백도화 비밀상점',
  description: '일상의 기록과 독서에 품격을 더하는 백도화 비밀상점의 프리미엄 책갈피입니다.',
  path: '/shop/premium-bookmark',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}