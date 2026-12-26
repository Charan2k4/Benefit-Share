/** One shared record of a job: questions, history, new times, letters and the end of the work (backend/app/schemas/employment.py, schedule.py). */
import type { MessageParams, WorkSchedule, WorkSlot } from './api'

export type Side = 'worker' | 'employer'

/** Who entered the details, and whether the other side agreed. */
export interface Agreement {
  state: 'waiting' | 'confirmed' | 'disputed'
  entered_by: Side
  waiting_for: Side | null
}

export type QuestionTopic = 'salary' | 'start_date' | 'end_date' | 'work' | 'working_times' | 'payment_day' | 'household' | 'other'

/** The worker says that a detail is not right. */
export interface WorkQuestion {
  id: string
  topic: QuestionTopic
  message: string | null
  suggested_value: string | null
  status: 'open' | 'corrected' | 'kept' | 'withdrawn'
  answer: string | null
  created_at: string
  closed_at: string | null
}

/** Two homes at the same time on one day of the week. Only the worker sees this. */
export interface Clash {
  household: string
  weekday: number
  start_time: string
  end_time: string
}

export interface ScheduleChange {
  id: string
  proposed_by: Side
  effective_from: string
  grace_minutes: number
  slots: WorkSlot[]
  note: string | null
  status: string
  answer: string | null
  created_at: string
  decided_at: string | null
  clashes: Clash[]
}

/** The money and the open points on the last day of work. */
export interface ClosingSummary {
  end_date: string
  total_due: string
  total_paid: string
  total_deducted: string
  outstanding: string
  months: { month: string; outstanding: string }[]
  advances: { id: string; given_on: string; amount: string; remaining: string }[]
  advance_balance: string
  waiting_payments: number
  disputed_records: number
  waiting_attendance: number
  waiting_leave: number
  open_questions: number
}

/** The same before the work ends. Nothing is saved yet. */
export interface EndingPreview extends ClosingSummary {
  salary_set: boolean
  final_month: string
  final_month_salary: string
  part_month: boolean
  days_in_employment: number
  days_in_month: number
  /** The salary for these days only. The household decides, the worker can question it. */
  part_month_salary: string | null
  still_at_work: boolean
}

export interface TimelineEntry {
  at: string
  kind: string
  by: Side | null
  params: MessageParams
}

/** One job of the worker, from the app or written down by the worker. */
export interface WorkHistoryEntry {
  id: string
  source: 'employment' | 'past_job'
  household: string
  city: string | null
  work_description: string
  start_date: string
  end_date: string | null
  entered_by: Side
  /** "own": only the worker says so. Nobody was asked to confirm it. */
  state: Agreement['state'] | 'own'
  waiting_for: Side | null
}

/** One step in the history of a payment or an advance. */
export interface RecordStep {
  action: 'recorded' | 'confirmed' | 'disputed' | 'replied' | 'cancelled' | 'waived'
  by_role: Side
  amount: string | null
  note: string | null
  created_at: string
}

export interface EmploymentLetter {
  reference: string
  generated_at: string
  status: 'active' | 'ended'
  worker_name: string
  employer_name: string
  household_name: string | null
  household_address: string | null
  society_name: string | null
  city: string | null
  work_description: string
  work_schedule: string | null
  schedule: WorkSchedule | null
  payment_day: number | null
  start_date: string
  end_date: string | null
  monthly_salary: string | null
  salary_effective_from: string | null
  employer_confirmed_at: string
  worker_acknowledged_at: string | null
  /** Null: not created yet, this is only how it would look. */
  issued_at: string | null
  /** False: a detail changed after the letter was created. */
  is_current: boolean
}
