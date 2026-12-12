export const NEWSLETTER_BRAND = {
  koName: '백도화의 비밀편지',
  enBadge: 'BAEKDOHWA LETTER',
  headline: '나를 이해하고, 사랑의 방향을 다시 쓰는 시간.',
  description:
    '사랑과 관계에 관한 이야기, 나를 발견하는 작은 지혜, 백도화의 새로운 콘텐츠와 특별한 혜택을 전해드립니다.',
  ctaLabel: '비밀편지 구독하기',
  subNotice: '언제든 구독을 해지하실 수 있습니다.',
  senderNameDefault: '백도화의 비밀편지',
  senderOrgInfo: '백도화 매력학당 | 문의: buzasun@naver.com | https://www.baekdohwa.com',
} as const

export type NewsletterSubscriberStatus =
  | 'pending_confirmation'
  | 'active'
  | 'unsubscribed'
  | 'bounced'
  | 'complained'

export const NEWSLETTER_SUBSCRIBER_STATUS_LABELS: Record<NewsletterSubscriberStatus, string> = {
  pending_confirmation: '이메일 확인 대기',
  active: '활성 구독',
  unsubscribed: '수신 철회',
  bounced: '반송 차단',
  complained: '스팸 신고 차단',
}

export type NewsletterCampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'sending'
  | 'paused'
  | 'sent'
  | 'cancelled'

export const NEWSLETTER_CAMPAIGN_STATUS_LABELS: Record<NewsletterCampaignStatus, string> = {
  draft: '임시 저장',
  scheduled: '예약 대기',
  sending: '발송 중',
  paused: '발송 중단',
  sent: '발송 완료',
  cancelled: '예약 취소',
}

export type NewsletterPresetKey =
  | 'secret_letter'
  | 'new_product'
  | 'special_offer'
  | 'free_content'
  | 'welcome_letter'

export type NewsletterBlockType =
  | 'heading'
  | 'paragraph'
  | 'image'
  | 'quote'
  | 'cta'
  | 'product'
  | 'divider'

export interface NewsletterBlock {
  id: string
  type: NewsletterBlockType
  // heading
  eyebrow?: string
  title?: string
  subtitle?: string
  // paragraph
  text?: string
  // image
  imageUrl?: string
  imageAlt?: string
  imageLink?: string
  imageCaption?: string
  // quote
  quoteText?: string
  quoteAuthor?: string
  // cta
  ctaLabel?: string
  ctaUrl?: string
  ctaBgColor?: string
  ctaTextColor?: string
  // product
  productId?: string
  productName?: string
  productPriceText?: string
  productSummary?: string
  productImageUrl?: string
  productImageAlt?: string
  productUrl?: string
  productCtaLabel?: string
  // divider
  dividerSpacing?: 'sm' | 'md' | 'lg'
}

export interface NewsletterTheme {
  outerBgColor: string
  cardBgColor: string
  headerBgColor: string
  headerTextColor: string
  titleColor: string
  bodyColor: string
  accentGoldColor: string
  ctaBgColor: string
  ctaTextColor: string
  dividerColor: string
  bannerImageUrl: string
  bannerImageAlt: string
  heroImageUrl: string
  heroImageAlt: string
  heroImageLink: string
  contentPadding: 'compact' | 'normal' | 'spacious'
}

export const ROYAL_REVERIE_DEFAULT_THEME: NewsletterTheme = {
  outerBgColor: '#F3ECE2',
  cardBgColor: '#FFFDF8',
  headerBgColor: '#2B1322',
  headerTextColor: '#F8EFE3',
  titleColor: '#2E1523',
  bodyColor: '#3F2D34',
  accentGoldColor: '#C7A97A',
  ctaBgColor: '#6E2334',
  ctaTextColor: '#FAF5EC',
  dividerColor: '#E5D8C6',
  bannerImageUrl: '',
  bannerImageAlt: '백도화의 비밀편지 상단 아트워크',
  heroImageUrl: '',
  heroImageAlt: '이번 호 백도화의 비밀편지 대표 이미지',
  heroImageLink: '',
  contentPadding: 'normal',
}

export interface NewsletterPresetTemplate {
  key: NewsletterPresetKey
  name: string
  badge: string
  description: string
  defaultSubject: string
  defaultPreheader: string
  theme: NewsletterTheme
  blocks: NewsletterBlock[]
}

