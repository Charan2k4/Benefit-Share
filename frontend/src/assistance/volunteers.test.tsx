/** Help with papers: the worker's side, the volunteer's side and the way to become a volunteer. */
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import { PaperHelpPage } from '@/assistance/PaperHelpPage'
import { VolunteerPage } from '@/assistance/VolunteerPage'
import { ApiError } from '@/services/apiClient'
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'
import type { OpenPaperHelp, PaperHelpHome, PaperHelpRequest, Volunteer, VolunteerHome, VolunteerMatch, VolunteerOffer } from '@/types/api'
import { wantsToVolunteer } from '@/utils/remember'

const api = vi.hoisted(() => ({
  health: vi.fn(async () => ({ status: 'ok' })),
  unreadCount: vi.fn(async () => ({ unread: 0 })),
  paperHelp: vi.fn(),
  askVolunteers: vi.fn(),
  closePaperHelp: vi.fn(),
  answerVolunteer: vi.fn(),
  endVolunteerHelp: vi.fn(),
  volunteer: vi.fn(),
  saveVolunteer: vi.fn(),
  pauseVolunteering: vi.fn(),
  offerHelp: vi.fn(),
  withdrawOffer: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))
const signUp = vi.hoisted(() => vi.fn())
vi.mock('@/services/authService', () => ({ signUp }))

beforeEach(() => {
  vi.clearAllMocks()
  freezeToday()
  window.scrollTo = vi.fn()
  localStorage.clear()
  localStorage.setItem('benefitshare.language', 'en')
})
afterEach(() => vi.useRealTimers())

const offer: VolunteerOffer = {
  id: 'offer-1',
  status: 'offered',
  name: 'Meera Joshi',
  about: 'I worked in a bank for 10 years.',
  city: 'Hyderabad',
  areas: ['Madhapur'],
  times: ['weekend_morning'],
  message: 'I can meet you on Saturday.',
  phone: null,
}

const request: PaperHelpRequest = {
  id: 'request-1',
  kind: 'bank',
  details: 'I want to open an account.',
  city: 'Hyderabad',
  area: 'Madhapur',
  times: [],
  created_at: '2026-12-10T10:00:00Z',
  status: 'open',
  closed_at: null,
  offers: [],
}

const home = (...requests: PaperHelpRequest[]): PaperHelpHome => ({ requests, suggested_city: 'Hyderabad', suggested_area: 'Madhapur' })

describe('worker: help with papers and forms', () => {
  const open = (saved: PaperHelpHome, route = '/worker/help/paper-help') => {
    api.paperHelp.mockResolvedValue(saved)
    return renderWithProviders(<PaperHelpPage />, { auth: signedInAs('worker'), route })
  }

  it('asks volunteers, starting with the area of the last time', async () => {
    const user = userEvent.setup()
    open(home())
    expect(await screen.findByText('Never tell anybody an OTP, a PIN or a password.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ask for help' }))
    expect(screen.getByLabelText('City')).toHaveValue('Hyderabad')
    expect(screen.getByLabelText(/^Area/)).toHaveValue('Madhapur')
    await user.click(screen.getByRole('button', { name: 'Ask volunteers' }))
    expect(screen.getByText('Choose one.')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Bank account' }))
    await user.click(screen.getByRole('checkbox', { name: 'Sat, Sun, morning' }))
    api.askVolunteers.mockResolvedValue(home(request))
    await user.click(screen.getByRole('button', { name: 'Ask volunteers' }))
    expect(await screen.findByText('Sent. We tell you when a volunteer offers help.')).toBeInTheDocument()
    expect(api.askVolunteers).toHaveBeenCalledExactlyOnceWith({ kind: 'bank', city: 'Hyderabad', area: 'Madhapur', times: ['weekend_morning'], details: null })
    expect(screen.getByText('No volunteer has answered yet.')).toBeInTheDocument()
  })

  it('opens the form for a scheme when the worker comes from there', async () => {
    open(home(), '/worker/help/paper-help?kind=scheme')
    expect(await screen.findByRole('radio', { name: 'Government scheme' })).toBeChecked()
  })

  it('shows who offers help, and the number only after saying yes', async () => {
    const user = userEvent.setup()
    open(home({ ...request, offers: [offer] }))
    expect(await screen.findByText('Meera Joshi wants to help you.')).toBeInTheDocument()
    expect(screen.getByText('I can meet you on Saturday.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Call/ })).not.toBeInTheDocument()
    api.answerVolunteer.mockResolvedValue(home({ ...request, status: 'matched', offers: [{ ...offer, status: 'accepted', phone: '+919812345678' }] }))
    await user.click(screen.getByRole('button', { name: 'Yes, please help me' }))
    expect(api.answerVolunteer).toHaveBeenCalledExactlyOnceWith('offer-1', true)
    expect(await screen.findByText('Meera Joshi helps you.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /98123 45678/ })).toHaveAttribute('href', 'tel:+919812345678')
  })

  it('ends the help with a reason for the team, or says that all is done', async () => {
    const user = userEvent.setup()
    const matched = home({ ...request, status: 'matched', offers: [{ ...offer, status: 'accepted', phone: '+919812345678' }] })
    open(matched)
    await user.click(await screen.findByRole('button', { name: 'I do not want this help any more' }))
    await user.type(screen.getByLabelText(/What was wrong\?/), 'She asked for money')
    api.endVolunteerHelp.mockResolvedValue(matched)
    await user.click(screen.getByRole('button', { name: 'Stop the help' }))
    expect(api.endVolunteerHelp).toHaveBeenCalledExactlyOnceWith('offer-1', 'She asked for money')

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    api.closePaperHelp.mockResolvedValue(home({ ...request, status: 'done', offers: [{ ...offer, status: 'done' }] }))
    await user.click(screen.getByRole('button', { name: 'Everything is done' }))
    expect(api.closePaperHelp).toHaveBeenCalledExactlyOnceWith('request-1', 'done')
    expect(await screen.findByText('Older requests')).toBeInTheDocument()
    expect(screen.getByText('Meera Joshi helped you.')).toBeInTheDocument()
  })

  it('asks before it takes a request back', async () => {
    const user = userEvent.setup()
    open(home(request))
    await user.click(await screen.findByRole('button', { name: 'I do not need this any more' }))
    expect(api.closePaperHelp).not.toHaveBeenCalled()
    api.closePaperHelp.mockResolvedValue(home({ ...request, status: 'cancelled' }))
    await user.click(screen.getByRole('button', { name: 'I do not need this any more' }))
    expect(api.closePaperHelp).toHaveBeenCalledExactlyOnceWith('request-1', 'cancel')
    expect(await screen.findByText('You did not need this any more.')).toBeInTheDocument()
  })
})

const profile: Volunteer = {
  status: 'active',
  contact_phone: '+919812345678',
  city: 'Hyderabad',
  areas: ['Madhapur'],
  skills: ['bank'],
  times: ['weekend_morning'],
  about: null,
  decision_reason: null,
}
const wanted: OpenPaperHelp = { id: 'request-1', kind: 'bank', city: 'Hyderabad', area: 'Madhapur', times: [], created_at: '2026-12-10T10:00:00Z', near: true }
const match: VolunteerMatch = { ...wanted, id: 'offer-1', status: 'offered', message: null, worker: null, details: null, files: [] }

describe('volunteer', () => {
  const open = (saved: Partial<VolunteerHome>, auth = signedInAs('employer')) => {
    api.volunteer.mockResolvedValue({ profile: null, open_requests: [], matches: [], ...saved })
    return renderWithProviders(<VolunteerPage />, { auth })
  }

  it('offers to help: rules first, then what, where and when', async () => {
    const user = userEvent.setup()
    wantsToVolunteer.save('yes')
    open({})
    expect(await screen.findByText('Help is always free. Never ask for money.')).toBeInTheDocument()
    expect(wantsToVolunteer.read()).toBeNull() // the page is open now
    // The number of the account is a suggestion.
    expect(screen.getByLabelText('Mobile number')).toHaveValue('9876543210')
    await user.click(screen.getByRole('button', { name: 'Offer my help' }))
    expect(screen.getAllByText('Choose at least one.')).toHaveLength(2)
    expect(api.saveVolunteer).not.toHaveBeenCalled()

    await user.click(screen.getByRole('checkbox', { name: 'Ration card' }))
    await user.click(screen.getByRole('checkbox', { name: 'Bank account' }))
    await user.type(screen.getByLabelText('City'), 'Hyderabad')
    await user.type(screen.getByLabelText(/In which areas\?/), 'Madhapur, Kondapur')
    await user.click(screen.getByRole('checkbox', { name: 'Sat, Sun, morning' }))
    api.saveVolunteer.mockResolvedValue({ profile: { ...profile, status: 'pending' }, open_requests: [], matches: [] })
    await user.click(screen.getByRole('button', { name: 'Offer my help' }))
    expect(api.saveVolunteer).toHaveBeenCalledExactlyOnceWith({
      contact_phone: '+919876543210',
      city: 'Hyderabad',
      areas: ['Madhapur', 'Kondapur'],
      skills: ['bank', 'ration_card'],
      times: ['weekend_morning'],
      about: null,
    })
    expect(await screen.findByText('Your application is waiting for review.')).toBeInTheDocument()
    expect(screen.queryByText('They need help')).not.toBeInTheDocument()
  })

  it('sees who needs help without a name, and offers it', async () => {
    const user = userEvent.setup()
    open({ profile, open_requests: [wanted] })
    expect(await screen.findByText('In your area')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'I can help' }))
    await user.type(screen.getByLabelText(/A few words for the worker/), 'Saturday at the bank?')
    api.offerHelp.mockRejectedValueOnce(new ApiError(409, 'help_already_found', 'Somebody else is helping already. Thank you!'))
    await user.click(screen.getByRole('button', { name: 'Send my offer' }))
    expect(await screen.findByText('Somebody else is helping already. Thank you!')).toBeInTheDocument()
    api.offerHelp.mockResolvedValue({ profile, open_requests: [], matches: [match] })
    await user.click(screen.getByRole('button', { name: 'Send my offer' }))
    expect(api.offerHelp).toHaveBeenLastCalledWith('request-1', 'Saturday at the bank?')
    expect(await screen.findByText('Waiting for the worker’s answer.')).toBeInTheDocument()
    expect(screen.getByText('Nobody near you needs help right now')).toBeInTheDocument()
  })

  it('sees the name and the number after the worker said yes, and can step back', async () => {
    const user = userEvent.setup()
    open({ profile, matches: [{ ...match, status: 'accepted', worker: { name: 'Lakshmi Devi', phone: '+919876543210' }, details: 'I want to open an account.' }] })
    expect(await screen.findByText('You help Lakshmi Devi.')).toBeInTheDocument()
    expect(screen.getByText('I want to open an account.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /98765 43210/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'I cannot help any more' }))
    expect(screen.getByText('The worker will look for somebody else.')).toBeInTheDocument()
    api.withdrawOffer.mockResolvedValue({ profile, open_requests: [], matches: [{ ...match, status: 'withdrawn' }] })
    await user.click(screen.getByRole('button', { name: 'I cannot help any more' }))
    expect(api.withdrawOffer).toHaveBeenCalledExactlyOnceWith('offer-1')
    expect(await screen.findByText('You could not help.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /98765 43210/ })).not.toBeInTheDocument()
  })

  it('takes a break', async () => {
    const user = userEvent.setup()
    open({ profile, open_requests: [wanted] })
    api.pauseVolunteering.mockResolvedValue({ profile: { ...profile, status: 'paused' }, open_requests: [], matches: [] })
    await user.click(await screen.findByRole('checkbox', { name: /I am taking a break/ }))
    expect(api.pauseVolunteering).toHaveBeenCalledExactlyOnceWith(true)
    expect(await screen.findByRole('checkbox', { name: /I am taking a break/ })).toBeChecked()
    expect(screen.queryByText('They need help')).not.toBeInTheDocument()
  })

  it('reads why the team said no, and can correct the details', async () => {
    open({ profile: { ...profile, status: 'rejected', decision_reason: 'We could not reach you.' } })
    expect(await screen.findByText('We could not approve your offer.')).toBeInTheDocument()
    expect(screen.getByText('Reason: We could not reach you.')).toBeInTheDocument()
    expect(screen.getByLabelText('City')).toHaveValue('Hyderabad')
    expect(screen.getByRole('button', { name: 'Offer my help' })).toBeInTheDocument()
  })

  it('cannot send anything after the team stopped the volunteer', async () => {
    open({ profile: { ...profile, status: 'stopped', decision_reason: 'Asked for money.' } })
    expect(await screen.findByText('You cannot volunteer here any more.')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('becoming a volunteer', () => {
  it('explains it, then creates an account that opens the page for volunteers', async () => {
    const user = userEvent.setup()
    renderWithProviders(<AppRoutes />, { route: '/volunteer' })
    expect(await screen.findByRole('heading', { name: 'Help a worker with papers and forms' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/login')
    await user.click(screen.getByRole('link', { name: 'Join as a volunteer' }))
    expect(await screen.findByRole('button', { name: 'Join' })).toBeInTheDocument()
    expect(wantsToVolunteer.read()).toBe('yes')
    await user.type(screen.getByLabelText('Your name'), 'Meera Joshi')
    await user.type(screen.getByLabelText('Email'), 'meera@example.com')
    await user.type(screen.getByLabelText('Password'), 'a-good-password-1')
    await user.type(screen.getByLabelText(/again/i), 'a-good-password-1')
    signUp.mockResolvedValue(undefined)
    await user.click(screen.getByRole('button', { name: 'Join' }))
    // A volunteer is a role of its own, not a household account.
    expect(signUp).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ fullName: 'Meera Joshi', requestedAccountType: 'volunteer' }))
  })

  it.each(['society_helper', 'operator'] as const)('a %s cannot volunteer with the same login', async (role) => {
    renderWithProviders(<AppRoutes />, { route: '/volunteer', auth: signedInAs(role) })
    expect(await screen.findByRole('heading', { name: 'You already have an account' })).toBeInTheDocument()
    expect(api.volunteer).not.toHaveBeenCalled()
  })

  it.each([
    ['worker', '/worker/profile'],
    ['employer', '/employer/profile'],
    ['society_admin', '/society/profile'],
    ['staffing_agency', '/agency/profile'],
  ] as const)('opens the own page of a signed-in %s', async (role, profilePage) => {
    api.volunteer.mockResolvedValue({ profile: null, open_requests: [], matches: [] })
    renderWithProviders(<AppRoutes />, { route: '/volunteer', auth: signedInAs(role) })
    expect(await screen.findByRole('heading', { name: 'Volunteer', level: 1 })).toBeInTheDocument()
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Back' })).toHaveAttribute('href', profilePage)
  })

  it('continues there after the login', async () => {
    wantsToVolunteer.save('yes')
    api.volunteer.mockResolvedValue({ profile: null, open_requests: [], matches: [] })
    renderWithProviders(<AppRoutes />, { route: '/login', auth: signedInAs('employer') })
    expect(await screen.findByRole('heading', { name: 'Volunteer', level: 1 })).toBeInTheDocument()
  })
})
