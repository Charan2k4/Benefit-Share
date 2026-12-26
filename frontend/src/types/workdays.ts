/** Attendance, leave, holidays and calendars (backend/app/schemas/workdays.py). */

/** One agreed visit of a day, from "08:00" to "11:00". */
export interface Visit {
  start_time: string
  /** Earlier than the start: the visit ends on the next day. */
  end_time: string
  /** Only for the worker: other homes that expect the worker at the same time. */
  overlaps: string[]
}

export interface NextWorkday {
  day: string
  visits: { employment_id: string; name: string; start_time: string; end_time: string }[]
}

export type AttendanceStatus = 'pending' | 'confirmed' | 'disputed' | 'cancelled'
export type AttendanceAction = 'checked_in' | 'checked_out' | 'added' | 'corrected' | 'cancelled' | 'confirmed' | 'disputed' | 'reopened'

export interface AttendanceChange {
  action: AttendanceAction
  check_in_at: string
  check_out_at: string | null
  note: string | null
  by: 'worker' | 'employer' | null
  created_at: string
}

/**
 * One stretch of work. The moments are in the household's own time, with the
 * offset ("2026-12-24T08:02:00+05:30"): show the clock part as it is.
 */
export interface Attendance {
  id: string
  employment_id: string
  work_date: string
  check_in_at: string
  check_out_at: string | null
  /** Null while the worker is still at work. */
  minutes: number | null
  source: 'check_in' | 'added_later'
  status: AttendanceStatus
  worker_note: string | null
  employer_note: string | null
  /** How long after the agreed time, if it was late. */
  late_minutes: number
  /** Started long ago and never finished: the worker has to say when it ended. */
  end_time_needed: boolean
  updated_at: string
  changes: AttendanceChange[]
}

/** One job on one day: what was agreed and what happened. */
export interface DayEntry {
  employment_id: string
  visits: Visit[]
  /** Name of the holiday. */
  holiday: string | null
  leave: 'pending' | 'approved' | null
  records: Attendance[]
}

export interface TodayWork extends DayEntry {
  /** The household (for a worker) or the worker (for a household). */
  name: string
  /** Working days and times were agreed. */
  has_times: boolean
  /** Still at work, possibly since yesterday. */
  open_record: Attendance | null
}

export interface WorkMonth {
  planned_days: number
  worked_days: number
  worked_minutes: number
  leave_days: number
  holiday_days: number
  late_days: number
  days_without_record: number
  waiting: number
  disputed: number
}

export interface CalendarJob {
  employment_id: string
  name: string
  active: boolean
  summary: WorkMonth
  open_record: Attendance | null
}

export interface CalendarData {
  month: string
  today: string
  jobs: CalendarJob[]
  /** Only days with something to show. */
  days: { day: string; entries: DayEntry[] }[]
}

export interface WaitingAttendance {
  employment_id: string
  worker_name: string
  records: Attendance[]
}

export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'
export type LeaveReason = 'sick' | 'family' | 'personal' | 'other'

export interface Leave {
  id: string
  employment_id: string
  name: string
  start_date: string
  end_date: string
  reason_kind: LeaveReason | null
  reason: string | null
  status: LeaveStatus
  response_note: string | null
  can_cancel: boolean
  created_at: string
  decided_at: string | null
}

export interface Holiday {
  id: string
  employment_id: string | null
  /** Null: everybody who works in the household. */
  worker_name: string | null
  start_date: string
  end_date: string
  title: string
}
