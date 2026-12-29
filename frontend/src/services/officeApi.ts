import { apiRequest } from '@/services/apiClient'
import type { HelperInvited, HelperRights, OfficeHelper, OfficeHome } from '@/types/api'

/** Office helpers: for the administrator who invites them, and for the helper. Part of `api`. */
export const officeApi = {
  // ---------------------------------------------------------------- society administrators
  officeHelpers: () => apiRequest<OfficeHelper[]>('/society/helpers'),
  inviteHelper: (body: { name: string; email: string; rights: HelperRights }) => apiRequest<HelperInvited>('/society/helpers', { method: 'POST', body }),
  answerHelper: (id: string, body: { accept: boolean; rights: HelperRights; note: string | null }) =>
    apiRequest<OfficeHelper[]>(`/society/helpers/${id}/answer`, { method: 'POST', body }),
  changeHelperRights: (id: string, rights: HelperRights) => apiRequest<OfficeHelper[]>(`/society/helpers/${id}/rights`, { method: 'PUT', body: rights }),
  endHelper: (id: string, reason: string | null) => apiRequest<OfficeHelper[]>(`/society/helpers/${id}/end`, { method: 'POST', body: { reason } }),

  // ---------------------------------------------------------------- the helper
  officeHome: () => apiRequest<OfficeHome>('/office/home'),
  joinOffice: (token: string) => apiRequest<OfficeHome>('/office/join', { method: 'POST', body: { invitation_token: token } }),
}
