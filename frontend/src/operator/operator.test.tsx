/** The BenefitShare team's pages. The server checks the role again for each of these calls. */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/App'
import { ApiError } from '@/services/apiClient'
import { operatorOverview } from '@/test/fixtures'
import { renderWithProviders, signedInAs } from '@/test/render'
import type { ApplicationToCheck, InvitationForOperator, PersonDetails, RecoveryToCheck, SocietyForOperator, VolunteerToCheck } from '@/types/api'

const api = vi.hoisted(() => ({
  health: vi.fn(async () => ({ status: 'ok' })),
  unreadCount: vi.fn(async () => ({ unread: 0 })),
  operatorOverview: vi.fn(),
  applicationsToCheck: vi.fn(),
  decideApplication: vi.fn(),
  volunteersToCheck: vi.fn(),
  decideVolunteer: vi.fn(),
  stopVolunteer: vi.fn(),
  recoveriesToCheck: vi.fn(),
  decideRecovery: vi.fn(),
  deletionsToWatch: vi.fn(),
  operatorSocieties: vi.fn(),
  addSociety: vi.fn(),
  operatorInvitations: vi.fn(),
  inviteAdministrator: vi.fn(),
  revokeInvitation: vi.fn(),
  people: vi.fn(),
  person: vi.fn(),
  suspendPerson: vi.fn(),
  reactivatePerson: vi.fn(),
  resetSetup: vi.fn(),
  operatorHistory: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

beforeEach(() => vi.clearAllMocks())

const open = (route: string) => {
  const user = userEvent.setup()
  renderWithProviders(<AppRoutes />, { route: `/operator/${route}`, auth: signedInAs('operator') })
  return user
}

const agency: ApplicationToCheck = {
  id: 'app-1',
  kind: 'staffing_agency',
  status: 'pending',
  applicant_name: 'Meera Joshi',
  applicant_email: 'meera@example.com',
  contact_phone: '+919812300000',
  organisation_name: 'Helping Hands',
  address: null,
  city: 'Hyderabad',
  state: null,
  service_areas: 'Madhapur',
  gst_number: null,
  message: null,
  created_at: '2026-12-10T10:00:00Z',
  decided_at: null,
  decision_note: null,
}

describe('home of the team', () => {
  it('shows what waits first, then the number of accounts', async () => {
    api.operatorOverview.mockResolvedValue(operatorOverview)
    open('dashboard')
    expect(await screen.findByRole('heading', { name: 'Waiting for an answer: 3' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Agency applications (2)' })).toHaveAttribute('href', '/operator/agencies')
    expect(screen.getByRole('link', { name: 'Volunteer applications (1)' })).toHaveAttribute('href', '/operator/volunteers')
    expect(screen.queryByRole('link', { name: /Lost mobile numbers/ })).not.toBeInTheDocument()
    expect(screen.getByText('All open accounts').parentElement).toHaveTextContent('12')
    expect(screen.getByText(/signed in as: platform operator/i)).toBeInTheDocument()
    expect(screen.getByText(/never show salaries, payments/i)).toBeInTheDocument()
  })
})

describe('applications of agencies', () => {
  it('approves only after asking once more', async () => {
    api.applicationsToCheck.mockResolvedValueOnce([agency]).mockResolvedValue([])
    api.decideApplication.mockResolvedValue(operatorOverview)
    const user = open('agencies')
    expect(await screen.findByText('Helping Hands')).toBeInTheDocument()
    expect(screen.getByText('meera@example.com')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    expect(screen.getByText('Approve Helping Hands?')).toBeInTheDocument()
    expect(api.decideApplication).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Yes, approve' }))
    expect(api.decideApplication).toHaveBeenCalledExactlyOnceWith('app-1', expect.objectContaining({ decision: 'approve' }))
    expect(await screen.findByText('Nobody is waiting')).toBeInTheDocument()
  })

  it('needs a reason for a no, and shows when the server refuses', async () => {
    api.applicationsToCheck.mockResolvedValue([agency])
    api.decideApplication.mockRejectedValue(new ApiError(409, 'already_decided', 'Somebody else has answered this.'))
    const user = open('agencies')
    await user.click(await screen.findByRole('button', { name: 'Do not approve' }))
    await user.click(screen.getByRole('button', { name: 'Do not approve' }))
    expect(api.decideApplication).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText(/^Reason/), 'Please add the registration number.')
    await user.click(screen.getByRole('button', { name: 'Do not approve' }))
    expect(api.decideApplication).toHaveBeenCalledExactlyOnceWith('app-1', { decision: 'reject', reason: 'Please add the registration number.' })
    expect(await screen.findByText('Somebody else has answered this.')).toBeInTheDocument()
  })
})

describe('volunteers and lost numbers', () => {
  const volunteer: VolunteerToCheck = {
    id: 'vol-1',
    status: 'pending',
    name: 'Farida Khan',
    role: 'volunteer',
    email: 'farida@example.com',
    contact_phone: '+919812345678',
    city: 'Hyderabad',
    areas: ['Madhapur'],
    skills: ['bank'],
    about: null,
    created_at: '2026-12-10T10:00:00Z',
    decided_at: null,
    decision_reason: null,
    ended_by_workers: [],
  }

  it('a volunteer is approved only after somebody spoke to them', async () => {
    api.volunteersToCheck.mockResolvedValue([volunteer])
    api.decideVolunteer.mockResolvedValue([{ ...volunteer, status: 'active' }])
    const user = open('volunteers')
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    const yes = screen.getByRole('button', { name: 'Yes, approve' })
    expect(yes).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: /i spoke to this person/i }))
    await user.click(yes)
    expect(api.decideVolunteer).toHaveBeenCalledExactlyOnceWith('vol-1', expect.objectContaining({ decision: 'approve', identity_checked: true }))
    expect(await screen.findByRole('button', { name: 'Stop this volunteer' })).toBeInTheDocument()
  })

  it('says how to check who somebody is before an old account is opened', async () => {
    const recovery: RecoveryToCheck = {
      id: 'rec-1',
      full_name: 'Lakshmi Devi',
      old_phone: '+919123456780',
      new_phone: '+919876543210',
      details: null,
      created_at: '2026-12-10T10:00:00Z',
      account_name: 'Lakshmi Devi',
      account_since: '2026-11-01T10:00:00Z',
      ask: [{ name: 'Kumar family', contact: '+919812300000' }],
    }
    api.recoveriesToCheck.mockResolvedValue([recovery])
    api.deletionsToWatch.mockResolvedValue([])
    const user = open('lost-numbers')
    expect(await screen.findByText(/kumar family/i)).toBeInTheDocument()
    expect(screen.getByText(/if you are not sure, do not approve/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    expect(screen.getByRole('button', { name: 'Yes, approve' })).toBeDisabled()
  })
})

describe('societies and invitations', () => {
  const society: SocietyForOperator = { id: 'soc-1', society_name: 'Green Meadows', address: 'MG Road', city: 'Hyderabad', state: 'Telangana', administrators: 0, homes: 0, created_at: '2026-12-01T10:00:00Z' }
  const invitation: InvitationForOperator = {
    id: 'inv-1',
    society: 'Green Meadows',
    email: 'anita@example.com',
    status: 'active',
    invited_by_society: false,
    created_at: '2026-12-10T10:00:00Z',
    expires_at: '2026-12-17T10:00:00Z',
    used_at: null,
  }

  it('makes a link that is shown once', async () => {
    api.operatorSocieties.mockResolvedValue([society])
    api.operatorInvitations.mockResolvedValue([])
    api.inviteAdministrator.mockResolvedValue({ society: 'Green Meadows', email: 'anita@example.com', expires_at: '2026-12-17T10:00:00Z', url: 'https://app.example.com/register/society?token=abc' })
    const user = open('societies')
    await user.selectOptions(await screen.findByLabelText('Society name', { selector: 'select' }), 'soc-1')
    await user.type(screen.getByLabelText('Email of the administrator'), 'anita@example.com')
    await user.click(screen.getByRole('button', { name: 'Create a link' }))
    expect(api.inviteAdministrator).toHaveBeenCalledExactlyOnceWith({ society_id: 'soc-1', email: 'anita@example.com' })
    expect(await screen.findByText('https://app.example.com/register/society?token=abc')).toBeInTheDocument()
  })

  it('takes an invitation back', async () => {
    api.operatorSocieties.mockResolvedValue([society])
    api.operatorInvitations.mockResolvedValue([invitation])
    api.revokeInvitation.mockResolvedValue([{ ...invitation, status: 'revoked' }])
    const user = open('societies')
    await user.click(await screen.findByRole('button', { name: 'Take back this invitation' }))
    expect(api.revokeInvitation).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Take back this invitation' }))
    expect(api.revokeInvitation).toHaveBeenCalledExactlyOnceWith('inv-1')
    expect(await screen.findByText('No open invitation.')).toBeInTheDocument()
  })
})

describe('accounts', () => {
  const person: PersonDetails = {
    id: 'person-1',
    full_name: 'Ravi Kumar',
    role: 'employer',
    account_status: 'active',
    approval: null,
    created_at: '2026-12-01T10:00:00Z',
    email: 'ravi@example.com',
    phone: null,
    phone_verified: false,
    organisation: null,
    closed: false,
    closes_on: null,
    can_suspend: true,
    can_reactivate: false,
    reset_problem: 'records',
    history: [],
  }

  it('looks for a person by name and by role', async () => {
    api.people.mockResolvedValue({ total: 1, people: [person] })
    const user = open('accounts')
    expect(await screen.findByRole('link', { name: /ravi kumar/i })).toHaveAttribute('href', '/operator/accounts/person-1')
    await user.type(screen.getByLabelText('Name, email or phone number'), 'ravi')
    await user.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(api.people).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'ravi' })))
    await user.selectOptions(screen.getByLabelText('Role'), 'employer')
    await waitFor(() => expect(api.people).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'ravi', role: 'employer' })))
  })

  it('pauses an account with a reason, and never offers to change the role', async () => {
    api.person.mockResolvedValue(person)
    api.suspendPerson.mockResolvedValue({ ...person, account_status: 'suspended', can_suspend: false, can_reactivate: true })
    const user = open('accounts/person-1')
    expect(await screen.findByRole('heading', { level: 1, name: 'Ravi Kumar' })).toBeInTheDocument()
    expect(screen.getByText(/already has records, so it stays/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Let this person choose again' })).not.toBeInTheDocument()
    expect(within(screen.getByRole('main')).queryByRole('combobox', { name: 'Role' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Pause this account' }))
    await user.type(screen.getByLabelText(/^Reason/), 'Asked for money')
    await user.click(screen.getByRole('button', { name: 'Pause this account' }))
    expect(api.suspendPerson).toHaveBeenCalledExactlyOnceWith('person-1', 'Asked for money')
    expect(await screen.findByRole('button', { name: 'Let the account work again' })).toBeInTheDocument()
  })
})

it('the history names who did what', async () => {
  api.operatorHistory.mockResolvedValue([
    { id: 'log-1', action: 'account_suspended', by: 'Asha Menon', details: { person: 'Ravi Kumar', reason: 'Asked for money' }, created_at: '2026-12-10T10:00:00Z' },
  ])
  open('history')
  expect(await screen.findByText(/ravi kumar.*asked for money/i)).toBeInTheDocument()
  expect(screen.getByText(/asha menon,/i)).toBeInTheDocument()
})
