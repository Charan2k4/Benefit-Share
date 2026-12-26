/** Work today, work days, leave, holidays and the calendar, for both sides. */
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmployerDashboard } from '@/dashboards/employer/EmployerDashboard'
import { RequestsPage } from '@/dashboards/employer/RequestsPage'
import { WorkerDashboard } from '@/dashboards/worker/WorkerDashboard'
import { ApiError } from '@/services/apiClient'
import {
  attendance,
  calendar,
  consolidatedMonth,
  employer,
  employerDashboard,
  employmentSummary,
  leave,
  makeProfile,
  openAttendance,
  todayWork,
  workerDashboard,
  workMonth,
} from '@/test/fixtures'
import { freezeToday, renderWithProviders, signedInAs } from '@/test/render'
import type { Attendance, CalendarData, TodayWork } from '@/types/api'
import { CalendarPage } from '@/workdays/CalendarPage'
import { JobDaysPage } from '@/workdays/JobDaysPage'
import { LeavePage } from '@/workdays/LeavePage'

const api = vi.hoisted(() => ({
  workerDashboard: vi.fn(),
  employerDashboard: vi.fn(),
  checkIn: vi.fn(),
  checkOut: vi.fn(),
  employmentCalendar: vi.fn(),
  workerCalendar: vi.fn(),
  employerCalendar: vi.fn(),
  addWorkDay: vi.fn(),
  correctWorkDay: vi.fn(),
  cancelWorkDay: vi.fn(),
  confirmWorkDays: vi.fn(),
  disputeWorkDay: vi.fn(),
  waitingAttendance: vi.fn(),
  sharedMoneyHelp: vi.fn(async () => []),
  mySociety: vi.fn(async () => ({ society: null, status: null, place: null, unit: null, workers: [] })),
  workerLeave: vi.fn(),
  askForLeave: vi.fn(),
  cancelLeave: vi.fn(),
  employerLeave: vi.fn(),
  answerLeave: vi.fn(),
  holidays: vi.fn(),
  addHoliday: vi.fn(),
  cancelHoliday: vi.fn(),
  workerEmployments: vi.fn(),
  employerEmployments: vi.fn(),
  employerRequests: vi.fn(),
  employerPlacements: vi.fn(),
  employerProfile: vi.fn(),
}))
vi.mock('@/services/api', () => ({ api }))

beforeEach(() => {
  vi.clearAllMocks()
  freezeToday()
})
afterEach(() => vi.useRealTimers())

const secondJob = { ...employmentSummary, id: 'emp-2', employer: { ...employmentSummary.employer, household_name: 'Rao family' } }

