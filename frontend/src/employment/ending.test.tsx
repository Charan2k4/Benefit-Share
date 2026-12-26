/** Ending work in seven steps, the history both sides see, the employment letter and earlier jobs. */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmploymentLetterPage } from '@/documents/DocumentPages'
import { EndWorkPage } from '@/employment/EndWorkPage'
import { TimelinePage } from '@/employment/TimelinePage'
import { WorkHistoryPage } from '@/employment/WorkHistoryPage'
import { ApiError } from '@/services/apiClient'
import { advance, employmentSummary, monthSummary, transaction } from '@/test/fixtures'
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'
import type { EmploymentLetter, EndingPreview, TimelineEntry, WorkHistoryEntry } from '@/types/api'

const api = vi.hoisted(() => ({
  employment: vi.fn(),
  employmentSalary: vi.fn(),
  previewEnding: vi.fn(),
  endEmployment: vi.fn(),
  recordPayment: vi.fn(),
  employmentLetter: vi.fn(),
  createLetter: vi.fn(),
  askForLetter: vi.fn(),
  timeline: vi.fn(),
  workHistory: vi.fn(),
  addPastJob: vi.fn(),
  removePastJob: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

const job = (viewer: 'worker' | 'employer', overrides = {}) => ({
  ...employmentSummary,
  viewer_role: viewer,
  employer_confirmed_at: '2026-11-01T09:00:00Z',
  worker_acknowledged_at: '2026-11-02T09:00:00Z',
  ended_by: null,
  ended_reason: null,
  end_confirmed_at: null,
  closing_summary: null,
  created_at: '2026-11-01T09:00:00Z',
  salary_history: [],
  letter_issued_at: null,
  letter_is_current: false,
  questions: [],
  schedule_change: null,
  clashes: [],
  arrival_alerts: null,
  ...overrides,
})

const overview = (viewer: 'worker' | 'employer') => ({
  employment_id: 'emp-1',
  viewer_role: viewer,
  current_salary: '12000.00',
  total_outstanding: '4000.00',
  total_to_receive: '6000.00',
  advance_balance: '2000.00',
  months: [monthSummary],
  transactions: [transaction],
  advances: [advance],
})

/** Ends on 15 December: half a month, ₹5,806.45 for these days. */
const preview = {
  last_day: '2026-12-15',
  total_due: '12000.00',
  total_paid: '7000.00',
  total_deducted: '1000.00',
  outstanding: '4000.00',
  advance_balance: '2000.00',
  months: [{ month: '2026-12-01', outstanding: '4000.00' }],
  advances: [{ id: 'adv-1', amount: '3000.00', given_on: '2026-11-20', remaining: '2000.00' }],
  waiting_payments: 1,
  disputed_records: 0,
  waiting_attendance: 2,
  waiting_leave: 0,
  open_questions: 0,
  salary_set: true,
  final_month: '2026-12',
  final_month_salary: '12000.00',
  part_month: true,
  days_in_employment: 15,
  days_in_month: 31,
  part_month_salary: '9000.00',
  still_at_work: false,
} as unknown as EndingPreview

beforeEach(() => {
  vi.resetAllMocks()
  freezeToday()
})
afterEach(() => vi.useRealTimers())

const next = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Next' }))

describe('ending the work', () => {
  const show = (viewer: 'worker' | 'employer') => {
    api.employment.mockResolvedValue(job(viewer))
    api.employmentSalary.mockResolvedValue(overview(viewer))
    api.previewEnding.mockResolvedValue(preview)
    const base = viewer === 'worker' ? '/worker/work' : '/employer/workers'
    renderWithProviders(
      <Routes>
        <Route path={`${base}/:id/end`} element={<EndWorkPage />} />
      </Routes>,
      { auth: signedInAs(viewer), route: `${base}/emp-1/end` },
    )
  }

  it('leads the household through seven steps and saves only at the end', async () => {
    const user = userEvent.setup()
    show('employer')
    expect(await screen.findByRole('heading', { name: 'What is the last working day?' })).toBeInTheDocument()
    expect(screen.getByText('Step 1 of 7')).toBeInTheDocument()
    await user.type(screen.getByLabelText(/why does the work end/i), 'We are moving')
    await next(user)
    expect(api.previewEnding).toHaveBeenCalledWith('emp-1', '2026-12-15')

    // The salary of the last month is a question, not a guess of the app.
    expect(await screen.findByText('The work ends before the end of the month: 15 of 31 days.')).toBeInTheDocument()
    await next(user)
    expect(screen.getByRole('alert')).toHaveTextContent('Choose what you agreed.')
    await user.click(screen.getByRole('radio', { name: 'Pay only for these days: ₹9,000' }))
    await next(user)

    // ₹3,000 less salary: ₹1,000 instead of ₹4,000 is open.
    expect(screen.getByText('You still need to pay ₹1,000.')).toBeInTheDocument()
    expect(screen.getByText('Payments the worker has not confirmed yet: 1')).toBeInTheDocument()
    await next(user)
    expect(screen.getByText('Not paid back yet: ₹2,000')).toBeInTheDocument()
    await next(user)
    expect(screen.getByText('Work days without an answer: 2')).toBeInTheDocument()
    await next(user)
    expect(screen.getByRole('checkbox', { name: /create the employment letter/i })).toBeChecked()
    await next(user)
    expect(screen.getByText('Last working day: 15 Dec 2026')).toBeInTheDocument()
    expect(screen.getByText('Still to be paid: ₹1,000')).toBeInTheDocument()
    expect(api.endEmployment).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'End the work now' }))
    expect(api.endEmployment).toHaveBeenCalledExactlyOnceWith('emp-1', { end_date: '2026-12-15', reason: 'We are moving', part_month_salary: '9000.00' })
    expect(await screen.findByRole('heading', { name: 'The work has ended' })).toBeInTheDocument()
    expect(api.createLetter).toHaveBeenCalledWith('emp-1')
  })

  it('lets the worker end the work too, but not set the last salary', async () => {
    const user = userEvent.setup()
    show('worker')
    expect(await screen.findByText('Your work in other homes does not change.')).toBeInTheDocument()
    await next(user)
    expect(await screen.findByText(/the family enters this/i)).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    for (let step = 2; step < 7; step += 1) await next(user)
    await user.click(screen.getByRole('button', { name: 'End the work now' }))
    expect(api.endEmployment).toHaveBeenCalledWith('emp-1', { end_date: '2026-12-15', reason: null, part_month_salary: null })
    await waitFor(() => expect(api.askForLetter).toHaveBeenCalledWith('emp-1'))
    expect(api.createLetter).not.toHaveBeenCalled()
  })

  it('stays on the last step when saving fails', async () => {
    const user = userEvent.setup()
    show('worker')
    await screen.findByText('Step 1 of 7')
    for (let step = 1; step < 7; step += 1) await next(user)
    api.endEmployment.mockRejectedValue(new ApiError(0, 'network_error', 'No connection.'))
    await user.click(screen.getByRole('button', { name: 'End the work now' }))
    expect(await screen.findByText('No connection.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'The work has ended' })).not.toBeInTheDocument()
    expect(api.askForLetter).not.toHaveBeenCalled()
  })
})

describe('the history of one job', () => {
  it('says who did what, with old and new values', async () => {
    const entries: TimelineEntry[] = [
      { at: '2026-12-10T10:00:00Z', kind: 'changed_start_date', by: 'employer', params: { old_value: '2026-11-01', new_value: '2026-11-05' } },
      { at: '2026-12-09T10:00:00Z', kind: 'question_asked', by: 'worker', params: { topic: 'start_date', note: 'I started later' } },
      { at: '2026-11-01T10:00:00Z', kind: 'salary_set', by: 'employer', params: { amount: '12000.00', month: '2026-11' } },
      { at: '2026-10-30T10:00:00Z', kind: 'something_new', by: null, params: {} },
    ]
    api.timeline.mockResolvedValue(entries)
    renderWithProviders(
      <Routes>
        <Route path="/worker/work/:id/history" element={<TimelinePage />} />
      </Routes>,
      { auth: signedInAs('worker'), route: '/worker/work/emp-1/history' },
    )
    const rows = await screen.findAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('First day of work changed from 1 Nov 2026 to 5 Nov 2026')
    expect(rows[0]).toHaveTextContent('By the employer')
    expect(rows[1]).toHaveTextContent('“I started later”')
    expect(rows[2]).toHaveTextContent('Monthly salary ₹12,000 from November 2026')
    // A step this version of the app does not know is still shown.
    expect(rows[3]).toHaveTextContent('Something was changed')
  })
})

describe('the employment letter', () => {
  const letter: EmploymentLetter = {
    reference: 'BS-EMP-1',
    generated_at: '2026-12-15T06:00:00Z',
    status: 'active',
    worker_name: 'Lakshmi Devi',
    employer_name: 'Ravi Kumar',
    household_name: 'Kumar family',
    household_address: null,
    society_name: null,
    city: 'Hyderabad',
    work_description: 'Cooking',
    work_schedule: null,
    schedule: null,
    payment_day: 5,
    start_date: '2026-11-01',
    end_date: null,
    monthly_salary: '12000.00',
    salary_effective_from: '2026-11-01',
    employer_confirmed_at: '2026-11-01T09:00:00Z',
    worker_acknowledged_at: null,
    issued_at: null,
    is_current: false,
  }
  const show = (role: 'worker' | 'employer', data: EmploymentLetter) => {
    api.employmentLetter.mockResolvedValue(data)
    renderWithProviders(
      <Routes>
        <Route path="/documents/employment/:id/letter" element={<EmploymentLetterPage />} />
      </Routes>,
      { auth: signedInAs(role), route: '/documents/employment/emp-1/letter' },
    )
  }

  it('is only a preview until the household creates it', async () => {
    const user = userEvent.setup()
    show('employer', letter)
    expect(await screen.findByText('This is how the letter will look. It is not created yet.')).toBeInTheDocument()
    expect(screen.getByText('Not yet confirmed by the worker')).toBeInTheDocument()
    api.employmentLetter.mockResolvedValue({ ...letter, issued_at: '2026-12-15T06:00:00Z', is_current: true })
    api.createLetter.mockResolvedValue(letter)
    await user.click(screen.getByRole('button', { name: 'Create the employment letter' }))
    expect(api.createLetter).toHaveBeenCalledWith('emp-1')
    await waitFor(() => expect(screen.queryByText(/it is not created yet/i)).not.toBeInTheDocument())
  })

  it('needs the salary first', async () => {
    show('employer', { ...letter, monthly_salary: null })
    expect(await screen.findByText('Add the monthly salary first.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create the employment letter' })).not.toBeInTheDocument()
  })

  it('can be asked for by the worker', async () => {
    const user = userEvent.setup()
    show('worker', letter)
    await user.click(await screen.findByRole('button', { name: 'Ask for an employment letter' }))
    expect(api.askForLetter).toHaveBeenCalledWith('emp-1')
    expect(await screen.findByText('We told the family that you would like a letter.')).toBeInTheDocument()
  })

  it('says when a detail changed later, and keeps the old letter', async () => {
    show('worker', { ...letter, issued_at: '2026-12-01T06:00:00Z' })
    expect(await screen.findByText('A detail changed after this letter was created.')).toBeInTheDocument()
    expect(screen.queryByText(/it is not created yet/i)).not.toBeInTheDocument()
  })
})

describe('my work history', () => {
  const entries: WorkHistoryEntry[] = [
    { id: 'emp-1', source: 'employment', household: 'Kumar family', city: 'Hyderabad', work_description: 'Cooking', start_date: '2026-11-01', end_date: null, entered_by: 'employer', state: 'confirmed', waiting_for: null },
    { id: 'past-1', source: 'past_job', household: 'Rao family', city: null, work_description: 'Child care', start_date: '2024-01-01', end_date: '2025-06-30', entered_by: 'worker', state: 'own', waiting_for: null },
  ]

  it('marks what only the worker entered, and never calls it confirmed', async () => {
    api.workHistory.mockResolvedValue(entries)
    renderWithProviders(<WorkHistoryPage />, { auth: signedInAs('worker') })
    const own = (await screen.findByText('Rao family')).closest('li')!
    expect(own).toHaveTextContent('Entered by the worker')
    expect(own).toHaveTextContent('Nobody else has confirmed this.')
    expect(own).not.toHaveTextContent('Confirmed by both')
    expect(screen.getByRole('link', { name: /kumar family/i })).toHaveAttribute('href', '/worker/work/emp-1')
    // Only the own entry can be removed. Records with a household stay.
    expect(screen.getAllByRole('button', { name: 'Remove this job' })).toHaveLength(1)
    expect(within(own).getByRole('button', { name: 'Remove this job' })).toBeInTheDocument()
  })

  it('adds an earlier job', async () => {
    const user = userEvent.setup()
    api.workHistory.mockResolvedValue([])
    api.addPastJob.mockResolvedValue(entries[1])
    renderWithProviders(<WorkHistoryPage />, { auth: signedInAs('worker') })
    await user.click(await screen.findByRole('button', { name: 'Add an earlier job' }))
    await user.type(screen.getByLabelText('Which family or home?'), 'Rao family')
    await user.type(screen.getByLabelText('What work did you do?'), 'Child care')
    await user.type(screen.getByLabelText('From which month?'), '2025-06')
    await user.type(screen.getByLabelText('Until which month?'), '2024-01')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByText(/the last month cannot be before the first month/i)).toBeInTheDocument()
    expect(api.addPastJob).not.toHaveBeenCalled()
    await user.clear(screen.getByLabelText('Until which month?'))
    await user.type(screen.getByLabelText('Until which month?'), '2025-12')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.addPastJob).toHaveBeenCalledWith({ household: 'Rao family', city: null, work_description: 'Child care', start_month: '2025-06', end_month: '2025-12' })
  })
})
