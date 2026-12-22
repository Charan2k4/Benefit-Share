/** The three dashboards render their sections, placeholders and data. */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EmployerDashboard } from '@/dashboards/employer/EmployerDashboard'
import { SocietyDashboard } from '@/dashboards/society/SocietyDashboard'
import { WorkerDashboard } from '@/dashboards/worker/WorkerDashboard'
import { WorkerProfilePage } from '@/dashboards/worker/WorkerProfilePage'
import { DashboardLayout } from '@/layouts/DashboardLayout'
import { ApiError } from '@/services/apiClient'
import {
  consolidatedMonth,
  employerDashboard,
  employmentSummary,
  notifications,
  societyDashboard,
  transaction,
  workerDashboard,
} from '@/test/fixtures'
import { renderWithProviders, signedInAs } from '@/test/render'

const api = vi.hoisted(() => ({
  workerDashboard: vi.fn(),
  employerDashboard: vi.fn(),
  societyDashboard: vi.fn(),
  workerProfile: vi.fn(),
  updateWorkerProfile: vi.fn(),
  updateAccount: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

describe('dashboards', () => {
  beforeEach(() => vi.clearAllMocks())

  it('worker home shows greeting, alerts, this month and the connect prompt', async () => {
    api.workerDashboard.mockResolvedValue(workerDashboard)
    renderWithProviders(<WorkerDashboard />, { auth: signedInAs('worker') })
    expect(await screen.findByRole('heading', { name: 'Lakshmi' })).toBeInTheDocument()
    expect(screen.getByText('Madhapur, Hyderabad')).toBeInTheDocument()
    expect(screen.getByText(/profile not verified yet/i)).toBeInTheDocument()
    for (const label of ['Salary due', 'Money received', 'Outstanding']) expect(screen.getByText(label)).toBeInTheDocument()
    expect(screen.getByText(/no households yet/i)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /connect with a household/i })[0]).toHaveAttribute('href', '/worker/work')
    // Only the later milestones (expenses M7, attendance M6) are still marked as coming soon.
    expect(screen.getAllByText(/coming soon/i)).toHaveLength(2)
  })

  it('worker home lists households, recent records and notifications with formatted amounts', async () => {
    api.workerDashboard.mockResolvedValue({
      ...workerDashboard,
      households: [employmentSummary],
      this_month: consolidatedMonth,
      recent_records: [{ employment_id: 'emp-1', counterpart_name: 'Ravi Kumar', transaction }],
      notifications,
    })
    renderWithProviders(<WorkerDashboard />, { auth: signedInAs('worker') })
    expect(await screen.findByRole('link', { name: /kumar family/i })).toHaveAttribute('href', '/worker/work/emp-1')
    expect(screen.getByText('₹4,000')).toBeInTheDocument()
    expect(screen.getByText(/ravi kumar recorded a payment of ₹7,000 for december 2026/i)).toBeInTheDocument()
    expect(screen.getByText(/1 new/i)).toBeInTheDocument()
  })

  it('employer home links every quick action to a working page', async () => {
    api.employerDashboard.mockResolvedValue({ ...employerDashboard, pending_requests: 2 })
    renderWithProviders(<EmployerDashboard />, { auth: signedInAs('employer') })
    expect(await screen.findByText(/hello, ravi/i)).toBeInTheDocument()
    const actions = screen.getByRole('region', { name: /quick actions/i })
    expect(within(actions).getByRole('link', { name: /edit household/i })).toHaveAttribute('href', '/employer/profile')
    expect(within(actions).getByRole('link', { name: /review requests/i })).toHaveAttribute('href', '/employer/requests')
    expect(within(actions).getByRole('link', { name: /record a payment/i })).toHaveAttribute('href', '/employer/workers')
    expect(within(actions).queryByText(/coming soon/i)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /2 waiting for your reply/i })).toHaveAttribute('href', '/employer/requests')
    for (const heading of ['Connected workers', 'Worker requests', 'Assistance requests', 'Notifications']) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    }
  })

  it('society overview shows counts and affiliated households, plus a privacy note', async () => {
    api.societyDashboard.mockResolvedValue(societyDashboard)
    renderWithProviders(<SocietyDashboard />, { auth: signedInAs('society_admin') })
    expect(await screen.findByRole('heading', { name: 'Green Meadows' })).toBeInTheDocument()
    expect(screen.getByText('Registered workers')).toBeInTheDocument()
    expect(screen.getByText('Ravi Kumar')).toBeInTheDocument()
    expect(screen.getByText('Active workers: 1')).toBeInTheDocument()
    expect(screen.getByText('Workers in member households')).toBeInTheDocument()
    // Counts only: no money is ever shown to a society administrator.
    expect(screen.queryByText(/₹/)).not.toBeInTheDocument()
    expect(screen.getByText(/never shown to society administrators/i)).toBeInTheDocument()
  })

  it('shows a retry option when loading fails', async () => {
    api.workerDashboard.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Could not reach the server.'))
    api.workerDashboard.mockResolvedValueOnce(workerDashboard)
    const user = userEvent.setup()
    renderWithProviders(<WorkerDashboard />, { auth: signedInAs('worker') })
    expect(await screen.findByText(/could not reach the server/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByRole('heading', { name: 'Lakshmi' })).toBeInTheDocument()
  })
})

