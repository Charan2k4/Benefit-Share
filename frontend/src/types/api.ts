/** Types mirroring the FastAPI response schemas (backend/app/schemas). */

export type Role = 'worker' | 'employer' | 'society_admin'
export type PublicRole = Extract<Role, 'worker' | 'employer'>

export interface Profile {
  id: string
  full_name: string
  email: string
  phone: string | null
  preferred_language: string
  role: Role
  account_status: string
  created_at: string
  updated_at: string
}

export interface MeResponse {
  user_id: string
  email: string | null
  has_profile: boolean
  profile: Profile | null
}

export interface WorkerDetails {
  general_location: string | null
  profile_information: string | null
  verification_status: 'unverified' | 'pending' | 'verified' | 'rejected'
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
  /** Shared with workers so they can send a connection request. */
  connection_code: string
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

export interface DashboardAlert {
  code: string
  level: 'info' | 'warning' | 'success'
}

export interface RecentRecord {
  employment_id: string
  counterpart_name: string
  transaction: SalaryTransaction
}

export interface WorkerDashboardData {
  profile: Profile
  worker: WorkerDetails
  alerts: DashboardAlert[]
  households: EmploymentSummary[]
  this_month: ConsolidatedMonth
  recent_records: RecentRecord[]
  pending_requests: number
  pending_acknowledgements: number
  notifications: NotificationList
}

export interface EmployerDashboardData {
  profile: Profile
  employer: EmployerDetails
  alerts: DashboardAlert[]
  connected_workers: EmploymentSummary[]
  this_month: ConsolidatedMonth
  recent_records: RecentRecord[]
  pending_requests: number
  open_disputes: number
  notifications: NotificationList
}

export interface SocietyStats {
  registered_workers: number
  active_workers: number
  pending_workers: number
  housekeeping_staff: number
  affiliated_households: number
  administrators: number
  workers_in_households: number
  active_employments: number
}

export interface SocietyDashboardData {
  profile: Profile
  society: Society
  stats: SocietyStats
  affiliated_households: { full_name: string; affiliated_since: string; active_workers: number }[]
  alerts: DashboardAlert[]
}

export interface InvitationCheck {
  valid: boolean
  society_name: string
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
}

export interface SalaryArrangement {
  id: string
  monthly_amount: Money
  effective_from: string
  notes: string | null
  created_at: string
}

export interface EmploymentSummary {
  id: string
  status: EmploymentStatus
  work_description: string
  start_date: string
  end_date: string | null
  work_schedule: string | null
  payment_day: number | null
  current_salary: Money | null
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
  letter_available: boolean
}

export interface EmploymentLetter {
  reference: string
  generated_at: string
  status: EmploymentStatus
  worker_name: string
  employer_name: string
  household_name: string | null
  household_address: string | null
  society_name: string | null
  city: string | null
  work_description: string
  work_schedule: string | null
  payment_day: number | null
  start_date: string
  end_date: string | null
  monthly_salary: Money | null
  salary_effective_from: string | null
  employer_confirmed_at: string
  worker_acknowledged_at: string | null
}

export interface ApprovalInput {
  work_description: string
  start_date: string
  work_schedule: string | null
  payment_day: number | null
  /** Decimal string, e.g. "12000" or "12000.50". */
  monthly_salary: string | null
  confirm_details: true
}

export interface AppNotification {
  id: string
  code: string
  params: Record<string, string | number | null>
  link: string | null
  read_at: string | null
  created_at: string
}

export interface NotificationList {
  unread: number
  items: AppNotification[]
}

// ---------------------------------------------------------------------------- M5: salary
export type TransactionType = 'salary_payment' | 'advance_deduction' | 'bonus' | 'adjustment'
export type PaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'cheque' | 'other'
export type WorkerResponse = 'pending' | 'acknowledged' | 'disputed'
export type AdvanceStatusValue = 'outstanding' | 'partially_recovered' | 'recovered' | 'waived'

export interface SalaryTransaction {
  id: string
  employment_id: string
  transaction_type: TransactionType
  amount: Money
  period_month: string
  transaction_date: string
  payment_method: PaymentMethod | null
  advance_id: string | null
  reason: string | null
  notes: string | null
  worker_status: WorkerResponse
  worker_note: string | null
  worker_responded_at: string | null
  voided_at: string | null
  void_reason: string | null
  created_at: string
}

export interface SalaryAdvance {
  id: string
  employment_id: string
  amount: Money
  given_on: string
  reason: string | null
  status: AdvanceStatusValue
  recovered: Money
  remaining: Money
  worker_status: WorkerResponse
  worker_note: string | null
  voided_at: string | null
  void_reason: string | null
  created_at: string
}

export interface MonthSummary {
  month: string
  active: boolean
  salary_set: boolean
  agreed_salary: Money
  adjustments: Money
  due: Money
  payments: Money
  advance_deductions: Money
  outstanding: Money
  bonuses: Money
  advances_given: Money
  total_received: Money
}

export interface EmploymentSalaryOverview {
  employment_id: string
  viewer_role: 'worker' | 'employer'
  current_salary: Money | null
  total_outstanding: Money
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
}

export interface MonthTotals {
  agreed_salary: Money
  adjustments: Money
  due: Money
  payments: Money
  advance_deductions: Money
  outstanding: Money
  bonuses: Money
  advances_given: Money
  total_received: Money
  total_outstanding_all_months: Money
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
