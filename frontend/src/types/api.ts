/** Types mirroring the FastAPI response schemas (backend/app/schemas). */
import type { Agreement, Clash, ClosingSummary, RecordStep, ScheduleChange, WorkQuestion } from './records'
import type { NextWorkday, TodayWork } from './workdays'

export * from './account'
export * from './assistance'
export * from './office'
export * from './operator'
export * from './passport'
export * from './planning'
export * from './records'
export * from './welfare'
export * from './workdays'

export type Role = 'worker' | 'employer' | 'society_admin' | 'society_helper' | 'staffing_agency' | 'volunteer' | 'operator'
/**
 * Accounts people can open on their own. Staffing agencies and volunteers wait
 * for the BenefitShare team; societies and office helpers need an invitation;
 * operators are made on the server only.
 */
export type PublicRole = Extract<Role, 'worker' | 'employer'>
export type OrganisationKind = 'society' | 'staffing_agency'

export interface Profile {
  id: string
  full_name: string
  email: string | null
  phone: string | null
  /** True after the SMS code sent to this number was entered. */
  phone_verified: boolean
  preferred_language: string
  role: Role
  account_status: string
  /** The person still has to agree to the current terms and privacy policy. */
  needs_terms: boolean
  terms_accepted_at: string | null
  created_at: string
  updated_at: string
}

/** A society or agency that asked to join. It has no access until approved. */
export interface OrganisationApplication {
  id: string
  kind: OrganisationKind
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn'
  organisation_name: string
  city: string
  decision_note: string | null
  created_at: string
  decided_at: string | null
}

/** A worker with a new number who asked for their old account back. */
export interface RecoveryRequest {
  id: string
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn'
  old_phone: string
  decision_note: string | null
  created_at: string
}

export interface MeResponse {
  user_id: string
  /** Confirmed by Supabase Auth: the email link was opened, the SMS code was entered. */
  email: string | null
  phone: string | null
  has_profile: boolean
  profile: Profile | null
  /** The version of the terms and the privacy policy that counts now. */
  terms_version: string
  /** Set while the account waits to be closed. */
  deletion_on: string | null
  application: OrganisationApplication | null
  recovery: RecoveryRequest | null
}

export interface WorkerDetails {
  general_location: string | null
  profile_information: string | null
  verification_status: 'unverified' | 'pending' | 'verified' | 'rejected'
  /** Households, agencies and societies may see the area. */
  share_location: boolean
  /** Agencies and societies may send invitations. */
  allow_invitations: boolean
  updated_at: string
}

export interface SocietySummary {
  id: string
  society_name: string
  city: string
}

export interface EmployerDetails {
  household_name: string | null
  household_size: number | null
  household_address: string | null
  additional_information: string | null
  society: SocietySummary | null
  /** Shared with workers so they can send a request to join. Also inside the QR code and the link. */
  household_code: string
  /** False: it expired or was switched off. */
  household_code_works: boolean
  household_code_expires_at: string | null
  updated_at: string
}

export interface Society {
  id: string
  society_name: string
  address: string
  city: string
  state: string
  created_at: string
}

/** Values inserted into a translated message (names, amounts, dates). */
export type MessageParams = Record<string, string | number | null>

export interface DashboardAlert {
  code: string
  level: 'info' | 'warning' | 'success'
  params: MessageParams
  /** Page where the user can deal with it. */
  link: string | null
}

export interface WorkerDashboardData {
  profile: Profile
  worker: WorkerDetails
  alerts: DashboardAlert[]
  households: EmploymentSummary[]
  today: TodayWork[]
  /** Null: no agreed times in the next two weeks. */
  next_workday: NextWorkday | null
  this_month: ConsolidatedMonth
  pending_requests: number
  pending_acknowledgements: number
  notifications: NotificationList
}

export interface EmployerDashboardData {
  profile: Profile
  employer: EmployerDetails
  alerts: DashboardAlert[]
  connected_workers: EmploymentSummary[]
  today: TodayWork[]
  this_month: ConsolidatedMonth
  pending_requests: number
  open_disputes: number
  leave_requests: number
  letters_to_create: number
  /** Days of work the household confirmed this month. */
  days_confirmed: number
  notifications: NotificationList
}

/** Counts only. */
export interface SocietyStats {
  homes: number
  /** On the list, without the society's own staff. */
  workers: number
  staff: number
  waiting_for_worker: number
  workers_in_homes: number
  administrators: number
  helpers: number
  helpers_waiting: number
}

export interface SocietyDashboardData {
  profile: Profile
  society: Society
  stats: SocietyStats
  alerts: DashboardAlert[]
  /** Police checks that end soon or have ended, the most urgent first. */
  ending_checks: { worker_id: string; worker: string; valid_until: string; expired: boolean }[]
  notifications: NotificationList
}

