'use client'

import { useState } from 'react'
import { Copy, CheckCircle2, Truck, ExternalLink } from 'lucide-react'
import { copyTextToClipboard } from '@/lib/client/copy-text'
import {
  canShowTrackingAction,
  resolveCarrierTrackingInfo,
  translateShippingStatusLabel,
} from '@/lib/shipping-tracking'

interface ShippingTrackingBoxProps {
  shippingStatus?: string | null
  paymentStatus?: string | null
  shippingFee?: number | null
  courier?: string | null
  trackingNumber?: string | null
  receiverName?: string | null
  zipcode?: string | null
  address?: string | null
  detailAddress?: string | null
}

export default function ShippingTrackingBox({
  shippingStatus,
  paymentStatus,
  shippingFee,
  courier,
  trackingNumber,
  receiverName,
  zipcode,
  address,
  detailAddress,
}: ShippingTrackingBoxProps) {
  const [copiedTracking, setCopiedTracking] = useState(false)

  const statusLabel = translateShippingStatusLabel(shippingStatus, paymentStatus)
  const trackingInfo = resolveCarrierTrackingInfo(courier, trackingNumber)
  const showTrackingLink = canShowTrackingAction(shippingStatus, courier, trackingNumber)
  const cleanCourier = String(courier || '').trim()
  const cleanTracking = String(trackingNumber || '').trim()

  const handleCopyTracking = async () => {
    if (!cleanTracking) return
    const ok = await copyTextToClipboard(cleanTracking)
    if (ok) {
      setCopiedTracking(true)
      window.setTimeout(() => setCopiedTracking(false), 2000)
    }
  }

  return (
    <div className="p-4 rounded-xl bg-[#F7F1E5] border border-[#D8C7AE] space-y-2.5 text-xs text-[#4A2E23]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-[#3B151E] flex items-center gap-1.5">
          <Truck className="w-4 h-4 text-[#6B1D2F] shrink-0" />
          <span>실물 배송 정보</span>
        </span>
        <span className="px-2.5 py-0.5 rounded-full bg-[#FFFDF8] border border-[#D8C7AE] text-[#6B1D2F] font-bold">
          {statusLabel}
        </span>
      </div>

      <p className="text-[#5C473D]">
        배송비:{' '}
        {Number(shippingFee || 0) === 0
          ? '무료 배송'
          : `₩${Number(shippingFee || 0).toLocaleString()}`}
      </p>

      {cleanCourier && cleanTracking && (
        <div className="p-3 rounded-xl bg-[#FFFDF8] border border-[#D8C7AE] space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[#5C473D]">
              택배사: <strong className="text-[#2B1D1A]">{cleanCourier}</strong>
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[#5C473D]">
              송장번호: <strong className="font-mono text-[#2B1D1A] select-all">{cleanTracking}</strong>
            </span>
            <button
              type="button"
              onClick={handleCopyTracking}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAF5EC] border border-[#C7A97A] text-[#6B1D2F] text-[11px] font-bold hover:bg-[#F3EAD9] transition-colors shrink-0"
            >
              {copiedTracking ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedTracking ? '복사됨' : '송장번호 복사'}</span>
            </button>
          </div>

          {copiedTracking && (
            <p className="text-[11px] font-semibold text-[#6B1D2F]">
              송장번호가 복사되었습니다.
            </p>
          )}

          {showTrackingLink && trackingInfo.trackingUrl && (
            <div className="pt-1 space-y-1.5">
              <a
                href={trackingInfo.trackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#6B1D2F] hover:bg-[#551423] text-[#FAF5EC] text-xs font-bold border border-[#C7A97A] transition-colors"
              >
                <Truck className="w-3.5 h-3.5 shrink-0" />
                <span>배송조회 바로가기</span>
                <ExternalLink className="w-3 h-3 shrink-0 opacity-85" />
              </a>
              <p className="text-[11px] text-[#6B584E] leading-relaxed break-keep">
                택배사 홈페이지에서 실시간 배송 현황을 확인하실 수 있습니다.
              </p>
            </div>
          )}
        </div>
      )}

      {address && (
        <p className="text-[#5C473D] leading-relaxed break-keep">
          배송지: {receiverName ? `${receiverName} / ` : ''}
          {zipcode ? `(${zipcode}) ` : ''}
          {address} {detailAddress || ''}
        </p>
      )}
    </div>
  )
}
