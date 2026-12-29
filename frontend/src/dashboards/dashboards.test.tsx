/** Home of each role, the profile page and the shared layout. */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmployerDashboard } from '@/dashboards/employer/EmployerDashboard'
import { SocietyDashboard } from '@/dashboards/society/SocietyDashboard'
import { WorkerDashboard } from '@/dashboards/worker/WorkerDashboard'
import { WorkerProfilePage } from '@/dashboards/worker/WorkerProfilePage'
import { DashboardLayout } from '@/layouts/DashboardLayout'
import { ApiError } from '@/services/apiClient'
import { consolidatedMonth, employerDashboard, employmentSummary, notifications, societyDashboard, workerDashboard } from '@/test/fixtures'
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'

const api = vi.hoisted(() => ({
  workerDashboard: vi.fn(),
  employerDashboard: vi.fn(),
  societyDashboard: vi.fn(),
  workerProfile: vi.fn(),
  updateWorkerProfile: vi.fn(),
  updateAccount: vi.fn(),
  unreadCount: vi.fn(),
  markNotificationRead: vi.fn(),
  messagePreferences: vi.fn(),
  updateMessagePreferences: vi.fn(),
  deliveries: vi.fn(async () => []),
  updateWorkerConsent: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

beforeEach(() => {
  vi.clearAllMocks()
  freezeToday()
  api.unreadCount.mockResolvedValue({ unread: 0 })
  api.messagePreferences.mockResolvedValue(preferences)
})
afterEach(() => vi.useRealTimers())

/** What the server says when neither WhatsApp nor SMS is set up there. */
const preferences = {
  whatsapp_available: false,
  whatsapp_test_mode: false,
  sms_available: false,
  sms_test_mode: false,
  sms_on: false,
  phone_verified: true,
  whatsapp_on: false,
  work: true,
  money: true,
  leave: true,
  help: true,
}

/** Section headings from top to bottom. */
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)

describe('worker home', () => {
  it('greets the worker and has one thing to do when no household is joined', async () => {
    api.workerDashboard.mockResolvedValue(workerDashboard)
    renderWithProviders(<WorkerDashboard />, { auth: signedInAs('worker') })
    expect(await screen.findByRole('heading', { level: 1, name: 'Namaste, Lakshmi' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /add the area where you work/i })).toHaveAttribute('href', '/worker/profile')
    expect(screen.getByText('You have not joined a household yet.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Join a household' })).toHaveAttribute('href', '/worker/work')
    expect(headings()).toEqual(['Please check'])
    // No empty table of zeros while there is nothing to count.
    expect(screen.queryByText('Still to come')).not.toBeInTheDocument()
  })

  it('starts with the money: agreed, received, still to come, and the next work day', async () => {
    api.workerDashboard.mockResolvedValue({
      ...workerDashboard,
      households: [employmentSummary],
      this_month: consolidatedMonth,
      next_workday: { day: '2026-12-16', visits: [{ name: 'Kumar family', start_time: '08:00', end_time: '11:00' }] },
      notifications,
    })
    renderWithProviders(<WorkerDashboard />, { auth: signedInAs('worker') })
    const figure = async (label: string) => (await screen.findByText(label)).nextSibling
    expect(await figure('Agreed for December 2026')).toHaveTextContent('₹12,000')
    // ₹7,000 was recorded, but only ₹5,000 of it is confirmed by the worker.
    expect(await figure('Received so far')).toHaveTextContent('₹5,000')
    expect(await figure('Still to come')).toHaveTextContent('₹6,000')
    expect(screen.getByText('₹2,000 is recorded as paid. Did you get it?')).toBeInTheDocument()
    expect(screen.getByText(/these amounts come from the records in this app/i)).toBeInTheDocument()
    expect(screen.getByText(/16 dec.*8:00 am/i)).toBeInTheDocument()
    expect(headings()).toEqual(['Please check', 'My households', 'New messages'])
    // With one home its amounts are already at the top of the page.
    expect(screen.queryByText(/is still to come\.$/)).not.toBeInTheDocument()
  })

  it('shows the amount of each home when there is more than one', async () => {
    const [row] = consolidatedMonth.rows
    const second = { ...employmentSummary, id: 'emp-2', employer: { ...employmentSummary.employer!, household_name: 'Reddy family' } }
    api.workerDashboard.mockResolvedValue({
      ...workerDashboard,
      households: [employmentSummary, second],
      this_month: { ...consolidatedMonth, rows: [row, { ...row, employment_id: 'emp-2', household_name: 'Reddy family', summary: { ...row.summary, to_receive: '0.00' } }] },
    })
    renderWithProviders(<WorkerDashboard />, { auth: signedInAs('worker') })
    expect(await screen.findByRole('link', { name: /kumar family.*₹6,000 of ₹12,000 is still to come/i })).toHaveAttribute('href', '/worker/work/emp-1')
    expect(screen.getByRole('link', { name: /reddy family.*you received the full ₹12,000/i })).toBeInTheDocument()
  })

  it('says that a request is waiting instead of asking to join again', async () => {
    api.workerDashboard.mockResolvedValue({ ...workerDashboard, pending_requests: 1 })
    renderWithProviders(<WorkerDashboard />, { auth: signedInAs('worker') })
    expect(await screen.findByText('Your request is waiting for approval.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Join a household' })).not.toBeInTheDocument()
  })

  it('is fully translated to Hindi', async () => {
    localStorage.setItem('benefitshare.language', 'hi')
    api.workerDashboard.mockResolvedValue({ ...workerDashboard, households: [employmentSummary], this_month: consolidatedMonth })
    renderWithProviders(<WorkerDashboard />, { auth: signedInAs('worker') })
    expect(await screen.findByRole('heading', { level: 1, name: /नमस्ते, Lakshmi/ })).toBeInTheDocument()
    expect(document.body.textContent).toMatch(/₹6,000/)
    expect(document.body.textContent).not.toMatch(/Still to come|Received so far|My households/)
  })

  it('shows a retry option when loading fails', async () => {
    api.workerDashboard.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Could not reach the server.')).mockResolvedValueOnce(workerDashboard)
    const user = userEvent.setup()
    renderWithProviders(<WorkerDashboard />, { auth: signedInAs('worker') })
    expect(await screen.findByText(/could not reach the server/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByRole('heading', { name: 'Namaste, Lakshmi' })).toBeInTheDocument()
  })
})

describe('employer home', () => {
  it('leads to adding a worker when there is none', async () => {
    api.employerDashboard.mockResolvedValue({
      ...employerDashboard,
      pending_requests: 2,
      alerts: [{ code: 'employer_pending_requests', level: 'action', params: { count: 2 }, link: '/employer/requests' }],
    })
    renderWithProviders(<EmployerDashboard />, { auth: signedInAs('employer') })
    expect(await screen.findByRole('heading', { level: 1, name: 'Namaste, Ravi' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /workers who want to join your household: 2/i })).toHaveAttribute('href', '/employer/requests')
    expect(screen.getByRole('link', { name: 'See the request' })).toHaveAttribute('href', '/employer/requests')
  })

  it('tells a new household what to do first, with its code', async () => {
    api.employerDashboard.mockResolvedValue(employerDashboard)
    renderWithProviders(<EmployerDashboard />, { auth: signedInAs('employer') })
    expect(await screen.findByRole('link', { name: 'Add a worker' })).toHaveAttribute('href', '/employer/requests')
    expect(screen.getByText('ABCD2345')).toBeInTheDocument()
  })

  it('says what is left to pay this month', async () => {
    api.employerDashboard.mockResolvedValue({
      ...employerDashboard,
      connected_workers: [employmentSummary],
      this_month: consolidatedMonth,
      leave_requests: 2,
      letters_to_create: 1,
      days_confirmed: 9,
    })
    renderWithProviders(<EmployerDashboard />, { auth: signedInAs('employer') })
    expect(await screen.findByText('You still need to pay ₹4,000 this month.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Record a payment' })).toHaveAttribute('href', '/employer/workers')
    const count = (label: string) => screen.getByText(label).parentElement
    expect(count('Workers now')).toHaveTextContent('1')
    expect(count('Workers you still have to pay')).toHaveTextContent('1')
    expect(count('Leave requests')).toHaveTextContent('2')
    expect(count('Letters to create')).toHaveTextContent('1')
    expect(count('Work days confirmed')).toHaveTextContent('9')
  })
})

