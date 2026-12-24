/** Profile page: verifying or changing the mobile number, and the backup email. */
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginDetailsCard } from '@/account/LoginDetailsCard'
import { AuthServiceError } from '@/services/authService'
import { makeProfile } from '@/test/fixtures'
import { renderWithProviders, signedInAs } from '@/test/render'

const authService = vi.hoisted(() => ({
  startPhoneChange: vi.fn(),
  verifyPhoneChange: vi.fn(),
  signOutOtherDevices: vi.fn(),
  startEmailChange: vi.fn(),
}))
vi.mock('@/services/authService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/authService')>()),
  ...authService,
}))

beforeEach(() => {
  vi.clearAllMocks()
  for (const mock of Object.values(authService)) mock.mockResolvedValue(undefined)
})

const changeNumber = async (user: ReturnType<typeof userEvent.setup>, number: string) => {
  const field = screen.getByLabelText(/mobile number/i, { selector: 'input' })
  await user.clear(field)
  await user.type(field, number)
  await user.click(screen.getByRole('button', { name: /send me the code/i }))
}

describe('login details', () => {
  it('lets an older email account verify a mobile number', async () => {
    const user = userEvent.setup()
    const profile = makeProfile('worker', { email: 'lakshmi@example.com', phone: '9876543210', phone_verified: false })
    const auth = signedInAs('worker', { profile })
    renderWithProviders(<LoginDetailsCard profile={profile} />, { auth })
    expect(screen.getByText('This number is not verified yet.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Verify my mobile number' }))
    await changeNumber(user, '9876543210')
    expect(authService.startPhoneChange).toHaveBeenCalledWith('+919876543210')
    await user.type(await screen.findByLabelText(/code from the sms/i), '123456')
    await waitFor(() => expect(authService.verifyPhoneChange).toHaveBeenCalledWith('+919876543210', '123456'))
    await waitFor(() => expect(auth.refreshProfile).toHaveBeenCalled())
    // Nothing to protect yet: there was no verified number before.
    expect(authService.signOutOtherDevices).not.toHaveBeenCalled()
  })

  it('changes a verified number only with a code sent to the new number, and logs out other phones', async () => {
    const user = userEvent.setup()
    const profile = makeProfile('worker')
    const auth = signedInAs('worker', { profile })
    renderWithProviders(<LoginDetailsCard profile={profile} />, { auth })
    await user.click(screen.getByRole('button', { name: 'Change my number' }))
    await changeNumber(user, '9123456789')
    expect(auth.refreshProfile).not.toHaveBeenCalled()
    await user.type(await screen.findByLabelText(/code from the sms/i), '654321')
    await waitFor(() => expect(authService.verifyPhoneChange).toHaveBeenCalledWith('+919123456789', '654321'))
    await waitFor(() => expect(authService.signOutOtherDevices).toHaveBeenCalled())
    expect(await screen.findByText('Your mobile number is verified. You can log in with it.')).toBeInTheDocument()
  })

  it('says when the new number belongs to another account', async () => {
    authService.startPhoneChange.mockRejectedValue(new AuthServiceError('phone_in_use'))
    const user = userEvent.setup()
    const profile = makeProfile('worker')
    renderWithProviders(<LoginDetailsCard profile={profile} />, { auth: signedInAs('worker', { profile }) })
    await user.click(screen.getByRole('button', { name: 'Change my number' }))
    await changeNumber(user, '9123456789')
    expect(await screen.findByRole('alert')).toHaveTextContent(/number/i)
    expect(screen.queryByLabelText(/code from the sms/i)).not.toBeInTheDocument()
  })

  it('adds a backup email, which counts after the link is opened', async () => {
    const user = userEvent.setup()
    const profile = makeProfile('worker')
    renderWithProviders(<LoginDetailsCard profile={profile} />, { auth: signedInAs('worker', { profile }) })
    await user.click(screen.getByRole('button', { name: 'Add an email' }))
    await user.type(screen.getByLabelText('Email'), 'lakshmi@example.com')
    await user.click(screen.getByRole('button', { name: 'Send me a link' }))
    expect(authService.startEmailChange).toHaveBeenCalledWith('lakshmi@example.com')
    expect(await screen.findByText(/open the link in the email/i)).toBeInTheDocument()
  })
})
