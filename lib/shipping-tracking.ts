export type SupportedCarrierKey =
  | 'cj'
  | 'hanjin'
  | 'lotte'
  | 'epost'
  | 'logen'
  | 'kdexp'

export interface CarrierTrackingResolution {
  supported: boolean
  carrierKey: SupportedCarrierKey | null
  carrierName: string
  trackingNumber: string
  trackingUrl: string | null
  supportsAutoFill: boolean
}

const CARRIER_RULES: Array<{
  key: SupportedCarrierKey
  displayName: string
  aliases: string[]
  buildUrl: (cleanTrackingNumber: string) => string
}> = [
  {
    key: 'cj',
    displayName: 'CJ대한통운',
    aliases: ['cj대한통운', 'cj택배', '대한통운', 'cjlogistics', 'cj'],
    buildUrl: (num) => `https://trace.cjlogistics.com/next/tracking.html?wblNo=${encodeURIComponent(num)}`,
  },
  {
    key: 'hanjin',
    displayName: '한진택배',
    aliases: ['한진택배', '한진', 'hanjin'],
    buildUrl: (num) =>
      `https://www.hanjin.com/kor/CMS/DeliveryMgr/WaybillResult.do?mCode=MN038&schLang=KR&wblnumText2=${encodeURIComponent(num)}`,
  },
  {
    key: 'lotte',
    displayName: '롯데택배',
    aliases: ['롯데택배', '롯데글로벌로지스', '롯데', 'lotte', 'lotteglogis', '현대택배'],
    buildUrl: (num) =>
      `https://www.lotteglogis.com/home/reservation/tracking/linkView?InvNo=${encodeURIComponent(num)}`,
  },
  {
    key: 'epost',
    displayName: '우체국택배',
    aliases: ['우체국택배', '우체국', '우편', 'epost'],
    buildUrl: (num) =>
      `https://service.epost.go.kr/trace.RetrieveDomRigiTraceList.comm?sid1=${encodeURIComponent(num)}`,
  },
  {
    key: 'logen',
    displayName: '로젠택배',
    aliases: ['로젠택배', '로젠', 'ilogen', 'logen'],
    buildUrl: (num) => `https://www.ilogen.com/web/personal/trace/${encodeURIComponent(num)}`,
  },
  {
    key: 'kdexp',
    displayName: '경동택배',
    aliases: ['경동택배', '경동', 'kdexp'],
    buildUrl: (num) =>
      `https://kdexp.com/service/delivery/etc/delivery.do?barcode=${encodeURIComponent(num)}`,
  },
]

export function normalizeTrackingNumber(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/[\s-]+/g, '')
}

export function resolveCarrierTrackingInfo(
  courier: string | null | undefined,
  trackingNumber: string | null | undefined
): CarrierTrackingResolution {
  const rawCourier = String(courier || '').trim()
  const rawTracking = String(trackingNumber || '').trim()
  const cleanTracking = normalizeTrackingNumber(rawTracking)
  const normalizedCourier = rawCourier.toLowerCase().replace(/\s+/g, '')

  if (!rawCourier || !cleanTracking) {
    return {
      supported: false,
      carrierKey: null,
      carrierName: rawCourier,
      trackingNumber: rawTracking,
      trackingUrl: null,
      supportsAutoFill: false,
    }
  }

  for (const rule of CARRIER_RULES) {
    const matched = rule.aliases.some(
      (alias) => normalizedCourier === alias || normalizedCourier.includes(alias)
    )
    if (matched) {
      return {
        supported: true,
        carrierKey: rule.key,
        carrierName: rawCourier,
        trackingNumber: rawTracking,
        trackingUrl: rule.buildUrl(cleanTracking),
        supportsAutoFill: true,
      }
    }
  }

  return {
    supported: false,
    carrierKey: null,
    carrierName: rawCourier,
    trackingNumber: rawTracking,
    trackingUrl: null,
    supportsAutoFill: false,
  }
}

export function canShowTrackingAction(
  shippingStatus: string | null | undefined,
  courier: string | null | undefined,
  trackingNumber: string | null | undefined
): boolean {
  if (shippingStatus !== 'shipped' && shippingStatus !== 'delivered') {
    return false
  }
  return resolveCarrierTrackingInfo(courier, trackingNumber).supported
}

export function translateShippingStatusLabel(
  shippingStatus: string | null | undefined,
  paymentStatus: string | null | undefined
): string {
  if (shippingStatus === 'delivered') return '배송완료'
  if (shippingStatus === 'shipped') return '배송중'
  if (shippingStatus === 'preparing') return '배송 준비중'
  return paymentStatus === '결제완료' ? '배송 대기' : '입금/결제 확인 후 발송'
}
