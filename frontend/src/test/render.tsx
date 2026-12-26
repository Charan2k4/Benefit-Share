import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '@/contexts/AuthContext'
import { I18nProvider } from '@/contexts/I18nContext'
import type { Role } from '@/types/api'
import { makeProfile } from './fixtures'

export function authState(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  return {
    status: 'signed-out',
    session: null,
    profile: null,
    role: null,
    confirmed: { email: null, phone: null },
    application: null,
    recovery: null,
    termsVersion: '2026-12',
    deletionOn: null,
    signupHints: {},
    error: null,
    notice: null,
    clearNotice: vi.fn(),
    refreshProfile: vi.fn(async () => {}),
    setProfile: vi.fn(),
    signOut: vi.fn(async () => {}),
    startDemo: vi.fn(async () => {}),
    ...overrides,
  }
}

export function signedInAs(role: Role, overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  const profile = makeProfile(role)
  return authState({ status: 'ready', role, profile, ...overrides })
}

/** Render inside the real i18n provider, a fixed auth state and a memory router. */
export function renderWithProviders(ui: ReactElement, { auth = authState(), route = '/' }: { auth?: AuthContextValue; route?: string } = {}) {
  return render(
    <I18nProvider>
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </AuthContext.Provider>
    </I18nProvider>,
  )
}

/**
 * Fix "today" (only the date, not the timers), so tests about "this month"
 * keep passing next year. The fixtures use December 2026. Undo it with
 * vi.useRealTimers() in afterEach.
 */
export function freezeToday(iso = '2026-12-15T06:00:00Z') {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) })
}
