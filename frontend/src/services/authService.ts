/**
 * Thin wrapper around Supabase Auth. Error messages are deliberately generic
 * so the UI never reveals whether an email address already has an account.
 */
import type { PublicRole } from '@/types/api'
import { supabase } from '@/services/supabaseClient'

export interface SignUpInput {
  email: string
  password: string
  fullName: string
  phone: string | null
  preferredLanguage: string
  /** Stored in user_metadata only to pre-fill onboarding. Never used for permissions. */
  requestedAccountType: PublicRole | 'society_admin'
}

export type AuthErrorCode = 'invalid_credentials' | 'email_not_confirmed' | 'rate_limited' | 'weak_password' | 'unknown'

export class AuthServiceError extends Error {
  readonly code: AuthErrorCode
  constructor(code: AuthErrorCode) {
    super(code)
    this.code = code
  }
}

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured')
  return supabase
}

function mapError(error: { code?: string; status?: number; message?: string }): AuthServiceError {
  const code = error.code ?? ''
  if (code === 'email_not_confirmed') return new AuthServiceError('email_not_confirmed')
  if (code === 'invalid_credentials') return new AuthServiceError('invalid_credentials')
  if (code === 'weak_password') return new AuthServiceError('weak_password')
  if (error.status === 429 || code.includes('rate_limit')) return new AuthServiceError('rate_limited')
  return new AuthServiceError('unknown')
}

export function verifyEmailRedirectUrl(): string {
  return `${window.location.origin}/verify-email`
}

export async function signUp(input: SignUpInput): Promise<void> {
  const { error } = await requireClient().auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: verifyEmailRedirectUrl(),
      data: {
        full_name: input.fullName,
        phone: input.phone,
        preferred_language: input.preferredLanguage,
        requested_account_type: input.requestedAccountType,
      },
    },
  })
  // With email confirmation on, Supabase answers the same way for new and
  // existing addresses, and so do we: "check your email".
  if (error) throw mapError(error)
}

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await requireClient().auth.signInWithPassword({ email, password })
  if (error) throw mapError(error)
}

export async function resendVerification(email: string): Promise<void> {
  const { error } = await requireClient().auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: verifyEmailRedirectUrl() },
  })
  if (error) throw mapError(error)
}

export async function signOut(): Promise<void> {
  if (!supabase) return
  await supabase.auth.signOut()
}
