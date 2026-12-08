export interface ParsedBirthSubject {
  name?: string | null
  birthDate: string
  calendarType: 'solar' | 'lunar' | null
  isLeapMonth: boolean
  calendarLabel: string
  birthTime: string | null
  birthTimeLabel: string
  gender: string | null
  genderLabel: string
}

export interface ReportBirthSummary {
  self: ParsedBirthSubject
  partner: ParsedBirthSubject | null
}

export function parsePartnerInfoJson(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return null
    try {
      const parsed = JSON.parse(trimmed)
      if (typeof parsed === 'string') {
        const inner = JSON.parse(parsed)
        return inner && typeof inner === 'object' && !Array.isArray(inner)
          ? (inner as Record<string, unknown>)
          : null
      }
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null
    } catch {
      return null
    }
  }
  return null
}

export function formatBirthDateDisplay(raw: unknown): string {
  const clean = typeof raw === 'string' ? raw.trim() : ''
  if (!clean) return '-'
  const digits = clean.replace(/[^0-9]/g, '')
  if (digits.length === 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
  }
  return clean
}

export function formatCalendarDisplay(calendarType: unknown, isLeapMonth: unknown): {
  type: 'solar' | 'lunar' | null
  isLeap: boolean
  label: string
} {
  const cal = typeof calendarType === 'string' ? calendarType.trim().toLowerCase() : ''
  const leap = Boolean(isLeapMonth)
  if (cal === 'lunar') {
    return {
      type: 'lunar',
      isLeap: leap,
      label: leap ? '음력 (윤달)' : '음력 (평달)',
    }
  }
  if (cal === 'solar') {
    return {
      type: 'solar',
      isLeap: false,
      label: '양력',
    }
  }
  return {
    type: null,
    isLeap: false,
    label: '-',
  }
}

export function formatGenderDisplay(gender: unknown): string {
  const g = typeof gender === 'string' ? gender.trim().toLowerCase() : ''
  if (g === 'female' || g === 'f' || g === '여성') return '여성'
  if (g === 'male' || g === 'm' || g === '남성') return '남성'
  return typeof gender === 'string' && gender.trim() ? gender.trim() : '-'
}

export function formatBirthTimeDisplay(birthTime: unknown): {
  raw: string | null
  label: string
} {
  const clean = typeof birthTime === 'string' ? birthTime.trim() : ''
  if (!clean) {
    return {
      raw: null,
      label: '출생시간 모름 (미입력)',
    }
  }
  return {
    raw: clean,
    label: clean,
  }
}

export function extractReportBirthSummary(order: any): ReportBirthSummary | null {
  if (!order) return null
  const pInfo = parsePartnerInfoJson(order.partner_info)

  const selfCal = formatCalendarDisplay(pInfo?.calendar_type ?? order.calendar_type, pInfo?.is_leap_month ?? order.is_leap_month)
  const selfTime = formatBirthTimeDisplay(order.birth_time)

  const self: ParsedBirthSubject = {
    birthDate: formatBirthDateDisplay(order.birth_date),
    calendarType: selfCal.type,
    isLeapMonth: selfCal.isLeap,
    calendarLabel: selfCal.label,
    birthTime: selfTime.raw,
    birthTimeLabel: selfTime.label,
    gender: typeof order.gender === 'string' ? order.gender : null,
    genderLabel: formatGenderDisplay(order.gender),
  }

  const pName = typeof (pInfo?.name ?? order.partner_name) === 'string' ? String(pInfo?.name ?? order.partner_name).trim() : ''
  const pBirthRaw = pInfo?.birth_date ?? order.partner_birth_date
  const pBirthFormatted = formatBirthDateDisplay(pBirthRaw)

  let partner: ParsedBirthSubject | null = null
  if (pName || (pBirthFormatted && pBirthFormatted !== '-')) {
    const pCal = formatCalendarDisplay(
      pInfo?.partner_calendar_type ?? 'solar',
      pInfo?.partner_is_leap_month ?? false
    )
    const pTime = formatBirthTimeDisplay(pInfo?.birth_time ?? order.partner_birth_time)
    const pGenderRaw = pInfo?.gender ?? order.partner_gender
    partner = {
      name: pName || '-',
      birthDate: pBirthFormatted,
      calendarType: pCal.type,
      isLeapMonth: pCal.isLeap,
      calendarLabel: pCal.label,
      birthTime: pTime.raw,
      birthTimeLabel: pTime.label,
      gender: typeof pGenderRaw === 'string' ? pGenderRaw : null,
      genderLabel: formatGenderDisplay(pGenderRaw),
    }
  }

  return { self, partner }
}
