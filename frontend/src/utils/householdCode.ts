import { publicAppUrl } from '@/utils/env'
import { isHouseholdCode } from '@/utils/remember'

/** "abcd-2345 " -> "ABCD2345": people type codes in many ways. */
export const cleanHouseholdCode = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** The link behind the QR code and the WhatsApp message. It opens the app with the code filled in. */
export const householdLink = (code: string) => `${publicAppUrl()}/connect/${code}`

/** Reads a scanned QR code: our link, or only the code. Null: something else. */
export function codeFromScan(text: string): string | null {
  const value = text.trim()
  const link = /^https?:\/\/[^/]+\/connect\/([A-Za-z0-9-]{8,12})\/?$/.exec(value)
  const code = link ? link[1] : /^[A-Za-z0-9 -]{8,12}$/.test(value) ? value : ''
  const cleaned = cleanHouseholdCode(code)
  return isHouseholdCode(cleaned) ? cleaned : null
}