// ---------------------------------------------------------------------------- worker home
describe('work today', () => {
  const showHome = (...today: TodayWork[]) => {
    api.workerDashboard.mockResolvedValue({ ...workerDashboard, households: [employmentSummary], this_month: consolidatedMonth, today })
    return renderWithProviders(<WorkerDashboard />, { auth: signedInAs('worker') })
  }

  it('starts and finishes work with one tap', async () => {
    const user = userEvent.setup()
    api.checkIn.mockResolvedValue(openAttendance)
    api.checkOut.mockResolvedValue(attendance)
    showHome(todayWork)
    expect(await screen.findByText(/today: 8:00.* – 11:00/i)).toBeInTheDocument()

    // The page reloads itself after each step and stays in place.
    api.workerDashboard.mockResolvedValue({ ...workerDashboard, households: [employmentSummary], today: [{ ...todayWork, records: [openAttendance], open_record: openAttendance }] })
    await user.click(screen.getByRole('button', { name: 'Start work' }))
    expect(api.checkIn).toHaveBeenCalledWith('emp-1')
    expect(await screen.findByText(/you started at 8:02/i)).toBeInTheDocument()

    api.workerDashboard.mockResolvedValue({ ...workerDashboard, households: [employmentSummary], today: [{ ...todayWork, records: [attendance] }] })
    await user.click(screen.getByRole('button', { name: 'Finish work' }))
    expect(api.checkOut).toHaveBeenCalledWith('att-1')
    expect(await screen.findByText('You worked 3 h 3 min today.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start again' })).toBeInTheDocument()
  })

  it('comes after what needs an answer and before the homes', async () => {
    showHome(todayWork)
    await screen.findByRole('button', { name: 'Start work' })
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Please check', 'Work today', 'My households'])
    expect(screen.getByRole('link', { name: 'Ask for leave' })).toHaveAttribute('href', '/worker/leave')
    expect(screen.getByRole('link', { name: 'Open the calendar' })).toHaveAttribute('href', '/worker/calendar')
  })

  it('shows the time of the household even when the phone is set to another time zone', async () => {
    // The API sends the household's own time; converting it would show another clock time.
    showHome({ ...todayWork, open_record: { ...openAttendance, check_in_at: '2026-12-15T23:10:00+05:30' } })
    expect(await screen.findByText(/you started at 11:10/i)).toBeInTheDocument()
  })

  it('asks when the work ended if the worker forgot to finish', async () => {
    const user = userEvent.setup()
    api.checkOut.mockResolvedValue(attendance)
    showHome({ ...todayWork, open_record: { ...openAttendance, work_date: '2026-12-14', end_time_needed: true } })
    expect(await screen.findByText(/you started on 14 dec 2026 at 8:02.*when did you finish/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Finish work' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the time.')
    expect(api.checkOut).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText('I finished at'), '11:30')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.checkOut).toHaveBeenCalledWith('att-1', '11:30')
  })

  it('does not ask for work on a holiday or on approved leave', async () => {
    showHome({ ...todayWork, holiday: 'Diwali' }, { ...todayWork, employment_id: 'emp-2', name: 'Rao family', leave: 'approved' })
    expect(await screen.findByText('You have a holiday today: Diwali.')).toBeInTheDocument()
    expect(screen.getByText('You are on leave today.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start work' })).not.toBeInTheDocument()
  })

  it('keeps homes without work today out of the way, but reachable', async () => {
    showHome({ ...todayWork, visits: [] })
    expect(await screen.findByText('You have no work planned today.')).toBeInTheDocument()
    expect(screen.getByText('Other homes')).toBeInTheDocument()
  })

  it('says why starting work failed', async () => {
    const user = userEvent.setup()
    api.checkIn.mockRejectedValue(new ApiError(409, 'employment_ended', 'This work has ended.'))
    showHome(todayWork)
    await user.click(await screen.findByRole('button', { name: 'Start work' }))
    expect(await screen.findByText('This work has ended.')).toBeInTheDocument()
  })

  it('tells the household who comes and who is there', async () => {
    api.employerDashboard.mockResolvedValue({
      ...employerDashboard,
      connected_workers: [employmentSummary],
      this_month: consolidatedMonth,
      today: [
        { ...todayWork, name: 'Lakshmi Devi' },
        { ...todayWork, employment_id: 'emp-2', name: 'Suresh', open_record: openAttendance },
        { ...todayWork, employment_id: 'emp-3', name: 'Asha', leave: 'pending' },
        { ...todayWork, employment_id: 'emp-4', name: 'Nobody', visits: [] },
      ],
    })
    renderWithProviders(<EmployerDashboard />, { auth: signedInAs('employer') })
    expect(await screen.findByRole('link', { name: /lakshmi devi comes at 8:00/i })).toHaveAttribute('href', '/employer/workers/emp-1/days')
    expect(screen.getByRole('link', { name: /suresh started at 8:02/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /asha asked for leave today/i })).toHaveAttribute('href', '/employer/requests')
    expect(screen.queryByText('Nobody')).not.toBeInTheDocument()
  })
})

