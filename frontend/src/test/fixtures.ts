import type {
  AgencyDashboardData,
  Attendance,
  CalendarData,
  ConsolidatedMonth,
  EmployerDashboardData,
  EmploymentSummary,
  HouseholdSociety,
  Leave,
  MonthSummary,
  MonthTotals,
  OfficeHome,
  OperatorOverview,
  Placement,
  Profile,
  RecordAnswers,
  Role,
  RosterWorker,
  SalaryAdvance,
  SalaryTransaction,
  SocietyDashboardData,
  TodayWork,
  VolunteerHome,
  WorkerDashboardData,
  WorkMonth,
} from '@/types/api'

const NAMES: Record<Role, string> = {
  worker: 'Lakshmi Devi',
  employer: 'Ravi Kumar',
  society_admin: 'Anita Shah',
  society_helper: 'Kiran Rao',
  staffing_agency: 'Meera Joshi',
  volunteer: 'Farida Khan',
  operator: 'Asha Menon',
}

export function makeProfile(role: Role, overrides: Partial<Profile> = {}): Profile {
  return {
    id: `${role}-id`,
    full_name: NAMES[role],
    email: role === 'worker' ? null : `${role}@example.com`,
    phone: '+919876543210',
    phone_verified: role === 'worker',
    preferred_language: 'en',
    role,
    account_status: 'active',
    needs_terms: false,
    terms_accepted_at: '2026-12-01T10:00:00Z',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...overrides,
  }
}

/** ₹12,000 due. The household wrote down ₹7,000, and the worker has confirmed ₹5,000 of it. */
export const monthSummary: MonthSummary = {
  month: '2026-12',
  active: true,
  salary_set: true,
  agreed_salary: '12000.00',
  adjustments: '0.00',
  overtime: '0.00',
  due: '12000.00',
  payments: '7000.00',
  advance_deductions: '1000.00',
  outstanding: '4000.00',
  bonuses: '500.00',
  advances_given: '0.00',
  total_received: '7500.00',
  confirmed: '5000.00',
  waiting: '2000.00',
  to_receive: '6000.00',
}

export const monthTotals: MonthTotals = { ...monthSummary, total_outstanding_all_months: '4000.00', total_to_receive_all_months: '6000.00' }

export const partyWorker = {
  id: 'worker-id',
  full_name: 'Lakshmi Devi',
  phone: '+919876543210',
  general_location: 'Madhapur, Hyderabad',
  verification_status: 'unverified' as const,
}

export const partyEmployer = {
  id: 'employer-id',
  full_name: 'Ravi Kumar',
  phone: '+919812345678',
  household_name: 'Kumar family',
  household_address: 'Flat 402, Green Meadows',
  society_name: 'Green Meadows',
  city: 'Hyderabad',
}

export const employmentSummary: EmploymentSummary = {
  id: 'emp-1',
  status: 'active',
  work_description: 'Cooking and cleaning',
  start_date: '2026-11-01',
  end_date: null,
  work_schedule: null,
  schedule: {
    effective_from: '2026-11-01',
    grace_minutes: 15,
    slots: [{ weekdays: [1, 2, 3, 4, 5, 6], start_time: '08:00', end_time: '11:00' }],
    hours_per_week: '18.00',
    hours_per_month: '78.00',
  },
  payment_day: 5,
  current_salary: '12000.00',
  hourly_pay: '153.85',
  agreement: { state: 'confirmed', entered_by: 'employer', waiting_for: null },
  worker: partyWorker,
  employer: partyEmployer,
}

/** Nobody has answered yet. */
export const noAnswers: RecordAnswers = {
  worker_status: 'pending',
  worker_note: null,
  worker_amount: null,
  worker_responded_at: null,
  employer_reply: null,
  employer_replied_at: null,
  history: [],
}

export const transaction: SalaryTransaction = {
  ...noAnswers,
  id: 'txn-1',
  employment_id: 'emp-1',
  transaction_type: 'salary_payment',
  amount: '7000.00',
  period_month: '2026-12-01',
  transaction_date: '2026-12-05',
  payment_method: 'cash',
  advance_id: null,
  hours: null,
  hourly_rate: null,
  reason: null,
  notes: null,
  voided_at: null,
  void_reason: null,
  created_at: '2026-12-05T10:00:00Z',
}

export const advance: SalaryAdvance = {
  ...noAnswers,
  id: 'adv-1',
  employment_id: 'emp-1',
  amount: '3000.00',
  given_on: '2026-11-20',
  reason: 'Medical',
  status: 'partially_recovered',
  recovered: '1000.00',
  remaining: '2000.00',
  worker_status: 'acknowledged',
  voided_at: null,
  void_reason: null,
  created_at: '2026-11-20T10:00:00Z',
}

