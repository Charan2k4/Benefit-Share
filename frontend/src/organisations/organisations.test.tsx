/** Staffing agencies: their pages, what workers answer, and what households can ask. */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgencyDashboard } from '@/dashboards/agency/AgencyDashboard'
import { AgencyPlacementsPage } from '@/dashboards/agency/AgencyPlacementsPage'
import { AgencyWorkersPage } from '@/dashboards/agency/AgencyWorkersPage'
import { AgencyPlacements } from '@/dashboards/employer/AgencyPlacements'
import { OrganisationsPage } from '@/dashboards/worker/OrganisationsPage'
import { ApiError } from '@/services/apiClient'
import { agencyDashboard, household, placement, rosterWorker } from '@/test/fixtures'
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'
import type { Placement, ReplacementRequest, WorkerOrganisation } from '@/types/api'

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

const agency = signedInAs('staffing_agency')
const worker = signedInAs('worker')

describe('agency: home', () => {
  it('shows who works where, and no money', async () => {
    api.agencyDashboard.mockResolvedValue(agencyDashboard)
    renderWithProviders(<AgencyDashboard />, { auth: agency })
    expect(await screen.findByText('Kumar family')).toBeInTheDocument()
    expect(screen.getByText(/lakshmi devi/i)).toBeInTheDocument()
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
      start_date: null,
      message: null,
      replacement_request_id: null,
    })
    expect(await screen.findByText(/we asked lakshmi devi about kumar family/i)).toBeInTheDocument()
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
    expect(api.placementLeave).toHaveBeenCalledWith('placement-1', { leave_from: '2026-12-15', leave_until: '2026-12-20' })
    expect(await screen.findByText('On leave. Until 20 Dec 2026.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back at work' }))
    expect(api.placementBack).toHaveBeenCalledWith('placement-1')
  })

  it('offers another worker for a household that asked for one', async () => {
    const user = userEvent.setup()
    const request: ReplacementRequest = {
      id: 'replacement-1',
      placement_id: 'placement-1',
      worker_name: 'Lakshmi Devi',
      household,
      reason: 'Going to her village',
      needed_from: '2026-12-20',
      status: 'open',
      created_at: '2026-12-10T10:00:00Z',
      closed_at: null,
      close_reason: null,
    } as ReplacementRequest
    api.agencyWorkers.mockResolvedValue([rosterWorker, { ...rosterWorker, id: 'roster-2', name: 'Sunita' }])
    api.agencyReplacements.mockResolvedValue([request])
    api.agencyPreviewHousehold.mockResolvedValue(household)
    api.proposePlacement.mockResolvedValue({ ...placement, id: 'placement-2', worker_name: 'Sunita', status: 'proposed' })
    Element.prototype.scrollIntoView = vi.fn()
    renderWithProviders(<AgencyPlacementsPage />, { auth: agency })
    expect(await screen.findByText('Reason: Going to her village')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Suggest another worker' }))
    expect(screen.getByText('New worker for Kumar family, in place of Lakshmi Devi')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Household Code'), 'ABCD2345')
    await user.click(screen.getByRole('button', { name: 'Check Household Code' }))
    await user.selectOptions(await screen.findByLabelText('Name of the worker'), 'roster-2')
    await user.type(screen.getByLabelText('Work'), 'Cooking')
    await user.click(screen.getByRole('button', { name: 'Ask the worker' }))
    expect(api.proposePlacement).toHaveBeenCalledWith(expect.objectContaining({ roster_id: 'roster-2', replacement_request_id: 'replacement-1' }))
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
