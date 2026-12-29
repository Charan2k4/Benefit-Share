/** Choosing a language, logging in, joining and waiting for approval. Supabase and the API are mocked. */
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import { ApiError } from '@/services/apiClient'
import { AuthServiceError } from '@/services/authService'
import { makeProfile } from '@/test/fixtures'
import { authState, renderWithProviders, signedInAs } from '@/test/render'
import type { OrganisationApplication, RecoveryRequest } from '@/types/api'
import { RESEND_SECONDS } from '@/utils/codeRequests'
import { inviteStorage } from '@/utils/inviteStorage'
import { accountChoice } from '@/utils/remember'

const authService = vi.hoisted(() => ({
  signUp: vi.fn(),
  signIn: vi.fn(),
  resendVerification: vi.fn(),
  sendPhoneCode: vi.fn(),
  verifyPhoneCode: vi.fn(),
  startPhoneChange: vi.fn(),
  verifyPhoneChange: vi.fn(),
  sendPasswordReset: vi.fn(),
  sendLoginLink: vi.fn(),
  setNewPassword: vi.fn(),
}))
vi.mock('@/services/authService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/authService')>()),
  ...authService,
}))

const api = vi.hoisted(() => ({
  health: vi.fn(async () => ({ status: 'ok' })),
  onboard: vi.fn(),
  onboardSocietyAdmin: vi.fn(),
  onboardHelper: vi.fn(),
  onboardVolunteer: vi.fn(),
  checkInvitation: vi.fn(),
  applyToJoin: vi.fn(),
  withdrawApplication: vi.fn(),
  askForOldAccount: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

const open = (route: string, auth = authState()) => renderWithProviders(<AppRoutes />, { route, auth })
const newWorker = (overrides = {}) => authState({ status: 'needs-onboarding', confirmed: { email: null, phone: '+919876543210' }, ...overrides })
const agree = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('checkbox', { name: /i agree/i }))
const newEmailUser = (overrides = {}) => authState({ status: 'needs-onboarding', confirmed: { email: 'a@example.com', phone: null }, ...overrides })

beforeEach(() => {
  vi.clearAllMocks()
  for (const mock of Object.values(authService)) mock.mockResolvedValue(undefined)
})

describe('first visit', () => {
  it('asks for the language first, each in its own script, and remembers it', async () => {
    localStorage.clear()
    const user = userEvent.setup()
    open('/')
    expect(screen.getByRole('button', { name: 'English' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'हिन्दी' }))
    expect(screen.getByRole('heading', { name: 'आप कौन हैं?' })).toBeInTheDocument()
    expect(localStorage.getItem('benefitshare.language')).toBe('hi')
    expect(document.documentElement.lang).toBe('hi')
  })

  it('then asks who you are, and says what BenefitShare is not', () => {
    open('/')
    expect(screen.getByRole('link', { name: /i work in homes/i })).toHaveAttribute('href', '/login?for=worker')
    expect(screen.getByRole('link', { name: /someone works in my home/i })).toHaveAttribute('href', '/login?for=employer')
    expect(screen.getByRole('link', { name: /society or staffing agency/i })).toHaveAttribute('href', '/login?for=organisation')
    expect(screen.getByText(/not a government service/i)).toBeInTheDocument()
    // The team has its own login page, but the first page does not point to it.
    expect(screen.queryByRole('link', { name: /team/i })).not.toBeInTheDocument()
  })
})

describe('the answer on the first page decides how somebody logs in', () => {
  it('workers see only the mobile number, and one button', () => {
    open('/login?for=worker')
    expect(screen.getByLabelText(/your mobile number/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'I log in with my mobile number' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/email|password/i)).not.toBeInTheDocument()
  })

  it.each([
    ['employer', 'Log in to your household account'],
    ['organisation', 'Societies and staffing agencies'],
    ['volunteer', 'Log in as a volunteer'],
    ['operator', 'BenefitShare team'],
  ])('%s: only email and password', (who, title) => {
    open(`/login?for=${who}`)
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.getByLabelText(/^email/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/^password/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/mobile number/i)).not.toBeInTheDocument()
  })

  it('nobody can join as the team', () => {
    open('/login?for=operator')
    expect(screen.queryByRole('link', { name: 'Join' })).not.toBeInTheDocument()
    expect(screen.getByText(/nobody can join here/i)).toBeInTheDocument()
  })

  it('asks who you are when nobody has said it yet', () => {
    open('/login')
    expect(screen.getByRole('heading', { name: /who are you/i })).toBeInTheDocument()
    expect(screen.queryByLabelText(/mobile number|email/i)).not.toBeInTheDocument()
  })

  it('households that joined with a number before still get in', async () => {
    const user = userEvent.setup()
    open('/forgot-password?for=employer')
    await user.click(screen.getByRole('link', { name: /mobile number/i }))
    expect(await screen.findByRole('button', { name: 'I log in with my mobile number' })).toBeInTheDocument()
  })
})

describe('one login has one role', () => {
  it.each([
    ['/login?for=worker', 'employer', 'Employer'],
    ['/login?for=organisation', 'worker', 'Worker'],
    ['/register?as=staffing_agency', 'employer', 'Employer'],
  ] as const)('%s with an account of another kind says which role it has', async (route, role, name) => {
    open(route, signedInAs(role))
    expect(await screen.findByRole('heading', { name: 'You already have an account' })).toBeInTheDocument()
    expect(screen.getByText(`The role of this login is: ${name}.`)).toBeInTheDocument()
    expect(screen.getByText(/do not change or add roles/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /log out and use another login/i })).toBeInTheDocument()
  })

  it('an employer who opens an invitation is not turned into an administrator', async () => {
    api.checkInvitation.mockResolvedValue({ valid: true, society_name: 'Green Meadows', invited_email: 'invited@example.com', invited_name: null, expires_at: '' })
    open('/register/society?token=good-token-00000000000000', signedInAs('employer'))
    expect(await screen.findByRole('heading', { name: 'You already have an account' })).toBeInTheDocument()
    expect(api.onboardSocietyAdmin).not.toHaveBeenCalled()
  })
})

