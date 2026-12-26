/** Staffing agencies: their pages, what workers answer, and what households can ask. */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgencyDashboard } from '@/dashboards/agency/AgencyDashboard'
import { AgencyPlacementsPage } from '@/dashboards/agency/AgencyPlacementsPage'
import { AgencyReplacementsPage } from '@/dashboards/agency/AgencyReplacementsPage'
import { AgencyReportsPage } from '@/dashboards/agency/AgencyReportsPage'
import { AgencyTodayPage } from '@/dashboards/agency/AgencyTodayPage'
import { AgencyWorkersPage } from '@/dashboards/agency/AgencyWorkersPage'
import { AgencyPlacements } from '@/dashboards/employer/AgencyPlacements'
import { OrganisationsPage } from '@/dashboards/worker/OrganisationsPage'
import { ApiError } from '@/services/apiClient'
import { agencyDashboard, household, placement, rosterWorker } from '@/test/fixtures'
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'
import type { MonthlyPlacements, Placement, ReplacementRequest, WorkerOrganisation } from '@/types/api'

const api = vi.hoisted(() => ({
  agencyDashboard: vi.fn(),
  agencyWorkers: vi.fn(),
  agencyPlacements: vi.fn(),
  agencyReplacements: vi.fn(),
  inviteAgencyWorker: vi.fn(),
  removeAgencyWorker: vi.fn(),
  agencyPreviewHousehold: vi.fn(),
  proposePlacement: vi.fn(),
  placementLeave: vi.fn(),
  placementBack: vi.fn(),
  endPlacement: vi.fn(),
  setPlacementDays: vi.fn(),
  agencyWorkingToday: vi.fn(),
  agencyMonth: vi.fn(),
  downloadAgencyMonth: vi.fn(),
  refuseReplacement: vi.fn(),
  workerOrganisations: vi.fn(),
  workerPlacements: vi.fn(),
  answerOrganisation: vi.fn(),
  leaveOrganisation: vi.fn(),
  acceptPlacement: vi.fn(),
  declinePlacement: vi.fn(),
  askForReplacement: vi.fn(),
  cancelReplacement: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

const invitation: WorkerOrganisation = {
  id: 'member-1',
  kind: 'staffing_agency',
  organisation_name: 'Helping Hands',
  contact_person: 'Meera Joshi',
  contact_phone: '+919812300000',
  city: 'Hyderabad',
  relationship: 'worker',
  job_title: null,
  start_date: null,
  work_schedule: null,
  status: 'invited',
  invited_at: '2026-12-01T10:00:00Z',
  ended_at: null,
  homes: [],
  checks: [],
}

beforeEach(() => {
  vi.clearAllMocks()
  freezeToday()
  api.agencyWorkers.mockResolvedValue([rosterWorker])
  api.agencyPlacements.mockResolvedValue([])
  api.agencyReplacements.mockResolvedValue([])
})
afterEach(() => vi.useRealTimers())

const replacement: ReplacementRequest = {
  id: 'replacement-1',
  placement_id: 'placement-1',
  status: 'open',
  requested_by: 'household',
  stand_in: false,
  reason: 'We need evenings',
  needed_from: '2026-12-20',
  needed_until: null,
  created_at: '2026-12-10T10:00:00Z',
  closed_at: null,
  close_note: null,
  worker_name: 'Lakshmi Devi',
  filled_by: null,
  offered_to: [],
  household,
  work_description: 'Cooking',
}

const agency = signedInAs('staffing_agency')
const worker = signedInAs('worker')

describe('agency: home', () => {
  it('shows who works where, and no money', async () => {
    api.agencyDashboard.mockResolvedValue(agencyDashboard)
    renderWithProviders(<AgencyDashboard />, { auth: agency })
    expect(await screen.findByText('Kumar family')).toBeInTheDocument()
    expect(screen.getByText(/lakshmi devi/i)).toBeInTheDocument()
    expect(screen.getByText('Planned to work today').parentElement).toHaveTextContent('1')
    expect(screen.getByText('Workers placed this month').parentElement).toHaveTextContent('1')
    expect(document.body.textContent).not.toMatch(/₹|salary/i)
  })
})

describe('agency: list of workers', () => {
  it('asks a worker by mobile number, without saying whether the number has an account', async () => {
    const user = userEvent.setup()
    api.inviteAgencyWorker.mockResolvedValue({ ...rosterWorker, id: 'roster-2', name: 'Sunita', status: 'invited', phone: '+919876500000' })
    renderWithProviders(<AgencyWorkersPage />, { auth: agency })
    await user.type(await screen.findByLabelText('Name of the worker'), 'Sunita')
    await user.type(screen.getByLabelText('Mobile number'), '123')
    await user.click(screen.getByRole('button', { name: 'Ask this worker' }))
    expect(await screen.findByText(/mobile number with 10 digits/i)).toBeInTheDocument()
    expect(api.inviteAgencyWorker).not.toHaveBeenCalled()

    await user.clear(screen.getByLabelText('Mobile number'))
    await user.type(screen.getByLabelText('Mobile number'), '98765 00000')
    await user.click(screen.getByRole('button', { name: 'Ask this worker' }))
    expect(api.inviteAgencyWorker).toHaveBeenCalledWith({ name: 'Sunita', phone: '+919876500000', note: null })
    expect(await screen.findByText('Sunita will see your request after logging in with this number.')).toBeInTheDocument()
    await waitFor(() => expect(api.agencyWorkers).toHaveBeenCalledTimes(2))
  })

  it('removes a worker only after a second step', async () => {
    const user = userEvent.setup()
    api.agencyPlacements.mockResolvedValue([placement])
    api.removeAgencyWorker.mockResolvedValue({ ...rosterWorker, status: 'ended' })
    renderWithProviders(<AgencyWorkersPage />, { auth: agency })
    expect(await screen.findByText('Works there now.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove from list' }))
    expect(screen.getByText(/open placements of this worker end too/i)).toBeInTheDocument()
    expect(api.removeAgencyWorker).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Remove from list' }))
    expect(api.removeAgencyWorker).toHaveBeenCalledWith('roster-1', null)
  })
})

describe('agency: placements', () => {
  it('checks the home first, then asks the worker', async () => {
    const user = userEvent.setup()
    api.agencyPreviewHousehold.mockResolvedValue(household)
    api.proposePlacement.mockResolvedValue({ ...placement, status: 'proposed' })
    renderWithProviders(<AgencyPlacementsPage />, { auth: agency, route: '/agency/placements?worker=roster-1' })
    await user.type(await screen.findByLabelText('Household Code'), 'abcd 2345')
    await user.click(screen.getByRole('button', { name: 'Check Household Code' }))
    expect(api.agencyPreviewHousehold).toHaveBeenCalledWith('ABCD2345')
    expect(await screen.findByText('Kumar family')).toBeInTheDocument()
    expect(screen.getByLabelText('Name of the worker')).toHaveValue('roster-1')

    await user.click(screen.getByRole('button', { name: 'Ask the worker' }))
    expect(await screen.findByText('Please fill this in.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Work'), 'Cooking')
    await user.click(screen.getByRole('button', { name: 'Ask the worker' }))
    expect(api.proposePlacement).toHaveBeenCalledWith({
      roster_id: 'roster-1',
      household_code: 'ABCD2345',
      work_description: 'Cooking',
      work_schedule: null,
      work_days: null,
      start_date: null,
      message: null,
      replacement_request_id: null,
    })
    expect(await screen.findByText(/we asked lakshmi devi about kumar family/i)).toBeInTheDocument()
  })

  it('writes down a leave and looks for somebody in the same step', async () => {
    const user = userEvent.setup()
    api.agencyPlacements.mockResolvedValue([placement])
    api.placementLeave.mockResolvedValue({ ...placement, status: 'on_leave', open_replacement: true })
    renderWithProviders(<AgencyPlacementsPage />, { auth: agency })
    await user.click(await screen.findByRole('button', { name: 'On leave' }))
    await user.type(screen.getByLabelText(/last day of leave/i), '2026-12-10')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.placementLeave).not.toHaveBeenCalled() // the last day is before the first
    await user.clear(screen.getByLabelText(/last day of leave/i))
    await user.type(screen.getByLabelText(/last day of leave/i), '2026-12-20')
    await user.click(screen.getByRole('checkbox', { name: /find somebody for this time/i }))
    await user.type(screen.getByLabelText(/note for your team/i), 'Can cook')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.placementLeave).toHaveBeenCalledWith('placement-1', { leave_from: '2026-12-15', leave_until: '2026-12-20', find_stand_in: true, note: 'Can cook' })
  })

  it('changes the days of the plan', async () => {
    const user = userEvent.setup()
    api.agencyPlacements.mockResolvedValue([placement])
    api.setPlacementDays.mockResolvedValue(placement)
    renderWithProviders(<AgencyPlacementsPage />, { auth: agency })
    await user.click(await screen.findByRole('button', { name: 'Change the days' }))
    const form = within(screen.getByRole('button', { name: 'Save' }).closest('form')!)
    await user.click(form.getByRole('checkbox', { name: 'Saturday' }))
    await user.click(form.getByRole('button', { name: 'Save' }))
    expect(api.setPlacementDays).toHaveBeenCalledWith('placement-1', [1, 2, 3, 4, 5])
  })

  it('marks leave and return', async () => {
    const user = userEvent.setup()
    api.agencyPlacements.mockResolvedValueOnce([placement]).mockResolvedValue([{ ...placement, status: 'on_leave', leave_from: '2026-12-15', leave_until: '2026-12-20' }])
    api.placementLeave.mockResolvedValue({ ...placement, status: 'on_leave' })
    api.placementBack.mockResolvedValue(placement)
    renderWithProviders(<AgencyPlacementsPage />, { auth: agency })
    await user.click(await screen.findByRole('button', { name: 'On leave' }))
    await user.type(screen.getByLabelText(/last day of leave/i), '2026-12-20')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.placementLeave).toHaveBeenCalledWith('placement-1', { leave_from: '2026-12-15', leave_until: '2026-12-20', find_stand_in: false, note: null })
    expect(await screen.findByText('On leave. From 15 Dec 2026 until 20 Dec 2026.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back at work' }))
    expect(api.placementBack).toHaveBeenCalledWith('placement-1')
  })

  it('answers a request for somebody else without asking for the Household Code again', async () => {
    const user = userEvent.setup()
    api.agencyWorkers.mockResolvedValue([rosterWorker, { ...rosterWorker, id: 'roster-2', name: 'Sunita' }])
    api.agencyReplacements.mockResolvedValue([replacement])
    api.proposePlacement.mockResolvedValue({ ...placement, id: 'placement-2', worker_name: 'Sunita', status: 'proposed' })
    renderWithProviders(<AgencyPlacementsPage />, { auth: agency, route: '/agency/placements?replaces=replacement-1' })
    expect(await screen.findByText('In place of Lakshmi Devi')).toBeInTheDocument()
    expect(screen.queryByLabelText('Household Code')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Work')).toHaveValue('Cooking')
    await user.selectOptions(screen.getByLabelText('Name of the worker'), 'roster-2')
    await user.click(screen.getByRole('button', { name: 'Ask the worker' }))
    expect(api.proposePlacement).toHaveBeenCalledWith(
      expect.objectContaining({ roster_id: 'roster-2', household_code: null, start_date: '2026-12-20', replacement_request_id: 'replacement-1' }),
    )
  })
})

