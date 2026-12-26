/** Societies: homes, workers, checks and reports, and what workers and households answer. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmployerProfilePage } from '@/dashboards/employer/EmployerProfilePage'
import { SocietyProfilePage } from '@/dashboards/society/SocietyProfilePage'
import { OrganisationsPage } from '@/dashboards/worker/OrganisationsPage'
import { ApiError } from '@/services/apiClient'
import { SocietyHomesPage } from '@/society/SocietyHomesPage'
import { SocietyReportPage } from '@/society/SocietyReportPage'
import { SocietyWorkerPage } from '@/society/SocietyWorkerPage'
import { SocietyWorkersPage } from '@/society/SocietyWorkersPage'
import { SocietyQuestions } from '@/society/MySociety'
import { employerDashboard, makeProfile, noSociety, rosterWorker, society } from '@/test/fixtures'
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'
import type { SocietyHome, SocietyReport, SocietyWorker, WorkerCheck, WorkerOrganisation } from '@/types/api'

const api = vi.hoisted(() => ({
  societyHomes: vi.fn(),
  buildings: vi.fn(),
  addBuilding: vi.fn(),
  renameBuilding: vi.fn(),
  removeBuilding: vi.fn(),
  inviteHome: vi.fn(),
  answerHome: vi.fn(),
  changeHomePlace: vi.fn(),
  removeHome: vi.fn(),
  societyWorkers: vi.fn(),
  inviteSocietyWorker: vi.fn(),
  inviteSocietyStaff: vi.fn(),
  updateSocietyStaff: vi.fn(),
  removeSocietyWorker: vi.fn(),
  proposeWorkerHome: vi.fn(),
  endWorkerHome: vi.fn(),
  recordCheck: vi.fn(),
  cancelCheck: vi.fn(),
  societyReport: vi.fn(),
  downloadSocietyList: vi.fn(),
  societyHistory: vi.fn(),
  societyProfile: vi.fn(),
  societyInvitations: vi.fn(),
  mySociety: vi.fn(),
  answerSociety: vi.fn(),
  answerSocietyWorker: vi.fn(),
  endSocietyWorker: vi.fn(),
  workerOrganisations: vi.fn(),
  workerPlacements: vi.fn(),
  answerWorkHome: vi.fn(),
  endWorkHome: vi.fn(),
  employerProfile: vi.fn(),
  societyDirectory: vi.fn(),
  updateEmployerProfile: vi.fn(),
  messagePreferences: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

const home: SocietyHome = {
  id: 'home-1',
  status: 'confirmed',
  name: 'Kumar family',
  contact: 'Ravi Kumar',
  building_id: 'tower-a',
  building: 'Tower A',
  unit: '402',
  asked_at: '2026-12-01T10:00:00Z',
  confirmed_at: '2026-12-02T10:00:00Z',
  closed_at: null,
  closed_by: null,
  active_workers: 2,
}
const asking: SocietyHome = { ...home, id: 'home-2', status: 'waiting_society', name: 'Rao family', building_id: null, building: null, unit: 'B-12', confirmed_at: null, active_workers: null }
const buildings = [
  { id: 'tower-a', name: 'Tower A', homes: 1 },
  { id: 'tower-b', name: 'Tower B', homes: 0 },
]
const worker: SocietyWorker = { ...rosterWorker, relationship: 'worker', job_title: null, work_schedule: null, start_date: null, homes: [], checks: [] }
const gardener: SocietyWorker = { ...worker, id: 'roster-2', name: 'Ravi Mali', relationship: 'housekeeping_staff', job_title: 'Gardener', work_schedule: '7 to 11', start_date: '2026-12-01' }
const check: WorkerCheck = { id: 'check-1', kind: 'identity', checked_on: '2026-12-10', valid_until: null, note: 'Saw the card', voided_at: null, void_reason: null }

beforeEach(() => {
  vi.clearAllMocks()
  freezeToday()
  api.societyHomes.mockResolvedValue([home])
  api.buildings.mockResolvedValue(buildings)
  api.societyWorkers.mockResolvedValue([worker, gardener])
  api.workerPlacements.mockResolvedValue([])
  api.messagePreferences.mockResolvedValue({ whatsapp_available: false })
})
afterEach(() => vi.useRealTimers())

const asSociety = { auth: signedInAs('society_admin') }
const openWorker = (id = 'roster-1') =>
  renderWithProviders(
    <Routes>
      <Route path="/society/workers/:id" element={<SocietyWorkerPage />} />
    </Routes>,
    { ...asSociety, route: `/society/workers/${id}` },
  )

describe('homes', () => {
  it('lets the society answer a home that wants to join, with building and flat', async () => {
    api.societyHomes.mockResolvedValue([asking, home])
    api.answerHome.mockResolvedValue([])
    const user = userEvent.setup()
    renderWithProviders(<SocietyHomesPage />, asSociety)
    const section = within(await screen.findByRole('region', { name: 'They want to join' }))
    await user.selectOptions(section.getByLabelText('Building'), 'Tower B')
    await user.click(section.getByRole('button', { name: 'Yes, it is our home' }))
    expect(api.answerHome).toHaveBeenCalledWith('home-2', { accept: true, building_id: 'tower-b', unit: 'B-12' })
    await waitFor(() => expect(api.societyHomes).toHaveBeenCalledTimes(2))
  })

  it('shows where a home is and how many people work there, and nothing else about them', async () => {
    renderWithProviders(<SocietyHomesPage />, asSociety)
    expect(await screen.findByText('Tower A, 402')).toBeInTheDocument()
    expect(screen.getByText('People who work there: 2')).toBeInTheDocument()
    expect(screen.queryByText(/lakshmi/i)).not.toBeInTheDocument()
  })

  it('asks a home by its code, however it is typed', async () => {
    api.inviteHome.mockResolvedValue([home])
    const user = userEvent.setup()
    renderWithProviders(<SocietyHomesPage />, asSociety)
    const code = await screen.findByLabelText('Household Code')
    await user.type(code, 'abc')
    await user.click(screen.getByRole('button', { name: 'Ask this home' }))
    expect(screen.getByText('A Household Code has 8 letters and numbers.')).toBeInTheDocument()
    expect(api.inviteHome).not.toHaveBeenCalled()
    await user.clear(code)
    await user.type(code, 'abcd-2345')
    await user.click(screen.getByRole('button', { name: 'Ask this home' }))
    expect(api.inviteHome).toHaveBeenCalledWith({ code: 'ABCD2345', building_id: null, unit: null })
    expect(await screen.findByText(/you will get a message when the household answers/i)).toBeInTheDocument()
  })

  it('removes a home only after asking again', async () => {
    api.removeHome.mockResolvedValue([])
    const user = userEvent.setup()
    renderWithProviders(<SocietyHomesPage />, asSociety)
    await user.click(await screen.findByRole('button', { name: 'Remove from the society' }))
    expect(api.removeHome).not.toHaveBeenCalled()
    expect(screen.getByText(/Kumar family is told/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove from the society' }))
    expect(api.removeHome).toHaveBeenCalledWith('home-1')
  })

  it('offers to remove only empty buildings', async () => {
    renderWithProviders(<SocietyHomesPage />, asSociety)
    await screen.findByText('Tower A, Tower B')
    const rows = screen.getAllByRole('listitem', { hidden: true })
    const row = (name: string) => within(rows.find((item) => within(item).queryByText(name, { exact: true }))!)
    expect(row('Tower A').queryByRole('button', { name: 'Remove', hidden: true })).not.toBeInTheDocument()
    expect(row('Tower B').getByRole('button', { name: 'Remove', hidden: true })).toBeInTheDocument()
  })
})

describe('workers', () => {
  it('separates staff from people who work in homes, and says whose identity is not checked', async () => {
    api.societyWorkers.mockResolvedValue([worker, { ...gardener, checks: [check] }])
    renderWithProviders(<SocietyWorkersPage />, asSociety)
    const staff = within(await screen.findByRole('region', { name: 'They work for the society' }))
    expect(staff.getByRole('link')).toHaveAttribute('href', '/society/workers/roster-2')
    expect(staff.queryByText('Identity not checked yet')).not.toBeInTheDocument()
    const others = within(screen.getByRole('region', { name: 'They work in homes' }))
    expect(others.getByText('Identity not checked yet')).toBeInTheDocument()
  })

  it('finds somebody in a long list by name, number or home, and has no search field in a short one', async () => {
    const user = userEvent.setup()
    const names = ['Asha', 'Bina', 'Chitra', 'Deepa', 'Esha', 'Farida', 'Geeta', 'Hema']
    const many = names.map((name, index) => ({ ...worker, id: `w-${index}`, name: `${name} Devi`, phone: `+9198765432${10 + index}` }))
    const home = { id: 'h', household: 'Rao family', place: 'Tower B, 402', status: 'confirmed' as const, confirmed_at: null }
    api.societyWorkers.mockResolvedValue([...many, { ...gardener, homes: [home] }])
    const page = renderWithProviders(<SocietyWorkersPage />, asSociety)
    const field = await screen.findByRole('searchbox', { name: 'Look for a name, number or home' })
    await user.type(field, 'geeta')
    expect(screen.getByRole('status')).toHaveTextContent('Found: 1')
    expect(screen.getByRole('link', { name: /Geeta Devi/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Asha Devi/ })).not.toBeInTheDocument()
    await user.clear(field)
    await user.type(field, '98765 43212')
    expect(screen.getByRole('link', { name: /Chitra Devi/ })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Found: 1')
    await user.clear(field)
    await user.type(field, 'rao 402')
    expect(screen.getByRole('link', { name: new RegExp(gardener.name) })).toBeInTheDocument()
    await user.type(field, ' nobody')
    expect(screen.getByRole('status')).toHaveTextContent('Nothing found.')
    page.unmount()

    api.societyWorkers.mockResolvedValue([worker, gardener])
    renderWithProviders(<SocietyWorkersPage />, asSociety)
    expect(await screen.findByRole('link', { name: new RegExp(gardener.name) })).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })

  it('needs a job for staff and never asks for the salary', async () => {
    api.inviteSocietyStaff.mockResolvedValue({ ...gardener, status: 'invited' })
    const user = userEvent.setup()
    renderWithProviders(<SocietyWorkersPage />, asSociety)
    await user.type(await screen.findByLabelText('Name of the worker'), 'Ravi Mali')
    await user.type(screen.getByLabelText(/mobile number/i), '9876543210')
    await user.click(screen.getByLabelText('For the society itself'))
    expect(screen.queryByLabelText(/salary/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ask this worker' }))
    expect(api.inviteSocietyStaff).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText('Job'), 'Gardener')
    await user.click(screen.getByRole('button', { name: 'Ask this worker' }))
    expect(api.inviteSocietyStaff).toHaveBeenCalledWith({
      name: 'Ravi Mali',
      phone: '+919876543210',
      note: null,
      job_title: 'Gardener',
      work_schedule: null,
      start_date: null,
    })
  })

  it('changes the job of staff', async () => {
    api.updateSocietyStaff.mockResolvedValue(gardener)
    const user = userEvent.setup()
    openWorker('roster-2')
    await user.click(await screen.findByRole('button', { name: 'Change' }))
    const job = screen.getByLabelText('Job')
    await user.clear(job)
    await user.type(job, 'Head gardener')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.updateSocietyStaff).toHaveBeenCalledWith('roster-2', { job_title: 'Head gardener', work_schedule: '7 to 11', start_date: '2026-12-01' })
  })

  it('asks about a home where somebody works', async () => {
    api.societyHomes.mockResolvedValue([home, asking])
    api.proposeWorkerHome.mockResolvedValue(worker)
    const user = userEvent.setup()
    openWorker()
    const choice = await screen.findByLabelText('Home')
    // Only homes that belong to the society.
    expect(within(choice).getAllByRole('option').map((option) => option.textContent)).toEqual(['Choose a home', 'Kumar family, Tower A, 402'])
    await user.selectOptions(choice, 'home-1')
    await user.click(screen.getByRole('button', { name: 'Ask both' }))
    expect(api.proposeWorkerHome).toHaveBeenCalledWith('roster-1', 'home-1')
  })

  it('writes down a check, and shows the refusal of a document number', async () => {
    api.recordCheck.mockRejectedValueOnce(new ApiError(422, 'check_note_number', 'Please do not write the number of a document.'))
    api.recordCheck.mockResolvedValue(worker)
    const user = userEvent.setup()
    openWorker()
    await user.click(await screen.findByRole('button', { name: 'Write down a check' }))
    expect(screen.queryByLabelText(/valid until/i)).not.toBeInTheDocument() // only a police verification ends
    await user.selectOptions(screen.getByLabelText('What did you check?'), 'police')
    fireEvent.change(screen.getByLabelText(/valid until/i), { target: { value: '2027-12-15' } })
    await user.type(screen.getByLabelText(/^Note/), '1234 5678 9012')
    await user.click(screen.getByRole('button', { name: 'Save this check' }))
    expect(await screen.findByText('Please do not write the number of a document.')).toBeInTheDocument()
    await user.clear(screen.getByLabelText(/^Note/))
    await user.click(screen.getByRole('button', { name: 'Save this check' }))
    expect(api.recordCheck).toHaveBeenLastCalledWith('roster-1', { kind: 'police', checked_on: '2026-12-15', valid_until: '2027-12-15', note: null })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save this check' })).not.toBeInTheDocument())
  })

  it('cancels a wrong check with a reason and keeps it visible', async () => {
    const cancelled = { ...check, id: 'check-0', voided_at: '2026-12-11T10:00:00Z', void_reason: 'Wrong person' }
    api.societyWorkers.mockResolvedValue([{ ...worker, checks: [check, cancelled] }])
    api.cancelCheck.mockResolvedValue(worker)
    const user = userEvent.setup()
    openWorker()
    expect(await screen.findByText('Cancelled: Wrong person')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'This check is wrong' })) // only the check that still counts
    await user.click(screen.getByRole('button', { name: 'Cancel this check' }))
    expect(screen.getByText('Write a short reason.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('What is wrong?'), 'Other card')
    await user.click(screen.getByRole('button', { name: 'Cancel this check' }))
    expect(api.cancelCheck).toHaveBeenCalledWith('check-1', 'Other card')
  })

  it('says so when somebody is not on the list', async () => {
    openWorker('nobody')
    expect(await screen.findByText('This worker is not on your list.')).toBeInTheDocument()
  })
})

describe('report', () => {
  const report: SocietyReport = {
    month: '2026-12-01',
    homes: { confirmed: 3, waiting: 1, joined: 2, left: 0 },
    buildings: [{ name: 'Tower A', homes: 2, workers: 5 }, { name: null, homes: 1, workers: 0 }],
    workers: { on_list: 6, staff: 2, waiting: 1, joined: 4, left: 1, identity_checked: 5, identity_missing: 1, police_valid: 3, police_ends_soon: 1, police_expired: 0, police_missing: 2 },
    staff: [{ job_title: 'Guard', people: 2 }],
  }
  const number = (label: string) => screen.getByText(label).nextSibling?.textContent

  it('shows the numbers of a month and saves the lists', async () => {
    api.societyReport.mockResolvedValue(report)
    api.downloadSocietyList.mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderWithProviders(<SocietyReportPage />, asSociety)
    expect(await screen.findByText('Homes that joined')).toBeInTheDocument()
    expect([number('Homes that joined'), number('They work in homes'), number('They work for the society'), number('Guard')]).toEqual(['2', '4', '2', '2'])
    expect(document.body.textContent).not.toMatch(/₹/)
    await user.click(screen.getByRole('button', { name: /list of workers/i }))
    expect(api.downloadSocietyList).toHaveBeenCalledWith('workers')
    await user.click(screen.getByRole('button', { name: /month before|earlier month|previous/i }))
    await waitFor(() => expect(api.societyReport).toHaveBeenLastCalledWith('2026-11'))
  })

  it('does not go into the future', async () => {
    api.societyReport.mockResolvedValue(report)
    const user = userEvent.setup()
    renderWithProviders(<SocietyReportPage />, asSociety)
    const next = await screen.findByRole('button', { name: /next/i })
    expect(next).toBeDisabled()
    await user.click(next)
    expect(api.societyReport).toHaveBeenCalledTimes(1)
  })
})

describe('history of the society', () => {
  it('is loaded when it is opened', async () => {
    api.societyProfile.mockResolvedValue(society)
    api.societyInvitations.mockResolvedValue([])
    api.societyHistory.mockResolvedValue([{ id: 'h1', action: 'home_confirmed', actor_role: 'employer', details: { household: 'Kumar family' }, created_at: '2026-12-02T10:00:00Z' }])
    renderWithProviders(<SocietyProfilePage />, asSociety)
    const title = await screen.findByText('History')
    expect(api.societyHistory).not.toHaveBeenCalled()
    const details = title.closest('details')!
    details.open = true
    fireEvent(details, new Event('toggle'))
    expect(await screen.findByText('Kumar family joined your society.')).toBeInTheDocument()
  })
})

describe('household', () => {
  const view = { society: 'Green Meadows', status: 'confirmed' as const, place: 'Tower A, 402', unit: '402', workers: [{ id: 'link-1', worker: 'Lakshmi Devi', status: 'waiting_household' as const }] }

  it('answers for its home and for a worker', async () => {
    api.answerSociety.mockResolvedValue(view)
    api.answerSocietyWorker.mockResolvedValue(view)
    const changed = vi.fn()
    const user = userEvent.setup()
    const { unmount } = renderWithProviders(<SocietyQuestions view={{ ...noSociety, society: 'Green Meadows', status: 'waiting_household' }} onChanged={changed} />)
    expect(screen.getByText('Is your home in Green Meadows?')).toBeInTheDocument()
    expect(screen.getByText(/never sees salaries/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Yes' }))
    expect(api.answerSociety).toHaveBeenCalledWith(true)
    unmount()
    renderWithProviders(<SocietyQuestions view={view} onChanged={changed} />)
    expect(screen.getByText('Does Lakshmi Devi work in your home?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'No' }))
    expect(api.answerSocietyWorker).toHaveBeenCalledWith('link-1', false)
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('shows nothing without a question', () => {
    renderWithProviders(<SocietyQuestions view={noSociety} onChanged={vi.fn()} />)
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it('chooses a society with the flat number and sees that the society must answer', async () => {
    const employer = employerDashboard.employer
    api.employerProfile.mockResolvedValue({ profile: makeProfile('employer'), employer })
    api.societyDirectory.mockResolvedValue([{ id: 'society-1', society_name: 'Green Meadows', city: 'Hyderabad' }])
    api.mySociety.mockResolvedValueOnce(noSociety)
    api.mySociety.mockResolvedValue({ ...view, status: 'waiting_society', place: '402', workers: [] })
    api.updateEmployerProfile.mockResolvedValue({ ...employer, society: { id: 'society-1', society_name: 'Green Meadows', city: 'Hyderabad' } })
    const user = userEvent.setup()
    renderWithProviders(<EmployerProfilePage />, { auth: signedInAs('employer') })
    const choice = await screen.findByLabelText('Residential society')
    expect(screen.queryByLabelText(/flat or house number/i)).not.toBeInTheDocument()
    await user.selectOptions(choice, 'society-1')
    await user.type(screen.getByLabelText(/flat or house number/i), '402')
    await user.click(within(choice.closest('form')!).getByRole('button', { name: 'Save' }))
    expect(api.updateEmployerProfile).toHaveBeenCalledWith(expect.objectContaining({ society_id: 'society-1', society_unit: '402' }))
    expect(await screen.findByText('Waiting for the answer of Green Meadows.')).toBeInTheDocument()
  })
})

describe('worker', () => {
  const membership: WorkerOrganisation = {
    id: 'roster-1',
    kind: 'society',
    organisation_name: 'Green Meadows',
    city: 'Hyderabad',
    contact_person: null,
    contact_phone: null,
    relationship: 'worker',
    job_title: null,
    work_schedule: null,
    start_date: null,
    status: 'active',
    invited_at: '2026-12-01T10:00:00Z',
    ended_at: null,
    homes: [{ id: 'link-1', household: 'Kumar family', place: '402', status: 'waiting_worker', confirmed_at: null }],
    checks: [check],
  }

  it('is asked about a home first and sees every check', async () => {
    api.workerOrganisations.mockResolvedValue([membership])
    api.answerWorkHome.mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderWithProviders(<OrganisationsPage />, { auth: signedInAs('worker') })
    const question = within(await screen.findByRole('region', { name: 'They ask you' }))
    expect(question.getByText('Do you work at Kumar family?')).toBeInTheDocument()
    await user.click(question.getByRole('button', { name: 'Yes' }))
    expect(api.answerWorkHome).toHaveBeenCalledWith('link-1', true)
    await waitFor(() => expect(api.workerOrganisations).toHaveBeenCalledTimes(2))
    expect(screen.getByText('Saw the card')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'This check is wrong' })).not.toBeInTheDocument()
  })

  it('can say that the work in a home is over', async () => {
    api.workerOrganisations.mockResolvedValue([{ ...membership, homes: [{ ...membership.homes[0], status: 'confirmed', confirmed_at: '2026-12-03T10:00:00Z' }] }])
    api.endWorkHome.mockResolvedValue(undefined)
    const user = userEvent.setup()
    renderWithProviders(<OrganisationsPage />, { auth: signedInAs('worker') })
    await user.click(await screen.findByRole('button', { name: 'I do not work there any more' }))
    await user.click(screen.getByRole('button', { name: 'I do not work there any more' }))
    expect(api.endWorkHome).toHaveBeenCalledWith('link-1')
  })
})