// ---------------------------------------------------------------------------- work days of one job
describe('work days', () => {
  const withRecord = (record: Attendance, summary = workMonth): CalendarData => ({
    ...calendar,
    jobs: [{ ...calendar.jobs[0], summary }],
    days: [calendar.days[0], { day: '2026-12-15', entries: [{ ...calendar.days[1].entries[0], records: [record] }] }, ...calendar.days.slice(2)],
  })
  const showDays = (viewer: 'worker' | 'employer', route = '') => {
    const base = viewer === 'worker' ? '/worker/work' : '/employer/workers'
    return renderWithProviders(
      <Routes>
        <Route path={`${base}/:id/days/:month?`} element={<JobDaysPage viewer={viewer} />} />
      </Routes>,
      { auth: signedInAs(viewer), route: `${base}/emp-1/days${route}` },
    )
  }

  it('lists what happened, newest first, and not the days to come', async () => {
    api.employmentCalendar.mockResolvedValue(calendar)
    showDays('worker')
    expect(await screen.findByText('Days worked: 1')).toBeInTheDocument()
    expect(screen.getByText('Hours worked: 3 h 3 min')).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Tue 15 Dec', 'Mon 14 Dec'].map((day) => expect.stringMatching(new RegExp(day.replace(' ', ',? ')))))
    expect(screen.getByText(/no record \(8:00/i)).toBeInTheDocument()
    expect(screen.getByText('The family has not confirmed this yet.')).toBeInTheDocument()
    expect(screen.getByText('Work days and leave do not change the salary by themselves.')).toBeInTheDocument()
  })

  it('opens the month from the link and moves to other months', async () => {
    const user = userEvent.setup()
    api.employmentCalendar.mockResolvedValue({ ...calendar, days: [] })
    showDays('worker', '/2026-11')
    expect(await screen.findByRole('heading', { name: 'November 2026' })).toBeInTheDocument()
    expect(api.employmentCalendar).toHaveBeenLastCalledWith('emp-1', '2026-11')
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    expect(await screen.findByRole('heading', { name: 'January 2027' })).toBeInTheDocument()
    expect(api.employmentCalendar).toHaveBeenLastCalledWith('emp-1', '2027-01')
  })

  it('lets the worker correct a time the family does not agree with', async () => {
    const user = userEvent.setup()
    api.employmentCalendar.mockResolvedValue(withRecord({ ...attendance, status: 'disputed', employer_note: 'You left at 10:30.' }))
    api.correctWorkDay.mockResolvedValue(attendance)
    showDays('worker')
    expect(await screen.findByText('The family does not agree with this.')).toBeInTheDocument()
    expect(screen.getByText('They wrote: You left at 10:30.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Correct the time' }))
    const row = screen.getByRole('button', { name: 'I did not work then' }).closest('form')!
    const end = within(row).getByLabelText('Finished at')
    expect(within(row).getByLabelText('Started at')).toHaveValue('08:02')
    expect(end).toHaveValue('11:05')
    await user.clear(end)
    await user.type(end, '10:30')
    await user.click(within(row).getByRole('button', { name: 'Save' }))
    expect(api.correctWorkDay).toHaveBeenCalledWith('att-1', { start_time: '08:02', end_time: '10:30', note: null })
  })

  it('does not let the worker change a time the family confirmed', async () => {
    api.employmentCalendar.mockResolvedValue(withRecord({ ...attendance, status: 'confirmed' }))
    showDays('worker')
    expect(await screen.findByText('The family confirmed this.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Correct the time' })).not.toBeInTheDocument()
  })

  it('takes back a record that was a mistake', async () => {
    const user = userEvent.setup()
    api.employmentCalendar.mockResolvedValue(calendar)
    api.cancelWorkDay.mockResolvedValue(undefined)
    showDays('worker')
    await user.click(await screen.findByRole('button', { name: 'Correct the time' }))
    await user.click(screen.getByRole('button', { name: 'I did not work then' }))
    expect(api.cancelWorkDay).toHaveBeenCalledWith('att-1')
    await waitFor(() => expect(api.employmentCalendar).toHaveBeenCalledTimes(2))
  })

  it('adds a forgotten day', async () => {
    const user = userEvent.setup()
    api.employmentCalendar.mockResolvedValue(calendar)
    api.addWorkDay.mockResolvedValue(attendance)
    showDays('worker')
    await user.click(await screen.findByText('Add a day I forgot'))
    const form = screen.getByLabelText('Day').closest('form')!
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(within(form).getByText('Choose the day.')).toBeInTheDocument()
    expect(api.addWorkDay).not.toHaveBeenCalled()
    await user.type(within(form).getByLabelText('Day'), '2026-12-14')
    await user.type(within(form).getByLabelText('Started at'), '08:00')
    await user.type(within(form).getByLabelText('Finished at'), '11:00')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(api.addWorkDay).toHaveBeenCalledWith({ employment_id: 'emp-1', work_date: '2026-12-14', start_time: '08:00', end_time: '11:00', note: null })
  })

  it('lets the household confirm exactly what is on the screen', async () => {
    const user = userEvent.setup()
    api.employmentCalendar.mockResolvedValue(withRecord({ ...attendance, late_minutes: 32, worker_note: 'The bus was late.' }))
    api.confirmWorkDays.mockResolvedValue({ confirmed: 1 })
    showDays('employer')
    expect(await screen.findByText('Is this correct?')).toBeInTheDocument()
    expect(screen.getByText('32 min after the agreed time')).toBeInTheDocument()
    expect(screen.getByText('They wrote: The bus was late.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Yes, correct' }))
    expect(api.confirmWorkDays).toHaveBeenCalledWith([expect.objectContaining({ id: 'att-1', updated_at: attendance.updated_at })])
    // Only the worker writes work times.
    expect(screen.queryByText('Add a day I forgot')).not.toBeInTheDocument()
  })

  it('needs a reason when the household does not agree', async () => {
    const user = userEvent.setup()
    api.employmentCalendar.mockResolvedValue(calendar)
    api.disputeWorkDay.mockResolvedValue({ ...attendance, status: 'disputed' })
    showDays('employer')
    await user.click(await screen.findByRole('button', { name: 'Not correct' }))
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(api.disputeWorkDay).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText('What is not correct?'), 'You left at 10:30.')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(api.disputeWorkDay).toHaveBeenCalledWith('att-1', 'You left at 10:30.')
  })

  it('shows the history of a record', async () => {
    const user = userEvent.setup()
    const change = { check_in_at: attendance.check_in_at, check_out_at: null, note: null, by: 'worker' as const, created_at: '2026-12-15T08:02:00+05:30' }
    api.employmentCalendar.mockResolvedValue(
      withRecord({
        ...attendance,
        changes: [
          { ...change, action: 'checked_in' },
          { ...change, action: 'corrected', check_out_at: attendance.check_out_at, note: 'I pressed too late.', created_at: '2026-12-15T12:00:00+05:30' },
        ],
      }),
    )
    showDays('employer')
    await user.click(await screen.findByText('What happened'))
    expect(screen.getByText(/time corrected: 8:02.* – 11:05/i)).toBeInTheDocument()
    expect(screen.getByText('I pressed too late.')).toBeInTheDocument()
  })
})