export interface Building {
  id: string
  name: string
  homes: number
}

/** What a society sees of a home: no address, no phone number, nothing about money. */
export interface SocietyHome {
  id: string
  status: 'waiting_society' | 'waiting_household' | 'confirmed' | 'declined' | 'ended'
  name: string
  contact: string
  building_id: string | null
  building: string | null
  unit: string | null
  asked_at: string
  confirmed_at: string | null
  closed_at: string | null
  closed_by: 'society' | 'household' | null
  active_workers: number | null
}

/** "This worker works in this home", for the society and the worker. */
export interface WorkerHome {
  id: string
  household: string
  place: string | null
  status: 'waiting_worker' | 'waiting_household' | 'confirmed'
  confirmed_at: string | null
}

export type CheckKind = 'identity' | 'address' | 'police' | 'reference'

export interface WorkerCheck {
  id: string
  kind: CheckKind
  checked_on: string
  valid_until: string | null
  note: string | null
  voided_at: string | null
  void_reason: string | null
}

/** For the household: its society, and the people the society asks about. */
export interface HouseholdSociety {
  society: string | null
  status: 'waiting_society' | 'waiting_household' | 'confirmed' | null
  place: string | null
  unit: string | null
  workers: { id: string; worker: string; status: 'waiting_household' | 'confirmed' }[]
}

export interface SocietyReport {
  month: string
  homes: { confirmed: number; waiting: number; joined: number; left: number }
  buildings: { name: string | null; homes: number; workers: number }[]
  workers: {
    on_list: number
    staff: number
    waiting: number
    joined: number
    left: number
    identity_checked: number
    identity_missing: number
    police_valid: number
    police_ends_soon: number
    police_expired: number
    police_missing: number
  }
  staff: { job_title: string; people: number }[]
}

export interface InvitationCheck {
  valid: boolean
  society_name: string
  /** Office helpers: the name the administrator wrote. */
  invited_name: string | null
  invited_email: string
  expires_at: string
}

export interface CreatedInvitation {
  invitation_id: string
  invited_email: string
  expires_at: string
  invitation_url: string
}

export interface PendingInvitation {
  id: string
  invited_email: string
  expires_at: string
  created_at: string
}

export interface HealthResponse {
  status: 'ok'
  service: string
  version: string
}

// ---------------------------------------------------------------------------- M4: employment
/** Decimal amounts arrive as strings ("5000.00") so paise are never rounded. */
export type Money = string

export type ConnectionStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'
export type EmploymentStatus = 'active' | 'ended'

export interface HouseholdPreview {
  employer_name: string
  household_name: string | null
  society_name: string | null
  city: string | null
}

export interface PartyWorker {
  id: string
  full_name: string
  phone: string | null
  general_location: string | null
  verification_status: WorkerDetails['verification_status']
}

export interface PartyEmployer {
  id: string
  full_name: string
  phone: string | null
  household_name: string | null
  household_address: string | null
  society_name: string | null
  city: string | null
}

/** What the agency and the worker already agreed. The employer can change it. */
export interface SuggestedTerms {
  agency_name: string
  work_description: string
  work_schedule: string | null
  start_date: string | null
}

export interface ConnectionRequest {
  id: string
  status: ConnectionStatus
  message: string | null
  response_note: string | null
  created_at: string
  decided_at: string | null
  worker: PartyWorker | null
  household: HouseholdPreview | null
  employment_id: string | null
  /** Set when the worker comes through a staffing agency. */
  suggested: SuggestedTerms | null
}

export interface SalaryArrangement {
  id: string
  monthly_amount: Money
  effective_from: string
  notes: string | null
  created_at: string
}

/** One visit: on these days (1 = Monday … 7 = Sunday), from "08:00" to "11:00". */
export interface WorkSlot {
  weekdays: number[]
  start_time: string
  /** Earlier than the start: the visit ends on the next day. */
  end_time: string
}

export interface WorkSchedule {
  effective_from: string
  grace_minutes: number
  slots: WorkSlot[]
  hours_per_week: string
  /** Hours per week × 52 weeks ÷ 12 months. */
  hours_per_month: string
}

export interface EmploymentSummary {
  id: string
  status: EmploymentStatus
  work_description: string
  start_date: string
  end_date: string | null
  /** Free text from before `schedule` existed. */
  work_schedule: string | null
  schedule: WorkSchedule | null
  payment_day: number | null
  current_salary: Money | null
  /** Monthly salary ÷ hours per month. Only for comparing households. */
  hourly_pay: Money | null
  agreement: Agreement
  worker: PartyWorker | null
  employer: PartyEmployer | null
}