export const consolidatedMonth: ConsolidatedMonth = {
  month: '2026-12',
  rows: [
    {
      employment_id: 'emp-1',
      status: 'active',
      counterpart_name: 'Ravi Kumar',
      household_name: 'Kumar family',
      work_description: 'Cooking and cleaning',
      summary: monthSummary,
      total_outstanding: '4000.00',
      total_to_receive: '6000.00',
    },
  ],
  totals: monthTotals,
}

export const emptyMonth: ConsolidatedMonth = {
  month: '2026-12',
  rows: [],
  totals: {
    agreed_salary: '0.00',
    adjustments: '0.00',
    overtime: '0.00',
    due: '0.00',
    payments: '0.00',
    advance_deductions: '0.00',
    outstanding: '0.00',
    bonuses: '0.00',
    advances_given: '0.00',
    total_received: '0.00',
    confirmed: '0.00',
    waiting: '0.00',
    to_receive: '0.00',
    total_outstanding_all_months: '0.00',
    total_to_receive_all_months: '0.00',
  },
}

export const notifications = {
  unread: 1,
  items: [
    {
      id: 'n-1',
      code: 'payment_recorded',
      params: { employer_name: 'Ravi Kumar', amount: '7000.00', month: '2026-12' },
      link: '/worker/work/emp-1',
      read_at: null,
      created_at: '2026-12-05T10:00:00Z',
    },
  ],
}

export const workerDashboard: WorkerDashboardData = {
  profile: makeProfile('worker'),
  worker: {
    general_location: 'Madhapur, Hyderabad',
    profile_information: null,
    verification_status: 'unverified',
    share_location: true,
    allow_invitations: true,
    updated_at: '2026-12-01T10:00:00Z',
  },
  alerts: [{ code: 'worker_add_location', level: 'info', params: {}, link: '/worker/profile' }],
  households: [],
  today: [],
  next_workday: null,
  this_month: emptyMonth,
  pending_requests: 0,
  pending_acknowledgements: 0,
  notifications: { unread: 0, items: [] },
}

export const employer = {
  household_name: 'Kumar family',
  household_size: 4,
  household_address: null,
  additional_information: null,
  society: null,
  household_code: 'ABCD2345',
  household_code_works: true,
  household_code_expires_at: '2027-01-14T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
}

export const employerDashboard: EmployerDashboardData = {
  profile: makeProfile('employer'),
  employer,
  alerts: [],
  connected_workers: [],
  today: [],
  this_month: emptyMonth,
  pending_requests: 0,
  open_disputes: 0,
  leave_requests: 0,
  letters_to_create: 0,
  days_confirmed: 0,
  notifications: { unread: 0, items: [] },
}

export const society = {
  id: 'society-1',
  society_name: 'Green Meadows',
  address: 'Plot 12, MG Road',
  city: 'Hyderabad',
  state: 'Telangana',
  created_at: '2026-12-01T10:00:00Z',
}

export const societyDashboard: SocietyDashboardData = {
  profile: makeProfile('society_admin'),
  society,
  stats: { homes: 3, workers: 4, staff: 2, waiting_for_worker: 1, workers_in_homes: 5, administrators: 1, helpers: 1, helpers_waiting: 0 },
  alerts: [],
  ending_checks: [],
  notifications: { unread: 0, items: [] },
}

/** An office helper whom the administrator approved for homes only. */
export const officeHome: OfficeHome = {
  profile: makeProfile('society_helper'),
  society: 'Green Meadows',
  city: 'Hyderabad',
  status: 'active',
  note: null,
  rights: ['homes'],
  homes: 3,
  workers: null,
  staff: null,
  alerts: [],
  notifications: { unread: 0, items: [] },
}

export const operatorOverview: OperatorOverview = {
  users: 12,
  workers: 5,
  employers: 3,
  societies: 1,
  society_admins: 1,
  society_helpers: 1,
  agencies: 1,
  volunteers: 0,
  suspended: 0,
  agency_applications: 2,
  society_applications: 0,
  volunteer_applications: 1,
  recoveries: 0,
  delayed_deletions: 0,
  open_invitations: 1,
  waiting: 3,
}

/** Somebody who joined to volunteer and was not answered yet. */
export const volunteerPending: VolunteerHome = {
  profile: {
    status: 'pending',
    decision_reason: null,
    contact_phone: '+919812345678',
    city: 'Hyderabad',
    areas: ['Madhapur'],
    skills: ['bank'],
    times: ['weekend_morning'],
    about: null,
  },
  open_requests: [],
  matches: [],
}

export const household = { employer_name: 'Ravi Kumar', household_name: 'Kumar family', society_name: 'Green Meadows', city: 'Hyderabad' }