// ---------------------------------------------------------------------------- calendar
describe('calendar', () => {
  it('shows each day with words, not only colours, and opens a day', async () => {
    const user = userEvent.setup()
    api.workerCalendar.mockResolvedValue(calendar)
    renderWithProviders(<CalendarPage viewer="worker" />, { auth: signedInAs('worker') })
    const today = await screen.findByRole('button', { name: /15 dec, worked/i })
    expect(today).toHaveAttribute('aria-current', 'date')
    expect(today).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /14 dec, no record/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /16 dec, work planned/i })).toBeInTheDocument()
    // 1 December 2026 is a Tuesday, the second column.
    expect(screen.getByRole('button', { name: /\b1 dec/i })).toHaveStyle({ gridColumnStart: '2' })

    await user.click(screen.getByRole('button', { name: /25 dec, holiday/i }))
    expect(screen.getByText('Holiday: Christmas')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /27 dec/i }))
    expect(screen.getByText('Nothing on this day.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /kumar family/i })).toHaveAttribute('href', '/worker/work/emp-1/days/2026-12')
    // Holidays are the household's to plan.
    expect(screen.queryByText('Add a holiday')).not.toBeInTheDocument()
  })

  it('lets the household plan and cancel holidays', async () => {
    const user = userEvent.setup()
    const diwali = { id: 'hol-1', employment_id: null, worker_name: null, start_date: '2026-12-25', end_date: '2026-12-26', title: 'Christmas' }
    api.employerCalendar.mockResolvedValue({ ...calendar, jobs: [{ ...calendar.jobs[0], name: 'Lakshmi Devi' }] })
    api.holidays.mockResolvedValue([diwali])
    api.employerEmployments.mockResolvedValue([employmentSummary, { ...employmentSummary, id: 'emp-2', worker: { ...employmentSummary.worker, full_name: 'Suresh' } }])
    api.addHoliday.mockResolvedValue(diwali)
    api.cancelHoliday.mockResolvedValue(undefined)
    renderWithProviders(<CalendarPage viewer="employer" />, { auth: signedInAs('employer') })
    expect(await screen.findByText(/25\s?–\s?26 dec 2026/i)).toBeInTheDocument()

    await user.click(screen.getByText('Add a holiday'))
    await user.type(screen.getByLabelText('What is the holiday?'), 'We are away')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose both days.')
    await user.type(screen.getByLabelText('First day'), '2026-12-28')
    await user.selectOptions(screen.getByLabelText('For whom?'), 'Suresh')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.addHoliday).toHaveBeenCalledWith({ title: 'We are away', start_date: '2026-12-28', end_date: '2026-12-28', employment_id: 'emp-2' })
    expect(await screen.findByText('Saved. Your workers get a message.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Cancel this holiday' }))
    expect(api.cancelHoliday).toHaveBeenCalledWith('hol-1')
  })
})