export const DEFAULT_NEWSLETTER_PRESETS: NewsletterPresetTemplate[] = [
  {
    key: 'secret_letter',
    name: '비밀편지 기본형',
    badge: '감성 칼럼',
    description: '관계와 자기이해 에세이, 대표 아트워크와 잔잔한 인용문으로 구성한 매거진 기본형',
    defaultSubject: '오늘 밤, 당신의 사랑이 조금 더 단단해지는 이야기',
    defaultPreheader: '나를 이해하고 사랑의 방향을 다시 쓰는 백도화의 비밀편지입니다.',
    theme: { ...ROYAL_REVERIE_DEFAULT_THEME },
    blocks: [
      {
        id: 'b-head-1',
        type: 'heading',
        eyebrow: 'BAEKDOHWA LETTER',
        title: '사랑이 어긋나는 순간, 먼저 들여다보아야 할 마음',
        subtitle: '관계를 바꾸려 애쓰기 전에 나의 결을 읽는 작은 시간',
      },
      {
        id: 'b-para-1',
        type: 'paragraph',
        text: '안녕하세요, 백도화입니다.\n\n같은 패턴의 연애가 반복될 때 우리는 종종 상대를 탓하거나 스스로를 다그치곤 합니다. 하지만 마음의 방향은 억지로 꺾는 것이 아니라, 내가 어떤 온도의 사랑을 원하는지 알아차리는 순간부터 조용히 달라집니다.',
      },
      {
        id: 'b-quote-1',
        type: 'quote',
        quoteText: '숙명은 주어지지만, 운명은 선택하는 것이다. 나를 읽고, 사랑의 방향을 다시 쓰다.',
        quoteAuthor: '백도화 매력학당',
      },
      {
        id: 'b-divider-1',
        type: 'divider',
        dividerSpacing: 'md',
      },
      {
        id: 'b-cta-1',
        type: 'cta',
        ctaLabel: '백도화 비록에서 전체 이야기 읽기',
        ctaUrl: 'https://www.baekdohwa.com/birok',
      },
    ],
  },
  {
    key: 'new_product',
    name: '신상품 소개형',
    badge: '신규 출시',
    description: '신규 전자책·선천코드 리포트 소개와 상품 추천 카드를 담은 매거진형',
    defaultSubject: '새롭게 문을 연 백도화의 기록을 가장 먼저 전해드립니다',
    defaultPreheader: '새로운 전자책과 선천코드 리포트 소식을 확인해 보세요.',
    theme: {
      ...ROYAL_REVERIE_DEFAULT_THEME,
      headerBgColor: '#26101E',
    },
    blocks: [
      {
        id: 'b-np-head',
        type: 'heading',
        eyebrow: 'NEW EDITION',
        title: '오래 기다려 주신 새로운 비법서를 공개합니다',
        subtitle: '나만의 매력과 관계의 흐름을 깊이 읽어내는 시간',
      },
      {
        id: 'b-np-para',
        type: 'paragraph',
        text: '많은 분이 요청해 주셨던 새로운 기록을 정성껏 다듬어 선보입니다.\n대표 이미지를 직접 업로드하고 아래 상품 추천 카드에서 등록된 상품을 선택하면 상품명·이미지·가격·링크가 자동으로 채워집니다.',
      },
      {
        id: 'b-np-prod',
        type: 'product',
        productName: '백도화 대표 상품 (편집기에서 상품을 선택하세요)',
        productPriceText: '판매가 자동 연동',
        productSummary: '편집기의 상품 불러오기 기능으로 실제 상품 정보와 이미지를 연결할 수 있습니다.',
        productImageUrl: '',
        productImageAlt: '추천 상품 대표 이미지',
        productUrl: 'https://www.baekdohwa.com/shop',
        productCtaLabel: '자세히 보러가기',
      },
    ],
  },
  {
    key: 'special_offer',
    name: '특별 혜택형',
    badge: '이벤트·혜택',
    description: '비밀편지 구독자 전용 이벤트, 할인 소식, 쿠폰 안내에 적합한 매거진형',
    defaultSubject: '비밀편지 구독자님께만 조용히 건네는 특별한 초대',
    defaultPreheader: '기간 한정 혜택과 비밀상점 소식을 확인해 보세요.',
    theme: {
      ...ROYAL_REVERIE_DEFAULT_THEME,
      headerBgColor: '#361322',
      ctaBgColor: '#7A1E33',
    },
    blocks: [
      {
        id: 'b-so-head',
        type: 'heading',
        eyebrow: 'PRIVATE INVITATION',
        title: '비밀편지 구독자님을 위한 기간 한정 혜택',
        subtitle: '혜택 내용과 사용 기간을 아래 본문에 자유롭게 입력해 주세요.',
      },
      {
        id: 'b-so-para',
        type: 'paragraph',
        text: '백도화의 비밀편지를 아껴 주시는 구독자님께 감사의 마음을 담아 특별한 혜택을 준비했습니다.\n\n• 혜택 안내: (예: 전 상품 할인 또는 쿠폰 혜택)\n• 사용 기간: (예: 2026년 ○월 ○일까지)\n• 사용 방법: 결제 페이지에서 보유 쿠폰 선택 또는 코드 입력',
      },
      {
        id: 'b-so-cta',
        type: 'cta',
        ctaLabel: '비밀상점 바로가기',
        ctaUrl: 'https://www.baekdohwa.com/shop',
      },
    ],
  },
  {
    key: 'free_content',
    name: '무료 콘텐츠형',
    badge: '워크북·테스트',
    description: '무료 테스트, 자기성찰 워크북, 오행 카드 등 선물형 콘텐츠 안내',
    defaultSubject: '지금 내 마음을 비추는 작은 거울, 무료 워크북을 보내드립니다',
    defaultPreheader: '가볍게 시작해 나를 깊이 알아가는 무료 콘텐츠를 만나보세요.',
    theme: {
      ...ROYAL_REVERIE_DEFAULT_THEME,
      headerBgColor: '#1E2A2B', // 옥빛 계열 포인트
      accentGoldColor: '#D2B589',
    },
    blocks: [
      {
        id: 'b-fc-head',
        type: 'heading',
        eyebrow: 'GIFT FOR YOU',
        title: '잠시 멈추어 나를 들여다보는 자기성찰 워크북',
        subtitle: '무료 테스트 · 오행 카드 · 마음의 기록',
      },
      {
        id: 'b-fc-para',
        type: 'paragraph',
        text: '바쁜 하루 속에서 내 감정이 어디로 흐르고 있는지 놓치기 쉽습니다.\n오늘 밤 5분만 시간을 내어 준비한 질문을 천천히 따라가 보세요.',
      },
      {
        id: 'b-fc-cta',
        type: 'cta',
        ctaLabel: '무료 콘텐츠 확인하기',
        ctaUrl: 'https://www.baekdohwa.com/birok',
      },
    ],
  },
  {
    key: 'welcome_letter',
    name: '신규 구독 환영형',
    badge: '구독 환영',
    description: '백도화의 비밀편지 구독 확인 완료 후 브랜드 소개와 주요 콘텐츠를 안내하는 환영 편지',
    defaultSubject: '백도화의 비밀편지에 오신 것을 환영합니다',
    defaultPreheader: '나를 이해하고 사랑의 방향을 다시 쓰는 시간이 시작됩니다.',
    theme: { ...ROYAL_REVERIE_DEFAULT_THEME },
    blocks: [
      {
        id: 'b-wl-head',
        type: 'heading',
        eyebrow: 'WELCOME TO BAEKDOHWA',
        title: '백도화의 비밀편지 구독을 진심으로 환영합니다',
        subtitle: '나를 이해하고, 사랑의 방향을 다시 쓰는 시간.',
      },
      {
        id: 'b-wl-para',
        type: 'paragraph',
        text: '귀한 발걸음으로 백도화의 비밀편지를 구독해 주셔서 감사합니다.\n\n앞으로 이곳에서는 사랑과 관계에 관한 깊은 이야기, 나를 발견하는 작은 지혜, 그리고 백도화의 새로운 콘텐츠와 특별한 혜택을 차분하고 정성스럽게 전해드리겠습니다.',
      },
      {
        id: 'b-wl-quote',
        type: 'quote',
        quoteText: '나를 온전히 이해할 때, 비로소 사랑의 방향도 선명해집니다.',
        quoteAuthor: '백도화',
      },
      {
        id: 'b-wl-cta',
        type: 'cta',
        ctaLabel: '백도화 주요 콘텐츠 둘러보기',
        ctaUrl: 'https://www.baekdohwa.com/shop',
      },
    ],
  },
]

