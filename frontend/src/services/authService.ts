/**
 * Thin wrapper around Supabase Auth: the only place that talks to it.
 *
 * Workers log in with a mobile number and an SMS code; everyone else with an
 * email and password. Error messages never reveal whether an email address or
 * a number already has an account.
 */
import { supabase } from '@/services/supabaseClient'
import type { PublicRole } from '@/types/api'
import { publicAppUrl } from '@/utils/env'

export interface SignUpInput {
  email: string
  password: string
  fullName: string
  preferredLanguage: string
  /** Stored in user_metadata only to pre-fill the next page. Never used for permissions. */
  requestedAccountType: PublicRole | 'staffing_agency' | 'volunteer' | 'society_admin' | 'society_helper'
}

export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'rate_limited'
  | 'weak_password'
  | 'same_password'
  | 'code_wrong'
  | 'sms_unavailable'
  | 'sms_failed'
  | 'phone_in_use'
  | 'email_in_use'
  | 'session_missing'
  | 'network'
  | 'unknown'

export class AuthServiceError extends Error {
  readonly code: AuthErrorCode
  constructor(code: AuthErrorCode) {
    super(code)
    this.name = 'AuthServiceError'
    this.code = code
  }
}

/** Supabase error codes: https://supabase.com/docs/guides/auth/debugging/error-codes */
const KNOWN_CODES: Record<string, AuthErrorCode> = {
  email_not_confirmed: 'email_not_confirmed',
  invalid_credentials: 'invalid_credentials',
  weak_password: 'weak_password',
  same_password: 'same_password',
  otp_expired: 'code_wrong', // sent for a wrong code as well as an old one
  phone_provider_disabled: 'sms_unavailable',
  otp_disabled: 'sms_unavailable',
  sms_send_failed: 'sms_failed',
  phone_exists: 'phone_in_use',
  email_exists: 'email_in_use',
  session_not_found: 'session_missing',
  session_expired: 'session_missing',
}

function mapError(error: { name?: string; code?: string; status?: number; message?: string }): AuthServiceError {
  const code = error.code ?? ''
  if (KNOWN_CODES[code]) return new AuthServiceError(KNOWN_CODES[code])
  if (error.status === 429 || code.includes('rate_limit')) return new AuthServiceError('rate_limited')
  if (error.name === 'AuthSessionMissingError') return new AuthServiceError('session_missing')
  if (error.name === 'AuthRetryableFetchError') return new AuthServiceError('network')
  if (/unsupported phone provider/i.test(error.message ?? '')) return new AuthServiceError('sms_unavailable')
  return new AuthServiceError('unknown')
}

function client() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

async function check(request: Promise<{ error: unknown }>): Promise<void> {
  const { error } = await request
  if (error) throw mapError(error as Parameters<typeof mapError>[0])
}

const pageUrl = (path: string) => `${publicAppUrl()}${path}`

// ---------------------------------------------------------------- mobile number + SMS code
/** Send a login code. Works for new and existing numbers alike. */
export const sendPhoneCode = (phone: string) => check(client().auth.signInWithOtp({ phone }))

export const verifyPhoneCode = (phone: string, token: string) => check(client().auth.verifyOtp({ phone, token, type: 'sms' }))

/** Signed-in user: confirm a number, or change to a new one. It changes only after the code. */
export const startPhoneChange = (phone: string) => check(client().auth.updateUser({ phone }))

export async function verifyPhoneChange(phone: string, token: string): Promise<void> {
  await check(client().auth.verifyOtp({ phone, token, type: 'phone_change' }))
}

/** After the number changed: whoever still holds the old phone is logged out. */
export const signOutOtherDevices = () => check(client().auth.signOut({ scope: 'others' }))

// ---------------------------------------------------------------- email
export async function signUp(input: SignUpInput): Promise<void> {
  // With email confirmation on, Supabase answers the same way for new and
  // existing addresses, and so do we: "check your email".
  await check(
    client().auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        emailRedirectTo: pageUrl('/verify-email'),
        data: {
          full_name: input.fullName,
          preferred_language: input.preferredLanguage,
          requested_account_type: input.requestedAccountType,
        },
      },
    }),
  )
}

export const signIn = (email: string, password: string) => check(client().auth.signInWithPassword({ email, password }))

export const resendVerification = (email: string) =>
  check(client().auth.resend({ type: 'signup', email, options: { emailRedirectTo: pageUrl('/verify-email') } }))

export const sendPasswordReset = (email: string) =>
  check(client().auth.resetPasswordForEmail(email, { redirectTo: pageUrl('/reset-password') }))

export const setNewPassword = (password: string) => check(client().auth.updateUser({ password }))

/** Add or change the backup email. It counts only after the link in the email is opened. */
export const startEmailChange = (email: string) =>
  check(client().auth.updateUser({ email }, { emailRedirectTo: pageUrl('/verify-email') }))

/** For people who lost their number but saved an email. Never creates an account. */
export async function sendLoginLink(email: string): Promise<void> {
  const { error } = await client().auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: pageUrl('/verify-email') },
  })
  // "Signups not allowed" means: no account with this email. Do not reveal it.
  if (error && error.code !== 'otp_disabled' && error.code !== 'signup_disabled') throw mapError(error)
}

export async function signOut(): Promise<void> {
  if (!supabase) return
  await supabase.auth.signOut({ scope: 'local' })
}