// ---------------------------------------------------------------------------- leave
describe('leave', () => {
  it('asks several homes at once, each answers for itself', async () => {
    const user = userEvent.setup()
    api.workerLeave.mockResolvedValue([])
    api.workerEmployments.mockResolvedValue([employmentSummary, secondJob, { ...employmentSummary, id: 'emp-3', status: 'ended' }])
    api.askForLeave.mockResolvedValue([leave])
    renderWithProviders(<LeavePage />, { auth: signedInAs('worker') })
    expect(await screen.findAllByRole('checkbox')).toHaveLength(2) // not the home that ended
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(screen.getByText('Choose at least one home.')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Kumar family' }))
    await user.click(screen.getByRole('checkbox', { name: 'Rao family' }))
    await user.type(screen.getByLabelText('First day'), '2026-12-21')
    await user.type(screen.getByLabelText(/last day/i), '2026-12-23')
    await user.click(screen.getByRole('radio', { name: 'Family' }))
    await user.type(screen.getByLabelText(/reason for the family/i), 'A wedding')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(api.askForLeave).toHaveBeenCalledWith({ employment_ids: ['emp-1', 'emp-2'], start_date: '2026-12-21', end_date: '2026-12-23', reason_kind: 'family', reason: 'A wedding' })
    expect(await screen.findByText('Sent. We will tell you when they answer.')).toBeInTheDocument()
  })

  it('shows each answer as a sentence and lets the worker cancel', async () => {
    const user = userEvent.setup()
    api.workerEmployments.mockResolvedValue([employmentSummary])
    api.workerLeave.mockResolvedValue([leave, { ...leave, id: 'leave-2', name: 'Rao family', status: 'rejected', response_note: 'We have guests.', can_cancel: false }])
    api.cancelLeave.mockResolvedValue({ ...leave, status: 'cancelled' })
    renderWithProviders(<LeavePage />, { auth: signedInAs('worker') })
    expect(await screen.findByText('Your leave request is waiting for approval.')).toBeInTheDocument()
    expect(screen.getByText('Your leave was not approved.')).toBeInTheDocument()
    expect(screen.getByText('They wrote: We have guests.')).toBeInTheDocument()
    expect(screen.getAllByText(/21\s?–\s?23 dec 2026/i)).toHaveLength(2)
    // Only one home: there is nothing to choose.
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'I do not need this leave' }))
    expect(api.cancelLeave).toHaveBeenCalledWith('leave-1')
  })
})

// ---------------------------------------------------------------------------- employer answers
describe('requests of an employer', () => {
  beforeEach(() => {
    api.employerRequests.mockResolvedValue([])
    api.employerPlacements.mockResolvedValue([])
    api.employerProfile.mockResolvedValue({ profile: makeProfile('employer'), employer })
    api.employerLeave.mockResolvedValue([])
    api.waitingAttendance.mockResolvedValue([])
  })
  const show = () => renderWithProviders(<RequestsPage />, { auth: signedInAs('employer') })

  it('approves leave, or refuses it with a note', async () => {
    const user = userEvent.setup()
    const asked = { ...leave, name: 'Lakshmi Devi', can_cancel: false }
    api.employerLeave.mockResolvedValue([asked, { ...asked, id: 'leave-2', name: 'Suresh' }])
    api.answerLeave.mockResolvedValue(asked)
    show()
    const rows = await screen.findAllByRole('listitem')
    expect(screen.queryByText('No new requests')).not.toBeInTheDocument()
    await user.click(within(rows[0]).getByRole('button', { name: 'Approve' }))
    expect(api.answerLeave).toHaveBeenCalledWith('leave-1', true, null)
    const second = within(screen.getAllByRole('listitem')[1])
    await user.click(second.getByRole('button', { name: 'Do not approve' }))
    await user.type(second.getByLabelText(/note for the worker/i), 'We have guests.')
    await user.click(second.getByRole('button', { name: 'Do not approve' }))
    expect(api.answerLeave).toHaveBeenLastCalledWith('leave-2', false, 'We have guests.')
  })

  it('confirms all work days of a worker, with the versions on the screen', async () => {
    const user = userEvent.setup()
    const second = { ...attendance, id: 'att-2', updated_at: '2026-12-14T11:00:00+05:30' }
    api.waitingAttendance.mockResolvedValue([{ employment_id: 'emp-1', worker_name: 'Lakshmi Devi', records: [second, attendance] }])
    api.confirmWorkDays.mockRejectedValueOnce(new ApiError(409, 'attendance_changed', 'The worker has just changed these times. Please look at them again.'))
    show()
    await user.click(await screen.findByRole('button', { name: 'Confirm all 2' }))
    expect(api.confirmWorkDays).toHaveBeenCalledWith([second, attendance])
    expect(await screen.findByText(/has just changed these times/i)).toBeInTheDocument()
    // The new times are loaded, so the next tap confirms what is really there.
    await waitFor(() => expect(api.waitingAttendance).toHaveBeenCalledTimes(2))
  })
})
