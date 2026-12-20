import assert from 'node:assert/strict'
import { getExternalTrackingConfig, shouldLoadDirectGa4Script } from '../lib/tracking/config'
import {
  buildGa4AllowlistedPayload,
  buildMetaAllowlistedPayload,
  isSensitivePixelBlockedPath,
  sanitizeUrlForExternal,
  toNeutralExternalProductId,
} from '../lib/tracking/privacy'
import { buildPurchaseEventId } from '../lib/tracking/event-id'
import {
  __resetServerDedupForTests,
  sendGa4RefundSafe,
  sendMetaCapiPurchaseSafe,
} from '../lib/server/external-tracking-service'

async function main() {
  // 1. Default OFF when env vars are unset + existing GA4 continuity preserved
  const offCfg = getExternalTrackingConfig({})
  assert.equal(offCfg.enabled, false)
  assert.equal(offCfg.metaPixelEnabled, false)
  assert.equal(offCfg.metaCapiEnabled, false)
  assert.equal(offCfg.metaCapiPiiEnabled, false)
  assert.equal(offCfg.ga4MpEnabled, false)
  assert.equal(shouldLoadDirectGa4Script(offCfg), true)
  console.log('[PASS] 1. 환경변수 미설정 시 외부 추적 자동 비활성화 + 기존 GA4 연속성 유지')

  // 2. GTM <-> GA4 duplicate prevention
  const gtmCfg = getExternalTrackingConfig({
    NEXT_PUBLIC_TRACKING_ENABLED: 'true',
    NEXT_PUBLIC_GTM_ID: 'GTM-TEST123',
    NEXT_PUBLIC_GTM_MANAGES_GA4: 'true',
  })
  assert.equal(shouldLoadDirectGa4Script(gtmCfg), false)
  console.log('[PASS] 2. GTM이 GA4 관리 시 직접 gtag 중복 로드 방지')

  // 3. Neutral product ID & sensitive path & URL sanitization
  assert.equal(toNeutralExternalProductId('love-secret'), 'BDH-EBK-002')
  assert.equal(toNeutralExternalProductId('reunion-secret'), 'BDH-EBK-004')
  assert.equal(toNeutralExternalProductId('baekdohwa-report'), 'BDH-RPT-001')
  assert.equal(toNeutralExternalProductId('custom-saju-reading'), 'BDH-ITEM-DIGITAL')
  assert.equal(isSensitivePixelBlockedPath('/counseling'), true)
  assert.equal(isSensitivePixelBlockedPath('/mypage/orders'), true)
  assert.equal(isSensitivePixelBlockedPath('/admin/marketing'), true)
  assert.equal(isSensitivePixelBlockedPath('/reports/baekdohwa-report'), false)

  const cleanUrl = sanitizeUrlForExternal(
    'https://www.baekdohwa.com/reports/baekdohwa-report?utm_source=threads&birth=19900101&saju=wood&email=test@example.com&answers=abc'
  )
  assert.equal(cleanUrl, 'https://www.baekdohwa.com/reports/baekdohwa-report?utm_source=threads')
  assert.equal(
    sanitizeUrlForExternal('https://www.baekdohwa.com/mypage/orders?email=a@b.com'),
    'https://www.baekdohwa.com/restricted'
  )

  const metaP = buildMetaAllowlistedPayload({ productId: 'reunion-secret', amount: 29000 })
  assert.deepEqual(metaP.content_ids, ['BDH-EBK-004'])
  assert.equal(metaP.currency, 'KRW')
  const ga4P = buildGa4AllowlistedPayload({ productId: 'love-secret', amount: 19000, orderId: 'ORD-1' })
  assert.equal(ga4P.items[0].item_id, 'BDH-EBK-002')
  assert.equal(ga4P.transaction_id, 'ORD-1')
  console.log('[PASS] 3. 민감 상품 slug 중립 치환·민감 페이지 차단·URL 민감정보 제거')

  // 4. Server Meta CAPI: consent denied / test order blocked / PII default OFF / dedup
  const liveEnv = {
    NEXT_PUBLIC_TRACKING_ENABLED: 'true',
    NEXT_PUBLIC_META_PIXEL_ID: '1234567890',
    META_CAPI_ENABLED: 'true',
    META_CAPI_ACCESS_TOKEN: 'dummy-token-for-unit-test',
    GA4_MP_ENABLED: 'true',
    GA4_MEASUREMENT_PROTOCOL_SECRET: 'dummy-secret-for-unit-test',
  }

  __resetServerDedupForTests()
  const denied = await sendMetaCapiPurchaseSafe({
    orderId: 'ORD-DENIED',
    productId: 'love-secret',
    amount: 29000,
    hasAdConsent: false,
    env: liveEnv,
  })
  assert.equal(denied.sent, false)
  assert.equal(denied.skippedReason, 'consent_denied')

  const testOrd = await sendMetaCapiPurchaseSafe({
    orderId: 'ORD-TEST',
    productId: 'love-secret',
    amount: 29000,
    isTestOrder: true,
    hasAdConsent: true,
    env: liveEnv,
  })
  assert.equal(testOrd.sent, false)
  assert.equal(testOrd.skippedReason, 'test_order_blocked')

  let capturedMetaBody: Record<string, unknown> | null = null
  const okFetch = (async (_url: unknown, init?: RequestInit) => {
    capturedMetaBody = JSON.parse(String(init?.body || '{}'))
    return new Response(JSON.stringify({ events_received: 1 }), { status: 200 })
  }) as typeof fetch

  const first = await sendMetaCapiPurchaseSafe({
    orderId: 'ORD-100',
    productId: 'baekdohwa-report',
    amount: 49000,
    hasAdConsent: true,
    buyerEmail: 'user@example.com',
    buyerPhone: '010-1234-5678',
    eventSourceUrl: 'https://www.baekdohwa.com/checkout/success?birth=19920101&utm_source=threads',
    fetchImpl: okFetch,
    env: liveEnv,
  })
  assert.equal(first.sent, true)
  assert.equal(first.eventId, buildPurchaseEventId('ORD-100'))
  assert.ok(capturedMetaBody)
  const ev0 = (capturedMetaBody as unknown as { data: Array<Record<string, unknown>> }).data[0]
  assert.equal(ev0.event_name, 'Purchase')
  assert.equal(ev0.event_id, 'order_ORD-100')
  assert.equal(ev0.event_source_url, 'https://www.baekdohwa.com/checkout/success?utm_source=threads')
  // PII hash must NOT be sent when META_CAPI_PII_ENABLED is unset/false
  assert.equal('em' in (ev0.user_data as Record<string, unknown>), false)
  assert.equal('ph' in (ev0.user_data as Record<string, unknown>), false)

  // Duplicate order_ORD-100 blocked on server
  const dup = await sendMetaCapiPurchaseSafe({
    orderId: 'ORD-100',
    productId: 'baekdohwa-report',
    amount: 49000,
    hasAdConsent: true,
    fetchImpl: okFetch,
    env: liveEnv,
  })
  assert.equal(dup.sent, false)
  assert.equal(dup.skippedReason, 'server_duplicate_blocked')
  console.log('[PASS] 4. 동의 거부·테스트 주문 차단·PII 기본 OFF·서버 중복 제거')

  // 5. Upstream failure isolation (retries once, never throws)
  const failFetch = (async () => {
    throw new Error('network down')
  }) as unknown as typeof fetch
  const failed = await sendMetaCapiPurchaseSafe({
    orderId: 'ORD-FAIL-1',
    productId: 'abundance-report',
    amount: 39000,
    hasAdConsent: true,
    fetchImpl: failFetch,
    env: liveEnv,
  })
  assert.equal(failed.sent, false)
  assert.equal(failed.attempts, 2)
  assert.equal(failed.skippedReason, 'upstream_failed')
  console.log('[PASS] 5. 외부 전송 장애 시 1회 재시도 후 예외 격리(결제 무영향)')

  // 6. GA4 official refund Measurement Protocol event
  let capturedGa4: Record<string, unknown> | null = null
  const ga4Fetch = (async (_url: unknown, init?: RequestInit) => {
    capturedGa4 = JSON.parse(String(init?.body || '{}'))
    return new Response(null, { status: 204 })
  }) as typeof fetch
  const ref = await sendGa4RefundSafe({
    orderId: 'ORD-100',
    refundAmount: 49000,
    productId: 'baekdohwa-report',
    clientId: '12345.67890',
    fetchImpl: ga4Fetch,
    env: liveEnv,
  })
  assert.equal(ref.sent, true)
  assert.ok(capturedGa4)
  const gEv = (capturedGa4 as unknown as { events: Array<{ name: string; params: Record<string, unknown> }> }).events[0]
  assert.equal(gEv.name, 'refund')
  assert.equal(gEv.params.transaction_id, 'ORD-100')
  assert.equal(gEv.params.currency, 'KRW')
  assert.equal(gEv.params.value, 49000)
  console.log('[PASS] 6. GA4 공식 refund Measurement Protocol 규격 검증')

  // 7. 동의 undefined/null/false 전면 차단 + 테스트 모드 격리 샌드박스 검증
  const undefConsent = await sendMetaCapiPurchaseSafe({
    orderId: 'ORD-UNDEF',
    productId: 'love-secret',
    amount: 29000,
    hasAdConsent: undefined,
    env: liveEnv,
  })
  assert.equal(undefConsent.sent, false)
  assert.equal(undefConsent.skippedReason, 'consent_denied')

  const nullConsent = await sendMetaCapiPurchaseSafe({
    orderId: 'ORD-NULL',
    productId: 'love-secret',
    amount: 29000,
    hasAdConsent: null,
    env: liveEnv,
  })
  assert.equal(nullConsent.sent, false)
  assert.equal(nullConsent.skippedReason, 'consent_denied')

  // 테스트 결제 모드에서 test_event_code 허용 플래그가 없으면 완전 차단
  const testModeBlocked = await sendMetaCapiPurchaseSafe({
    orderId: 'ORD-TESTMODE-BLOCKED',
    productId: 'love-secret',
    amount: 29000,
    hasAdConsent: true,
    env: { ...liveEnv, PORTONE_TEST_MODE: 'true', META_CAPI_TEST_EVENT_CODE: 'TEST12345' },
  })
  assert.equal(testModeBlocked.sent, false)
  assert.equal(testModeBlocked.skippedReason, 'capi_disabled')

  // 테스트 결제 모드 + test_event_code + 명시적 허용 시에만 test_event_code 포함 전송
  let capturedTestSandbox: Record<string, unknown> | null = null
  const sandboxFetch = (async (_url: unknown, init?: RequestInit) => {
    capturedTestSandbox = JSON.parse(String(init?.body || '{}'))
    return new Response(JSON.stringify({ events_received: 1 }), { status: 200 })
  }) as typeof fetch
  const testModeSandbox = await sendMetaCapiPurchaseSafe({
    orderId: 'ORD-TESTMODE-SANDBOX',
    productId: 'love-secret',
    amount: 29000,
    isTestOrder: true,
    hasAdConsent: true,
    fetchImpl: sandboxFetch,
    env: {
      ...liveEnv,
      PORTONE_TEST_MODE: 'true',
      META_CAPI_TEST_EVENT_CODE: 'TEST12345',
      META_CAPI_ALLOW_TEST_EVENT_IN_TEST_MODE: 'true',
    },
  })
  assert.equal(testModeSandbox.sent, true)
  assert.ok(capturedTestSandbox)
  assert.equal((capturedTestSandbox as Record<string, unknown>).test_event_code, 'TEST12345')
  console.log('[PASS] 7. 동의 undefined/null 전면 차단 및 Meta 테스트 이벤트 샌드박스 분리 검증')

  // 8. GA4 refund 1회 재시도 및 예외 격리 검증
  let refundCalls = 0
  const flakyRefundFetch = (async () => {
    refundCalls += 1
    if (refundCalls === 1) throw new Error('temporary network error')
    return new Response(null, { status: 204 })
  }) as unknown as typeof fetch
  const refRetry = await sendGa4RefundSafe({
    orderId: 'ORD-RETRY-1',
    refundAmount: 15000,
    productId: 'love-secret',
    fetchImpl: flakyRefundFetch,
    env: liveEnv,
  })
  assert.equal(refRetry.sent, true)
  assert.equal(refRetry.attempts, 2)
  console.log('[PASS] 8. GA4 refund 일시 장애 시 1회 재시도 및 예외 격리 검증')

  console.log('\nSUMMARY: 8/8 STEP 01-B-FINAL TESTS PASSED')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
