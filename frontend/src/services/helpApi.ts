import { apiRequest } from '@/services/apiClient'
import type {
  Answers,
  ApplicationNote,
  Eligibility,
  MoneyEntry,
  MoneyEntryValues,
  MoneyPlan,
  NewPassportShare,
  Paper,
  PaperKind,
  Passport,
  PassportChoice,
  PassportShare,
  SchemeDetail,
  SchemeSummary,
  ShareDays,
} from '@/types/api'

interface GoalInput {
  name: string
  target_amount: string
  target_date: string | null
}

interface SavingsInput {
  direction: 'put_in' | 'take_out'
  amount: string
  entry_date: string
  goal_id: string | null
  client_reference: string
}

/** Schemes, papers, the money plan and the Employment Passport. Part of `api`. */
export const helpApi = {
  // ---------------------------------------------------------------- government schemes
  schemes: (language: string) => apiRequest<SchemeSummary[]>(`/schemes?language=${language}`),
  scheme: (slug: string, language: string) => apiRequest<SchemeDetail>(`/schemes/${encodeURIComponent(slug)}?language=${language}`),
  eligibility: () => apiRequest<Eligibility>('/worker/eligibility'),
  saveAnswers: (answers: Answers) => apiRequest<Eligibility>('/worker/eligibility', { method: 'PUT', body: answers }),
  deleteAnswers: () => apiRequest<void>('/worker/eligibility', { method: 'DELETE' }),
  saveApplication: (slug: string, body: Omit<ApplicationNote, 'updated_at'>) =>
    apiRequest<ApplicationNote>(`/worker/schemes/${encodeURIComponent(slug)}/application`, { method: 'PUT', body }),
  deleteApplication: (slug: string) => apiRequest<void>(`/worker/schemes/${encodeURIComponent(slug)}/application`, { method: 'DELETE' }),

  papers: () => apiRequest<Paper[]>('/worker/documents'),
  savePaper: (kind: PaperKind, validUntil: string | null = null) =>
    apiRequest<Paper>(`/worker/documents/${kind}`, { method: 'PUT', body: { valid_until: validUntil } }),
  removePaper: (kind: PaperKind) => apiRequest<void>(`/worker/documents/${kind}`, { method: 'DELETE' }),

  // ---------------------------------------------------------------- money plan
  moneyPlan: (month: string) => apiRequest<MoneyPlan>(`/worker/money-plan?month=${month}`),
  addMoneyEntry: (body: MoneyEntryValues & { client_reference: string }) =>
    apiRequest<MoneyEntry>('/worker/money-plan/entries', { method: 'POST', body }),
  changeMoneyEntry: (id: string, body: MoneyEntryValues) => apiRequest<MoneyEntry>(`/worker/money-plan/entries/${id}`, { method: 'PUT', body }),
  deleteMoneyEntry: (id: string) => apiRequest<void>(`/worker/money-plan/entries/${id}`, { method: 'DELETE' }),
  addGoal: (body: GoalInput) => apiRequest<void>('/worker/money-plan/goals', { method: 'POST', body }),
  changeGoal: (id: string, body: GoalInput) => apiRequest<void>(`/worker/money-plan/goals/${id}`, { method: 'PUT', body }),
  closeGoal: (id: string) => apiRequest<void>(`/worker/money-plan/goals/${id}/close`, { method: 'POST' }),
  addSavings: (body: SavingsInput) => apiRequest<void>('/worker/money-plan/savings', { method: 'POST', body }),
  deleteSavings: (id: string) => apiRequest<void>(`/worker/money-plan/savings/${id}`, { method: 'DELETE' }),

  // ---------------------------------------------------------------- Employment Passport
  passport: () => apiRequest<Passport>('/worker/passport'),
  /** What a link with this choice would show. Nothing is shared yet. */
  previewPassport: (body: PassportChoice) => apiRequest<Passport>('/worker/passport/preview', { method: 'POST', body }),
  passportShares: () => apiRequest<PassportShare[]>('/worker/passport/shares'),
  sharePassport: (body: PassportChoice & { days: ShareDays; shared_with: string | null }) =>
    apiRequest<NewPassportShare>('/worker/passport/shares', { method: 'POST', body }),
  stopPassportShare: (id: string) => apiRequest<void>(`/worker/passport/shares/${id}/stop`, { method: 'POST' }),
  /** Opened by anybody who has the link, without logging in. */
  sharedPassport: (token: string) => apiRequest<Passport>(`/passport/${encodeURIComponent(token)}`, { auth: false }),
}
