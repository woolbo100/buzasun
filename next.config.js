/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // 이미지 최적화 설정
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
        pathname: '/storage/v1/object/public/product-images/**',
      },
    ],
  },
  // 압축 설정
  compress: true,
  // 프로덕션 소스맵 비활성화 (보안)
  productionBrowserSourceMaps: false,
  // 서버리스 사이트맵·RSS 번들에 비록 마크다운 파일 포함 (Next.js 14.2)
  experimental: {
    outputFileTracingIncludes: {
      '/sitemap.xml': ['./content/bicheop/**/*'],
      '/rss.xml': ['./content/bicheop/**/*'],
    },
  },
  async redirects() {
    return [
      {
        source: '/bicheop',
        destination: '/birok',
        permanent: true,
      },
      {
        source: '/bicheop/:path*',
        destination: '/birok/:path*',
        permanent: true,
      },
    ]
  },
}

module.exports = nextConfig