export const rosterWorker: RosterWorker = {
  id: 'roster-1',
  name: 'Lakshmi Devi',
  phone: '+919876543210',
  status: 'active',
  note: null,
  invited_at: '2026-12-01T10:00:00Z',
  responded_at: '2026-12-02T10:00:00Z',
  ended_at: null,
  ended_by: null,
  end_reason: null,
  general_location: 'Madhapur, Hyderabad',
  verification_status: 'unverified',
}

export const placement: Placement = {
  id: 'placement-1',
  status: 'active',
  agency_name: 'Helping Hands',
  agency_phone: '+919812300000',
  worker_name: 'Lakshmi Devi',
  household,
  work_description: 'Cooking',
  work_schedule: 'Mornings',
  work_days: [1, 2, 3, 4, 5, 6],
  stand_in: false,
  stand_in_until: null,
  stands_in_for: null,
  start_date: '2026-12-05',
  message: null,
  leave_from: null,
  leave_until: null,
  created_at: '2026-12-01T10:00:00Z',
  activated_at: '2026-12-05T10:00:00Z',
  closed_at: null,
  close_reason: null,
  open_replacement: false,
  employment_id: null,
  roster_id: 'roster-1',
}

export const agencyDashboard: AgencyDashboardData = {
  profile: makeProfile('staffing_agency'),
  agency: {
    company_name: 'Helping Hands',
    contact_person: 'Meera Joshi',
    contact_phone: '+919812300000',
    city: 'Hyderabad',
    service_areas: ['Madhapur'],
    gst_number: null,
    account_status: 'active',
    updated_at: '2026-12-01T10:00:00Z',
  },
  stats: {
    workers_on_list: 1,
    waiting_for_worker: 0,
    placed: 1,
    on_leave: 0,
    waiting_for_household: 0,
    open_replacements: 0,
    working_today: 1,
    placed_this_month: 1,
  },
  households: [{ household, placements: [placement] }],
  alerts: [],
  notifications: { unread: 0, items: [] },
}

// ---------------------------------------------------------------------------- work days, leave
/** Tuesday 15 December 2026, 8:02 to 11:05. */
export const attendance: Attendance = {
  id: 'att-1',
  employment_id: 'emp-1',
  work_date: '2026-12-15',
  check_in_at: '2026-12-15T08:02:00+05:30',
  check_out_at: '2026-12-15T11:05:00+05:30',
  minutes: 183,
  source: 'check_in',
  status: 'pending',
  worker_note: null,
  employer_note: null,
  late_minutes: 0,
  end_time_needed: false,
  updated_at: '2026-12-15T11:05:01.123456+05:30',
  changes: [],
}

/** Still at work since 8:02. */
export const openAttendance: Attendance = { ...attendance, check_out_at: null, minutes: null }

export const todayWork: TodayWork = {
  employment_id: 'emp-1',
  name: 'Kumar family',
  visits: [{ start_time: '08:00', end_time: '11:00', overlaps: [] }],
  holiday: null,
  leave: null,
  records: [],
  has_times: true,
  open_record: null,
}

export const workMonth: WorkMonth = {
  planned_days: 26,
  worked_days: 1,
  worked_minutes: 183,
  leave_days: 0,
  holiday_days: 0,
  late_days: 0,
  days_without_record: 0,
  waiting: 1,
  disputed: 0,
}

export const calendar: CalendarData = {
  month: '2026-12',
  today: '2026-12-15',
  jobs: [{ employment_id: 'emp-1', name: 'Kumar family', active: true, summary: workMonth, open_record: null }],
  days: [
    { day: '2026-12-14', entries: [{ employment_id: 'emp-1', visits: todayWork.visits, holiday: null, leave: null, records: [] }] },
    { day: '2026-12-15', entries: [{ employment_id: 'emp-1', visits: todayWork.visits, holiday: null, leave: null, records: [attendance] }] },
    { day: '2026-12-16', entries: [{ employment_id: 'emp-1', visits: todayWork.visits, holiday: null, leave: null, records: [] }] },
    { day: '2026-12-25', entries: [{ employment_id: 'emp-1', visits: todayWork.visits, holiday: 'Christmas', leave: null, records: [] }] },
  ],
}

export const leave: Leave = {
  id: 'leave-1',
  employment_id: 'emp-1',
  name: 'Kumar family',
  start_date: '2026-12-21',
  end_date: '2026-12-23',
  reason_kind: 'family',
  reason: 'A wedding in my village',
  status: 'pending',
  response_note: null,
  can_cancel: true,
  created_at: '2026-12-15T06:00:00Z',
  decided_at: null,
}

/** A household that belongs to no society and has no question to answer. */
export const noSociety: HouseholdSociety = { society: null, status: null, place: null, unit: null, workers: [] }