export function getNewsletterPreset(key: string): NewsletterPresetTemplate {
  return (
    DEFAULT_NEWSLETTER_PRESETS.find((p) => p.key === key) || DEFAULT_NEWSLETTER_PRESETS[0]
  )
}

export function escapeHtml(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * 위험한 HTML 태그(<script>, <iframe>, <object>, on* 속성 등)를 제거하고 순수 텍스트로 정제한다.
 */
export function stripDangerousHtml(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, '')
    .replace(/javascript\s*:/gi, '')
}

/**
 * 안전한 http/https URL 또는 사이트 상대 경로만 허용한다 (javascript:, data: 차단).
 */
export function sanitizeSafeUrl(raw: string | null | undefined): string {
  const trimmed = String(raw ?? '').trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return ''
    return `https://www.baekdohwa.com${trimmed}`
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return ''
    return parsed.toString()
  } catch {
    return ''
  }
}

export function sanitizeHexColor(raw: string | null | undefined, fallback: string): string {
  const v = String(raw ?? '').trim()
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback
}

/**
 * 캠페인 UTM 파라미터를 안전하게 부착한다.
 * - utm_source=newsletter, utm_medium=email, utm_campaign=<slug>
 * - 이메일 주소나 고객 식별자 등 개인정보는 절대 포함하지 않는다.
 */
