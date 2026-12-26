/** M4/M5 screens: connection requests, approval, salary records, earnings and documents. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RequestsPage } from '@/dashboards/employer/RequestsPage'
import { EarningsPage } from '@/dashboards/worker/EarningsPage'
import { WorkPage } from '@/dashboards/worker/WorkPage'
import { SalaryStatementPage } from '@/documents/DocumentPages'
import { EmploymentDetailPage } from '@/employment/EmploymentDetailPage'
import { PayPerHourPage } from '@/employment/PayPerHourPage'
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
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'

const api = vi.hoisted(() => ({
  workerEmployments: vi.fn(),
  workerRequests: vi.fn(),
  previewHousehold: vi.fn(),
  sendConnectionRequest: vi.fn(),
  cancelRequest: vi.fn(),
  employerRequests: vi.fn(),
  employerLeave: vi.fn(async () => []),
  waitingAttendance: vi.fn(async () => []),
  sharedMoneyHelp: vi.fn(async () => []),
  mySociety: vi.fn(async () => ({ society: null, status: null, place: null, unit: null, workers: [] })),
  setArrivalAlerts: vi.fn(),
  employerProfile: vi.fn(),
  approveRequest: vi.fn(),
  rejectRequest: vi.fn(),
  employment: vi.fn(),
  employmentSalary: vi.fn(),
  acknowledgeEmployment: vi.fn(),
  recordPayment: vi.fn(),
  recordOvertime: vi.fn(),
  setSchedule: vi.fn(),
  voidTransaction: vi.fn(),
  respondToRecord: vi.fn(),
  workerEarnings: vi.fn(),
  correctPayment: vi.fn(),
  replyToRecord: vi.fn(),
  suggestTimes: vi.fn(),
  timesThatClash: vi.fn(async () => []),
  answerTimes: vi.fn(),
  askAboutEmployment: vi.fn(),
  confirmEnding: vi.fn(),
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
  letter_issued_at: null,
  letter_is_current: false,
  questions: [],
  schedule_change: null,
  clashes: [],
  ended_by: null,
  end_confirmed_at: null,
  closing_summary: null,
  arrival_alerts: viewer === 'employer' ? true : null,
  ...overrides,
})

const overview = (viewer: 'worker' | 'employer') => ({
  employment_id: 'emp-1',
  viewer_role: viewer,
  current_salary: '12000.00',
  total_outstanding: '4000.00',
  total_to_receive: '6000.00',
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

beforeEach(() => {
  vi.clearAllMocks()
  freezeToday()
})
afterEach(() => vi.useRealTimers())

describe('worker: connect with a household', () => {
  beforeEach(() => {
    api.workerEmployments.mockResolvedValue([])
    api.workerRequests.mockResolvedValue([])
  })

  it('checks the code format before calling the API', async () => {
    const user = userEvent.setup()
    renderWithProviders(<WorkPage />, { auth: signedInAs('worker') })
    await user.type(await screen.findByLabelText('Household Code'), 'ABC')
    await user.click(screen.getByRole('button', { name: 'Check Household Code' }))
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
    await user.type(await screen.findByLabelText('Household Code'), 'abcd-2345')
    await user.click(screen.getByRole('button', { name: 'Check Household Code' }))
    expect(api.previewHousehold).toHaveBeenCalledWith('ABCD2345')
    expect(await screen.findByText('Is this the right home?')).toBeInTheDocument()
    expect(screen.getByText('Green Meadows, Hyderabad')).toBeInTheDocument()

    await user.type(screen.getByLabelText(/message to the family/i), 'Morning cooking')
    await user.click(screen.getByRole('button', { name: 'Yes, send my request' }))
    expect(api.sendConnectionRequest).toHaveBeenCalledWith({ code: 'ABCD2345', message: 'Morning cooking' })
    expect(await screen.findByText(/your request is sent/i)).toBeInTheDocument()
    expect(screen.getByText('Your request is waiting for approval.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel my request' })).toBeInTheDocument()
  })

  it('shows the server message when the worker is already employed there', async () => {
    const user = userEvent.setup()
    api.previewHousehold.mockRejectedValue(new ApiError(409, 'already_employed', 'You already work for this household.'))
    renderWithProviders(<WorkPage />, { auth: signedInAs('worker') })
    await user.type(await screen.findByLabelText('Household Code'), 'ABCD2345')
    await user.click(screen.getByRole('button', { name: 'Check Household Code' }))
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

  it('shows the household code and approves in three steps, with everything shown again at the end', async () => {
    const user = userEvent.setup()
    api.approveRequest.mockResolvedValue(detail('employer'))
    renderWithProviders(<RequestsPage />, { auth: signedInAs('employer') })
    expect(await screen.findByText('ABCD2345')).toBeInTheDocument()
    expect(screen.getByText('Message: I can cook')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Approve' }))
    await user.type(screen.getByLabelText('Work'), 'Cooking')
    await user.clear(screen.getByLabelText('First day of work'))
    await user.type(screen.getByLabelText('First day of work'), '2026-12-01')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.type(await screen.findByLabelText(/monthly salary/i), '12,000')
    await user.click(screen.getByRole('button', { name: 'Next' }))
    const check = within(await screen.findByRole('form', { name: 'Step 3 of 3: check and approve' }))
    expect(check.getByText('Cooking')).toBeInTheDocument()
    expect(check.getByText('1 Dec 2026')).toBeInTheDocument()
    expect(check.getByText('₹12,000')).toBeInTheDocument()
    expect(api.approveRequest).not.toHaveBeenCalled()

    await user.click(check.getByRole('button', { name: 'Approve' }))
    await waitFor(() =>
      expect(api.approveRequest).toHaveBeenCalledWith('req-1', {
        work_description: 'Cooking',
        start_date: '2026-12-01',
        schedule: null,
        payment_day: null,
        monthly_salary: '12000',
        confirm_details: true,
      }),
    )
    expect(await screen.findByText(/lakshmi devi has joined your household/i)).toBeInTheDocument()
  })

  it('sends the working days and times, and refuses half-filled ones', async () => {
    const user = userEvent.setup()
    api.approveRequest.mockResolvedValue(detail('employer'))
    renderWithProviders(<RequestsPage />, { auth: signedInAs('employer') })
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    await user.type(screen.getByLabelText('Work'), 'Cooking')
    // Monday to Saturday are already chosen.
    await user.click(screen.getByRole('button', { name: 'Saturday' }))
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '08:00' } })
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Choose the days and both times.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Until'), { target: { value: '10:30' } })
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('form', { name: /step 2 of 3/i })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(api.approveRequest).toHaveBeenCalledTimes(1))
    expect(api.approveRequest.mock.calls[0][1].schedule).toEqual({ slots: [{ weekdays: [1, 2, 3, 4, 5], start_time: '08:00', end_time: '10:30' }] })
  })

  it('declines with an optional note', async () => {
    const user = userEvent.setup()
    api.rejectRequest.mockResolvedValue({ ...pending, status: 'rejected', response_note: 'Position filled' })
    renderWithProviders(<RequestsPage />, { auth: signedInAs('employer') })
    await user.click(await screen.findByRole('button', { name: 'Do not approve' }))
    await user.type(screen.getByLabelText(/note for the worker/i), 'Position filled')
    await user.click(screen.getAllByRole('button', { name: 'Do not approve' })[0])
    expect(api.rejectRequest).toHaveBeenCalledWith('req-1', 'Position filled')
    expect(await screen.findByText('You did not approve this request.')).toBeInTheDocument()
  })
})

describe('employment detail: employer', () => {
  beforeEach(() => {
    api.employment.mockResolvedValue(detail('employer'))
    api.employmentSalary.mockResolvedValue(overview('employer'))
  })

  it('shows what is open, asks once more before saving, and uses a new idempotency key for each payment', async () => {
    const user = userEvent.setup()
    api.recordPayment.mockResolvedValue(transaction)
    renderDetail('employer')
    expect(await screen.findByRole('heading', { name: 'Lakshmi Devi' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'You still need to pay ₹4,000 this month.' })).toBeInTheDocument()
    expect(screen.getByText(/₹4,000 is still to be paid for december 2026/i)).toBeInTheDocument()

    await user.type(screen.getByLabelText('Amount (₹)'), '4000')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    // The person and the amount once more. Nothing is written down yet.
    expect(await screen.findByText('You paid Lakshmi Devi')).toBeInTheDocument()
    expect(api.recordPayment).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Yes, save' }))
    await waitFor(() => expect(api.recordPayment).toHaveBeenCalledTimes(1))
    const [id, body] = api.recordPayment.mock.calls[0]
    expect(id).toBe('emp-1')
    expect(body).toMatchObject({ amount: '4000', period_month: '2026-12', payment_method: 'cash', notes: null })
    expect(body.client_reference).toMatch(UUID)
    expect(await screen.findByText('Saved. The worker will be asked to check it.')).toBeInTheDocument()
    // The page reloads its data after a successful record.
    await waitFor(() => expect(api.employment).toHaveBeenCalledTimes(2))

    await user.type(screen.getByLabelText('Amount (₹)'), '100')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.click(await screen.findByRole('button', { name: 'Yes, save' }))
    await waitFor(() => expect(api.recordPayment).toHaveBeenCalledTimes(2))
    expect(api.recordPayment.mock.calls[1][1].client_reference).not.toBe(body.client_reference)
  })

  it('goes back to the form with everything still typed in', async () => {
    const user = userEvent.setup()
    renderDetail('employer')
    await user.type(await screen.findByLabelText('Amount (₹)'), '40000')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.click(await screen.findByRole('button', { name: 'Change something' }))
    expect(screen.getByLabelText('Amount (₹)')).toHaveValue('40000')
    expect(api.recordPayment).not.toHaveBeenCalled()
  })

  it('answers a worker who got a different amount: the record is corrected, not edited', async () => {
    const user = userEvent.setup()
    const disputed = { ...transaction, worker_status: 'disputed', worker_amount: '6000.00', worker_note: 'Two notes were missing', worker_responded_at: '2026-12-06T10:00:00Z' }
    api.employmentSalary.mockResolvedValue({ ...overview('employer'), transactions: [disputed] })
    api.correctPayment.mockResolvedValue(transaction)
    renderDetail('employer')
    expect(await screen.findByText('The worker says they got ₹6,000.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Correct the amount' }))
    expect(screen.getByLabelText('The right amount (₹)')).toHaveValue('6000')
    await user.click(screen.getByRole('button', { name: 'Save the right amount' }))
    expect(api.correctPayment).toHaveBeenCalledWith('emp-1', 'txn-1', { amount: '6000', client_reference: expect.stringMatching(UUID) })
  })

  it('still records the last salary after the work has ended, but agrees on nothing new', async () => {
    const user = userEvent.setup()
    const job = detail('employer')
    api.employment.mockResolvedValue({ ...job, status: 'ended', end_date: '2026-12-10' })
    api.recordPayment.mockResolvedValue(transaction)
    renderDetail('employer')
    const kinds = within(await screen.findByRole('group', { name: 'What do you want to record?' }))
    expect(screen.getByText('The work has ended. You can still record what is left to pay.')).toBeInTheDocument()
    expect(kinds.queryByRole('button', { name: 'Advance' })).not.toBeInTheDocument()
    expect(kinds.queryByRole('button', { name: 'Monthly salary' })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Amount (₹)'), '4000')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.click(await screen.findByRole('button', { name: 'Yes, save' }))
    await waitFor(() => expect(api.recordPayment).toHaveBeenCalledWith('emp-1', expect.objectContaining({ amount: '4000' })))
  })

  it('keeps the same idempotency key when a payment fails, so a retry cannot record twice', async () => {
    const user = userEvent.setup()
    api.recordPayment.mockRejectedValueOnce(new ApiError(0, 'network_error', 'Could not reach the server.')).mockResolvedValueOnce(transaction)
    renderDetail('employer')
    await user.type(await screen.findByLabelText('Amount (₹)'), '4000')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.click(await screen.findByRole('button', { name: 'Yes, save' }))
    expect(await screen.findByText('Could not reach the server.')).toBeInTheDocument()
    expect(screen.queryByText('Saved. The worker will be asked to check it.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Yes, save' }))
    await waitFor(() => expect(api.recordPayment).toHaveBeenCalledTimes(2))
    expect(api.recordPayment.mock.calls[1][1].client_reference).toBe(api.recordPayment.mock.calls[0][1].client_reference)
  })

  it('rejects a zero amount without calling the API', async () => {
    const user = userEvent.setup()
    renderDetail('employer')
    await user.type(await screen.findByLabelText('Amount (₹)'), '0')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Enter an amount above 0.')).toBeInTheDocument()
    expect(api.recordPayment).not.toHaveBeenCalled()
  })

  it('cancels (voids) a record only with a reason', async () => {
    const user = userEvent.setup()
    api.voidTransaction.mockResolvedValue({ ...transaction, voided_at: '2026-12-06T10:00:00Z', void_reason: 'Typed wrong amount' })
    renderDetail('employer')
    const records = within((await screen.findByRole('heading', { name: 'Payments' })).closest('section')!)
    await user.click(records.getByRole('button', { name: 'Cancel this record' }))
    await user.click(records.getAllByRole('button', { name: 'Cancel this record' })[0])
    expect(await records.findByText('Write a short reason.')).toBeInTheDocument()
    expect(api.voidTransaction).not.toHaveBeenCalled()
    await user.type(records.getByLabelText('Why do you want to cancel it?'), 'Typed wrong amount')
    await user.click(records.getAllByRole('button', { name: 'Cancel this record' })[0])
    expect(api.voidTransaction).toHaveBeenCalledWith('emp-1', 'txn-1', 'Typed wrong amount')
  })
})

describe('employer: extra hours and working times', () => {
  beforeEach(() => {
    api.employment.mockResolvedValue(detail('employer'))
    api.employmentSalary.mockResolvedValue(overview('employer'))
  })

  it('shows the sum for extra hours before saving, and sends hours and rate', async () => {
    const user = userEvent.setup()
    api.recordOvertime.mockResolvedValue({ ...transaction, transaction_type: 'overtime' })
    renderDetail('employer')
    await user.click(await screen.findByRole('button', { name: 'Extra hours' }))
    expect(screen.getByText('The normal pay is about ₹153.85 for one hour.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Enter the hours, for example 2 or 1.5.')).toBeInTheDocument()

    await user.type(screen.getByLabelText('How many extra hours?'), '1,5')
    await user.type(screen.getByLabelText('Money for one hour (₹)'), '200')
    expect(screen.getByText('1.5 hours × ₹200 = ₹300')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.recordOvertime).toHaveBeenCalledTimes(1))
    expect(api.recordOvertime.mock.calls[0][1]).toMatchObject({ hours: '1.5', hourly_rate: '200', period_month: '2026-12', reason: null })
  })

  it('suggests new working times, which the worker has to agree to', async () => {
    const user = userEvent.setup()
    api.suggestTimes.mockResolvedValue(detail('employer'))
    renderDetail('employer')
    expect(await screen.findByText(/Mon – Sat, 8:00 am – 11:00 am/i)).toBeInTheDocument()
    expect(screen.getByText('18 hours a week')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Suggest new working times' }))
    await user.click(screen.getByRole('button', { name: 'Add another time' }))
    const [, secondFrom] = screen.getAllByLabelText('From')
    const [, secondUntil] = screen.getAllByLabelText('Until')
    fireEvent.change(secondFrom, { target: { value: '18:00' } })
    fireEvent.change(secondUntil, { target: { value: '19:00' } })
    const form = secondFrom.closest('form')!
    await user.selectOptions(within(form).getByLabelText('When is it late?'), 'More than 30 minutes after the agreed time')
    await user.click(within(form).getByRole('button', { name: 'Send suggestion' }))
    await waitFor(() =>
      expect(api.suggestTimes).toHaveBeenCalledWith('emp-1', {
        effective_from: '2026-12-15',
        note: null,
        slots: [
          { weekdays: [1, 2, 3, 4, 5, 6], start_time: '08:00', end_time: '11:00' },
          { weekdays: [1, 2, 3, 4, 5, 6], start_time: '18:00', end_time: '19:00' },
        ],
        grace_minutes: 30,
      }),
    )
    expect(api.setSchedule).not.toHaveBeenCalled()
  })

  it('shows the old and the suggested times next to each other, and the other side answers', async () => {
    const user = userEvent.setup()
    const change = {
      id: 'chg-1',
      proposed_by: 'worker',
      effective_from: '2026-12-21',
      slots: [{ weekdays: [1, 2, 3, 4, 5], start_time: '09:00', end_time: '12:00' }],
      grace_minutes: 15,
      note: 'My son starts school',
      created_at: '2026-12-14T10:00:00Z',
      clashes: [],
    }
    api.employment.mockResolvedValue(detail('employer', { schedule_change: change }))
    api.answerTimes.mockResolvedValue(detail('employer'))
    renderDetail('employer')
    const box = within((await screen.findByRole('heading', { name: 'The worker suggests new working times' })).parentElement!)
    expect(box.getByText(/Mon – Sat, 8:00 am – 11:00 am/i)).toBeInTheDocument()
    expect(box.getByText(/Mon – Fri, 9:00 am – 12:00 pm/i)).toBeInTheDocument()
    await user.click(box.getByRole('button', { name: 'Yes, I agree' }))
    expect(api.answerTimes).toHaveBeenCalledWith('emp-1', 'chg-1', true, null)
  })

  it('switches messages about late arrivals off for one worker', async () => {
    const user = userEvent.setup()
    api.setArrivalAlerts.mockResolvedValue(detail('employer', { arrival_alerts: false }))
    renderDetail('employer')
    const choice = await screen.findByRole('checkbox', { name: /tell me when lakshmi is late/i })
    expect(choice).toBeChecked()
    api.employment.mockResolvedValue(detail('employer', { arrival_alerts: false }))
    await user.click(choice)
    expect(api.setArrivalAlerts).toHaveBeenCalledWith('emp-1', false)
    await waitFor(() => expect(choice).not.toBeChecked())
    expect(screen.getByRole('link', { name: /work days/i })).toHaveAttribute('href', '/employer/workers/emp-1/days')
  })

  it('cannot watch arrivals before working times are agreed', async () => {
    api.employment.mockResolvedValue(detail('employer', { schedule: null }))
    renderDetail('employer')
    expect(await screen.findByRole('checkbox', { name: /tell me when lakshmi is late/i })).toBeDisabled()
    expect(screen.getByText('First add the working days and times.')).toBeInTheDocument()
  })

  it('shows from which salaries an advance was taken back', async () => {
    const deduction = { ...transaction, id: 'txn-2', transaction_type: 'advance_deduction', amount: '1000.00', payment_method: null, advance_id: 'adv-1' }
    const cancelled = { ...deduction, id: 'txn-3', amount: '555.00', voided_at: '2026-12-06T10:00:00Z', void_reason: 'Wrong' }
    api.employmentSalary.mockResolvedValue({ ...overview('employer'), transactions: [transaction, deduction, cancelled] })
    renderDetail('employer')
    const advances = within((await screen.findByRole('heading', { name: 'Advances' })).closest('section')!)
    expect(advances.getByText('₹1,000 from the salary for December 2026')).toBeInTheDocument()
    expect(advances.queryByText(/₹555/)).not.toBeInTheDocument()
    expect(advances.getByText('₹2,000 left to pay back')).toBeInTheDocument()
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
    expect(screen.queryByText('What do you want to record?')).not.toBeInTheDocument()
    expect(screen.queryByText('Change work details')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel this record' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Yes, this is correct' }))
    expect(api.acknowledgeEmployment).toHaveBeenCalledWith('emp-1')
  })

  it('confirms a payment', async () => {
    const user = userEvent.setup()
    api.respondToRecord.mockResolvedValue({ id: 'txn-1', worker_status: 'acknowledged' })
    renderDetail('worker')
    const records = within((await screen.findByRole('heading', { name: 'Payments' })).closest('section')!)
    // What the household wrote down is not called received before the worker says so.
    expect(records.getByText('Entered by the employer')).toBeInTheDocument()
    await user.click(records.getByRole('button', { name: 'Yes, correct' }))
    expect(api.respondToRecord).toHaveBeenCalledWith('transactions', 'txn-1', { response: 'acknowledged', note: null, received_amount: null })
  })

  it('says that another amount arrived', async () => {
    const user = userEvent.setup()
    api.respondToRecord.mockResolvedValue({ id: 'txn-1', worker_status: 'disputed' })
    renderDetail('worker')
    const records = within((await screen.findByRole('heading', { name: 'Payments' })).closest('section')!)
    await user.click(records.getByRole('button', { name: 'No, not correct' }))
    expect(records.getByRole('button', { name: 'Send' })).toBeDisabled()
    await user.click(records.getByRole('radio', { name: 'I got a different amount' }))
    await user.click(records.getByRole('button', { name: 'Send' }))
    expect(await records.findByText('Enter an amount above 0.')).toBeInTheDocument()
    await user.type(records.getByLabelText('How much did you get? (₹)'), '6000')
    await user.click(records.getByRole('button', { name: 'Send' }))
    expect(api.respondToRecord).toHaveBeenCalledWith('transactions', 'txn-1', { response: 'disputed', note: null, received_amount: '6000' })
  })

  it('says that no money arrived', async () => {
    const user = userEvent.setup()
    api.respondToRecord.mockResolvedValue({ id: 'txn-1', worker_status: 'disputed' })
    renderDetail('worker')
    const records = within((await screen.findByRole('heading', { name: 'Payments' })).closest('section')!)
    await user.click(records.getByRole('button', { name: 'No, not correct' }))
    await user.click(records.getByRole('radio', { name: 'I did not get this money' }))
    await user.type(records.getByLabelText(/what is wrong\?/i), 'I was on leave that day')
    await user.click(records.getByRole('button', { name: 'Send' }))
    expect(api.respondToRecord).toHaveBeenCalledWith('transactions', 'txn-1', { response: 'disputed', note: 'I was on leave that day', received_amount: '0' })
  })

  it('confirms the last day when the household has ended the work', async () => {
    const user = userEvent.setup()
    api.employment.mockResolvedValue(detail('worker', { status: 'ended', end_date: '2026-12-10', ended_by: 'employer', ended_reason: 'We are moving' }))
    api.confirmEnding.mockResolvedValue(detail('worker'))
    renderDetail('worker')
    expect(await screen.findByText('This work ended on 10 Dec 2026.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Yes, this is right' }))
    expect(api.confirmEnding).toHaveBeenCalledWith('emp-1')
  })
})

describe('worker earnings', () => {
  beforeEach(() => api.workerEmployments.mockResolvedValue([employmentSummary]))

  it('compares the pay for one hour, best first, and shows how it is counted', async () => {
    const hours = (perWeek: string, perMonth: string) => ({ ...employmentSummary.schedule, hours_per_week: perWeek, hours_per_month: perMonth })
    api.workerEmployments.mockResolvedValue([
      { ...employmentSummary, id: 'b', employer: { ...employmentSummary.employer, household_name: 'House B' }, current_salary: '5000.00', hourly_pay: '38.46', schedule: hours('30.00', '130.00') },
      { ...employmentSummary, id: 'a', employer: { ...employmentSummary.employer, household_name: 'House A' }, current_salary: '6000.00', hourly_pay: '76.92', schedule: hours('18.00', '78.00') },
      { ...employmentSummary, id: 'c', employer: { ...employmentSummary.employer, household_name: 'House C' }, hourly_pay: null, schedule: null },
    ])
    renderWithProviders(<PayPerHourPage />, { auth: signedInAs('worker') })
    expect(await screen.findByRole('heading', { name: 'Pay for one hour' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').slice(0, 3).map((row) => row.textContent)).toEqual([
      'House A₹76.92 for one hour₹6,000 a month ÷ 78 hours a month',
      'House B₹38.46 for one hour₹5,000 a month ÷ 130 hours a month',
      'House CYour working days and times are not added yet. Ask the family to add them.',
    ])
    expect(screen.getByText('This is not a legal minimum wage calculation.')).toBeInTheDocument()
    // Only to read: there is nothing to press or to fill in.
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('shows totals and a row per household, and reloads for another month', async () => {
    const user = userEvent.setup()
    api.workerEarnings.mockResolvedValue(consolidatedMonth)
    renderWithProviders(<EarningsPage />, { auth: signedInAs('worker') })
    expect(await screen.findByRole('link', { name: /kumar family/i })).toHaveAttribute('href', '/worker/work/emp-1')
    expect(screen.getByRole('heading', { name: 'You will get ₹6,000 more this month.' })).toBeInTheDocument()
    expect(screen.getByText('₹6,000 of ₹12,000 is still to come.')).toBeInTheDocument()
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
    // Nobody may read this payment as received: the worker has not confirmed it.
    expect(screen.getByText('Salary (Cash)').closest('li')).toHaveTextContent('5 Dec 2026 · Waiting for confirmation')
    await user.click(screen.getByRole('button', { name: 'Download as spreadsheet' }))
    expect(api.downloadStatementCsv).toHaveBeenCalledWith('emp-1', '2026-12')
  })
})
