/** Typed functions for every backend endpoint the frontend uses. */
import { apiDownload, apiRequest } from '@/services/apiClient'
import { assistanceApi } from '@/services/assistanceApi'
import { helpApi } from '@/services/helpApi'
import { officeApi } from '@/services/officeApi'
import { operatorApi } from '@/services/operatorApi'
import { recordsApi } from '@/services/recordsApi'
import { societyApi } from '@/services/societyApi'
import { workdaysApi } from '@/services/workdaysApi'
import type {
  AgencyDashboardData,
  AgencyDetails,
  ApprovalInput,
  ConnectionRequest,
  ConnectionStatus,
  ConsolidatedMonth,
  CreatedInvitation,
  Delivery,
  DemoPerson,
  EmploymentDetail,
  EmploymentSalaryOverview,
  EmploymentSummary,
  HouseholdPreview,
  NotificationList,
  PaymentMethod,
  SalaryAdvance,
  SalaryArrangement,
  SalaryStatement,
  SalaryTransaction,
  EmployerDashboardData,
  EmployerDetails,
  HealthResponse,
  HistoryEntry,
  InvitationCheck,
  MeResponse,
  MessagePreferences,
  MessageTopic,
  MonthlyPlacements,
  OrganisationApplication,
  OrganisationKind,
  PendingInvitation,
  Placement,
  PlannedPlacement,
  Profile,
  PublicRole,
  RecoveryRequest,
  ReplacementRequest,
  Role,
  RosterWorker,
  Society,
  SocietyDashboardData,
  SocietySummary,
  VolunteerDetails,
  WorkerDashboardData,
  WorkerDetails,
  WorkerOrganisation,
  WorkSlot,
} from '@/types/api'
import type { InvitationKind } from '@/utils/inviteStorage'

export interface AccountDetailsInput {
  full_name: string
  phone: string | null
  preferred_language: string
}

export interface OnboardingInput {
  account_type: PublicRole
  full_name: string
  preferred_language: string
  accept_terms: boolean
  /** Employers only. A worker's number is the one confirmed with the SMS code. */
  phone?: string | null
  /** Workers only. */
  general_location?: string | null
  profile_information?: string | null
}

export interface ApplicationInput {
  kind: OrganisationKind
  applicant_name: string
  contact_phone: string
  preferred_language: string
  organisation_name: string
  address: string | null
  city: string
  state: string | null
  service_areas: string[]
  gst_number: string | null
  message: string | null
}

export interface PlacementInput {
  roster_id: string
  /** Null for the answer to a replacement request: then the household is already known. */
  household_code: string | null
  work_description: string
  work_schedule: string | null
  /** 1 = Monday … 7 = Sunday */
  work_days: number[] | null
  start_date: string | null
  message: string | null
  replacement_request_id: string | null
}

