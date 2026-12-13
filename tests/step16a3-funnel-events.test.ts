import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  CLIENT_ALLOWED_FUNNEL_EVENTS,
  buildFunnelDedupKeyPure,
  resolveFunnelChannelAndLumoraPure,
  sanitizeFunnelPathPure,
} from '../lib/marketing-funnel'
import {
  isMarketingFunnelEnabled,
  recordMarketingFunnelEventSafe,
  recordPurchaseCompleteFunnelEventSafe,
} from '../lib/server/marketing-funnel-service'

async function runTest(name: string, fn: () => void | Promise<void>) {
  try {
    await fn()
    console.log(`PASS: ${name}`)
  } catch (err) {
    console.error(`FAIL: ${name}`)
    throw err
  }
}

async function main() {
  // 1. 루모라 유입 식별 및 CRM 채널 정규화 (STEP 19-B: 공식 12종 무료 테스트 허용 목록 + test_result만 인정)
  await runTest('1. 루모라 유입(공식 12종 무료 테스트·블로그·무료 전자책·비공식 키 차단)을 정확히 분류한다', () => {
    const byTest = resolveFunnelChannelAndLumoraPure({
      utmSource: 'lumora',
      utmMedium: 'test_result',
      utmCampaign: 'love_test_cta',
      utmContent: 'love-code',
    })
    assert.equal(byTest.sourceChannel, 'lumora')
    assert.equal(byTest.lumoraTestKey, 'love-code')

    // 비공식 테스트 키 차단 확인
    const unofficialTest = resolveFunnelChannelAndLumoraPure({
      utmSource: 'lumora',
      utmMedium: 'test_result',
      utmCampaign: 'test_cta',
      utmContent: 'unofficial-random-key',
    })
    assert.equal(unofficialTest.sourceChannel, 'lumora')
    assert.equal(unofficialTest.lumoraTestKey, null)

    const byBlog = resolveFunnelChannelAndLumoraPure({
      utmSource: 'lumora',
      utmMedium: 'blog',
      utmCampaign: 'blog_reunion_guide',
      utmContent: 'why-reunion-feels-anxious',
    })
    assert.equal(byBlog.sourceChannel, 'lumora')
    assert.equal(byBlog.lumoraTestKey, null)

    const byLeadMagnet = resolveFunnelChannelAndLumoraPure({
      utmSource: 'lumora',
      utmMedium: 'blog',
      utmCampaign: 'lead_magnet_love_pdf',
      utmContent: 'love-pattern-post',
    })
    assert.equal(byLeadMagnet.sourceChannel, 'lumora')
    assert.equal(byLeadMagnet.lumoraTestKey, null)

    const byReferer = resolveFunnelChannelAndLumoraPure({
      referrerHost: 'www.lumoracode.kr',
      utmMedium: 'test_result',
      utmContent: 'aura-code',
    })
    assert.equal(byReferer.sourceChannel, 'lumora')
    assert.equal(byReferer.lumoraTestKey, 'aura-code')

    const byReferral = resolveFunnelChannelAndLumoraPure({
      referralCode: 'BDH001',
    })
    assert.equal(byReferral.sourceChannel, 'referral')
    assert.equal(byReferral.lumoraTestKey, null)

    const direct = resolveFunnelChannelAndLumoraPure({})
    assert.equal(direct.sourceChannel, 'direct')
  })

  // 2. 경로 정제 (개인정보·쿼리스트링 제거)
  await runTest('2. 퍼널 경로에서 쿼리스트링·개인정보 파라미터·해시를 안전하게 제거한다', () => {
    assert.equal(
      sanitizeFunnelPathPure('/birok/why-love-keeps-missing?email=test@a.com&phone=01012345678#sec'),
      '/birok/why-love-keeps-missing'
    )
    assert.equal(sanitizeFunnelPathPure('javascript:alert(1)'), '/')
  })

  // 3. 중복 이벤트 방지 멱등 키
  await runTest('3. 구매 완료는 주문 ID 기준 영구 1회, 조회·클릭 이벤트는 시간 버킷으로 중복을 방지한다', () => {
    const T0 = Date.parse('2026-12-14T00:00:00Z')
    const pKey1 = buildFunnelDedupKeyPure({
      eventType: 'purchase_complete',
      visitorHash: 'v1',
      orderId: 'order-123',
      nowMs: T0,
    })
    const pKey2 = buildFunnelDedupKeyPure({
      eventType: 'purchase_complete',
      visitorHash: 'v2',
      orderId: 'order-123',
      nowMs: T0 + 3_600_000,
    })
    assert.equal(pKey1, 'purchase:order-123')
    assert.equal(pKey1, pKey2)

    // 10분 내 동일 조회 이벤트는 같은 dedupKey
    const vKey1 = buildFunnelDedupKeyPure({
      eventType: 'content_view',
      visitorHash: 'visitor-hash-aaa',
      contentSlug: 'why-love-keeps-missing',
      nowMs: T0,
    })
    const vKey2 = buildFunnelDedupKeyPure({
      eventType: 'content_view',
      visitorHash: 'visitor-hash-aaa',
      contentSlug: 'why-love-keeps-missing',
      nowMs: T0 + 2 * 60_000,
    })
    assert.equal(vKey1, vKey2)

    // 11분 뒤 조회 이벤트는 다른 dedupKey
    const vKey3 = buildFunnelDedupKeyPure({
      eventType: 'content_view',
      visitorHash: 'visitor-hash-aaa',
      contentSlug: 'why-love-keeps-missing',
      nowMs: T0 + 11 * 60_000,
    })
    assert.notEqual(vKey1, vKey3)
  })

  // 4. 클라이언트 공개 API에서 purchase_complete 위조 차단
  await runTest('4. 클라이언트 허용 이벤트 6종에 purchase_complete가 포함되지 않아 위조를 원천 차단한다', () => {
    assert.equal(CLIENT_ALLOWED_FUNNEL_EVENTS.size, 6)
    assert.equal((CLIENT_ALLOWED_FUNNEL_EVENTS as Set<string>).has('purchase_complete'), false)
  })

  // 5. 테스트 주문 구매 완료 이벤트 자동 제외
  await runTest('5. 테스트 주문(isTestOrder: true)은 구매 완료 퍼널 이벤트에서 즉시 제외된다', async () => {
    const res = await recordPurchaseCompleteFunnelEventSafe({
      orderId: '00000000-0000-0000-0000-000000000099',
      isTestOrder: true,
    })
    assert.equal(res.recorded, false)
  })

  // 6. 034 SQL 정적 검증 (독립 1개 테이블 · PII 없음 · RLS · CTA 관리자 테이블 미생성)
  await runTest('6. 034 SQL이 marketing_funnel_events 1개 독립 테이블만 생성하고 PII 미저장·RLS·기존 테이블 무변경을 충족한다', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261214_034_marketing_funnel_events.sql'
    )
    const sql = fs.readFileSync(sqlPath, 'utf8')

    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.marketing_funnel_events'))
    assert.equal(sql.includes('marketing_cta_settings'), false)
    assert.ok(sql.includes('uq_marketing_funnel_events_brand_dedup'))
    assert.ok(sql.includes('ALTER TABLE public.marketing_funnel_events ENABLE ROW LEVEL SECURITY;'))
    assert.ok(sql.includes('REVOKE ALL ON TABLE public.marketing_funnel_events FROM PUBLIC, anon, authenticated;'))
    assert.ok(sql.includes('GRANT ALL ON TABLE public.marketing_funnel_events TO service_role;'))

    // 개인정보 컬럼 미포함 확인
    assert.equal(/\b(email|phone|customer_name|resident_number)\b/i.test(sql), false)
    // 기존 핵심 테이블 변경 금지 확인
    assert.equal(
      /ALTER TABLE\s+public\.(orders|payments|products|profiles|crm_|newsletter_|affiliate_)/i.test(sql),
      false
    )
  })

  // 7. 제외 범위 준수 및 이벤트 수집 기본 OFF 안전 스위치 확인
  await runTest('7. CTA 관리자 화면이 미생성 상태이며 운영 이벤트 수집 안전 스위치가 기본 OFF로 유지된다', async () => {
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'app/admin/(dashboard)/cta')), false)
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'app/api/admin/cta')), false)
    assert.equal(isMarketingFunnelEnabled(), false)

    const offRes = await recordMarketingFunnelEventSafe({
      eventType: 'content_view',
      visitorSeed: 'test-visitor',
      path: '/birok/why-love-keeps-missing',
    })
    assert.equal(offRes.recorded, false)
    assert.equal(offRes.disabled, true)
  })

  console.log('ALL STEP 16-A-3 FUNNEL EVENT TESTS PASSED (7/7)')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
