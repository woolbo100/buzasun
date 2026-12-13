import type { Metadata } from 'next'
import { createBrandMetadata } from '@/lib/seo'

export const metadata: Metadata = createBrandMetadata({
  title: '백도화 소개 | 백도화 매력학당',
  description:
    '선천코드 분석을 바탕으로 연애·관계·풍요의 흐름을 해석하고 나만의 매력을 깨우는 백도화 매력학당의 브랜드 철학을 소개합니다.',
  path: '/about',
})

export default function AboutLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return children
}
