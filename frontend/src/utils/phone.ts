/**
 * Phone numbers are kept with their country code ("+919876543210"), the form
 * Supabase and the backend use (see backend/app/schemas/common.py).
 */

/** Region and calling code. India first; the names are shown in the user's language. */
export const COUNTRIES = [
  { region: 'IN', code: '+91' },
  { region: 'NP', code: '+977' },
  { region: 'BD', code: '+880' },
  { region: 'LK', code: '+94' },
  { region: 'BT', code: '+975' },
  { region: 'AE', code: '+971' },
  { region: 'SA', code: '+966' },
  { region: 'QA', code: '+974' },
  { region: 'KW', code: '+965' },
  { region: 'OM', code: '+968' },
  { region: 'BH', code: '+973' },
  { region: 'SG', code: '+65' },
  { region: 'MY', code: '+60' },
  { region: 'GB', code: '+44' },
  { region: 'US', code: '+1' },
  { region: 'AU', code: '+61' },
] as const

export const DEFAULT_COUNTRY_CODE = '+91'

const E164 = /^\+[1-9]\d{7,14}$/
const INDIAN_MOBILE = /^\+91[6-9]\d{9}$/

/**
 * What the user typed, as a full number, or null when it cannot be a mobile
 * number. A number typed with "+" or "00" keeps its own country code.
 */
export function toMobileNumber(countryCode: string, input: string): string | null {
  const typed = input.replace(/[\s\-().]/g, '').replace(/^00/, '+')
  if (!/^\+?\d+$/.test(typed)) return null
  let full = typed
  if (!typed.startsWith('+')) {
    const digits = typed.replace(/^0+/, '')
    // "91 98765 43210" typed without the plus sign.
    full = countryCode === '+91' && digits.length === 12 && digits.startsWith('91') ? `+${digits}` : countryCode + digits
  }
  if (!E164.test(full)) return null
  if (full.startsWith('+91') && !INDIAN_MOBILE.test(full)) return null
  return full
}

/** Split a stored number for editing. Longest matching country code wins. */
export function splitPhone(phone: string | null | undefined): { code: string; number: string } {
  if (!phone) return { code: DEFAULT_COUNTRY_CODE, number: '' }
  const match = [...COUNTRIES].sort((a, b) => b.code.length - a.code.length).find((c) => phone.startsWith(c.code))
  return match ? { code: match.code, number: phone.slice(match.code.length) } : { code: DEFAULT_COUNTRY_CODE, number: phone }
}

/** "+919876543210" -> "+91 98765 43210": easier to compare and to read out. */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return ''
  const { code, number } = splitPhone(phone)
  if (!phone.startsWith(code)) return phone
  return code === '+91' && number.length === 10 ? `${code} ${number.slice(0, 5)} ${number.slice(5)}` : `${code} ${number}`
}