describe('mobile number login', () => {
  const enterNumber = async (user: ReturnType<typeof userEvent.setup>, number: string) => {
    await user.type(screen.getByLabelText(/your mobile number/i), number)
    await user.click(screen.getByRole('button', { name: /send me the code|log in with my mobile number/i }))
  }

  it('sends a code to the full number and logs in as soon as 6 digits are typed', async () => {
    const user = userEvent.setup()
    open('/login?for=worker')
    await enterNumber(user, '098765 43210')
    expect(authService.sendPhoneCode).toHaveBeenCalledWith('+919876543210')
    expect(await screen.findByText('+91 98765 43210')).toBeInTheDocument()
    await user.type(screen.getByLabelText(/code from the sms/i), '123456')
    await waitFor(() => expect(authService.verifyPhoneCode).toHaveBeenCalledWith('+919876543210', '123456'))
    expect(authService.verifyPhoneCode).toHaveBeenCalledTimes(1)
  })

  it('refuses numbers that cannot receive an SMS', async () => {
    const user = userEvent.setup()
    open('/login?for=worker')
    await enterNumber(user, '12345')
    expect(await screen.findByText(/mobile number with 10 digits/i)).toBeInTheDocument()
    expect(authService.sendPhoneCode).not.toHaveBeenCalled()
  })

  it('accepts other countries', async () => {
    const user = userEvent.setup()
    open('/login?for=worker')
    await user.selectOptions(screen.getByLabelText(/country/i), '+977')
    await enterNumber(user, '9812345678')
    expect(authService.sendPhoneCode).toHaveBeenCalledWith('+9779812345678')
  })

  it('explains a wrong or old code and lets the user try again', async () => {
    authService.verifyPhoneCode.mockRejectedValueOnce(new AuthServiceError('code_wrong'))
    const user = userEvent.setup()
    open('/login?for=worker')
    await enterNumber(user, '9876543210')
    await user.type(await screen.findByLabelText(/code from the sms/i), '000000')
    expect(await screen.findByText(/not correct, or it is too old/i)).toBeInTheDocument()
    await user.clear(screen.getByLabelText(/code from the sms/i))
    await user.type(screen.getByLabelText(/code from the sms/i), '123456')
    await waitFor(() => expect(authService.verifyPhoneCode).toHaveBeenLastCalledWith('+919876543210', '123456'))
  })

  it('says what else to do after several wrong codes, and when no SMS comes', async () => {
    authService.verifyPhoneCode.mockRejectedValue(new AuthServiceError('code_wrong'))
    const user = userEvent.setup()
    open('/login?for=worker')
    await enterNumber(user, '9876543210')
    expect(await screen.findByRole('heading', { name: 'Check your SMS' })).toBeInTheDocument()
    expect(screen.getByText('The SMS did not come')).toBeInTheDocument()
    for (const code of ['111111', '222222', '333333']) {
      expect(screen.queryByText(/still does not work/i)).not.toBeInTheDocument()
      await user.clear(screen.getByLabelText(/code from the sms/i))
      await user.type(screen.getByLabelText(/code from the sms/i), code)
      await waitFor(() => expect(authService.verifyPhoneCode).toHaveBeenLastCalledWith('+919876543210', code))
    }
    expect(await screen.findByText(/still does not work/i)).toBeInTheDocument()
  })

  it('allows a new code only after the pause', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    open('/login?for=worker')
    await enterNumber(user, '9876543210')
    expect(await screen.findByText(/new code in \d+ seconds/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /send a new code/i })).not.toBeInTheDocument()
    act(() => void vi.advanceTimersByTime(RESEND_SECONDS * 1000))
    await user.click(await screen.findByRole('button', { name: /send a new code/i }))
    expect(authService.sendPhoneCode).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  it('keeps waiting for the code when the page is loaded again', async () => {
    const user = userEvent.setup()
    const first = open('/login?for=worker')
    await enterNumber(user, '9876543210')
    await screen.findByLabelText(/code from the sms/i)
    first.unmount()
    open('/login?for=worker')
    expect(screen.getByLabelText(/code from the sms/i)).toBeInTheDocument()
    expect(authService.sendPhoneCode).toHaveBeenCalledTimes(1)
  })

  it('says so when SMS login is not switched on', async () => {
    authService.sendPhoneCode.mockRejectedValue(new AuthServiceError('sms_unavailable'))
    const user = userEvent.setup()
    open('/login?for=worker')
    await enterNumber(user, '9876543210')
    expect(await screen.findByText(/not switched on yet/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/code from the sms/i)).not.toBeInTheDocument()
  })

  it('helps people who lost their number', async () => {
    const user = userEvent.setup()
    open('/login?for=worker')
    await user.click(screen.getByRole('link', { name: /do not have my old number/i }))
    await user.type(await screen.findByLabelText(/^email/i), 'lakshmi@example.com')
    await user.click(screen.getByRole('button', { name: /send me a login link/i }))
    expect(authService.sendLoginLink).toHaveBeenCalledWith('lakshmi@example.com')
    expect(await screen.findByText(/if lakshmi@example.com has an account/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /log in with my new number/i })).toHaveAttribute('href', expect.stringMatching(/^\/login/))
  })
})

