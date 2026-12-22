/** Registration, login and onboarding pages. Supabase and the API are mocked. */
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginPage } from '@/pages/LoginPage'
import { OnboardingPage } from '@/pages/OnboardingPage'
import { RegisterPage } from '@/pages/RegisterPage'
import { RegisterSocietyAdminPage } from '@/pages/RegisterSocietyAdminPage'
import { AuthServiceError } from '@/services/authService'
import { makeProfile } from '@/test/fixtures'
import { authState, renderWithProviders } from '@/test/render'

const authService = vi.hoisted(() => ({ signUp: vi.fn(), signIn: vi.fn(), resendVerification: vi.fn() }))
vi.mock('@/services/authService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/authService')>()),
  ...authService,
}))

const api = vi.hoisted(() => ({
  health: vi.fn(async () => ({ status: 'ok' })),
  onboard: vi.fn(),
  onboardSocietyAdmin: vi.fn(),
  checkInvitation: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

const VerifyPage = () => <p>verify page</p>

async function fillRegistration(user: ReturnType<typeof userEvent.setup>, overrides: Record<string, string> = {}) {
  const values = { name: 'Lakshmi Devi', email: 'lakshmi@example.com', password: 'secret123', confirm: 'secret123', ...overrides }
  await user.type(screen.getByLabelText(/full name/i), values.name)
  await user.type(screen.getByLabelText(/^email/i), values.email)
  await user.type(screen.getByLabelText(/^password$/i), values.password)
  await user.type(screen.getByLabelText(/confirm password/i), values.confirm)
}

describe('RegisterPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('offers only worker and employer accounts publicly', () => {
    renderWithProviders(<RegisterPage />, { route: '/register' })
    expect(screen.getByRole('link', { name: /i am a worker/i })).toHaveAttribute('href', '/register?as=worker')
    expect(screen.getByRole('link', { name: /i am an employer/i })).toHaveAttribute('href', '/register?as=employer')
    expect(screen.queryByRole('link', { name: /society/i })).not.toBeInTheDocument()
  })

  it('validates the form before contacting Supabase', async () => {
    const user = userEvent.setup()
    renderWithProviders(<RegisterPage />, { route: '/register?as=worker' })
    await fillRegistration(user, { email: 'wrong', confirm: 'different1' })
    await user.click(screen.getByRole('button', { name: /create account/i }))
    expect(await screen.findByText(/enter a valid email/i)).toBeInTheDocument()
    expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument()
    expect(authService.signUp).not.toHaveBeenCalled()
  })

  it.each(['worker', 'employer'])('registers a %s and goes to email verification', async (type) => {
    authService.signUp.mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderWithProviders(
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-email" element={<VerifyPage />} />
      </Routes>,
      { route: `/register?as=${type}` },
    )
    await fillRegistration(user)
    await user.click(screen.getByRole('button', { name: /create account/i }))
    expect(await screen.findByText('verify page')).toBeInTheDocument()
    expect(authService.signUp).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'lakshmi@example.com', requestedAccountType: type, phone: null }),
    )
  })

  it('shows a generic message when sign-up fails', async () => {
    authService.signUp.mockRejectedValue(new AuthServiceError('rate_limited'))
    const user = userEvent.setup()
    renderWithProviders(<RegisterPage />, { route: '/register?as=employer' })
    await fillRegistration(user)
    await user.click(screen.getByRole('button', { name: /create account/i }))
    expect(await screen.findByText(/too many attempts/i)).toBeInTheDocument()
  })
})

