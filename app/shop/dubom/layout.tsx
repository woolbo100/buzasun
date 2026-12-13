import type { Metadata } from 'next'
import { createBrandMetadata } from '@/lib/seo'

export const metadata: Metadata = createBrandMetadata({
  title: '두봄 크림 | 백도화 비밀상점',
  description: '피부 본연의 광채와 부드러운 매력 에너지를 깨우는 백도화 비밀상점의 시그니처 뷰티 아이템, 두봄 크림입니다.',
  path: '/shop/dubom',
})

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}