describe('email login', () => {
  const logIn = async (email = 'someone@example.com') => {
    const user = userEvent.setup()
    open('/login?for=employer')
    await user.type(screen.getByLabelText(/^email/i), email)
    await user.type(screen.getByLabelText(/^password/i), 'secret123')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    return user
  }

  it('shows one general message for a wrong email or password', async () => {
    authService.signIn.mockRejectedValue(new AuthServiceError('invalid_credentials'))
    await logIn()
    expect(await screen.findByText(/email or the password is not correct/i)).toBeInTheDocument()
  })

  it('offers to send the link again for unconfirmed emails', async () => {
    authService.signIn.mockRejectedValue(new AuthServiceError('email_not_confirmed'))
    const user = await logIn('new@example.com')
    await user.click(await screen.findByRole('button', { name: /send the link again/i }))
    expect(authService.resendVerification).toHaveBeenCalledWith('new@example.com')
  })

  it('explains an ended session', () => {
    open('/login', authState({ notice: 'session_expired' }))
    expect(screen.getByText(/you were logged out/i)).toBeInTheDocument()
  })

  it('sends a link for a new password without revealing who has an account', async () => {
    const user = userEvent.setup()
    open('/forgot-password')
    await user.type(screen.getByLabelText(/^email/i), 'ravi@example.com')
    await user.click(screen.getByRole('button', { name: /send me the link/i }))
    expect(authService.sendPasswordReset).toHaveBeenCalledWith('ravi@example.com')
    expect(await screen.findByText(/if ravi@example.com has an account/i)).toBeInTheDocument()
  })

  it('saves a new password from the email link', async () => {
    const user = userEvent.setup()
    open('/reset-password', authState({ status: 'ready', role: 'employer', profile: makeProfile('employer') }))
    await user.type(screen.getByLabelText(/^new password/i), 'better123')
    await user.type(screen.getByLabelText(/type the password again/i), 'better123')
    await user.click(screen.getByRole('button', { name: /save/i }))
    expect(authService.setNewPassword).toHaveBeenCalledWith('better123')
    expect(await screen.findByRole('link', { name: /continue/i })).toHaveAttribute('href', '/employer/dashboard')
  })

  it('explains a reset link that did not work', () => {
    open('/reset-password')
    expect(screen.getByRole('heading', { name: /this link did not work/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /send me the link/i })).toHaveAttribute('href', '/forgot-password')
  })
})