describe('LoginPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('shows one generic message for wrong email or password', async () => {
    authService.signIn.mockRejectedValue(new AuthServiceError('invalid_credentials'))
    const user = userEvent.setup()
    renderWithProviders(<LoginPage />, { route: '/login' })
    await user.type(screen.getByLabelText(/^email/i), 'someone@example.com')
    await user.type(screen.getByLabelText(/^password/i), 'whatever1')
    await user.click(screen.getByRole('button', { name: /log in/i }))
    expect(await screen.findByText(/email or password is not correct/i)).toBeInTheDocument()
  })

  it('offers to resend the link for unverified emails', async () => {
    authService.signIn.mockRejectedValue(new AuthServiceError('email_not_confirmed'))
    authService.resendVerification.mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderWithProviders(<LoginPage />, { route: '/login' })
    await user.type(screen.getByLabelText(/^email/i), 'new@example.com')
    await user.type(screen.getByLabelText(/^password/i), 'secret123')
    await user.click(screen.getByRole('button', { name: /log in/i }))
    await user.click(await screen.findByRole('button', { name: /send the link again/i }))
    expect(authService.resendVerification).toHaveBeenCalledWith('new@example.com')
  })

  it('explains an expired session', () => {
    renderWithProviders(<LoginPage />, { auth: authState({ notice: 'session_expired' }), route: '/login' })
    expect(screen.getByText(/your session has ended/i)).toBeInTheDocument()
  })
})

describe('OnboardingPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('pre-fills details from sign-up and creates the profile through the API', async () => {
    const created = makeProfile('worker')
    api.onboard.mockResolvedValue(created)
    const auth = authState({
      status: 'needs-onboarding',
      signupHints: { full_name: 'Lakshmi Devi', requested_account_type: 'worker', preferred_language: 'hi', phone: null },
    })
    const user = userEvent.setup()
    renderWithProviders(<OnboardingPage />, { auth, route: '/onboarding' })
    expect(screen.getByDisplayValue('Lakshmi Devi')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /continue|आगे बढ़ें/i }))
    await waitFor(() => expect(api.onboard).toHaveBeenCalledWith(expect.objectContaining({ account_type: 'worker', full_name: 'Lakshmi Devi' })))
    expect(auth.setProfile).toHaveBeenCalledWith(created)
  })

  it('never offers the society administrator role without an invitation', () => {
    renderWithProviders(<OnboardingPage />, { auth: authState({ status: 'needs-onboarding', signupHints: { requested_account_type: 'society_admin' } }), route: '/onboarding' })
    expect(screen.getByRole('button', { name: /i am a worker/i })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: /i am an employer/i })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByText(/invited as society administrator/i)).not.toBeInTheDocument()
  })

  it('uses a stored invitation to onboard a society administrator', async () => {
    localStorage.setItem('dhr.pendingInvitation', 'invite-token-123456789012345')
    api.checkInvitation.mockResolvedValue({ valid: true, society_name: 'Green Meadows', invited_email: 'a@example.com', expires_at: '' })
    api.onboardSocietyAdmin.mockResolvedValue(makeProfile('society_admin'))
    const auth = authState({ status: 'needs-onboarding', signupHints: { full_name: 'Anita Shah' } })
    const user = userEvent.setup()
    renderWithProviders(<OnboardingPage />, { auth, route: '/onboarding' })
    expect(await screen.findByText('Green Meadows')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /continue/i }))
    await waitFor(() =>
      expect(api.onboardSocietyAdmin).toHaveBeenCalledWith(expect.objectContaining({ invitation_token: 'invite-token-123456789012345' })),
    )
    expect(localStorage.getItem('dhr.pendingInvitation')).toBeNull()
  })
})

describe('RegisterSocietyAdminPage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('rejects a missing or invalid invitation', async () => {
    api.checkInvitation.mockRejectedValue(new Error('invalid'))
    renderWithProviders(<RegisterSocietyAdminPage />, { route: '/register/society?token=bad-token-000000000000000' })
    expect(await screen.findByText(/invitation not valid/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^password$/i)).not.toBeInTheDocument()
  })

  it('locks the email to the invited address', async () => {
    api.checkInvitation.mockResolvedValue({ valid: true, society_name: 'Green Meadows', invited_email: 'invited@example.com', expires_at: '' })
    renderWithProviders(<RegisterSocietyAdminPage />, { route: '/register/society?token=good-token-00000000000000' })
    const email = await screen.findByDisplayValue('invited@example.com')
    expect(email).toBeDisabled()
  })
})