describe('society home', () => {
  it('shows counts, and never money', async () => {
    api.societyDashboard.mockResolvedValue(societyDashboard)
    renderWithProviders(<SocietyDashboard />, { auth: signedInAs('society_admin') })
    expect(await screen.findByRole('heading', { name: 'Green Meadows' })).toBeInTheDocument()
    expect(screen.getByText('Homes in your society').parentElement).toHaveTextContent('3')
    expect(screen.getByText('Workers on your list').parentElement).toHaveTextContent('6')
    expect(screen.getByRole('link', { name: 'Open the monthly report' })).toHaveAttribute('href', '/society/report')
    expect(document.body.textContent).not.toMatch(/₹/)
  })

  it('lists the police checks that end soon, with a link to the worker', async () => {
    api.societyDashboard.mockResolvedValue({
      ...societyDashboard,
      ending_checks: [
        { worker_id: 'w-1', worker: 'Lakshmi Devi', valid_until: '2027-01-05', expired: false },
        { worker_id: 'w-2', worker: 'Suresh Babu', valid_until: '2026-12-01', expired: true },
      ],
    })
    renderWithProviders(<SocietyDashboard />, { auth: signedInAs('society_admin') })
    expect(await screen.findByRole('link', { name: /lakshmi devi.*5 jan 2027/i })).toHaveAttribute('href', '/society/workers/w-1')
    expect(screen.getByRole('link', { name: /suresh babu.*1 dec 2026/i })).toHaveAttribute('href', '/society/workers/w-2')
  })
})