describe('registration with an email', () => {
  const fill = async (user: ReturnType<typeof userEvent.setup>, overrides: Record<string, string> = {}) => {
    const values = { name: 'Ravi Kumar', email: 'ravi@example.com', password: 'secret123', confirm: 'secret123', ...overrides }
    await user.type(screen.getByLabelText(/your name/i), values.name)
    await user.type(screen.getByLabelText(/^email/i), values.email)
    await user.type(screen.getByLabelText(/^password/i), values.password)
    await user.type(screen.getByLabelText(/type the password again/i), values.confirm)
    await user.click(screen.getByRole('button', { name: 'Join' }))
  }

  it('shows every kind of account; workers join with their mobile number', () => {
    open('/register')
    expect(screen.getByRole('link', { name: /i work in homes/i })).toHaveAttribute('href', '/login?for=worker')
    expect(screen.getByRole('link', { name: /someone works in my home/i })).toHaveAttribute('href', '/register?as=employer')
    expect(screen.getByRole('link', { name: /residential society/i })).toHaveAttribute('href', '/register?as=society')
    expect(screen.getByRole('link', { name: /staffing agency/i })).toHaveAttribute('href', '/register?as=staffing_agency')
  })

  it('checks the form before contacting Supabase', async () => {
    const user = userEvent.setup()
    open('/register?as=employer')
    await fill(user, { email: 'wrong', confirm: 'different1' })
    expect(await screen.findByText(/enter a full email/i)).toBeInTheDocument()
    expect(screen.getByText(/two passwords are not the same/i)).toBeInTheDocument()
    expect(authService.signUp).not.toHaveBeenCalled()
  })

  it('a society cannot join on its own: the page explains the invitation', () => {
    open('/register?as=society')
    expect(screen.getByText(/only with an invitation/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/email|password/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Join' })).not.toBeInTheDocument()
  })

  it.each(['employer', 'volunteer', 'staffing_agency'])('registers a %s and asks to open the email', async (type) => {
    const user = userEvent.setup()
    open(`/register?as=${type}`)
    await fill(user)
    expect(await screen.findByText(/we sent a link to ravi@example.com/i)).toBeInTheDocument()
    expect(authService.signUp).toHaveBeenCalledWith(expect.objectContaining({ email: 'ravi@example.com', requestedAccountType: type, preferredLanguage: 'en' }))
  })

  it('shows a clear message when Supabase refuses', async () => {
    authService.signUp.mockRejectedValue(new AuthServiceError('rate_limited'))
    const user = userEvent.setup()
    open('/register?as=employer')
    await fill(user)
    expect(await screen.findByText(/too many tries/i)).toBeInTheDocument()
  })
})

describe('onboarding', () => {
  it('asks who you are when nobody has said it yet', async () => {
    const user = userEvent.setup()
    open('/onboarding', newWorker())
    expect(screen.getByRole('heading', { name: /who are you/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /i work in homes/i }))
    expect(screen.getByLabelText(/what is your name/i)).toBeInTheDocument()
  })

  it('leads a worker with a verified number straight to the form, and needs a yes to the terms', async () => {
    accountChoice.save('worker')
    const created = makeProfile('worker')
    api.onboard.mockResolvedValue(created)
    const auth = newWorker()
    const user = userEvent.setup()
    open('/onboarding', auth)
    expect(screen.getByText(/\+91 98765 43210 is verified/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/what is your name/i), 'Lakshmi Devi')
    await user.type(screen.getByLabelText(/area where you work/i), 'Madhapur')
    await user.click(screen.getByRole('button', { name: /continue/i }))
    expect(await screen.findByText('Please tick the box first.')).toBeInTheDocument()
    expect(api.onboard).not.toHaveBeenCalled()
    await agree(user)
    await user.click(screen.getByRole('button', { name: /continue/i }))
    await waitFor(() => expect(auth.setProfile).toHaveBeenCalledWith(created))
    // The number is never sent: the server takes the one Supabase confirmed.
    expect(api.onboard).toHaveBeenCalledWith({
      account_type: 'worker',
      full_name: 'Lakshmi Devi',
      preferred_language: 'en',
      accept_terms: true,
      general_location: 'Madhapur',
      profile_information: null,
    })
  })

  it('a worker who joined with an email must verify a mobile number first', async () => {
    const auth = newEmailUser({ signupHints: { requested_account_type: 'worker' } })
    const user = userEvent.setup()
    open('/onboarding', auth)
    expect(screen.getByRole('heading', { name: /verify your mobile number/i })).toBeInTheDocument()
    expect(screen.queryByLabelText(/what is your name/i)).not.toBeInTheDocument()
    await user.type(screen.getByLabelText(/^mobile number/i), '9876543210')
    await user.click(screen.getByRole('button', { name: /send me the code|log in with my mobile number/i }))
    await user.type(await screen.findByLabelText(/code from the sms/i), '123456')
    await waitFor(() => expect(auth.refreshProfile).toHaveBeenCalled())
    expect(authService.verifyPhoneChange).toHaveBeenCalledWith('+919876543210', '123456')
  })

  it('creates an employer account with the name from registration', async () => {
    api.onboard.mockResolvedValue(makeProfile('employer'))
    const auth = newEmailUser({ signupHints: { full_name: 'Ravi Kumar', requested_account_type: 'employer' } })
    const user = userEvent.setup()
    open('/onboarding', auth)
    expect(screen.getByLabelText(/what is your name/i)).toHaveValue('Ravi Kumar')
    await agree(user)
    await user.click(screen.getByRole('button', { name: /continue/i }))
    await waitFor(() => expect(api.onboard).toHaveBeenCalledWith(expect.objectContaining({ account_type: 'employer', full_name: 'Ravi Kumar', phone: null, accept_terms: true })))
  })

  it('an employer needs an email: a mobile number alone opens no household account', async () => {
    accountChoice.save('employer')
    const auth = newWorker()
    const user = userEvent.setup()
    open('/onboarding', auth)
    expect(screen.getByRole('heading', { name: /needs an email/i })).toBeInTheDocument()
    expect(screen.queryByLabelText(/what is your name/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Join with an email' }))
    expect(auth.signOut).toHaveBeenCalled()
    expect(api.onboard).not.toHaveBeenCalled()
  })

  it('a volunteer sends an application and is asked who they are first', async () => {
    const created = makeProfile('volunteer')
    api.onboardVolunteer.mockResolvedValue(created)
    const auth = newEmailUser({ signupHints: { full_name: 'Farida Khan', requested_account_type: 'volunteer' } })
    const user = userEvent.setup()
    open('/onboarding', auth)
    expect(screen.getByText(/reviews this before you see any request/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/what is your name/i)).toHaveValue('Farida Khan')
    await user.click(screen.getByRole('button', { name: 'Offer my help' }))
    expect(api.onboardVolunteer).not.toHaveBeenCalled()
  })

  it('without an invitation a society only reads how to get one', () => {
    open('/onboarding', newEmailUser({ signupHints: { requested_account_type: 'society' } }))
    expect(screen.getByText(/only with an invitation/i)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('a role claimed in the login metadata never opens an account by itself', () => {
    open('/onboarding', newEmailUser({ signupHints: { requested_account_type: 'society_admin' } }))
    expect(screen.getByRole('heading', { name: /who are you/i })).toBeInTheDocument()
    expect(screen.queryByText(/you are invited/i)).not.toBeInTheDocument()
  })

  it('a staffing agency asks to join and gets no account yet', async () => {
    const auth = newEmailUser({ signupHints: { requested_account_type: 'staffing_agency', full_name: 'Meera Joshi' } })
    const user = userEvent.setup()
    open('/onboarding', auth)
    await user.type(screen.getByLabelText(/company name/i), 'Helping Hands')
    await user.type(screen.getByLabelText(/phone number/i), '98123 00000')
    await user.type(screen.getByLabelText(/^city/i), 'Hyderabad')
    await user.type(screen.getByLabelText(/areas you serve/i), 'Madhapur, , Kondapur')
    await user.type(screen.getByLabelText(/gst number/i), 'wrong')
    await user.click(screen.getByRole('button', { name: /send application/i }))
    expect(await screen.findByText(/a gst number has 15/i)).toBeInTheDocument()
    await user.clear(screen.getByLabelText(/gst number/i))
    await user.click(screen.getByRole('button', { name: /send application/i }))
    await waitFor(() => expect(auth.refreshProfile).toHaveBeenCalled())
    expect(api.applyToJoin).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'staffing_agency', organisation_name: 'Helping Hands', contact_phone: '9812300000', service_areas: ['Madhapur', 'Kondapur'], gst_number: null }),
    )
    expect(auth.setProfile).not.toHaveBeenCalled()
  })

  const application: OrganisationApplication = {
    id: 'app-1',
    kind: 'staffing_agency',
    status: 'pending',
    organisation_name: 'Helping Hands',
    city: 'Hyderabad',
    decision_note: null,
    created_at: '2026-12-01T10:00:00Z',
    decided_at: null,
  }

  it('shows that an agency is waiting for review, and lets it take the request back', async () => {
    api.withdrawApplication.mockResolvedValue(undefined)
    const auth = newEmailUser({ application })
    const user = userEvent.setup()
    open('/onboarding', auth)
    expect(screen.getByRole('heading', { name: 'Your application' })).toBeInTheDocument()
    expect(screen.getByText('Your application is waiting for review.')).toBeInTheDocument()
    expect(screen.getByText('Pending review')).toBeInTheDocument()
    expect(screen.getByText('Helping Hands')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /check again/i }))
    expect(auth.refreshProfile).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: /take back my request/i }))
    await waitFor(() => expect(api.withdrawApplication).toHaveBeenCalled())
  })

  it('explains why an agency was not approved and offers the form again', () => {
    const rejected = { ...application, status: 'rejected' as const, decision_note: 'Please send the registration number.' }
    open('/onboarding', newEmailUser({ application: rejected, signupHints: { requested_account_type: 'staffing_agency' } }))
    expect(screen.getByText(/could not approve helping hands/i)).toBeInTheDocument()
    expect(screen.getByText(/registration number/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/company name/i)).toBeInTheDocument()
  })

  it('a worker with a new number can ask for the old account', async () => {
    accountChoice.save('worker')
    const auth = newWorker()
    const user = userEvent.setup()
    open('/onboarding', auth)
    await user.click(screen.getByRole('button', { name: /already had an account/i }))
    await user.type(screen.getByLabelText(/name on the old account/i), 'Lakshmi Devi')
    await user.type(screen.getByLabelText(/old mobile number/i), '9123456780')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(api.askForOldAccount).toHaveBeenCalledWith({ full_name: 'Lakshmi Devi', old_phone: '+919123456780', details: null }))
    expect(auth.refreshProfile).toHaveBeenCalled()
  })

  it('shows the state of a request for an old account', async () => {
    accountChoice.save('worker')
    const recovery: RecoveryRequest = { id: 'r-1', status: 'pending', old_phone: '+919123456780', decision_note: null, created_at: '2026-12-01T10:00:00Z' }
    const user = userEvent.setup()
    open('/onboarding', newWorker({ recovery }))
    expect(screen.getByText(/\+91 91234 56780/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /start a new account instead/i }))
    expect(screen.getByLabelText(/what is your name/i)).toBeInTheDocument()
  })

  it('uses a stored invitation to create a society administrator', async () => {
    inviteStorage.save('invite-token-123456789012345', 'administrator')
    api.checkInvitation.mockResolvedValue({ valid: true, society_name: 'Green Meadows', invited_email: 'a@example.com', expires_at: '' })
    api.onboardSocietyAdmin.mockResolvedValue(makeProfile('society_admin'))
    const user = userEvent.setup()
    open('/onboarding', newEmailUser({ signupHints: { full_name: 'Anita Shah' } }))
    expect(await screen.findByText('Green Meadows')).toBeInTheDocument()
    await agree(user)
    await user.click(screen.getByRole('button', { name: /continue/i }))
    await waitFor(() => expect(api.onboardSocietyAdmin).toHaveBeenCalledWith(expect.objectContaining({ invitation_token: 'invite-token-123456789012345' })))
    expect(inviteStorage.read()).toBeNull()
  })

  it('uses a stored invitation for an office helper', async () => {
    inviteStorage.save('invite-token-123456789012345', 'office_helper')
    api.checkInvitation.mockResolvedValue({ valid: true, society_name: 'Green Meadows', invited_email: 'a@example.com', invited_name: 'Kiran', expires_at: '' })
    api.onboardHelper.mockResolvedValue(makeProfile('society_helper'))
    const user = userEvent.setup()
    open('/onboarding', newEmailUser({ signupHints: { full_name: 'Kiran' } }))
    expect(await screen.findByText(/administrator still has to approve you/i)).toBeInTheDocument()
    await agree(user)
    await user.click(screen.getByRole('button', { name: /continue/i }))
    await waitFor(() => expect(api.onboardHelper).toHaveBeenCalledWith(expect.objectContaining({ invitation_token: 'invite-token-123456789012345' })))
    expect(api.onboardSocietyAdmin).not.toHaveBeenCalled()
  })

  it('an invitation for another email opens nothing', async () => {
    inviteStorage.save('invite-token-123456789012345', 'administrator')
    api.checkInvitation.mockResolvedValue({ valid: true, society_name: 'Green Meadows', invited_email: 'other@example.com', invited_name: null, expires_at: '' })
    open('/onboarding', newEmailUser())
    expect(await screen.findByText('This invitation is for other@example.com')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /i agree/i })).not.toBeInTheDocument()
  })
})

