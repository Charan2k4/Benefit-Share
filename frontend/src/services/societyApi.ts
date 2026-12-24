import { apiDownload, apiRequest } from '@/services/apiClient'
import type {
  Building,
  CheckKind,
  HistoryEntry,
  HouseholdSociety,
  SocietyHome,
  SocietyReport,
  SocietyWorker,
} from '@/types/api'

export interface HomePlaceInput {
  building_id: string | null
  unit: string | null
}

export interface StaffInput {
  job_title: string
  work_schedule: string | null
  start_date: string | null
}

interface WorkerInput {
  name: string
  phone: string
  note: string | null
}

export interface CheckInput {
  kind: CheckKind
  checked_on: string
  valid_until: string | null
  note: string | null
}

const post = <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body })

/** Homes, workers, checks and reports of a society, and what workers and households answer. Part of `api`. */
export const societyApi = {
  // ---------------------------------------------------------------- society administrators
  buildings: () => apiRequest<Building[]>('/society/buildings'),
  addBuilding: (name: string) => post<Building[]>('/society/buildings', { name }),
  renameBuilding: (id: string, name: string) => apiRequest<Building[]>(`/society/buildings/${id}`, { method: 'PATCH', body: { name } }),
  removeBuilding: (id: string) => apiRequest<Building[]>(`/society/buildings/${id}`, { method: 'DELETE' }),

  societyHomes: () => apiRequest<SocietyHome[]>('/society/households'),
  inviteHome: (body: HomePlaceInput & { code: string }) => post<SocietyHome[]>('/society/households', body),
  answerHome: (id: string, body: HomePlaceInput & { accept: boolean }) => post<SocietyHome[]>(`/society/households/${id}/answer`, body),
  changeHomePlace: (id: string, body: HomePlaceInput) => apiRequest<SocietyHome[]>(`/society/households/${id}`, { method: 'PATCH', body }),
  removeHome: (id: string) => post<SocietyHome[]>(`/society/households/${id}/end`),

  societyWorkers: () => apiRequest<SocietyWorker[]>('/society/workers'),
  inviteSocietyWorker: (body: WorkerInput) => post<SocietyWorker>('/society/workers', body),
  inviteSocietyStaff: (body: WorkerInput & StaffInput) => post<SocietyWorker>('/society/staff', body),
  updateSocietyStaff: (id: string, body: StaffInput) => apiRequest<SocietyWorker>(`/society/staff/${id}`, { method: 'PATCH', body }),
  removeSocietyWorker: (id: string, reason: string | null) => post<SocietyWorker>(`/society/workers/${id}/end`, { reason }),
  proposeWorkerHome: (id: string, homeId: string) => post<SocietyWorker>(`/society/workers/${id}/homes`, { home_id: homeId }),
  endWorkerHome: (linkId: string) => post<SocietyWorker>(`/society/home-links/${linkId}/end`),
  recordCheck: (id: string, body: CheckInput) => post<SocietyWorker>(`/society/workers/${id}/checks`, body),
  cancelCheck: (checkId: string, reason: string) => post<SocietyWorker>(`/society/checks/${checkId}/void`, { reason }),

  societyReport: (month: string) => apiRequest<SocietyReport>(`/society/report?month=${month}`),
  downloadSocietyList: (list: 'workers' | 'households') => apiDownload(`/society/report/${list}.csv`, `${list}.csv`),
  societyHistory: (offset = 0) => apiRequest<HistoryEntry[]>(`/society/history?offset=${offset}`),

  // ---------------------------------------------------------------- households
  mySociety: () => apiRequest<HouseholdSociety>('/employer/society'),
  answerSociety: (accept: boolean) => post<HouseholdSociety>('/employer/society/answer', { accept }),
  answerSocietyWorker: (linkId: string, accept: boolean) => post<HouseholdSociety>(`/employer/society/workers/${linkId}/answer`, { accept }),
  endSocietyWorker: (linkId: string) => post<HouseholdSociety>(`/employer/society/workers/${linkId}/end`),

  // ---------------------------------------------------------------- workers
  answerWorkHome: (linkId: string, accept: boolean) => post<void>(`/worker/homes/${linkId}/answer`, { accept }),
  endWorkHome: (linkId: string) => post<void>(`/worker/homes/${linkId}/end`),
}
