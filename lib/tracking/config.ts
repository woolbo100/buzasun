/**
 * STEP 01-B 통합 광고 추적 설정 (브라우저·서버 공용)
 * - 환경변수가 비어 있거나 OFF이면 외부 추적은 자동으로 완전 비활성화된다.
 * - GTM 설정 완료 전까지 기존 GA4(G-BW9DP0D6LR / NEXT_PUBLIC_GA_ID)를 제거하지 않는다.
 */

export interface ExternalTrackingConfig {
  enabled: boolean
  isTestPaymentMode: boolean
  ga4MeasurementId: string | null
  gtmId: string | null
  gtmManagesGa4: boolean
  metaPixelId: string | null
  metaPixelEnabled: boolean
  metaCapiEnabled: boolean
  metaCapiPiiEnabled: boolean
  metaCapiTestEventCode: string | null
  allowMetaTestEventInTestMode: boolean
  ga4MpEnabled: boolean
}

function truthy(v: string | undefined): boolean {
  const s = (v || '').trim().toLowerCase()
  return s === 'true' || s === '1'
}

export function getExternalTrackingConfig(
  env: Record<string, string | undefined> = process.env
): ExternalTrackingConfig {
  const enabled = truthy(env.NEXT_PUBLIC_TRACKING_ENABLED)
  const isTestPaymentMode =
    truthy(env.NEXT_PUBLIC_PAYMENT_TEST_MODE) || truthy(env.PORTONE_TEST_MODE)

  const ga4MeasurementId =
    (env.NEXT_PUBLIC_GA_ID || '').trim() || 'G-BW9DP0D6LR'
  const gtmId = (env.NEXT_PUBLIC_GTM_ID || '').trim() || null
  // GTM이 GA4를 대신 관리하도록 명시한 경우에만 직접 gtag 로드를 비활성화하여 중복 수집 방지
  const gtmManagesGa4 = Boolean(gtmId && truthy(env.NEXT_PUBLIC_GTM_MANAGES_GA4))

  const metaPixelId = (env.NEXT_PUBLIC_META_PIXEL_ID || '').trim() || null
  const metaPixelEnabled = Boolean(
    enabled && !isTestPaymentMode && metaPixelId && truthy(env.NEXT_PUBLIC_META_PIXEL_ENABLED)
  )

  const metaCapiToken = (env.META_CAPI_ACCESS_TOKEN || '').trim()
  const metaCapiTestEventCode = (env.META_CAPI_TEST_EVENT_CODE || '').trim() || null
  // 테스트 결제 모드에서는 운영 데이터 유입을 100% 차단하되,
  // 테스트 이벤트 코드 + 명시적 허용 플래그가 함께 있는 경우에만 Meta 격리 테스트 샌드박스로 제한 허용
  const allowMetaTestEventInTestMode = Boolean(
    isTestPaymentMode &&
      metaCapiTestEventCode &&
      truthy(env.META_CAPI_ALLOW_TEST_EVENT_IN_TEST_MODE)
  )
  const metaCapiEnabled = Boolean(
    enabled &&
      (!isTestPaymentMode || allowMetaTestEventInTestMode) &&
      metaPixelId &&
      metaCapiToken &&
      truthy(env.META_CAPI_ENABLED)
  )
  // 개인정보 보호 강화: 이메일/전화번호 SHA-256 해시 전송은 기본 비활성화
  const metaCapiPiiEnabled = Boolean(metaCapiEnabled && truthy(env.META_CAPI_PII_ENABLED))

  const ga4MpSecret = (env.GA4_MEASUREMENT_PROTOCOL_SECRET || '').trim()
  const ga4MpEnabled = Boolean(
    enabled && !isTestPaymentMode && ga4MeasurementId && ga4MpSecret && truthy(env.GA4_MP_ENABLED)
  )

  return {
    enabled,
    isTestPaymentMode,
    ga4MeasurementId,
    gtmId,
    gtmManagesGa4,
    metaPixelId,
    metaPixelEnabled,
    metaCapiEnabled,
    metaCapiPiiEnabled,
    metaCapiTestEventCode,
    allowMetaTestEventInTestMode,
    ga4MpEnabled,
  }
}

export function shouldLoadDirectGa4Script(cfg: ExternalTrackingConfig): boolean {
  return Boolean(cfg.ga4MeasurementId && !cfg.gtmManagesGa4)
}
