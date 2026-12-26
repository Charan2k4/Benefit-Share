import { apiRequest } from '@/services/apiClient'
import type { Attendance, CalendarData, EmploymentDetail, Holiday, Leave, LeaveReason, LeaveStatus, WaitingAttendance } from '@/types/api'

/** Attendance, leave, holidays and calendars. Part of `api`. */
export const workdaysApi = {
  employmentCalendar: (id: string, month: string) => apiRequest<CalendarData>(`/employments/${id}/calendar?month=${month}`),
  workerCalendar: (month: string) => apiRequest<CalendarData>(`/worker/calendar?month=${month}`),
  employerCalendar: (month: string) => apiRequest<CalendarData>(`/employer/calendar?month=${month}`),

  // ---------------------------------------------------------------- worker
  checkIn: (employmentId: string) =>
    apiRequest<Attendance>('/worker/attendance/check-in', { method: 'POST', body: { employment_id: employmentId } }),
  /** `finishedAt` ("11:30") only when the worker forgot to press the button. */
  checkOut: (id: string, finishedAt: string | null = null) =>
    apiRequest<Attendance>(`/worker/attendance/${id}/check-out`, { method: 'POST', body: { finished_at: finishedAt } }),
  addWorkDay: (body: { employment_id: string; work_date: string; start_time: string; end_time: string; note: string | null }) =>
    apiRequest<Attendance>('/worker/attendance', { method: 'POST', body }),
  correctWorkDay: (id: string, body: { start_time: string; end_time: string | null; note: string | null }) =>
    apiRequest<Attendance>(`/worker/attendance/${id}/correct`, { method: 'POST', body }),
  cancelWorkDay: (id: string) => apiRequest<void>(`/worker/attendance/${id}/cancel`, { method: 'POST' }),
  workerLeave: () => apiRequest<Leave[]>('/worker/leave'),
  askForLeave: (body: { employment_ids: string[]; start_date: string; end_date: string; reason_kind: LeaveReason | null; reason: string | null }) =>
    apiRequest<Leave[]>('/worker/leave', { method: 'POST', body }),
  cancelLeave: (id: string) => apiRequest<Leave>(`/worker/leave/${id}/cancel`, { method: 'POST' }),

  // ---------------------------------------------------------------- employer
  waitingAttendance: () => apiRequest<WaitingAttendance[]>('/employer/attendance/waiting'),
  /** Sends the version that was on the screen, so nobody confirms times that just changed. */
  confirmWorkDays: (records: Pick<Attendance, 'id' | 'updated_at'>[]) =>
    apiRequest<{ confirmed: number }>('/employer/attendance/confirm', {
      method: 'POST',
      body: { records: records.map(({ id, updated_at }) => ({ id, updated_at })) },
    }),
  disputeWorkDay: (id: string, reason: string) =>
    apiRequest<Attendance>(`/employer/attendance/${id}/dispute`, { method: 'POST', body: { reason } }),
  /** Takes a confirmation back, so that the day can be checked again. */
  reopenWorkDay: (id: string) => apiRequest<Attendance>(`/employer/attendance/${id}/reopen`, { method: 'POST' }),
  setArrivalAlerts: (employmentId: string, on: boolean) =>
    apiRequest<EmploymentDetail>(`/employer/employments/${employmentId}/arrival-alerts`, { method: 'PUT', body: { on } }),
  employerLeave: (status?: LeaveStatus) => apiRequest<Leave[]>(`/employer/leave${status ? `?status=${status}` : ''}`),
  answerLeave: (id: string, approve: boolean, note: string | null) =>
    apiRequest<Leave>(`/employer/leave/${id}/${approve ? 'approve' : 'reject'}`, { method: 'POST', body: { note } }),
  holidays: () => apiRequest<Holiday[]>('/employer/holidays'),
  addHoliday: (body: { title: string; start_date: string; end_date: string; employment_id: string | null }) =>
    apiRequest<Holiday>('/employer/holidays', { method: 'POST', body }),
  cancelHoliday: (id: string) => apiRequest<void>(`/employer/holidays/${id}/cancel`, { method: 'POST' }),
}
