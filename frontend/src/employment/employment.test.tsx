/** M4/M5 screens: connection requests, approval, salary records, earnings and documents. */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RequestsPage } from '@/dashboards/employer/RequestsPage'
import { EarningsPage } from '@/dashboards/worker/EarningsPage'
import { WorkPage } from '@/dashboards/worker/WorkPage'
import { SalaryStatementPage } from '@/documents/DocumentPages'
import { EmploymentDetailPage } from '@/employment/EmploymentDetailPage'
import { ApiError } from '@/services/apiClient'
import {
  advance,
  consolidatedMonth,
  employer,
  employmentSummary,
  makeProfile,
  monthSummary,
  partyWorker,
  transaction,
} from '@/test/fixtures'
import { renderWithProviders, signedInAs } from '@/test/render'

const api = vi.hoisted(() => ({
  workerEmployments: vi.fn(),
  workerRequests: vi.fn(),
  previewHousehold: vi.fn(),
  sendConnectionRequest: vi.fn(),
  cancelRequest: vi.fn(),
  employerRequests: vi.fn(),
  employerProfile: vi.fn(),
  approveRequest: vi.fn(),
  rejectRequest: vi.fn(),
  employment: vi.fn(),
  employmentSalary: vi.fn(),
  acknowledgeEmployment: vi.fn(),
  recordPayment: vi.fn(),
  voidTransaction: vi.fn(),
  respondToRecord: vi.fn(),
  workerEarnings: vi.fn(),
  salaryStatement: vi.fn(),
  downloadStatementCsv: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

const UUID = /^[0-9a-f-]{36}$/

const detail = (viewer: 'worker' | 'employer', overrides = {}) => ({
  ...employmentSummary,
  viewer_role: viewer,
  employer_confirmed_at: '2026-11-01T09:00:00Z',
  worker_acknowledged_at: null,
  ended_reason: null,
  created_at: '2026-11-01T09:00:00Z',
  salary_history: [{ id: 'sal-1', monthly_amount: '12000.00', effective_from: '2026-11-01', notes: null, created_at: '2026-11-01T09:00:00Z' }],
  letter_available: true,
  ...overrides,
})

const overview = (viewer: 'worker' | 'employer') => ({
  employment_id: 'emp-1',
  viewer_role: viewer,
  current_salary: '12000.00',
  total_outstanding: '4000.00',
  advance_balance: '2000.00',
  months: [monthSummary, { ...monthSummary, month: '2026-11', payments: '12000.00', advance_deductions: '0.00', outstanding: '0.00' }],
  transactions: [transaction],
  advances: [advance],
})

function renderDetail(role: 'worker' | 'employer') {
  const path = role === 'worker' ? '/worker/work/:id' : '/employer/workers/:id'
  const route = role === 'worker' ? '/worker/work/emp-1' : '/employer/workers/emp-1'
  return renderWithProviders(
    <Routes>
      <Route path={path} element={<EmploymentDetailPage />} />
    </Routes>,
    { auth: signedInAs(role), route },
  )
}

beforeEach(() => vi.clearAllMocks())

describe('worker: connect with a household', () => {
  beforeEach(() => {
    api.workerEmployments.mockResolvedValue([])
    api.workerRequests.mockResolvedValue([])
  })

  it('checks the code format before calling the API', async () => {
    const user = userEvent.setup()
    renderWithProviders(<WorkPage />, { auth: signedInAs('worker') })
    await user.type(await screen.findByLabelText('Household code'), 'ABC')
    await user.click(screen.getByRole('button', { name: 'Check code' }))
    expect(await screen.findByText(/8 letters and numbers/i)).toBeInTheDocument()
    expect(api.previewHousehold).not.toHaveBeenCalled()
  })

  it('previews the household, then sends the request with the cleaned code', async () => {
    const user = userEvent.setup()
    api.previewHousehold.mockResolvedValue({ employer_name: 'Ravi Kumar', household_name: 'Kumar family', society_name: 'Green Meadows', city: 'Hyderabad' })
    api.sendConnectionRequest.mockResolvedValue({
      id: 'req-1',
      status: 'pending',
      message: 'Morning cooking',
      response_note: null,
      created_at: '2026-12-10T10:00:00Z',
      decided_at: null,
      worker: null,
      household: { employer_name: 'Ravi Kumar', household_name: 'Kumar family', society_name: null, city: null },
      employment_id: null,
    })
    renderWithProviders(<WorkPage />, { auth: signedInAs('worker') })
    await user.type(await screen.findByLabelText('Household code'), 'abcd-2345')
    await user.click(screen.getByRole('button', { name: 'Check code' }))
    expect(api.previewHousehold).toHaveBeenCalledWith('ABCD2345')
    expect(await screen.findByText('Is this the right household?')).toBeInTheDocument()
    expect(screen.getByText('Green Meadows, Hyderabad')).toBeInTheDocument()

    await user.type(screen.getByLabelText(/message to the employer/i), 'Morning cooking')
    await user.click(screen.getByRole('button', { name: 'Send request' }))
    expect(api.sendConnectionRequest).toHaveBeenCalledWith({ code: 'ABCD2345', message: 'Morning cooking' })
    expect(await screen.findByText(/request sent/i)).toBeInTheDocument()
    expect(screen.getByText('Waiting for reply')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeInTheDocument()
  })

  it('shows the server message when the worker is already employed there', async () => {
    const user = userEvent.setup()
    api.previewHousehold.mockRejectedValue(new ApiError(409, 'already_employed', 'You already work for this household.'))
    renderWithProviders(<WorkPage />, { auth: signedInAs('worker') })
    await user.type(await screen.findByLabelText('Household code'), 'ABCD2345')
    await user.click(screen.getByRole('button', { name: 'Check code' }))
    expect(await screen.findByText('You already work for this household.')).toBeInTheDocument()
  })
})

describe('employer: approve a request', () => {
  const pending = {
    id: 'req-1',
    status: 'pending' as const,
    message: 'I can cook',
    response_note: null,
    created_at: '2026-12-10T10:00:00Z',
    decided_at: null,
    worker: partyWorker,
    household: null,
    employment_id: null,
  }

  beforeEach(() => {
    api.employerRequests.mockResolvedValue([pending])
    api.employerProfile.mockResolvedValue({ profile: makeProfile('employer'), employer })
  })

  it('shows the household code and requires the confirmation tick before approving', async () => {
    const user = userEvent.setup()
    api.approveRequest.mockResolvedValue(detail('employer'))
    renderWithProviders(<RequestsPage />, { auth: signedInAs('employer') })
    expect(await screen.findByText('ABCD2345')).toBeInTheDocument()
    expect(screen.getByText('Message: I can cook')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Approve' }))
    await user.type(screen.getByLabelText('Work'), 'Cooking')
    await user.clear(screen.getByLabelText('Start date'))
    await user.type(screen.getByLabelText('Start date'), '2026-12-01')
    await user.type(screen.getByLabelText(/monthly salary/i), '12,000')
    await user.click(screen.getAllByRole('button', { name: 'Approve' })[0])
    expect(await screen.findByText(/tick the box/i)).toBeInTheDocument()
    expect(api.approveRequest).not.toHaveBeenCalled()

    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getAllByRole('button', { name: 'Approve' })[0])
    await waitFor(() =>
      expect(api.approveRequest).toHaveBeenCalledWith('req-1', {
        work_description: 'Cooking',
        start_date: '2026-12-01',
        work_schedule: null,
        payment_day: null,
        monthly_salary: '12000',
        confirm_details: true,
      }),
    )
    expect(await screen.findByText(/lakshmi devi is now connected/i)).toBeInTheDocument()
  })

  it('declines with an optional note', async () => {
    const user = userEvent.setup()
    api.rejectRequest.mockResolvedValue({ ...pending, status: 'rejected', response_note: 'Position filled' })
    renderWithProviders(<RequestsPage />, { auth: signedInAs('employer') })
    await user.click(await screen.findByRole('button', { name: 'Decline' }))
    await user.type(screen.getByLabelText(/note for the worker/i), 'Position filled')
    await user.click(screen.getAllByRole('button', { name: 'Decline' })[0])
    expect(api.rejectRequest).toHaveBeenCalledWith('req-1', 'Position filled')
    expect(await screen.findByText('Declined')).toBeInTheDocument()
  })
})

describe('employment detail: employer', () => {
  beforeEach(() => {
    api.employment.mockResolvedValue(detail('employer'))
    api.employmentSalary.mockResolvedValue(overview('employer'))
  })

  it('shows the salary breakdown and records a payment with a fresh idempotency key each time', async () => {
    const user = userEvent.setup()
    api.recordPayment.mockResolvedValue(transaction)
    renderDetail('employer')
    expect(await screen.findByRole('heading', { name: 'Lakshmi Devi' })).toBeInTheDocument()
    expect(screen.getByText('Waiting for the worker to confirm these details.')).toBeInTheDocument()
    expect(screen.getAllByText('₹4,000').length).toBeGreaterThan(0)
    expect(screen.getByText(/still due for december 2026/i)).toBeInTheDocument()

    await user.type(screen.getByLabelText('Amount (₹)'), '4000')
    await user.click(screen.getByRole('button', { name: 'Save record' }))
    await waitFor(() => expect(api.recordPayment).toHaveBeenCalledTimes(1))
    const [id, body] = api.recordPayment.mock.calls[0]
    expect(id).toBe('emp-1')
    expect(body).toMatchObject({ amount: '4000', period_month: '2026-12', payment_method: 'cash', notes: null })
    expect(body.client_reference).toMatch(UUID)
    expect(await screen.findByText('Record saved.')).toBeInTheDocument()
    // The page reloads its data after a successful record.
    await waitFor(() => expect(api.employment).toHaveBeenCalledTimes(2))

    await user.type(screen.getByLabelText('Amount (₹)'), '100')
    await user.click(screen.getByRole('button', { name: 'Save record' }))
    await waitFor(() => expect(api.recordPayment).toHaveBeenCalledTimes(2))
    expect(api.recordPayment.mock.calls[1][1].client_reference).not.toBe(body.client_reference)
  })

  it('keeps the same idempotency key when a payment fails, so a retry cannot record twice', async () => {
    const user = userEvent.setup()
    api.recordPayment.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Could not reach the server.')).mockResolvedValueOnce(transaction)
    renderDetail('employer')
    await user.type(await screen.findByLabelText('Amount (₹)'), '4000')
    await user.click(screen.getByRole('button', { name: 'Save record' }))
    expect(await screen.findByText('Could not reach the server.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save record' }))
    await waitFor(() => expect(api.recordPayment).toHaveBeenCalledTimes(2))
    expect(api.recordPayment.mock.calls[1][1].client_reference).toBe(api.recordPayment.mock.calls[0][1].client_reference)
  })

  it('rejects a zero amount without calling the API', async () => {
    const user = userEvent.setup()
    renderDetail('employer')
    await user.type(await screen.findByLabelText('Amount (₹)'), '0')
    await user.click(screen.getByRole('button', { name: 'Save record' }))
    expect(await screen.findByText('Enter an amount greater than 0.')).toBeInTheDocument()
    expect(api.recordPayment).not.toHaveBeenCalled()
  })

  it('cancels (voids) a record only with a reason', async () => {
    const user = userEvent.setup()
    api.voidTransaction.mockResolvedValue({ ...transaction, voided_at: '2026-12-06T10:00:00Z', void_reason: 'Typed wrong amount' })
    renderDetail('employer')
    const records = within((await screen.findByRole('heading', { name: 'Records' })).closest('section')!)
    await user.click(records.getByRole('button', { name: 'Cancel record' }))
    await user.click(records.getAllByRole('button', { name: 'Cancel record' })[0])
    expect(await records.findByText(/enter a reason/i)).toBeInTheDocument()
    expect(api.voidTransaction).not.toHaveBeenCalled()
    await user.type(records.getByLabelText(/why are you cancelling/i), 'Typed wrong amount')
    await user.click(records.getAllByRole('button', { name: 'Cancel record' })[0])
    expect(api.voidTransaction).toHaveBeenCalledWith('emp-1', 'txn-1', 'Typed wrong amount')
  })
})

describe('employment detail: worker', () => {
  beforeEach(() => {
    api.employment.mockResolvedValue(detail('worker'))
    api.employmentSalary.mockResolvedValue(overview('worker'))
  })

  it('has no employer controls, and lets the worker confirm the work details', async () => {
    const user = userEvent.setup()
    api.acknowledgeEmployment.mockResolvedValue(detail('worker', { worker_acknowledged_at: '2026-12-02T10:00:00Z' }))
    renderDetail('worker')
    expect(await screen.findByRole('heading', { name: 'Kumar family' })).toBeInTheDocument()
    expect(screen.queryByText('Add a record')).not.toBeInTheDocument()
    expect(screen.queryByText('Change work details')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel record' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'The details are correct' }))
    expect(api.acknowledgeEmployment).toHaveBeenCalledWith('emp-1')
  })

  it('questions a salary record with a note', async () => {
    const user = userEvent.setup()
    api.respondToRecord.mockResolvedValue({ id: 'txn-1', worker_status: 'disputed' })
    renderDetail('worker')
    const records = within((await screen.findByRole('heading', { name: 'Records' })).closest('section')!)
    await user.click(records.getByRole('button', { name: 'Not correct' }))
    await user.type(records.getByLabelText('What is wrong?'), 'I got 6000 only')
    await user.click(records.getByRole('button', { name: 'Send to employer' }))
    expect(api.respondToRecord).toHaveBeenCalledWith('transactions', 'txn-1', { response: 'disputed', note: 'I got 6000 only' })
  })
})

describe('worker earnings', () => {
  it('shows totals and a row per household, and reloads for another month', async () => {
    const user = userEvent.setup()
    api.workerEarnings.mockResolvedValue(consolidatedMonth)
    renderWithProviders(<EarningsPage />, { auth: signedInAs('worker') })
    expect(await screen.findByRole('link', { name: /kumar family/i })).toHaveAttribute('href', '/worker/work/emp-1')
    expect(screen.getAllByText('₹12,000').length).toBeGreaterThan(0)
    const firstMonth = api.workerEarnings.mock.calls[0][0] as string
    expect(firstMonth).toMatch(/^\d{4}-\d{2}$/)
    const select = screen.getByRole('combobox', { name: 'Month' })
    const options = within(select).getAllByRole('option')
    await user.selectOptions(select, options[1])
    await waitFor(() => expect(api.workerEarnings).toHaveBeenCalledTimes(2))
    expect(api.workerEarnings.mock.calls[1][0]).not.toBe(firstMonth)
  })
})

describe('salary statement document', () => {
  it('renders the month summary and downloads the CSV', async () => {
    const user = userEvent.setup()
    api.salaryStatement.mockResolvedValue({
      reference: 'BS-SAL-ABCD1234-2026-12',
      generated_at: '2026-12-21T10:00:00Z',
      month: '2026-12',
      worker_name: 'Lakshmi Devi',
      worker_phone: null,
      employer_name: 'Ravi Kumar',
      household_name: 'Kumar family',
      household_address: null,
      work_description: 'Cooking and cleaning',
      employment_status: 'active',
      summary: monthSummary,
      transactions: [transaction],
      advances_given: [],
      advance_balance: '2000.00',
      total_outstanding_all_months: '4000.00',
    })
    api.downloadStatementCsv.mockResolvedValue(undefined)
    renderWithProviders(
      <Routes>
        <Route path="/documents/employment/:id/statement/:month" element={<SalaryStatementPage />} />
      </Routes>,
      { auth: signedInAs('worker'), route: '/documents/employment/emp-1/statement/2026-12' },
    )
    expect(await screen.findByText(/BS-SAL-ABCD1234-2026-12/)).toBeInTheDocument()
    expect(api.salaryStatement).toHaveBeenCalledWith('emp-1', '2026-12')
    expect(screen.getByRole('heading', { name: /salary statement · december 2026/i })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: /salary payment/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Download CSV' }))
    expect(api.downloadStatementCsv).toHaveBeenCalledWith('emp-1', '2026-12')
  })
})