describe('agency: replacements', () => {
  it('lists the homes that need somebody, and says no with a reason', async () => {
    const user = userEvent.setup()
    const done: ReplacementRequest = { ...replacement, id: 'replacement-0', status: 'filled', filled_by: 'Sunita', closed_at: '2026-12-01T10:00:00Z' }
    api.agencyReplacements.mockImplementation(async (closed = false) => (closed ? [done] : [{ ...replacement, offered_to: ['Sunita', 'Asha'] }]))
    api.refuseReplacement.mockResolvedValue(done)
    renderWithProviders(<AgencyReplacementsPage />, { auth: agency })
    expect((await screen.findAllByText('Kumar family asks for someone else in place of Lakshmi Devi.')).length).toBeGreaterThan(0)
    expect(screen.getByText('You asked Sunita and Asha. No final answer yet.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Suggest another worker' })).toHaveAttribute('href', '/agency/placements?replaces=replacement-1')
    expect(screen.getByText(/sunita came instead\./i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'We cannot help' }))
    expect(screen.getByText('The household is told that you cannot send anybody.')).toBeInTheDocument()
    await user.type(screen.getByLabelText(/reason/i), 'Nobody is free')
    await user.click(screen.getByRole('button', { name: 'We cannot help' }))
    expect(api.refuseReplacement).toHaveBeenCalledWith('replacement-1', 'Nobody is free')
  })

  it('shows a leave as a time that needs somebody', async () => {
    const standIn: ReplacementRequest = { ...replacement, requested_by: 'agency', stand_in: true, reason: 'On leave', needed_from: '2026-12-21', needed_until: '2026-12-23' }
    api.agencyReplacements.mockImplementation(async (closed = false) => (closed ? [] : [standIn]))
    renderWithProviders(<AgencyReplacementsPage />, { auth: agency })
    expect(await screen.findByText('Kumar family needs somebody while Lakshmi Devi is on leave.')).toBeInTheDocument()
    expect(screen.getByText(/21\s?–\s?23 dec 2026/i)).toBeInTheDocument()
    expect(screen.queryByText(/^reason/i)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop looking' })).toBeInTheDocument()
  })
})

