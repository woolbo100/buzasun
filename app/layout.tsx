// app/layout.tsx
import type { Metadata } from "next";
import "./globals.css";
import Script from "next/script";

import { BRAND_ICON, DEFAULT_OG_IMAGE, SITE_NAME, SITE_URL } from "@/lib/seo";

const naverVerification =
  process.env.NEXT_PUBLIC_NAVER_SITE_VERIFICATION?.trim() ||
  "42431b293c3953b253d45c15b3e085b2a395caca";
const bingVerification = process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION?.trim();
const googleVerification = process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim();
const openaiBusinessVerification = "T_ZsfBvdqK9nccMIY4jdFoe8A0tfx1YI87FwcX82Fd0";
const verificationOther: Record<string, string> = {};
if (naverVerification) verificationOther["naver-site-verification"] = naverVerification;
if (bingVerification) verificationOther["msvalidate.01"] = bingVerification;
if (openaiBusinessVerification) {
  verificationOther["business-profile-verification"] = openaiBusinessVerification;
}

export const metadata: Metadata = {
  title: "백도화 매력학당 | 선천코드 분석 기반 연애·풍요 솔루션",
  description:
    "당신의 타고난 매력과 부의 그릇을 깨우세요. 선천코드 분석을 통한 맞춤형 연애·풍요 솔루션을 제안합니다. 백도화의 시크릿 아카이브.",

  metadataBase: new URL(SITE_URL),

  ...(googleVerification || Object.keys(verificationOther).length > 0
    ? {
        verification: {
          ...(googleVerification ? { google: googleVerification } : {}),
          ...(Object.keys(verificationOther).length > 0 ? { other: verificationOther } : {}),
        },
      }
    : {}),

  alternates: {
    types: {
      "application/rss+xml": `${SITE_URL}/rss.xml`,
    },
  },

  icons: {
    icon: BRAND_ICON,
    apple: BRAND_ICON,
  },

  openGraph: {
    title: "백도화 매력학당 | 선천코드 분석 기반 연애·풍요 솔루션",
    description:
      "당신의 타고난 매력과 부의 그릇을 깨우세요. 백도화의 시크릿 아카이브.",
    type: "website",
    siteName: SITE_NAME,
    locale: "ko_KR",
    url: SITE_URL,
    images: [
      {
        url: DEFAULT_OG_IMAGE,
        width: 1672,
        height: 941,
        alt: "백도화 매력학당 대표 이미지",
      },
    ],
  },

  twitter: {
    card: "summary_large_image",
    title: "백도화 매력학당 | 선천코드 분석 기반 연애·풍요 솔루션",
    description:
      "당신의 타고난 매력과 부의 그릇을 깨우세요. 백도화의 시크릿 아카이브.",
    images: [DEFAULT_OG_IMAGE],
  },
};

import KakaoConsultButton from "@/components/KakaoConsultButton";
import GlobalNorigae from "@/components/GlobalNorigae";
import EventPopupModal from "@/components/EventPopupModal";
import AffiliateTracker from "@/components/AffiliateTracker";
import FunnelEventTracker from "@/components/marketing/FunnelEventTracker";
import ExternalTrackingScripts from "@/components/tracking/ExternalTrackingScripts";
import { getExternalTrackingConfig, shouldLoadDirectGa4Script } from "@/lib/tracking/config";
import JsonLd from "@/components/seo/JsonLd";
import { buildBrandGraphJsonLd } from "@/lib/jsonld";

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <head>
        {/* Google Analytics 4 (gtag.js) — GTM이 GA4를 관리하기 전까지 기존 연속성 유지 */}
        {shouldLoadDirectGa4Script(getExternalTrackingConfig()) ? (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${getExternalTrackingConfig().ga4MeasurementId}`}
              strategy="afterInteractive"
            />
            <Script id="google-analytics" strategy="afterInteractive">
              {`
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());

                gtag('config', '${getExternalTrackingConfig().ga4MeasurementId}');
              `}
            </Script>
          </>
        ) : null}
        <link 
          rel="stylesheet" 
          href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css" 
        />
        {/* 모바일 & PC 인트로 도어 및 정원 이미지 사전 로드 (Preload) */}
        <link rel="preload" as="image" href="/image/baekdohwa-hero-door-mobile.webp" media="(max-width: 768px)" />
        <link rel="preload" as="image" href="/image/baekdohwa-hero-garden-mobile.webp" media="(max-width: 768px)" />
        <link rel="preload" as="image" href="/image/baekdohwa-hero-door-pc.webp" media="(min-width: 769px)" />
        {/* PC 최초 방문 시 첫 화면 깜빡임 없이 창호문이 닫힌 상태로 먼저 보이도록 동기 처리 */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(window.location.pathname!=='/')return;if(window.innerWidth<=768)return;var p=new URLSearchParams(window.location.search);var f=p.get('door')==='1'||p.get('pcdoor')==='1'||p.get('intro')==='1';var s=Boolean(window.localStorage.getItem('baekdohwa_pc_door_seen'));var r=window.matchMedia('(prefers-reduced-motion: reduce)').matches;var l=(navigator.hardwareConcurrency||4)<=2;if(f||(!s&&!r&&!l)){document.documentElement.classList.add('pc-door-pending');}}catch(e){}})();`,
          }}
        />
      </head>
      <body>
        <JsonLd data={buildBrandGraphJsonLd()} />
        <GlobalNorigae />
        <AffiliateTracker />
        <FunnelEventTracker />
        <ExternalTrackingScripts />
        {children}
        <EventPopupModal />
        <KakaoConsultButton />
      </body>
    </html>
  );
}
