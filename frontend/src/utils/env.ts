/**
 * Public runtime configuration. Only VITE_* values reach the browser, so only
 * PUBLIC values may be configured here.
 */

/** Supabase calls the browser key "publishable" (new) or "anon" (legacy). Accept both names. */
const rawSupabaseKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()

/**
 * A secret / service_role key must never be used in a browser: it bypasses Row
 * Level Security. If one is configured by mistake, refuse to use it.
 */
export function isPrivilegedKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true
  if (key.split('.').length === 3) {
    try {
      const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
      return payload?.role === 'service_role'
    } catch {
      return false
    }
  }
  return false
}

/**
 * The API base must end with /api/v1. Accept "http://localhost:8000" or
 * "/api/v1" (recommended: goes through the Vite proxy) and normalise.
 */
export function normalizeApiBase(raw: string | undefined): string {
  const value = (raw ?? '').trim().replace(/\/+$/, '')
  if (!value) return '/api/v1'
  return value.endsWith('/api/v1') ? value : `${value}/api/v1`
}

const privilegedKeyConfigured = isPrivilegedKey(rawSupabaseKey)
if (privilegedKeyConfigured) {
  console.error('A Supabase SECRET/service_role key is configured in the frontend. It has been ignored. Use the publishable key.')
}

export const env = {
  supabaseUrl: (import.meta.env.VITE_SUPABASE_URL ?? '').trim(),
  supabaseAnonKey: privilegedKeyConfigured ? '' : rawSupabaseKey,
  apiBaseUrl: normalizeApiBase(import.meta.env.VITE_API_BASE_URL),
  appUrl: (import.meta.env.VITE_APP_URL ?? '').trim().replace(/\/+$/, ''),
  /** The demo website: sample people instead of a login, and nothing can be changed. */
  demoMode: import.meta.env.VITE_DEMO_MODE === 'true',
  /** Who runs this installation, for the privacy policy and the terms. Empty: a marked gap is shown instead. */
  operator: {
    name: (import.meta.env.VITE_OPERATOR_NAME ?? '').trim(),
    address: (import.meta.env.VITE_OPERATOR_ADDRESS ?? '').trim(),
    grievanceName: (import.meta.env.VITE_GRIEVANCE_NAME ?? '').trim(),
    grievanceContact: (import.meta.env.VITE_GRIEVANCE_CONTACT ?? '').trim(),
  },
}

/** The demo never opens the real login, whatever else is configured. */
export const isSupabaseConfigured = Boolean(env.supabaseUrl && env.supabaseAnonKey) && !env.demoMode

/**
 * Web address used in links that leave the app (emails, invitations, QR codes).
 * In a browser that is the page itself; the phone app runs on an internal
 * address, so it needs VITE_APP_URL.
 */
export const publicAppUrl = () => env.appUrl || window.location.origin

export const APP_NAME = 'BenefitShare'