describe('worker profile', () => {
  beforeEach(() => api.workerProfile.mockResolvedValue({ profile: workerDashboard.profile, worker: workerDashboard.worker }))

  it('saves work details through the API', async () => {
    api.updateWorkerProfile.mockResolvedValue({ ...workerDashboard.worker, general_location: 'Kondapur, Hyderabad' })
    const user = userEvent.setup()
    renderWithProviders(<WorkerProfilePage />, { auth: signedInAs('worker') })
    const location = await screen.findByLabelText(/area where you work/i)
    await user.clear(location)
    await user.type(location, 'Kondapur, Hyderabad')
    const form = within(location.closest('form')!)
    await user.click(form.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(api.updateWorkerProfile).toHaveBeenCalledWith({ general_location: 'Kondapur, Hyderabad', profile_information: null }),
    )
    expect(await form.findByText('Saved.')).toBeInTheDocument()
  })

  it('saves name and language, and never sends a phone number or a role', async () => {
    const auth = signedInAs('worker')
    api.updateAccount.mockResolvedValue({ ...workerDashboard.profile, full_name: 'Lakshmi D', preferred_language: 'hi' })
    const user = userEvent.setup()
    renderWithProviders(<WorkerProfilePage />, { auth })
    const name = await screen.findByLabelText(/your name|full name/i)
    await user.clear(name)
    await user.type(name, 'Lakshmi D')
    const form = within(name.closest('form')!)
    await user.selectOptions(form.getByLabelText('Language'), 'hi')
    await user.click(form.getByRole('button', { name: /^(save|सहेजें|सेव करें)$/i }))
    await waitFor(() => expect(api.updateAccount).toHaveBeenCalledWith({ full_name: 'Lakshmi D', preferred_language: 'hi' }))
    expect(auth.setProfile).toHaveBeenCalled()
  })

  it('shows the verified mobile number once, with a way to change it', async () => {
    renderWithProviders(<WorkerProfilePage />, { auth: signedInAs('worker') })
    expect(await screen.findByText(/98765 43210/)).toBeInTheDocument()
    expect(screen.getAllByText(/98765 43210/)).toHaveLength(1)
    expect(screen.getByRole('link', { name: /agenc/i })).toHaveAttribute('href', '/worker/organisations')
  })

  it('does not offer WhatsApp messages when the server cannot send them', async () => {
    renderWithProviders(<WorkerProfilePage />, { auth: signedInAs('worker') })
    await screen.findByLabelText(/area where you work/i)
    await waitFor(() => expect(api.messagePreferences).toHaveBeenCalled())
    expect(screen.queryByText('Messages outside the app')).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /whatsapp|sms/i })).not.toBeInTheDocument()
  })

  it('switches WhatsApp messages on only when the worker asks, then lets them choose topics', async () => {
    const user = userEvent.setup()
    api.messagePreferences.mockResolvedValue({ ...preferences, whatsapp_available: true, whatsapp_test_mode: true })
    api.updateMessagePreferences.mockImplementation(async (body: object) => ({ ...preferences, whatsapp_available: true, whatsapp_test_mode: true, ...body }))
    renderWithProviders(<WorkerProfilePage />, { auth: signedInAs('worker') })
    const main = await screen.findByRole('checkbox', { name: /^send me messages on whatsapp/i })
    expect(main).not.toBeChecked()
    expect(screen.getByText(/nothing is really sent/i)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Salary and payments' })).not.toBeInTheDocument()

    await user.click(main)
    expect(api.updateMessagePreferences).toHaveBeenCalledWith({ whatsapp_on: true, sms_on: false, work: true, money: true, leave: true, help: true })
    await user.click(await screen.findByRole('checkbox', { name: 'Salary and payments' }))
    expect(api.updateMessagePreferences).toHaveBeenLastCalledWith({ whatsapp_on: true, sms_on: false, work: true, money: false, leave: true, help: true })
    expect(await screen.findByRole('checkbox', { name: 'Salary and payments' })).not.toBeChecked()
  })

  it('asks for a verified number before WhatsApp can be switched on', async () => {
    api.messagePreferences.mockResolvedValue({ ...preferences, whatsapp_available: true, phone_verified: false })
    renderWithProviders(<WorkerProfilePage />, { auth: signedInAs('worker') })
    expect(await screen.findByText(/first verify your mobile number/i)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /whatsapp/i })).not.toBeInTheDocument()
  })
})

