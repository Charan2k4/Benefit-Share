/** Session handling: restore on refresh, trusted role, expiry and logout. */
import { act, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from '@/contexts/AuthContext'
import { ApiError } from '@/services/apiClient'
import { makeProfile } from '@/test/fixtures'

type Listener = (event: string, session: unknown) => void
const supabaseMock = vi.hoisted(() => {
  const state = { listener: null as null | ((event: string, session: unknown) => void) }
  return {
    state,
    client: {
      auth: {
        onAuthStateChange: vi.fn((cb: (event: string, session: unknown) => void) => {
          state.listener = cb
          return { data: { subscription: { unsubscribe: vi.fn() } } }
        }),
        signOut: vi.fn(async () => ({ error: null })),
        getSession: vi.fn(),
        refreshSession: vi.fn(),
      },
    },
  }
})
vi.mock('@/services/supabaseClient', () => ({ supabase: supabaseMock.client }))

const meMock = vi.hoisted(() => vi.fn())
vi.mock('@/services/api', () => ({ api: { me: meMock } }))

// user_metadata claims society_admin: the UI must ignore it.
const session = { access_token: 'token', user: { id: 'user-1', user_metadata: { requested_account_type: 'society_admin' } } }

function Probe() {
  const { status, role, notice, signOut } = useAuth()
  return (
    <div>
      <p data-testid="status">{status}</p>
      <p data-testid="role">{role ?? 'none'}</p>
      <p data-testid="notice">{notice ?? 'none'}</p>
      <button onClick={() => void signOut()}>logout</button>
    </div>
  )
}

const emit = (event: string, value: unknown) => act(() => (supabaseMock.state.listener as Listener)(event, value))

describe('AuthProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    supabaseMock.state.listener = null
  })

  it('restores a stored session after a browser refresh and takes the role from the backend', async () => {
    meMock.mockResolvedValue({ user_id: 'user-1', email: 'w@example.com', has_profile: true, profile: makeProfile('worker') })
    render(<AuthProvider><Probe /></AuthProvider>)
    expect(screen.getByTestId('status')).toHaveTextContent('loading')
    emit('INITIAL_SESSION', session)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'))
    expect(screen.getByTestId('role')).toHaveTextContent('worker')
    expect(meMock).toHaveBeenCalledTimes(1)
  })

  it('does not reload the profile on routine token refreshes', async () => {
    meMock.mockResolvedValue({ user_id: 'user-1', email: null, has_profile: true, profile: makeProfile('employer') })
    render(<AuthProvider><Probe /></AuthProvider>)
    emit('INITIAL_SESSION', session)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'))
    emit('TOKEN_REFRESHED', { ...session, access_token: 'new-token' })
    await new Promise((r) => setTimeout(r, 5))
    expect(meMock).toHaveBeenCalledTimes(1)
  })

  it('reports signed-out when there is no stored session', async () => {
    render(<AuthProvider><Probe /></AuthProvider>)
    emit('INITIAL_SESSION', null)
    expect(screen.getByTestId('status')).toHaveTextContent('signed-out')
    expect(meMock).not.toHaveBeenCalled()
  })

  it('asks verified users without a profile to onboard', async () => {
    meMock.mockResolvedValue({ user_id: 'user-1', email: 'x@example.com', has_profile: false, profile: null })
    render(<AuthProvider><Probe /></AuthProvider>)
    emit('SIGNED_IN', session)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('needs-onboarding'))
    expect(screen.getByTestId('role')).toHaveTextContent('none')
  })

  it('signs out with a "session expired" notice when the backend rejects the token', async () => {
    meMock.mockRejectedValue(new ApiError(401, 'token_expired', 'expired'))
    render(<AuthProvider><Probe /></AuthProvider>)
    emit('INITIAL_SESSION', session)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('signed-out'))
    expect(screen.getByTestId('notice')).toHaveTextContent('session_expired')
    expect(supabaseMock.client.auth.signOut).toHaveBeenCalled()
  })

  it('shows an error state for inactive accounts', async () => {
    meMock.mockRejectedValue(new ApiError(403, 'account_inactive', 'inactive'))
    render(<AuthProvider><Probe /></AuthProvider>)
    emit('INITIAL_SESSION', session)
    await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('error'))
  })

  it('logs out through Supabase and clears the role', async () => {
    meMock.mockResolvedValue({ user_id: 'user-1', email: null, has_profile: true, profile: makeProfile('worker') })
    render(<AuthProvider><Probe /></AuthProvider>)
    emit('INITIAL_SESSION', session)
    await waitFor(() => expect(screen.getByTestId('role')).toHaveTextContent('worker'))
    await act(async () => screen.getByText('logout').click())
    expect(supabaseMock.client.auth.signOut).toHaveBeenCalled()
    expect(screen.getByTestId('status')).toHaveTextContent('signed-out')
    expect(screen.getByTestId('role')).toHaveTextContent('none')
  })
})
