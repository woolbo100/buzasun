import type { Metadata } from 'next'
import { createBrandMetadata } from '@/lib/seo'

export const metadata: Metadata = createBrandMetadata({
  title: '핑크 레이디 | 백도화 비밀상점',
  description: '사랑스럽고 매혹적인 에너지를 담아낸 백도화 비밀상점의 핑크 레이디입니다.',
  path: '/shop/pink-lady',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}