export function appendNewsletterUtm(rawUrl: string, utmCampaign?: string | null): string {
  const safe = sanitizeSafeUrl(rawUrl)
  if (!safe) return ''
  try {
    const u = new URL(safe)
    const slug = String(utmCampaign || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 60)
    if (!u.searchParams.has('utm_source')) u.searchParams.set('utm_source', 'newsletter')
    if (!u.searchParams.has('utm_medium')) u.searchParams.set('utm_medium', 'email')
    if (slug && !u.searchParams.has('utm_campaign')) u.searchParams.set('utm_campaign', slug)
    return u.toString()
  } catch {
    return safe
  }
}

/**
 * 대한민국 정보통신망법 및 불법스팸 방지 안내서 기준에 따라
 * 광고성 이메일 제목 앞에 '(광고)' 표기를 자동 보장한다.
 */
export function ensureAdvertisementSubject(rawSubject: string): string {
  const clean = stripDangerousHtml(rawSubject).replace(/[\r\n]+/g, ' ').trim()
  if (!clean) return '(광고) 백도화의 비밀편지'
  if (/^\(광고\)/.test(clean)) return clean
  return `(광고) ${clean}`
}

export interface RenderNewsletterParams {
  subject: string
  preheader?: string
  senderName?: string
  theme?: Partial<NewsletterTheme>
  blocks: NewsletterBlock[]
  utmCampaign?: string
  unsubscribeUrl: string
  isAdvertisement?: boolean
}

/**
 * ROYAL REVERIE 감성 아트 매거진 이메일 HTML + Plain Text 렌더러
 * - 최대 폭 620px 테이블 레이아웃 (Gmail/Apple Mail/Naver Mail/Outlook 호환)
 * - 이미지가 차단되어도 모든 제목·본문·CTA는 실제 HTML 텍스트로 완벽히 읽힘
 * - 하단 발신자 정보 및 로그인 없는 무료 수신 거부 링크 필수 포함
 */