export interface EmploymentDetail extends EmploymentSummary {
  viewer_role: 'worker' | 'employer'
  employer_confirmed_at: string
  worker_acknowledged_at: string | null
  ended_reason: string | null
  created_at: string
  salary_history: SalaryArrangement[]
  /** The newest letter, and whether a detail changed since then. */
  letter_issued_at: string | null
  letter_is_current: boolean
  /** Newest first. */
  questions: WorkQuestion[]
  /** New times that wait for an answer. */
  schedule_change: ScheduleChange | null
  /** Only for the worker. */
  clashes: Clash[]
  ended_by: 'worker' | 'employer' | null
  end_confirmed_at: string | null
  closing_summary: ClosingSummary | null
  /** Tell the employer when the worker is late. Null for the worker. */
  arrival_alerts: boolean | null
}

export interface ApprovalInput {
  work_description: string
  start_date: string
  schedule: { slots: WorkSlot[] } | null
  payment_day: number | null
  /** Decimal string, e.g. "12000" or "12000.50". */
  monthly_salary: string | null
  confirm_details: true
}

export interface AppNotification {
  id: string
  code: string
  params: MessageParams
  link: string | null
  read_at: string | null
  created_at: string
}

export interface NotificationList {
  unread: number
  items: AppNotification[]
}

export type MessageTopic = 'work' | 'money' | 'leave' | 'help'

export interface MessagePreferences extends Record<MessageTopic, boolean> {
  /** False: WhatsApp is not set up on the server, so the app does not offer it. */
  whatsapp_available: boolean
  /** True: messages are only simulated, nothing is sent. */
  whatsapp_test_mode: boolean
  sms_available: boolean
  sms_test_mode: boolean
  phone_verified: boolean
  whatsapp_on: boolean
  sms_on: boolean
}

// ---------------------------------------------------------------------------- M5: salary
export type TransactionType = 'salary_payment' | 'advance_deduction' | 'bonus' | 'adjustment' | 'overtime'
export type PaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'other'
export type WorkerResponse = 'pending' | 'acknowledged' | 'disputed'
export type AdvanceStatusValue = 'outstanding' | 'partially_recovered' | 'recovered' | 'waived'

/** What both sides said about a payment or an advance. */
export interface RecordAnswers {
  worker_status: WorkerResponse
  worker_note: string | null
  /** What the worker says they got. */
  worker_amount: Money | null
  worker_responded_at: string | null
  employer_reply: string | null
  employer_replied_at: string | null
  history: RecordStep[]
}

export interface SalaryTransaction extends RecordAnswers {
  id: string
  employment_id: string
  transaction_type: TransactionType
  amount: Money
  period_month: string
  transaction_date: string
  payment_method: PaymentMethod | null
  advance_id: string | null
  /** Overtime only: amount = hours × hourly rate. */
  hours: string | null
  hourly_rate: Money | null
  reason: string | null
  notes: string | null
  voided_at: string | null
  void_reason: string | null
  created_at: string
}

export interface SalaryAdvance extends RecordAnswers {
  id: string
  employment_id: string
  amount: Money
  given_on: string
  reason: string | null
  status: AdvanceStatusValue
  recovered: Money
  remaining: Money
  voided_at: string | null
  void_reason: string | null
  created_at: string
}

/** The money of one month. A payment counts as received only after the worker confirmed it. */
interface MonthFigures {
  agreed_salary: Money
  adjustments: Money
  overtime: Money
  due: Money
  /** Salary payments the household recorded. */
  payments: Money
  advance_deductions: Money
  /** Still to be paid, as the household recorded it. */
  outstanding: Money
  bonuses: Money
  advances_given: Money
  total_received: Money
  /** Salary payments the worker confirmed. */
  confirmed: Money
  /** Salary payments the worker has not answered yet. */
  waiting: Money
  /** Still to come: due − confirmed − advance taken back. */
  to_receive: Money
}

export interface MonthSummary extends MonthFigures {
  month: string
  active: boolean
  salary_set: boolean
}

export interface EmploymentSalaryOverview {
  employment_id: string
  viewer_role: 'worker' | 'employer'
  current_salary: Money | null
  total_outstanding: Money
  total_to_receive: Money
  advance_balance: Money
  months: MonthSummary[]
  transactions: SalaryTransaction[]
  advances: SalaryAdvance[]
}

export interface HouseholdMonthRow {
  employment_id: string
  status: EmploymentStatus
  counterpart_name: string
  household_name: string | null
  work_description: string
  summary: MonthSummary
  total_outstanding: Money
  total_to_receive: Money
}

export interface MonthTotals extends MonthFigures {
  total_outstanding_all_months: Money
  total_to_receive_all_months: Money
}

export interface ConsolidatedMonth {
  month: string
  rows: HouseholdMonthRow[]
  totals: MonthTotals
}