describe('society invitation link', () => {
  it.each([
    ['invitation_used', 'This invitation was already used. Log in with the invited email.'],
    ['invitation_expired', 'This invitation link is too old.'],
    ['invitation_revoked', 'This invitation was taken back.'],
  ])('says why a link does not work: %s', async (code, words) => {
    api.checkInvitation.mockRejectedValue(new ApiError(410, code, words))
    open('/register/society?token=some-token-0000000000000')
    expect(await screen.findByText(words)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^password/i)).not.toBeInTheDocument()
  })

  it('refuses a missing or old invitation', async () => {
    api.checkInvitation.mockRejectedValue(new Error('invalid'))
    open('/register/society?token=bad-token-000000000000000')
    expect(await screen.findByText(/this invitation does not work/i)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^password/i)).not.toBeInTheDocument()
  })

  it('works only with the invited email', async () => {
    api.checkInvitation.mockResolvedValue({ valid: true, society_name: 'Green Meadows', invited_email: 'invited@example.com', expires_at: '' })
    const user = userEvent.setup()
    open('/register/society?token=good-token-00000000000000')
    expect(await screen.findByDisplayValue('invited@example.com')).toBeDisabled()
    await user.type(screen.getByLabelText(/^password/i), 'secret123')
    await user.type(screen.getByLabelText(/type the password again/i), 'secret123')
    await user.click(screen.getByRole('button', { name: 'Join' }))
    await waitFor(() => expect(authService.signUp).toHaveBeenCalledWith(expect.objectContaining({ email: 'invited@example.com', requestedAccountType: 'society_admin' })))
    expect(inviteStorage.read()).toEqual({ token: 'good-token-00000000000000', kind: 'administrator' })
  })
})

describe('links in emails', () => {
  it('sends a confirmed user on to the next step', () => {
    renderWithProviders(
      <Routes>
        <Route path="/onboarding" element={<p>next step</p>} />
        <Route path="*" element={<AppRoutes />} />
      </Routes>,
      { route: '/verify-email?code=abc', auth: newEmailUser() },
    )
    expect(screen.getByText('next step')).toBeInTheDocument()
  })

  it('asks to log in when the link was opened in another browser', () => {
    open('/verify-email?code=abc')
    expect(screen.getByRole('heading', { name: /your email is confirmed/i })).toBeInTheDocument()
  })

  it('explains a link that did not work', () => {
    open('/verify-email?error=access_denied&error_code=otp_expired')
    expect(screen.getByText(/this link did not work/i)).toBeInTheDocument()
  })
})