export function renderNewsletterEmail(params: RenderNewsletterParams): {
  subject: string
  html: string
  text: string
} {
  const isAd = params.isAdvertisement !== false
  const finalSubject = isAd
    ? ensureAdvertisementSubject(params.subject)
    : stripDangerousHtml(params.subject).replace(/[\r\n]+/g, ' ').trim() || NEWSLETTER_BRAND.koName

  const t: NewsletterTheme = {
    ...ROYAL_REVERIE_DEFAULT_THEME,
    ...(params.theme || {}),
  }
  const outerBg = sanitizeHexColor(t.outerBgColor, ROYAL_REVERIE_DEFAULT_THEME.outerBgColor)
  const cardBg = sanitizeHexColor(t.cardBgColor, ROYAL_REVERIE_DEFAULT_THEME.cardBgColor)
  const headerBg = sanitizeHexColor(t.headerBgColor, ROYAL_REVERIE_DEFAULT_THEME.headerBgColor)
  const headerText = sanitizeHexColor(t.headerTextColor, ROYAL_REVERIE_DEFAULT_THEME.headerTextColor)
  const titleColor = sanitizeHexColor(t.titleColor, ROYAL_REVERIE_DEFAULT_THEME.titleColor)
  const bodyColor = sanitizeHexColor(t.bodyColor, ROYAL_REVERIE_DEFAULT_THEME.bodyColor)
  const goldColor = sanitizeHexColor(t.accentGoldColor, ROYAL_REVERIE_DEFAULT_THEME.accentGoldColor)
  const defaultCtaBg = sanitizeHexColor(t.ctaBgColor, ROYAL_REVERIE_DEFAULT_THEME.ctaBgColor)
  const defaultCtaText = sanitizeHexColor(t.ctaTextColor, ROYAL_REVERIE_DEFAULT_THEME.ctaTextColor)
  const dividerColor = sanitizeHexColor(t.dividerColor, ROYAL_REVERIE_DEFAULT_THEME.dividerColor)

  const padPx = t.contentPadding === 'compact' ? '22px' : t.contentPadding === 'spacious' ? '40px' : '32px'
  const senderName = escapeHtml(stripDangerousHtml(params.senderName || NEWSLETTER_BRAND.senderNameDefault))
  const preheader = escapeHtml(stripDangerousHtml(params.preheader || ''))

  const bannerUrl = sanitizeSafeUrl(t.bannerImageUrl)
  const heroUrl = sanitizeSafeUrl(t.heroImageUrl)
  const heroLink = t.heroImageLink ? appendNewsletterUtm(t.heroImageLink, params.utmCampaign) : ''
  const unsubUrl = sanitizeSafeUrl(params.unsubscribeUrl) || 'https://www.baekdohwa.com/newsletter/unsubscribe'

  const htmlParts: string[] = []
  const textParts: string[] = [finalSubject, '']
  if (params.preheader?.trim()) {
    textParts.push(stripDangerousHtml(params.preheader).trim(), '')
  }

  for (const block of params.blocks || []) {
    if (block.type === 'heading') {
      const eyebrow = stripDangerousHtml(block.eyebrow || '').trim()
      const title = stripDangerousHtml(block.title || '').trim()
      const subtitle = stripDangerousHtml(block.subtitle || '').trim()
      if (!eyebrow && !title && !subtitle) continue
      htmlParts.push(`
        <tr>
          <td style="padding:12px ${padPx} 8px ${padPx};">
            ${eyebrow ? `<div style="font-size:11px;letter-spacing:2.4px;color:${goldColor};font-weight:700;text-transform:uppercase;margin-bottom:8px;">${escapeHtml(eyebrow)}</div>` : ''}
            ${title ? `<h1 style="margin:0;font-size:24px;line-height:1.42;color:${titleColor};font-weight:700;font-family:'Apple SD Gothic Neo','Malgun Gothic','Noto Serif KR',Georgia,serif;">${escapeHtml(title)}</h1>` : ''}
            ${subtitle ? `<p style="margin:10px 0 0 0;font-size:14px;line-height:1.65;color:#725B63;">${escapeHtml(subtitle)}</p>` : ''}
          </td>
        </tr>
      `)
      if (title) textParts.push(title)
      if (subtitle) textParts.push(subtitle)
      textParts.push('')
    } else if (block.type === 'paragraph') {
      const raw = stripDangerousHtml(block.text || '').trim()
      if (!raw) continue
      const formatted = escapeHtml(raw).replace(/\n/g, '<br/>')
      htmlParts.push(`
        <tr>
          <td style="padding:10px ${padPx};font-size:15px;line-height:1.85;color:${bodyColor};font-family:'Apple SD Gothic Neo','Malgun Gothic',sans-serif;">
            ${formatted}
          </td>
        </tr>
      `)
      textParts.push(raw, '')
    } else if (block.type === 'image') {
      const imgUrl = sanitizeSafeUrl(block.imageUrl)
      if (!imgUrl) continue
      const imgAlt = escapeHtml(stripDangerousHtml(block.imageAlt || '백도화 비밀편지 이미지'))
      const imgCaption = stripDangerousHtml(block.imageCaption || '').trim()
      const imgLink = block.imageLink ? appendNewsletterUtm(block.imageLink, params.utmCampaign) : ''
      const imgTag = `<img src="${escapeHtml(imgUrl)}" alt="${imgAlt}" style="display:block;width:100%;max-width:100%;height:auto;border:0;border-radius:12px;" />`
      htmlParts.push(`
        <tr>
          <td style="padding:14px ${padPx};">
            ${imgLink ? `<a href="${escapeHtml(imgLink)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">${imgTag}</a>` : imgTag}
            ${imgCaption ? `<div style="margin-top:8px;font-size:12px;line-height:1.5;color:#7A666E;text-align:center;">${escapeHtml(imgCaption)}</div>` : ''}
          </td>
        </tr>
      `)
      if (imgCaption) textParts.push(`[이미지] ${imgCaption}`, '')
    } else if (block.type === 'quote') {
      const q = stripDangerousHtml(block.quoteText || '').trim()
      const a = stripDangerousHtml(block.quoteAuthor || '').trim()
      if (!q) continue
      htmlParts.push(`
        <tr>
          <td style="padding:14px ${padPx};">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF4EA;border-left:3px solid ${goldColor};border-radius:0 12px 12px 0;">
              <tr>
                <td style="padding:18px 20px;font-size:15px;line-height:1.8;color:${titleColor};font-style:italic;font-family:'Noto Serif KR',Georgia,'Malgun Gothic',serif;">
                  “${escapeHtml(q).replace(/\n/g, '<br/>')}”
                  ${a ? `<div style="margin-top:10px;font-style:normal;font-size:12px;color:#7A6358;font-weight:600;">— ${escapeHtml(a)}</div>` : ''}
                </td>
              </tr>
            </table>
          </td>
        </tr>
      `)
      textParts.push(`"${q}"${a ? ` — ${a}` : ''}`, '')
    } else if (block.type === 'cta') {
      const label = stripDangerousHtml(block.ctaLabel || '').trim()
      const url = appendNewsletterUtm(block.ctaUrl || '', params.utmCampaign)
      if (!label || !url) continue
      const bg = sanitizeHexColor(block.ctaBgColor, defaultCtaBg)
      const fg = sanitizeHexColor(block.ctaTextColor, defaultCtaText)
      htmlParts.push(`
        <tr>
          <td align="center" style="padding:18px ${padPx};">
            <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"
               style="display:inline-block;padding:14px 30px;background-color:${bg};color:${fg};text-decoration:none;font-size:14px;font-weight:700;border-radius:10px;border:1px solid ${goldColor};letter-spacing:0.3px;">
              ${escapeHtml(label)}
            </a>
          </td>
        </tr>
      `)
      textParts.push(`${label}: ${url}`, '')
    } else if (block.type === 'product') {
      const pName = stripDangerousHtml(block.productName || '').trim()
      if (!pName) continue
      const pPrice = stripDangerousHtml(block.productPriceText || '').trim()
      const pSum = stripDangerousHtml(block.productSummary || '').trim()
      const pImg = sanitizeSafeUrl(block.productImageUrl)
      const pAlt = escapeHtml(stripDangerousHtml(block.productImageAlt || pName))
      const pUrl = appendNewsletterUtm(block.productUrl || 'https://www.baekdohwa.com/shop', params.utmCampaign)
      const pCta = stripDangerousHtml(block.productCtaLabel || '자세히 보기').trim()
      htmlParts.push(`
        <tr>
          <td style="padding:14px ${padPx};">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF5EC;border:1px solid ${dividerColor};border-radius:14px;overflow:hidden;">
              ${pImg ? `<tr><td style="padding:0;"><a href="${escapeHtml(pUrl)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(pImg)}" alt="${pAlt}" style="display:block;width:100%;height:auto;border:0;" /></a></td></tr>` : ''}
              <tr>
                <td style="padding:20px;">
                  <div style="font-size:11px;letter-spacing:1.8px;color:${goldColor};font-weight:700;margin-bottom:6px;">CURATED SELECTION</div>
                  <div style="font-size:17px;font-weight:700;color:${titleColor};line-height:1.45;">${escapeHtml(pName)}</div>
                  ${pPrice ? `<div style="margin-top:6px;font-size:15px;font-weight:700;color:${defaultCtaBg};">${escapeHtml(pPrice)}</div>` : ''}
                  ${pSum ? `<p style="margin:10px 0 0 0;font-size:13px;line-height:1.7;color:${bodyColor};">${escapeHtml(pSum).replace(/\n/g, '<br/>')}</p>` : ''}
                  <div style="margin-top:16px;">
                    <a href="${escapeHtml(pUrl)}" target="_blank" rel="noopener noreferrer"
                       style="display:inline-block;padding:11px 22px;background-color:${defaultCtaBg};color:${defaultCtaText};text-decoration:none;font-size:13px;font-weight:700;border-radius:8px;border:1px solid ${goldColor};">
                      ${escapeHtml(pCta)}
                    </a>
                  </div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      `)
      textParts.push(`[추천 상품] ${pName}${pPrice ? ` (${pPrice})` : ''}`, pUrl, '')
    } else if (block.type === 'divider') {
      const vPad = block.dividerSpacing === 'sm' ? '8px' : block.dividerSpacing === 'lg' ? '26px' : '16px'
      htmlParts.push(`
        <tr>
          <td style="padding:${vPad} ${padPx};">
            <div style="height:1px;background-color:${dividerColor};width:100%;"></div>
          </td>
        </tr>
      `)
    }
  }

  textParts.push(
    '----------------------------------------',
    NEWSLETTER_BRAND.senderOrgInfo,
    isAd ? '본 메일은 이메일 마케팅 수신에 동의하신 분께 발송되는 광고성 정보입니다.' : '백도화의 비밀편지 안내 메일입니다.',
    `무료 수신 거부 (로그인 불필요): ${unsubUrl}`
  )

  const html = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(finalSubject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${outerBg};-webkit-font-smoothing:antialiased;">
  ${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${preheader}</div>` : ''}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${outerBg};padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background-color:${cardBg};border:1px solid ${dividerColor};border-radius:18px;overflow:hidden;">
          <!-- 상단 브랜드 헤더 -->
          <tr>
            <td style="background-color:${headerBg};padding:${bannerUrl ? '0' : '28px 24px'};text-align:center;border-bottom:2px solid ${goldColor};">
              ${
                bannerUrl
                  ? `<img src="${escapeHtml(bannerUrl)}" alt="${escapeHtml(t.bannerImageAlt || NEWSLETTER_BRAND.koName)}" style="display:block;width:100%;height:auto;border:0;" />`
                  : `<div style="font-size:11px;letter-spacing:3px;color:${goldColor};font-weight:700;margin-bottom:8px;">${NEWSLETTER_BRAND.enBadge}</div>
                     <div style="font-size:21px;font-weight:700;color:${headerText};letter-spacing:0.6px;font-family:'Noto Serif KR',Georgia,'Malgun Gothic',serif;">${senderName}</div>`
              }
            </td>
          </tr>
          ${
            heroUrl
              ? `<tr>
                  <td style="padding:0;">
                    ${
                      heroLink
                        ? `<a href="${escapeHtml(heroLink)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(heroUrl)}" alt="${escapeHtml(t.heroImageAlt || finalSubject)}" style="display:block;width:100%;height:auto;border:0;" /></a>`
                        : `<img src="${escapeHtml(heroUrl)}" alt="${escapeHtml(t.heroImageAlt || finalSubject)}" style="display:block;width:100%;height:auto;border:0;" />`
                    }
                  </td>
                </tr>`
              : ''
          }
          <tr><td style="height:14px;"></td></tr>
          ${htmlParts.join('\n')}
          <tr><td style="height:18px;"></td></tr>
          <!-- 필수 발신자 정보 및 무료 수신 거부 영역 -->
          <tr>
            <td style="background-color:#F5EEE4;border-top:1px solid ${dividerColor};padding:22px ${padPx};font-size:12px;line-height:1.7;color:#6E5A60;font-family:'Apple SD Gothic Neo','Malgun Gothic',sans-serif;">
              <div style="font-weight:700;color:${titleColor};margin-bottom:4px;">${NEWSLETTER_BRAND.koName} (${NEWSLETTER_BRAND.enBadge})</div>
              <div>${NEWSLETTER_BRAND.senderOrgInfo}</div>
              <div style="margin-top:8px;">
                ${
                  isAd
                    ? '본 메일은 백도화의 이메일 마케팅·뉴스레터 수신에 동의하신 고객님께 발송되는 광고성 정보입니다.'
                    : '본 메일은 백도화의 비밀편지 구독 안내 메일입니다.'
                }
              </div>
              <div style="margin-top:10px;">
                더 이상 수신을 원하지 않으시면 로그인 없이 언제든 무료로 해지하실 수 있습니다.
                <a href="${escapeHtml(unsubUrl)}" target="_blank" rel="noopener noreferrer" style="color:${defaultCtaBg};font-weight:700;text-decoration:underline;margin-left:4px;">[수신 거부하기]</a>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

  return {
    subject: finalSubject,
    html,
    text: textParts.join('\n'),
  }
}
