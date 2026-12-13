import { MetadataRoute } from 'next'
import { BRAND_ICON } from '@/lib/seo'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '백도화 매력학당',
    short_name: '백도화',
    description: '선천코드 분석 기반 연애·풍요 솔루션',
    start_url: '/',
    display: 'standalone',
    background_color: '#0a0015',
    theme_color: '#ff1493',
    icons: [
      {
        src: BRAND_ICON,
        sizes: '1254x1254',
        type: 'image/png',
      },
    ],
  }
}