describe('shared layout', () => {
  const nav = [
    { to: '/worker/dashboard', label: 'Home', icon: null },
    { to: '/worker/profile', label: 'Profile', icon: null },
  ]
  const renderLayout = () =>
    renderWithProviders(<DashboardLayout nav={nav} base="/worker" />, {
      auth: signedInAs('worker'),
      route: '/worker/dashboard',
    })

  it('has the same items in the sidebar and in the phone bottom bar', () => {
    renderLayout()
    const [sidebar, bottomBar] = screen.getAllByRole('navigation', { name: /main menu/i })
    expect(sidebar.className).toMatch(/hidden.*lg:block/)
    expect(bottomBar.className).toMatch(/lg:hidden/)
    for (const region of [sidebar, bottomBar]) {
      expect(within(region).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/worker/dashboard')
      expect(within(region).getByRole('link', { name: 'Profile' })).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: /log out/i })).toBeInTheDocument()
  })

  it('keeps the language switcher in the header on phones (bug report 2)', async () => {
    const user = userEvent.setup()
    renderLayout()
    const switcher = within(screen.getByRole('banner')).getByRole('combobox', { name: /language|भाषा/i })
    // No ancestor hides it at any screen width.
    for (let node: HTMLElement | null = switcher; node; node = node.parentElement) {
      expect(node.className).not.toMatch(/(^|\s)(hidden|max-\w+:hidden)(\s|$)/)
    }
    await user.selectOptions(switcher, 'hi')
    expect(screen.getAllByRole('navigation', { name: 'मुख्य मेनू' })).toHaveLength(2)
  })

  it('tells how many messages are new', async () => {
    api.unreadCount.mockResolvedValue({ unread: 3 })
    renderLayout()
    expect(await screen.findByRole('link', { name: 'Messages, 3 new' })).toHaveAttribute('href', '/worker/notifications')
  })
})
