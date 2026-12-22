/**
 * Money, date and salary-month helpers.
 *
 * Amounts arrive from the API as decimal strings ("5000.00"). They are only
 * converted to numbers for display; all arithmetic happens on the server.
 * A salary month is "YYYY-MM" in the API and "YYYY-MM-01" in date fields.
 */

const LOCALE: Record<string, string> = { en: 'en-IN', hi: 'hi-IN' }

export const localeFor = (language: string) => LOCALE[language] ?? 'en-IN'

export function formatMoney(value: string | number | null | undefined, language = 'en'): string {
  const amount = typeof value === 'string' ? Number(value) : (value ?? 0)
  return new Intl.NumberFormat(localeFor(language), {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount)
}

export function isPositive(value: string | null | undefined): boolean {
  return Number(value ?? 0) > 0
}

/** Parse "YYYY-MM-DD" as a local calendar date (no timezone shift). */
export function parseDate(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  return new Date(year, month - 1, day || 1)
}

export function formatDate(value: string | null | undefined, language = 'en'): string {
  if (!value) return '—'
  const date = value.length > 10 ? new Date(value) : parseDate(value)
  return new Intl.DateTimeFormat(localeFor(language), { dateStyle: 'medium' }).format(date)
}

export function formatMonth(month: string, language = 'en'): string {
  return new Intl.DateTimeFormat(localeFor(language), { month: 'long', year: 'numeric' }).format(parseDate(month))
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Today's date as YYYY-MM-DD in the browser's local time. */
export function todayIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function currentMonth(): string {
  return todayIso().slice(0, 7)
}

/** "2026-12-01" or "2026-12" -> "2026-12" */
export const toMonthParam = (value: string) => value.slice(0, 7)

/** The last `count` months, newest first, as "YYYY-MM". */
export function recentMonths(count = 12, from = currentMonth()): string[] {
  const [year, month] = from.split('-').map(Number)
  return Array.from({ length: count }, (_, i) => {
    const index = year * 12 + (month - 1) - i
    return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`
  })
}

/** Months from the employment's start month up to the current (or end) month, newest first. */
export function employmentMonths(startDate: string, endDate: string | null, limit = 24): string[] {
  const last = endDate && endDate.slice(0, 7) < currentMonth() ? endDate.slice(0, 7) : currentMonth()
  const first = startDate.slice(0, 7)
  return recentMonths(limit, last).filter((m) => m >= first)
}

export const MAX_AMOUNT = 10_000_000

/**
 * Turn what the user typed ("12,000", "₹ 500.5") into a decimal string for the
 * API, or null if it is not a valid amount. Zero is never valid; negative
 * amounts only when `allowNegative` (salary adjustments).
 */
export function parseAmount(input: string, { allowNegative = false } = {}): string | null {
  const cleaned = input.replace(/[₹,\s]/g, '').replace(/^−/, '-')
  if (!/^-?\d{1,8}(\.\d{1,2})?$/.test(cleaned)) return null
  const value = Number(cleaned)
  if (value === 0 || Math.abs(value) > MAX_AMOUNT) return null
  if (value < 0 && !allowNegative) return null
  return cleaned
}
