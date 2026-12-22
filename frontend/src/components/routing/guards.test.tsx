/**
 * Protected routes for all three roles, using the real route table.
 * (Remember: the backend independently enforces the same rules.)
 */
import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import { ApiError } from '@/services/apiClient'
import { employerDashboard, societyDashboard, workerDashboard } from '@/test/fixtures'
import { authState, renderWithProviders, signedInAs } from '@/test/render'
import type { Role } from '@/types/api'

vi.mock('@/services/api', () => ({
  api: {
    health: vi.fn(async () => ({ status: 'ok' })),
    workerDashboard: vi.fn(async () => workerDashboard),
    employerDashboard: vi.fn(async () => employerDashboard),
    societyDashboard: vi.fn(async () => societyDashboard),
  },
}))

const DASHBOARDS: Record<Role, string> = {
  worker: '/worker/dashboard',
  employer: '/employer/dashboard',
  society_admin: '/society/dashboard',
}

// Text that only appears on each dashboard once its data has loaded.
const DASHBOARD_MARKER: Record<Role, RegExp> = {
  worker: /my households/i,
  employer: /connected workers/i,
  society_admin: /household affiliation/i,
}

describe('protected routes', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each(Object.keys(DASHBOARDS) as Role[])('lets a %s open their own dashboard', async (role) => {
    renderWithProviders(<AppRoutes />, { auth: signedInAs(role), route: DASHBOARDS[role] })
    expect(await screen.findByText(DASHBOARD_MARKER[role])).toBeInTheDocument()
  })

  it.each(Object.keys(DASHBOARDS) as Role[])('blocks a %s from typing in other dashboard URLs', async (role) => {
    for (const [otherRole, path] of Object.entries(DASHBOARDS)) {
      if (otherRole === role) continue
      const { unmount } = renderWithProviders(<AppRoutes />, { auth: signedInAs(role), route: path })
      expect(await screen.findByText(/this page is not for your account/i)).toBeInTheDocument()
      expect(screen.queryByText(DASHBOARD_MARKER[otherRole as Role])).not.toBeInTheDocument()
      unmount()
    }
  })

  it.each(Object.values(DASHBOARDS))('sends signed-out visitors from %s to the login page', async (path) => {
    renderWithProviders(<AppRoutes />, { auth: authState({ status: 'signed-out' }), route: path })
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument()
  })

  it('sends verified users without a profile to onboarding', async () => {
    renderWithProviders(<AppRoutes />, { auth: authState({ status: 'needs-onboarding' }), route: '/worker/dashboard' })
    expect(await screen.findByRole('heading', { name: /finish setting up/i })).toBeInTheDocument()
  })

  it('shows a loading indicator while the session is checked', () => {
    renderWithProviders(<AppRoutes />, { auth: authState({ status: 'loading' }), route: '/employer/dashboard' })
    expect(screen.getByRole('status')).toHaveTextContent(/loading/i)
  })

  it('explains when the account is not active', () => {
    const auth = authState({ status: 'error', error: new ApiError(403, 'account_inactive', 'inactive') })
    renderWithProviders(<AppRoutes />, { auth, route: '/worker/dashboard' })
    expect(screen.getByText(/account not active/i)).toBeInTheDocument()
  })

  it('redirects signed-in users away from the login page to their dashboard', async () => {
    renderWithProviders(<AppRoutes />, { auth: signedInAs('employer'), route: '/login' })
    expect(await screen.findByText(DASHBOARD_MARKER.employer)).toBeInTheDocument()
  })

  it('tells unconfigured installs how to fix their environment', () => {
    renderWithProviders(<AppRoutes />, { auth: authState({ status: 'unconfigured' }), route: '/login' })
    expect(screen.getByText(/app not configured/i)).toBeInTheDocument()
  })
})
