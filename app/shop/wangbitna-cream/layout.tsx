import type { Metadata } from 'next'
import { createBrandMetadata } from '@/lib/seo'

export const metadata: Metadata = createBrandMetadata({
  title: '왕빛나 크림 | 백도화 비밀상점',
  description: '맑고 탄력 있는 피부 결을 위한 백도화 비밀상점의 왕빛나 크림입니다.',
  path: '/shop/wangbitna-cream',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}