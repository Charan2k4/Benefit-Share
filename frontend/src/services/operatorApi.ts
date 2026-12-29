import { apiRequest } from '@/services/apiClient'
import type {
  ApplicationToCheck,
  Decision,
  DeletionToWatch,
  InvitationForOperator,
  InvitationLink,
  LogEntry,
  OperatorOverview,
  PersonDetails,
  PersonRow,
  RecoveryToCheck,
  SocietyForOperator,
  SocietyInput,
  VolunteerToCheck,
} from '@/types/api'

const get = <T>(path: string) => apiRequest<T>(`/operator${path}`)
const post = <T>(path: string, body?: unknown) => apiRequest<T>(`/operator${path}`, { method: 'POST', body })

export interface PeopleFilter {
  search: string
  role: string
  status: string
  approval: string
}

/** For the BenefitShare team. The server refuses every one of these to anybody else. Part of `api`. */
export const operatorApi = {
  operatorOverview: () => get<OperatorOverview>('/overview'),
  applicationsToCheck: (status: ApplicationToCheck['status']) => get<ApplicationToCheck[]>(`/applications?status=${status}`),
  decideApplication: (id: string, body: Decision) => post<OperatorOverview>(`/applications/${id}/decision`, body),
  volunteersToCheck: () => get<VolunteerToCheck[]>('/volunteers'),
  decideVolunteer: (id: string, body: Decision) => post<VolunteerToCheck[]>(`/volunteers/${id}/decision`, body),
  stopVolunteer: (id: string, reason: string) => post<VolunteerToCheck[]>(`/volunteers/${id}/stop`, { reason }),
  recoveriesToCheck: () => get<RecoveryToCheck[]>('/recoveries'),
  decideRecovery: (id: string, body: Decision) => post<RecoveryToCheck[]>(`/recoveries/${id}/decision`, body),
  deletionsToWatch: () => get<DeletionToWatch[]>('/deletions'),

  operatorSocieties: () => get<SocietyForOperator[]>('/societies'),
  addSociety: (body: SocietyInput) => post<SocietyForOperator[]>('/societies', body),
  operatorInvitations: () => get<InvitationForOperator[]>('/invitations'),
  inviteAdministrator: (body: { society_id: string; email: string }) => post<InvitationLink>('/invitations', body),
  revokeInvitation: (id: string) => post<InvitationForOperator[]>(`/invitations/${id}/revoke`),

  people: (filter: PeopleFilter, offset = 0) => {
    const chosen = Object.entries({ ...filter, offset: String(offset) }).filter(([, value]) => value !== '')
    return get<{ total: number; people: PersonRow[] }>(`/people?${new URLSearchParams(chosen).toString()}`)
  },
  person: (id: string) => get<PersonDetails>(`/people/${id}`),
  suspendPerson: (id: string, reason: string) => post<PersonDetails>(`/people/${id}/suspend`, { reason }),
  reactivatePerson: (id: string, reason: string) => post<PersonDetails>(`/people/${id}/reactivate`, { reason }),
  resetSetup: (id: string, reason: string) => post<void>(`/people/${id}/reset-setup`, { reason }),
  operatorHistory: (offset = 0) => get<LogEntry[]>(`/history?offset=${offset}`),
}
