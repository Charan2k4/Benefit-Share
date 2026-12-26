/**
 * Authentication state for the whole app.
 *
 * Supabase tells us WHO is signed in (the session). The backend tells us
 * WHAT they may do: their role and account status come from GET /me, which
 * reads the protected profiles table. Nothing in localStorage or in Supabase
 * user_metadata is used to decide permissions.
 */
import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api } from '@/services/api'
import { ApiError, setUnauthorizedHandler } from '@/services/apiClient'
import * as authService from '@/services/authService'
import { connection } from '@/services/connection'
import { demoSession } from '@/services/demoSession'
import { supabase } from '@/services/supabaseClient'
import type { MeResponse, OrganisationApplication, Profile, RecoveryRequest, Role } from '@/types/api'
import { drafts } from '@/utils/drafts'
import { env } from '@/utils/env'

export type AuthStatus =
  | 'loading' // checking the stored session
  | 'unconfigured' // Supabase environment variables missing
  | 'signed-out'
  | 'needs-onboarding' // signed in, but no profile yet (or waiting for approval)
  | 'ready' // signed in with a profile
  | 'error' // could not load the profile (network, inactive account...)

export type AuthNotice = 'session_expired' | 'signed_out' | null

export interface AuthContextValue {
  status: AuthStatus
  session: Session | null
  profile: Profile | null
  role: Role | null
  /** The login's own email and mobile number, once confirmed (from the backend). */
  confirmed: { email: string | null; phone: string | null }
  /** A society or agency that asked to join and waits for approval. */
  application: OrganisationApplication | null
  /** A worker who asked for the account of an old number. */
  recovery: RecoveryRequest | null
  /** The version of the terms and the privacy policy that counts now. */
  termsVersion: string | null
  /** The day on which this account closes, if the person asked for it. */
  deletionOn: string | null
  /** Hints captured at sign-up, used ONLY to pre-fill the onboarding form. */
  signupHints: Record<string, unknown>
  error: ApiError | null
  notice: AuthNotice
  clearNotice: () => void
  refreshProfile: () => Promise<void>
  setProfile: (profile: Profile) => void
  signOut: (notice?: AuthNotice) => Promise<void>
  /** Only on the demo website: open one of the sample people. */
  startDemo: (role: Role) => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

function firstStatus(): AuthStatus {
  if (env.demoMode) return demoSession.token() ? 'loading' : 'signed-out'
  return supabase ? 'loading' : 'unconfigured'
}

/** Nothing of one person may be left for the next one who uses this phone. */
function forgetEverything() {
  connection.forget()
  drafts.clearAll()
  demoSession.clear()
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(firstStatus)
  const [session, setSession] = useState<Session | null>(null)
  const [me, setMe] = useState<MeResponse | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [notice, setNotice] = useState<AuthNotice>(null)
  const loadedUserRef = useRef<string | null>(null)
  const requestRef = useRef(0)

  const resetToSignedOut = useCallback(() => {
    loadedUserRef.current = null
    requestRef.current += 1 // ignore any in-flight /me response
    forgetEverything()
    setMe(null)
    setSession(null)
    setError(null)
    setStatus('signed-out')
  }, [])

  const loadProfile = useCallback(async () => {
    const requestId = ++requestRef.current
    try {
      const result = await api.me()
      if (requestId !== requestRef.current) return
      setMe(result)
      setError(null)
      setStatus(result.has_profile ? 'ready' : 'needs-onboarding')
    } catch (err) {
      if (requestId !== requestRef.current) return
      const apiError = err instanceof ApiError ? err : new ApiError(0, 'unknown', 'Unexpected error')
      if (apiError.status === 401) {
        // Token rejected by the backend even after a refresh: start over.
        setNotice('session_expired')
        await authService.signOut()
        resetToSignedOut()
        return
      }
      setError(apiError)
      setStatus('error')
    }
  }, [resetToSignedOut])

  const signOut = useCallback(
    async (reason: AuthNotice = 'signed_out') => {
      // The notice comes first: Supabase reports SIGNED_OUT while signOut() is
      // still running, and the login page opens at that moment.
      setNotice(reason)
      await authService.signOut()
      resetToSignedOut()
    },
    [resetToSignedOut],
  )

  const startDemo = useCallback(
    async (role: Role) => {
      forgetEverything()
      const { access_token: token, expires_at: expiresAt } = await api.startDemo(role)
      demoSession.save({ role, token, expiresAt })
      setNotice(null)
      setStatus('loading')
      await loadProfile()
    },
    [loadProfile],
  )

  useEffect(() => {
    if (env.demoMode && demoSession.token()) void loadProfile()
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession)
      if (!nextSession) {
        if (event === 'SIGNED_OUT' || event === 'INITIAL_SESSION') resetToSignedOut()
        return
      }
      // Load the profile once per user. Token refreshes do not need a reload.
      if (loadedUserRef.current !== nextSession.user.id) {
        loadedUserRef.current = nextSession.user.id
        setStatus('loading')
        // Defer: Supabase recommends not awaiting other calls inside this callback.
        setTimeout(() => void loadProfile(), 0)
      }
    })
    return () => data.subscription.unsubscribe()
  }, [loadProfile, resetToSignedOut])

  useEffect(() => {
    setUnauthorizedHandler(() => void signOut('session_expired'))
    return () => setUnauthorizedHandler(null)
  }, [signOut])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      session,
      profile: me?.profile ?? null,
      role: me?.profile?.role ?? null,
      confirmed: { email: me?.email ?? null, phone: me?.phone ?? null },
      application: me?.application ?? null,
      recovery: me?.recovery ?? null,
      termsVersion: me?.terms_version ?? null,
      deletionOn: me?.deletion_on ?? null,
      signupHints: (session?.user.user_metadata as Record<string, unknown>) ?? {},
      error,
      notice,
      clearNotice: () => setNotice(null),
      refreshProfile: loadProfile,
      setProfile: (profile: Profile) => {
        setMe((current) => (current ? { ...current, has_profile: true, profile } : current))
        setStatus('ready')
      },
      signOut,
      startDemo,
    }),
    [status, session, me, error, notice, loadProfile, signOut, startDemo],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}

/** Exposed for tests that render components with a fixed auth state. */
export { AuthContext }