describe('worker profile', () => {
  beforeEach(() => vi.clearAllMocks())

  it('saves work details through the API', async () => {
    api.workerProfile.mockResolvedValue({ profile: workerDashboard.profile, worker: workerDashboard.worker })
    api.updateWorkerProfile.mockResolvedValue({ ...workerDashboard.worker, general_location: 'Kondapur, Hyderabad' })
    const user = userEvent.setup()
    renderWithProviders(<WorkerProfilePage />, { auth: signedInAs('worker') })
    const location = await screen.findByLabelText(/area where you work/i)
    await user.clear(location)
    await user.type(location, 'Kondapur, Hyderabad')
    await user.click(screen.getAllByRole('button', { name: /save changes/i })[0])
    await waitFor(() =>
      expect(api.updateWorkerProfile).toHaveBeenCalledWith({ general_location: 'Kondapur, Hyderabad', profile_information: null }),
    )
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
  })

  it('updates contact details and language, and never sends a role', async () => {
    const auth = signedInAs('worker')
    api.workerProfile.mockResolvedValue({ profile: workerDashboard.profile, worker: workerDashboard.worker })
    api.updateAccount.mockResolvedValue({ ...workerDashboard.profile, phone: '9876543211', preferred_language: 'hi' })
    const user = userEvent.setup()
    renderWithProviders(<WorkerProfilePage />, { auth })
    const phone = await screen.findByLabelText(/phone number/i)
    await user.clear(phone)
    await user.type(phone, '98765 43211')
    await user.selectOptions(screen.getByLabelText(/preferred language/i), 'hi')
    await user.click(screen.getAllByRole('button', { name: /save changes/i })[1])
    await waitFor(() => expect(api.updateAccount).toHaveBeenCalled())
    const body = api.updateAccount.mock.calls[0][0]
    expect(body).toEqual({ full_name: 'Lakshmi Devi', phone: '9876543211', preferred_language: 'hi' })
    expect(body).not.toHaveProperty('role')
    expect(auth.setProfile).toHaveBeenCalled()
  })
})

describe('responsive dashboard layout', () => {
  it('renders a desktop sidebar and a mobile bottom bar with the same items', () => {
    const nav = [
      { to: '/worker/dashboard', label: 'Home', icon: null },
      { to: '/worker/profile', label: 'Profile', icon: null },
    ]
    renderWithProviders(<DashboardLayout nav={nav} roleLabel="Worker" comfortable />, { auth: signedInAs('worker'), route: '/worker/dashboard' })
    const [sidebar, bottomBar] = screen.getAllByRole('navigation', { name: /main menu/i })
    expect(sidebar.className).toMatch(/hidden.*lg:block/)
    expect(bottomBar.className).toMatch(/lg:hidden/)
    for (const region of [sidebar, bottomBar]) {
      expect(within(region).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/worker/dashboard')
      expect(within(region).getByRole('link', { name: 'Profile' })).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: /log out/i })).toBeInTheDocument()
  })
})