describe('agency: working today', () => {
  it('is a plan and never says that somebody arrived', async () => {
    api.agencyWorkingToday.mockResolvedValue([
      { state: 'planned', placement },
      { state: 'on_leave', placement: { ...placement, id: 'p-2', worker_name: 'Sunita', status: 'on_leave', leave_until: '2026-12-20' } },
      { state: 'days_unknown', placement: { ...placement, id: 'p-3', worker_name: 'Asha', work_days: null } },
    ])
    renderWithProviders(<AgencyTodayPage />, { auth: agency })
    const group = async (name: string) => within((await screen.findByRole('heading', { name })).closest('section')!)
    expect((await group('Should be at work (1)')).getByText('Lakshmi Devi')).toBeInTheDocument()
    const away = await group('On leave (1)')
    expect(away.getByText('Sunita')).toBeInTheDocument()
    expect(away.getByText('Until 20 Dec 2026.')).toBeInTheDocument()
    expect((await group('Days not added (1)')).getByRole('link')).toHaveAttribute('href', '/agency/placements')
    expect(screen.getByText(/does not check who arrived/i)).toBeInTheDocument()
  })
})

describe('agency: monthly report', () => {
  const report: MonthlyPlacements = {
    month: '2026-12',
    workers: 2,
    households: 1,
    started: 1,
    ended: 0,
    placements: [
      { placement_id: 'p-1', worker_name: 'Lakshmi Devi', household: 'Kumar family', first_day: '2026-12-01', last_day: null, days: 15, stand_in: false },
      { placement_id: 'p-2', worker_name: 'Sunita', household: 'Kumar family', first_day: '2026-12-05', last_day: '2026-12-08', days: 4, stand_in: true },
    ],
  }

  it('counts days for the bill, says that wages are not in it, and downloads the same month', async () => {
    const user = userEvent.setup()
    api.agencyMonth.mockImplementation(async (month: string) => ({ ...report, month }))
    api.downloadAgencyMonth.mockResolvedValue(undefined)
    renderWithProviders(<AgencyReportsPage />, { auth: agency })
    const row = (await screen.findByText('Sunita')).closest('li')!
    expect(row).toHaveTextContent('5 Dec 2026 to 8 Dec 2026 · During a leave')
    expect(row).toHaveTextContent('Days: 4')
    expect(screen.getByText(/this report holds no wages/i)).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/₹/)

    await user.click(screen.getByRole('button', { name: /previous month|month before|earlier/i }))
    await waitFor(() => expect(api.agencyMonth).toHaveBeenLastCalledWith('2026-11'))
    await user.click(screen.getByRole('button', { name: 'Download as spreadsheet' }))
    expect(api.downloadAgencyMonth).toHaveBeenCalledWith('2026-11')
  })
})

