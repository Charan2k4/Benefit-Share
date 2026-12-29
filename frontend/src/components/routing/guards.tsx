/**
 * Route guards. They improve the experience (no flashing forbidden pages),
 * but they are NOT the security boundary: the backend checks the token and
 * role on every request, and the database enforces Row Level Security.
 */
import type { ReactNode } from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { ConfigurationError } from '@/components/ConfigurationError'
import { RoleNotice } from '@/components/RoleNotice'
import { ProfileLoadError } from '@/components/routing/ProfileLoadError'
import { FullPageSpinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { TermsGate } from '@/legal/TermsGate'
import type { Role } from '@/types/api'
import { env } from '@/utils/env'
import { ACCOUNT_CHOICES } from '@/utils/remember'
import { fitsChoice, startPath } from '@/utils/roles'

/** Only signed-in users whose (server-provided) role is in `roles`. */
export function ProtectedRoute({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { status, role, notice, profile } = useAuth()
  const location = useLocation()

  switch (status) {
    case 'loading':
      return <FullPageSpinner />
    case 'unconfigured':
      return <ConfigurationError />
    case 'signed-out': {
      // After logging in, the user returns to the page that was asked for.
      // Not after logging out on purpose: then the next login starts at Home.
      const from = notice === 'signed_out' ? null : { from: location.pathname }
      return <Navigate to={env.demoMode ? '/' : '/login'} replace state={from} />
    }
    case 'needs-onboarding':
      return <Navigate to="/onboarding" replace />
    case 'error':
      return <ProfileLoadError />
    case 'ready':
      if (!role || !roles.includes(role)) return <Navigate to="/unauthorized" replace />
      if (profile?.needs_terms && !env.demoMode) return <TermsGate />
      return <>{children}</>
  }
}

/**
 * Login / register pages: signed-in users are sent where they belong. Somebody
 * who asked for another kind of account reads why this login cannot have it.
 */
export function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { status, role } = useAuth()
  const [params] = useSearchParams()
  const from = (useLocation().state as { from?: unknown } | null)?.from
  const asked = ACCOUNT_CHOICES.find((choice) => choice === (params.get('for') ?? params.get('as')))
  if (status === 'loading') return <FullPageSpinner />
  if (status === 'unconfigured') return <ConfigurationError />
  if (status === 'ready' && role) {
    return asked && !fitsChoice(asked, role) ? <RoleNotice role={role} /> : <Navigate to={startPath(role, from)} replace />
  }
  if (status === 'needs-onboarding') return <Navigate to="/onboarding" replace />
  if (status === 'error') return <ProfileLoadError />
  if (env.demoMode) return <Navigate to="/" replace /> // the demo has no login
  return <>{children}</>
}

/** Onboarding: signed in, verified, but no profile yet. */
export function OnboardingRoute({ children }: { children: ReactNode }) {
  const { status, role } = useAuth()
  if (status === 'loading') return <FullPageSpinner />
  if (status === 'unconfigured') return <ConfigurationError />
  if (status === 'signed-out') return <Navigate to="/login" replace />
  if (status === 'error') return <ProfileLoadError />
  if (status === 'ready' && role) return <Navigate to={startPath(role)} replace />
  return <>{children}</>
}
