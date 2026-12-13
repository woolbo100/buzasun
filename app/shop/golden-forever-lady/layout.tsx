import type { Metadata } from 'next'
import { createBrandMetadata } from '@/lib/seo'

export const metadata: Metadata = createBrandMetadata({
  title: '골든 포에버 레이디 | 백도화 비밀상점',
  description: '우아하고 빛나는 존재감을 완성하는 백도화 비밀상점의 골든 포에버 레이디 컬렉션입니다.',
  path: '/shop/golden-forever-lady',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}