/**
 * Remembers which number is waiting for an SMS code and when codes were sent.
 *
 * It keeps the code screen open when the phone reloads the page while the
 * user reads the SMS, and it enforces a pause between two codes. This only
 * helps honest users; the real limits are enforced by Supabase Auth.
 */
const KEY = 'benefitshare.codeRequest'
const VALID_MS = 10 * 60_000
const HOUR_MS = 60 * 60_000

export const RESEND_SECONDS = 60
export const MAX_CODES_PER_HOUR = 5

interface Stored {
  phone: string
  purpose: 'login' | 'change'
  sentAt: number[]
  open: boolean
}

function read(): Stored | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null
    return value && typeof value.phone === 'string' && Array.isArray(value.sentAt) ? value : null
  } catch {
    return null
  }
}

const recent = (stored: Stored | null, phone: string, now: number) =>
  stored?.phone === phone ? stored.sentAt.filter((at) => now - at < HOUR_MS) : []

export const codeRequests = {
  /** The number whose code is still expected, if any. */
  pending(purpose: Stored['purpose'], now = Date.now()): string | null {
    const stored = read()
    const last = stored?.sentAt.at(-1) ?? 0
    return stored?.open && stored.purpose === purpose && now - last < VALID_MS ? stored.phone : null
  },
  recordSent(purpose: Stored['purpose'], phone: string, now = Date.now()) {
    const sentAt = [...recent(read(), phone, now), now]
    localStorage.setItem(KEY, JSON.stringify({ phone, purpose, sentAt, open: true } satisfies Stored))
  },
  /** Seconds until another code may be sent to this number (0 = now). */
  waitSeconds(phone: string, now = Date.now()): number {
    const last = recent(read(), phone, now).at(-1)
    return last === undefined ? 0 : Math.max(0, Math.ceil((last + RESEND_SECONDS * 1000 - now) / 1000))
  },
  tooMany(phone: string, now = Date.now()): boolean {
    return recent(read(), phone, now).length >= MAX_CODES_PER_HOUR
  },
  /** The user wants another number. The times are kept, so the pause still counts. */
  close() {
    const stored = read()
    if (stored) localStorage.setItem(KEY, JSON.stringify({ ...stored, open: false }))
  },
  clear() {
    localStorage.removeItem(KEY)
  },
}
