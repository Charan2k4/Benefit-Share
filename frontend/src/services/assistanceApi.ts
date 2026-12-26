import { apiRequest } from '@/services/apiClient'
import type {
  AidKind,
  AidPurpose,
  AidRequest,
  Contribution,
  HelpKind,
  HelpTime,
  PaperHelpHome,
  PaymentMethod,
  SharedAid,
  VolunteerDetails,
  VolunteerHome,
} from '@/types/api'

export interface AidInput {
  kind: AidKind
  purpose: AidPurpose
  amount: string | null
  /** Only for a loan. */
  repay_plan: string | null
  message: string | null
  needed_by: string | null
  employment_ids: string[]
}

interface ContributionInput {
  amount: string
  given_on: string
  payment_method: PaymentMethod
  note: string | null
  client_reference: string
}

interface PaperHelpInput {
  kind: HelpKind
  details: string | null
  city: string
  area: string | null
  times: HelpTime[]
}

/** Help with money, help with papers and volunteering. Part of `api`. */
export const assistanceApi = {
  // ---------------------------------------------------------------- money: worker
  moneyHelp: () => apiRequest<AidRequest[]>('/worker/assistance'),
  /** `draft`: only saved, nobody is asked yet. */
  askForMoney: (body: AidInput & { draft: boolean; client_reference: string }) => apiRequest<AidRequest>('/worker/assistance', { method: 'POST', body }),
  changeDraft: (id: string, body: AidInput) => apiRequest<AidRequest>(`/worker/assistance/${id}`, { method: 'PUT', body }),
  sendDraft: (id: string) => apiRequest<AidRequest>(`/worker/assistance/${id}/send`, { method: 'POST' }),
  deleteDraft: (id: string) => apiRequest<void>(`/worker/assistance/${id}`, { method: 'DELETE' }),
  askAnotherHome: (id: string, employmentId: string) =>
    apiRequest<AidRequest>(`/worker/assistance/${id}/households`, { method: 'POST', body: { employment_id: employmentId } }),
  stopAskingHome: (id: string, partId: string) => apiRequest<AidRequest>(`/worker/assistance/${id}/households/${partId}`, { method: 'DELETE' }),
  closeMoneyHelp: (id: string) => apiRequest<AidRequest>(`/worker/assistance/${id}/close`, { method: 'POST' }),
  checkContribution: (id: string, body: { response: 'acknowledged' | 'disputed'; note: string | null; received_amount: string | null }) =>
    apiRequest<Contribution>(`/worker/assistance/contributions/${id}/respond`, { method: 'POST', body }),

  // ---------------------------------------------------------------- money: household
  sharedMoneyHelp: () => apiRequest<SharedAid[]>('/employer/assistance'),
  promiseMoney: (partId: string, body: { amount: string | null; note: string | null }) =>
    apiRequest<SharedAid>(`/employer/assistance/${partId}/pledge`, { method: 'POST', body }),
  declineMoneyHelp: (partId: string) => apiRequest<SharedAid>(`/employer/assistance/${partId}/decline`, { method: 'POST' }),
  recordContribution: (partId: string, body: ContributionInput) =>
    apiRequest<SharedAid>(`/employer/assistance/${partId}/contributions`, { method: 'POST', body }),
  replyToContribution: (id: string, reply: string) =>
    apiRequest<SharedAid>(`/employer/assistance/contributions/${id}/reply`, { method: 'POST', body: { reply } }),
  voidContribution: (id: string, reason: string) =>
    apiRequest<SharedAid>(`/employer/assistance/contributions/${id}/void`, { method: 'POST', body: { reason } }),

  // ---------------------------------------------------------------- papers: worker
  paperHelp: () => apiRequest<PaperHelpHome>('/worker/paper-help'),
  askVolunteers: (body: PaperHelpInput) => apiRequest<PaperHelpHome>('/worker/paper-help', { method: 'POST', body }),
  closePaperHelp: (id: string, how: 'done' | 'cancel') => apiRequest<PaperHelpHome>(`/worker/paper-help/${id}/${how}`, { method: 'POST' }),
  answerVolunteer: (offerId: string, yes: boolean) =>
    apiRequest<PaperHelpHome>(`/worker/paper-help/offers/${offerId}/${yes ? 'accept' : 'decline'}`, { method: 'POST' }),
  endVolunteerHelp: (offerId: string, reason: string | null) =>
    apiRequest<PaperHelpHome>(`/worker/paper-help/offers/${offerId}/end`, { method: 'POST', body: { reason } }),

  // ---------------------------------------------------------------- papers: volunteer (any role)
  volunteer: () => apiRequest<VolunteerHome>('/volunteer'),
  saveVolunteer: (body: VolunteerDetails) => apiRequest<VolunteerHome>('/volunteer', { method: 'PUT', body }),
  pauseVolunteering: (paused: boolean) => apiRequest<VolunteerHome>('/volunteer/pause', { method: 'POST', body: { paused } }),
  offerHelp: (requestId: string, message: string | null) =>
    apiRequest<VolunteerHome>(`/volunteer/requests/${requestId}/offer`, { method: 'POST', body: { message } }),
  withdrawOffer: (offerId: string) => apiRequest<VolunteerHome>(`/volunteer/offers/${offerId}/withdraw`, { method: 'POST' }),
}