export interface SalaryStatement {
  reference: string
  generated_at: string
  month: string
  worker_name: string
  worker_phone: string | null
  employer_name: string
  household_name: string | null
  household_address: string | null
  work_description: string
  employment_status: EmploymentStatus
  summary: MonthSummary
  transactions: SalaryTransaction[]
  advances_given: SalaryAdvance[]
  advance_balance: Money
  total_outstanding_all_months: Money
}

// ---------------------------------------------------------------------------- agencies and placements
export interface AgencyDetails {
  company_name: string
  contact_person: string
  contact_phone: string
  city: string
  service_areas: string[]
  gst_number: string | null
  account_status: string
  updated_at: string
}

export type RosterStatus = 'invited' | 'active' | 'declined' | 'ended'

/** One worker on an agency's (or society's) own list. */
export interface RosterWorker {
  id: string
  name: string
  /** Null: the worker closed the account. */
  phone: string | null
  status: RosterStatus
  note: string | null
  invited_at: string
  responded_at: string | null
  ended_at: string | null
  ended_by: string | null
  end_reason: string | null
  /** Only after the worker said yes. */
  general_location: string | null
  verification_status: WorkerDetails['verification_status'] | null
}

/** The same for a society: with the job of its own staff, the homes and the checks. */
export interface SocietyWorker extends RosterWorker {
  relationship: 'worker' | 'housekeeping_staff'
  job_title: string | null
  work_schedule: string | null
  start_date: string | null
  homes: WorkerHome[]
  checks: WorkerCheck[]
}

/** The same relation, seen by the worker. */
export interface WorkerOrganisation {
  id: string
  kind: OrganisationKind
  organisation_name: string
  city: string
  contact_person: string | null
  contact_phone: string | null
  relationship: 'worker' | 'housekeeping_staff'
  job_title: string | null
  work_schedule: string | null
  start_date: string | null
  status: RosterStatus
  invited_at: string
  ended_at: string | null
  /** What a society has written down. Always empty for an agency. */
  homes: WorkerHome[]
  checks: WorkerCheck[]
}

export type PlacementStatus = 'proposed' | 'accepted' | 'active' | 'on_leave' | 'replaced' | 'ended' | 'declined' | 'cancelled'

export interface Placement {
  id: string
  status: PlacementStatus
  agency_name: string
  agency_phone: string | null
  worker_name: string
  household: HouseholdPreview
  work_description: string
  work_schedule: string | null
  /** The days as the agency planned them, 1 = Monday … 7 = Sunday. */
  work_days: number[] | null
  /** Comes only until somebody who is on leave is back. */
  stand_in: boolean
  stand_in_until: string | null
  stands_in_for: string | null
  start_date: string | null
  message: string | null
  leave_from: string | null
  leave_until: string | null
  created_at: string
  activated_at: string | null
  closed_at: string | null
  close_reason: string | null
  open_replacement: boolean
  /** Only for the worker and the household. */
  employment_id: string | null
  /** Only for the agency: the entry on its worker list. */
  roster_id: string | null
}

export interface ReplacementRequest {
  id: string
  placement_id: string
  status: 'open' | 'filled' | 'cancelled' | 'closed'
  requested_by: 'household' | 'agency'
  /** Only until the worker is back from leave. */
  stand_in: boolean
  reason: string
  needed_from: string | null
  needed_until: string | null
  created_at: string
  closed_at: string | null
  close_note: string | null
  worker_name: string
  /** The worker who came instead. */
  filled_by: string | null
  /** Workers who were asked and have not said no. */
  offered_to: string[]
  household: HouseholdPreview
  work_description: string
}

/** Today according to the agency's plan. Nobody checked whether the worker arrived. */
export interface PlannedPlacement {
  state: 'planned' | 'day_off' | 'on_leave' | 'days_unknown' | 'not_started'
  placement: Placement
}

/** For the agency's monthly bill: who was placed where, and for how long. No wages. */
export interface MonthlyPlacements {
  month: string
  workers: number
  households: number
  started: number
  ended: number
  placements: {
    placement_id: string
    worker_name: string
    household: string
    first_day: string
    /** Null: still placed. */
    last_day: string | null
    days: number
    stand_in: boolean
  }[]
}

export interface AgencyDashboardData {
  profile: Profile
  agency: AgencyDetails
  stats: {
    workers_on_list: number
    waiting_for_worker: number
    placed: number
    on_leave: number
    waiting_for_household: number
    open_replacements: number
    /** Planned for today, not checked. */
    working_today: number
    /** Different workers who were placed for at least one day of this month. */
    placed_this_month: number
  }
  households: { household: HouseholdPreview; placements: Placement[] }[]
  alerts: DashboardAlert[]
  notifications: NotificationList
}

export interface HistoryEntry {
  id: string
  action: string
  actor_role: string
  details: MessageParams
  created_at: string
}