describe('worker: agencies and societies', () => {
  beforeEach(() => {
    api.workerOrganisations.mockResolvedValue([invitation])
    api.workerPlacements.mockResolvedValue([])
  })

  it('says what the agency can see before the worker answers', async () => {
    const user = userEvent.setup()
    api.answerOrganisation.mockResolvedValue({ ...invitation, status: 'active' })
    renderWithProviders(<OrganisationsPage />, { auth: worker })
    expect(await screen.findByText('Do you want Helping Hands to find work for you?')).toBeInTheDocument()
    expect(screen.getByText(/they never see your salary or other homes/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Yes' }))
    expect(api.answerOrganisation).toHaveBeenCalledWith('member-1', true)
    await waitFor(() => expect(api.workerOrganisations).toHaveBeenCalledTimes(2))
  })

  it('can say no', async () => {
    const user = userEvent.setup()
    api.answerOrganisation.mockResolvedValue({ ...invitation, status: 'declined' })
    renderWithProviders(<OrganisationsPage />, { auth: worker })
    await user.click(await screen.findByRole('button', { name: 'No' }))
    expect(api.answerOrganisation).toHaveBeenCalledWith('member-1', false)
  })

  it('accepts or declines a suggested home', async () => {
    const user = userEvent.setup()
    const offer: Placement = { ...placement, status: 'proposed', message: 'Near your home' }
    api.workerOrganisations.mockResolvedValue([{ ...invitation, status: 'active' }])
    api.workerPlacements.mockResolvedValue([offer])
    api.acceptPlacement.mockRejectedValueOnce(new ApiError(409, 'placement_closed', 'This suggestion is no longer open.')).mockResolvedValue({ ...offer, status: 'accepted' })
    renderWithProviders(<OrganisationsPage />, { auth: worker })
    expect(await screen.findByText('Near your home')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Yes, I want this work' }))
    expect(await screen.findByText('This suggestion is no longer open.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Yes, I want this work' }))
    expect(api.acceptPlacement).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(api.workerPlacements).toHaveBeenCalledTimes(2))
  })

  it('can leave the list at any time', async () => {
    const user = userEvent.setup()
    api.workerOrganisations.mockResolvedValue([{ ...invitation, status: 'active' }])
    api.leaveOrganisation.mockResolvedValue({ ...invitation, status: 'ended' })
    renderWithProviders(<OrganisationsPage />, { auth: worker })
    await user.click(await screen.findByRole('button', { name: 'Leave this list' }))
    expect(screen.getByText(/your work and salary records stay with you/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/reason/i), 'Found work myself')
    await user.click(screen.getByRole('button', { name: 'Leave this list' }))
    expect(api.leaveOrganisation).toHaveBeenCalledWith('member-1', 'Found work myself')
  })
})

describe('employer: worker from an agency', () => {
  it('asks the agency for someone else, with a reason', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    api.askForReplacement.mockResolvedValue({ id: 'replacement-1' })
    renderWithProviders(<AgencyPlacements placements={[placement]} onChange={onChange} />, { auth: signedInAs('employer') })
    await user.click(screen.getByRole('button', { name: 'Ask for someone else' }))
    const form = within(screen.getByLabelText('Why do you need someone else?').closest('form')!)
    await user.click(form.getByRole('button', { name: 'Ask the agency' }))
    expect(await form.findByText('Write a short reason.')).toBeInTheDocument()
    await user.type(form.getByLabelText('Why do you need someone else?'), 'We need evenings')
    await user.click(form.getByRole('button', { name: 'Ask the agency' }))
    expect(api.askForReplacement).toHaveBeenCalledWith('placement-1', { reason: 'We need evenings', needed_from: null })
    await waitFor(() => expect(onChange).toHaveBeenCalled())
  })

  it('shows nothing when no worker comes from an agency', () => {
    renderWithProviders(<AgencyPlacements placements={[{ ...placement, status: 'ended' }]} onChange={vi.fn()} />, { auth: signedInAs('employer') })
    expect(screen.queryByText('Through a staffing agency')).not.toBeInTheDocument()
  })
})
