/** Typed functions for every backend endpoint the frontend uses. */
import { apiDownload, apiRequest } from '@/services/apiClient'
import type {
  ApprovalInput,
  ConnectionRequest,
  ConnectionStatus,
  ConsolidatedMonth,
  CreatedInvitation,
  EmploymentDetail,
  EmploymentLetter,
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
  InvitationCheck,
  MeResponse,
  PendingInvitation,
  Profile,
  PublicRole,
  Society,
  SocietyDashboardData,
  SocietySummary,
  WorkerDashboardData,
  WorkerDetails,
} from '@/types/api'

export interface AccountDetailsInput {
  full_name: string
  phone: string | null
  preferred_language: string
}

export const api = {
  health: () => apiRequest<HealthResponse>('/health', { auth: false }),

  me: () => apiRequest<MeResponse>('/me'),
  updateAccount: (body: Partial<AccountDetailsInput>) =>
    apiRequest<Profile>('/me/profile', { method: 'PATCH', body }),

  onboard: (body: AccountDetailsInput & { account_type: PublicRole }) =>
    apiRequest<Profile>('/onboarding', { method: 'POST', body }),
  onboardSocietyAdmin: (body: AccountDetailsInput & { invitation_token: string }) =>
    apiRequest<Profile>('/onboarding/society-admin', { method: 'POST', body }),
  checkInvitation: (token: string) =>
    apiRequest<InvitationCheck>('/invitations/validate', { method: 'POST', body: { token }, auth: false }),

  workerDashboard: () => apiRequest<WorkerDashboardData>('/worker/dashboard'),
  workerProfile: () => apiRequest<{ profile: Profile; worker: WorkerDetails }>('/worker/profile'),
  updateWorkerProfile: (body: { general_location: string | null; profile_information: string | null }) =>
    apiRequest<WorkerDetails>('/worker/profile', { method: 'PATCH', body }),

  employerDashboard: () => apiRequest<EmployerDashboardData>('/employer/dashboard'),
  employerProfile: () => apiRequest<{ profile: Profile; employer: EmployerDetails }>('/employer/profile'),
  updateEmployerProfile: (body: {
    household_name?: string | null
    household_size?: number | null
    household_address?: string | null
    additional_information?: string | null
    society_id?: string | null
  }) => apiRequest<EmployerDetails>('/employer/profile', { method: 'PATCH', body }),
  regenerateConnectionCode: () => apiRequest<EmployerDetails>('/employer/profile/connection-code', { method: 'POST' }),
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
  respondToRecord: (kind: 'transactions' | 'advances', id: string, body: { response: 'acknowledged' | 'disputed'; note: string | null }) =>
    apiRequest<{ id: string; worker_status: string }>(`/worker/salary-records/${kind}/${id}/respond`, { method: 'POST', body }),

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
      work_schedule?: string | null
      payment_day?: number | null
      confirm_details: true
    },
  ) => apiRequest<EmploymentDetail>(`/employer/employments/${id}`, { method: 'PATCH', body }),
  employerSalaryOverview: (month: string) => apiRequest<ConsolidatedMonth>(`/employer/salary-overview?month=${month}`),

  // ---------------------------------------------------------------- shared by both parties
  employment: (id: string) => apiRequest<EmploymentDetail>(`/employments/${id}`),
  endEmployment: (id: string, body: { end_date: string; reason: string | null }) =>
    apiRequest<EmploymentDetail>(`/employments/${id}/end`, { method: 'POST', body }),
  employmentSalary: (id: string) => apiRequest<EmploymentSalaryOverview>(`/employments/${id}/salary`),
  employmentLetter: (id: string) => apiRequest<EmploymentLetter>(`/employments/${id}/letter`),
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
  voidTransaction: (id: string, transactionId: string, reason: string) =>
    apiRequest<SalaryTransaction>(`/employer/employments/${id}/transactions/${transactionId}/void`, { method: 'POST', body: { reason } }),

  // ---------------------------------------------------------------- notifications
  notifications: () => apiRequest<NotificationList>('/notifications'),
  markNotificationRead: (id: string) => apiRequest<void>(`/notifications/${id}/read`, { method: 'POST' }),
  markAllNotificationsRead: () => apiRequest<void>('/notifications/read-all', { method: 'POST' }),
}