export const api = {
  health: () => apiRequest<HealthResponse>('/health', { auth: false }),

  me: () => apiRequest<MeResponse>('/me'),
  updateAccount: (body: Partial<AccountDetailsInput>) =>
    apiRequest<Profile>('/me/profile', { method: 'PATCH', body }),

  onboard: (body: OnboardingInput) => apiRequest<Profile>('/onboarding', { method: 'POST', body }),
  applyToJoin: (body: ApplicationInput) => apiRequest<OrganisationApplication>('/onboarding/application', { method: 'POST', body }),
  withdrawApplication: () => apiRequest<void>('/onboarding/application/withdraw', { method: 'POST' }),
  askForOldAccount: (body: { full_name: string; old_phone: string; details: string | null }) =>
    apiRequest<RecoveryRequest>('/onboarding/recovery', { method: 'POST', body }),
  onboardSocietyAdmin: (body: AccountDetailsInput & { invitation_token: string; accept_terms: boolean }) =>
    apiRequest<Profile>('/onboarding/society-admin', { method: 'POST', body }),
  /** A new office helper. The administrator still has to say yes. */
  onboardHelper: (body: AccountDetailsInput & { invitation_token: string; accept_terms: boolean }) =>
    apiRequest<Profile>('/onboarding/society-helper', { method: 'POST', body }),
  /** A new account only for volunteering. The BenefitShare team checks it first. */
  onboardVolunteer: (body: { full_name: string; preferred_language: string; accept_terms: boolean; offer: VolunteerDetails }) =>
    apiRequest<Profile>('/onboarding/volunteer', { method: 'POST', body }),
  checkInvitation: (token: string, kind: InvitationKind) =>
    apiRequest<InvitationCheck>('/invitations/validate', { method: 'POST', body: { token, kind }, auth: false }),

  workerDashboard: () => apiRequest<WorkerDashboardData>('/worker/dashboard'),
  workerProfile: () => apiRequest<{ profile: Profile; worker: WorkerDetails }>('/worker/profile'),
  updateWorkerProfile: (body: Partial<Pick<WorkerDetails, 'general_location' | 'profile_information' | 'share_location' | 'allow_invitations'>>) =>
    apiRequest<WorkerDetails>('/worker/profile', { method: 'PATCH', body }),

  employerDashboard: () => apiRequest<EmployerDashboardData>('/employer/dashboard'),
  employerProfile: () => apiRequest<{ profile: Profile; employer: EmployerDetails }>('/employer/profile'),
  updateEmployerProfile: (body: {
    household_name?: string | null
    household_size?: number | null
    household_address?: string | null
    additional_information?: string | null
    society_id?: string | null
    /** Building and flat, for the society. */
    society_unit?: string | null
  }) => apiRequest<EmployerDetails>('/employer/profile', { method: 'PATCH', body }),
  newHouseholdCode: () => apiRequest<EmployerDetails>('/employer/household-code', { method: 'POST' }),
  stopHouseholdCode: () => apiRequest<EmployerDetails>('/employer/household-code/stop', { method: 'POST' }),
  societyDirectory: () => apiRequest<SocietySummary[]>('/employer/societies'),

  societyDashboard: () => apiRequest<SocietyDashboardData>('/society/dashboard'),
  societyProfile: () => apiRequest<Society>('/society/profile'),
  updateSocietyProfile: (body: Partial<Pick<Society, 'society_name' | 'address' | 'city' | 'state'>>) =>
    apiRequest<Society>('/society/profile', { method: 'PATCH', body }),
  societyInvitations: () => apiRequest<PendingInvitation[]>('/society/invitations'),
  inviteSocietyAdmin: (email: string) =>
    apiRequest<CreatedInvitation>('/society/invitations', { method: 'POST', body: { email } }),

  // ---------------------------------------------------------------- M4: employment (worker)
  previewHousehold: (code: string) =>
    apiRequest<HouseholdPreview>('/worker/households/preview', { method: 'POST', body: { code } }),
  sendConnectionRequest: (body: { code: string; message: string | null }) =>
    apiRequest<ConnectionRequest>('/worker/connection-requests', { method: 'POST', body }),
  workerRequests: () => apiRequest<ConnectionRequest[]>('/worker/connection-requests'),
  cancelRequest: (id: string) => apiRequest<ConnectionRequest>(`/worker/connection-requests/${id}/cancel`, { method: 'POST' }),
  workerEmployments: () => apiRequest<EmploymentSummary[]>('/worker/employments'),
  acknowledgeEmployment: (id: string) => apiRequest<EmploymentDetail>(`/worker/employments/${id}/acknowledge`, { method: 'POST' }),
  workerEarnings: (month: string) => apiRequest<ConsolidatedMonth>(`/worker/earnings?month=${month}`),
  /** `received_amount`: "I got a different amount", only together with "disputed". */
  respondToRecord: (
    kind: 'transactions' | 'advances',
    id: string,
    body: { response: 'acknowledged' | 'disputed'; note: string | null; received_amount: string | null },
  ) => apiRequest<{ id: string; worker_status: string }>(`/worker/salary-records/${kind}/${id}/respond`, { method: 'POST', body }),

  // ---------------------------------------------------------------- M4: employment (employer)
  employerRequests: (status?: ConnectionStatus) =>
    apiRequest<ConnectionRequest[]>(`/employer/connection-requests${status ? `?status=${status}` : ''}`),
  approveRequest: (id: string, body: ApprovalInput) =>
    apiRequest<EmploymentDetail>(`/employer/connection-requests/${id}/approve`, { method: 'POST', body }),
  rejectRequest: (id: string, responseNote: string | null) =>
    apiRequest<ConnectionRequest>(`/employer/connection-requests/${id}/reject`, { method: 'POST', body: { response_note: responseNote } }),
  employerEmployments: () => apiRequest<EmploymentSummary[]>('/employer/employments'),
  updateEmployment: (
    id: string,
    body: {
      work_description?: string
      start_date?: string
      /** Only after the work has ended. */
      end_date?: string
      payment_day?: number | null
      confirm_details: true
    },
  ) => apiRequest<EmploymentDetail>(`/employer/employments/${id}`, { method: 'PATCH', body }),
  setSchedule: (id: string, body: { effective_from: string; slots: WorkSlot[]; grace_minutes: number }) =>
    apiRequest<EmploymentDetail>(`/employer/employments/${id}/schedule`, { method: 'POST', body }),
  employerSalaryOverview: (month: string) => apiRequest<ConsolidatedMonth>(`/employer/salary-overview?month=${month}`),

  // ---------------------------------------------------------------- shared by both parties
  employment: (id: string) => apiRequest<EmploymentDetail>(`/employments/${id}`),
  employmentSalary: (id: string) => apiRequest<EmploymentSalaryOverview>(`/employments/${id}/salary`),
  salaryStatement: (id: string, month: string) => apiRequest<SalaryStatement>(`/employments/${id}/statement?month=${month}`),
  downloadStatementCsv: (id: string, month: string) =>
    apiDownload(`/employments/${id}/statement.csv?month=${month}`, `salary-statement-${month}.csv`),

  // ---------------------------------------------------------------- M5: salary (employer)
  setSalary: (id: string, body: { monthly_amount: string; effective_month: string; notes: string | null }) =>
    apiRequest<SalaryArrangement>(`/employer/employments/${id}/salary`, { method: 'POST', body }),
  recordPayment: (
    id: string,
    body: { amount: string; payment_date: string; period_month: string; payment_method: PaymentMethod; notes: string | null; client_reference: string },
  ) => apiRequest<SalaryTransaction>(`/employer/employments/${id}/payments`, { method: 'POST', body }),
  recordAdvance: (id: string, body: { amount: string; given_on: string; reason: string | null; client_reference: string }) =>
    apiRequest<SalaryAdvance>(`/employer/employments/${id}/advances`, { method: 'POST', body }),
  deductAdvance: (
    id: string,
    advanceId: string,
    body: { amount: string; period_month: string; deduction_date: string; notes: string | null; client_reference: string },
  ) => apiRequest<SalaryTransaction>(`/employer/employments/${id}/advances/${advanceId}/deductions`, { method: 'POST', body }),
  waiveAdvance: (id: string, advanceId: string) =>
    apiRequest<SalaryAdvance>(`/employer/employments/${id}/advances/${advanceId}/waive`, { method: 'POST' }),
  voidAdvance: (id: string, advanceId: string, reason: string) =>
    apiRequest<SalaryAdvance>(`/employer/employments/${id}/advances/${advanceId}/void`, { method: 'POST', body: { reason } }),
  recordBonus: (
    id: string,
    body: { amount: string; bonus_date: string; reason: string; payment_method: PaymentMethod | null; notes: string | null; client_reference: string },
  ) => apiRequest<SalaryTransaction>(`/employer/employments/${id}/bonuses`, { method: 'POST', body }),
  recordAdjustment: (id: string, body: { amount: string; period_month: string; reason: string; notes: string | null; client_reference: string }) =>
    apiRequest<SalaryTransaction>(`/employer/employments/${id}/adjustments`, { method: 'POST', body }),
  recordOvertime: (
    id: string,
    body: { hours: string; hourly_rate: string; period_month: string; reason: string | null; notes: string | null; client_reference: string },
  ) => apiRequest<SalaryTransaction>(`/employer/employments/${id}/overtime`, { method: 'POST', body }),
  voidTransaction: (id: string, transactionId: string, reason: string) =>
    apiRequest<SalaryTransaction>(`/employer/employments/${id}/transactions/${transactionId}/void`, { method: 'POST', body: { reason } }),

  // ---------------------------------------------------------------- agencies and societies (worker, employer)
  workerOrganisations: () => apiRequest<WorkerOrganisation[]>('/worker/organisations'),
  answerOrganisation: (id: string, accept: boolean) =>
    apiRequest<WorkerOrganisation>(`/worker/organisations/${id}/${accept ? 'accept' : 'decline'}`, { method: 'POST' }),
  leaveOrganisation: (id: string, reason: string | null) =>
    apiRequest<WorkerOrganisation>(`/worker/organisations/${id}/leave`, { method: 'POST', body: { reason } }),
  workerPlacements: () => apiRequest<Placement[]>('/worker/placements'),
  acceptPlacement: (id: string) => apiRequest<Placement>(`/worker/placements/${id}/accept`, { method: 'POST' }),
  declinePlacement: (id: string, reason: string | null) =>
    apiRequest<Placement>(`/worker/placements/${id}/decline`, { method: 'POST', body: { reason } }),
  employerPlacements: () => apiRequest<Placement[]>('/employer/placements'),
  askForReplacement: (id: string, body: { reason: string; needed_from: string | null }) =>
    apiRequest<ReplacementRequest>(`/employer/placements/${id}/replacement`, { method: 'POST', body }),
  cancelReplacement: (id: string) => apiRequest<void>(`/employer/placements/${id}/replacement/cancel`, { method: 'POST' }),

  // ---------------------------------------------------------------- staffing agency
  agencyDashboard: () => apiRequest<AgencyDashboardData>('/agency/dashboard'),
  agencyProfile: () => apiRequest<AgencyDetails>('/agency/profile'),
  updateAgencyProfile: (body: Partial<Omit<AgencyDetails, 'account_status' | 'updated_at'>>) =>
    apiRequest<AgencyDetails>('/agency/profile', { method: 'PATCH', body }),
  agencyWorkers: () => apiRequest<RosterWorker[]>('/agency/workers'),
  inviteAgencyWorker: (body: { name: string; phone: string; note: string | null }) =>
    apiRequest<RosterWorker>('/agency/workers', { method: 'POST', body }),
  removeAgencyWorker: (id: string, reason: string | null) =>
    apiRequest<RosterWorker>(`/agency/workers/${id}/end`, { method: 'POST', body: { reason } }),
  agencyPreviewHousehold: (code: string) =>
    apiRequest<HouseholdPreview>('/agency/households/preview', { method: 'POST', body: { code } }),
  agencyPlacements: () => apiRequest<Placement[]>('/agency/placements'),
  proposePlacement: (body: PlacementInput) => apiRequest<Placement>('/agency/placements', { method: 'POST', body }),
  /** `find_stand_in` opens the replacement request in the same step. */
  placementLeave: (id: string, body: { leave_from: string; leave_until: string | null; find_stand_in: boolean; note: string | null }) =>
    apiRequest<Placement>(`/agency/placements/${id}/leave`, { method: 'POST', body }),
  placementBack: (id: string) => apiRequest<Placement>(`/agency/placements/${id}/back`, { method: 'POST' }),
  endPlacement: (id: string, reason: string | null) =>
    apiRequest<Placement>(`/agency/placements/${id}/end`, { method: 'POST', body: { reason } }),
  setPlacementDays: (id: string, workDays: number[]) =>
    apiRequest<Placement>(`/agency/placements/${id}/days`, { method: 'PUT', body: { work_days: workDays } }),
  agencyReplacements: (closed = false) => apiRequest<ReplacementRequest[]>(`/agency/replacement-requests?closed=${closed}`),
  refuseReplacement: (id: string, reason: string | null) =>
    apiRequest<ReplacementRequest>(`/agency/replacement-requests/${id}/refuse`, { method: 'POST', body: { reason } }),
  agencyWorkingToday: () => apiRequest<PlannedPlacement[]>('/agency/working-today'),
  agencyMonth: (month: string) => apiRequest<MonthlyPlacements>(`/agency/reports/monthly?month=${month}`),
  downloadAgencyMonth: (month: string) => apiDownload(`/agency/reports/monthly.csv?month=${month}`, `placements-${month}.csv`),
  agencyHistory: (offset = 0) => apiRequest<HistoryEntry[]>(`/agency/history?offset=${offset}`),

  // ---------------------------------------------------------------- notifications
  notifications: (limit = 20, offset = 0) => apiRequest<NotificationList>(`/notifications?limit=${limit}&offset=${offset}`),
  unreadCount: () => apiRequest<{ unread: number }>('/notifications/unread-count'),
  markNotificationRead: (id: string) => apiRequest<void>(`/notifications/${id}/read`, { method: 'POST' }),
  markAllNotificationsRead: () => apiRequest<void>('/notifications/read-all', { method: 'POST' }),
  messagePreferences: () => apiRequest<MessagePreferences>('/notifications/preferences'),
  updateMessagePreferences: (body: Pick<MessagePreferences, 'whatsapp_on' | 'sms_on' | MessageTopic>) =>
    apiRequest<MessagePreferences>('/notifications/preferences', { method: 'PUT', body }),
  deliveries: () => apiRequest<Delivery[]>('/notifications/deliveries'),

  // ---------------------------------------------------------------- the demo website
  demoPeople: () => apiRequest<DemoPerson[]>('/demo/people', { auth: false }),
  startDemo: (role: Role) => apiRequest<{ access_token: string; expires_at: string }>('/demo/session', { method: 'POST', body: { role }, auth: false }),

  ...recordsApi,
  ...workdaysApi,
  ...helpApi,
  ...assistanceApi,
  ...societyApi,
  ...officeApi,
  ...operatorApi,
}
