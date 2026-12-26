import { apiRequest } from '@/services/apiClient'
import type {
  AccountClosing,
  Clash,
  EmploymentDetail,
  EmploymentLetter,
  EndingPreview,
  FileKind,
  FileReader,
  FilesHome,
  Numbers,
  Profile,
  QuestionTopic,
  SalaryTransaction,
  TimelineEntry,
  WorkHistoryEntry,
  WorkSlot,
} from '@/types/api'

const post = <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body })

export interface ScheduleProposal {
  slots: WorkSlot[]
  /** Only the household decides about this. */
  grace_minutes?: number
  effective_from: string
  note: string | null
}

/** The shared record of a job, copies of papers, and the account itself. Part of `api`. */
export const recordsApi = {
  // ---------------------------------------------------------------- history of a job
  timeline: (employmentId: string) => apiRequest<TimelineEntry[]>(`/employments/${employmentId}/timeline`),
  workHistory: () => apiRequest<WorkHistoryEntry[]>('/worker/work-history'),
  addPastJob: (body: { household: string; city: string | null; work_description: string; start_month: string; end_month: string }) =>
    post<unknown>('/worker/past-jobs', body),
  removePastJob: (id: string) => apiRequest<void>(`/worker/past-jobs/${id}`, { method: 'DELETE' }),

  // ---------------------------------------------------------------- "this is not right"
  askAboutDetail: (employmentId: string, body: { topic: QuestionTopic; message: string | null; suggested_value: string | null }) =>
    post<EmploymentDetail>(`/worker/employments/${employmentId}/questions`, body),
  withdrawQuestion: (employmentId: string, questionId: string) =>
    post<EmploymentDetail>(`/worker/employments/${employmentId}/questions/${questionId}/withdraw`),
  answerQuestion: (employmentId: string, questionId: string, body: { result: 'corrected' | 'kept'; use_suggestion: boolean; answer: string | null }) =>
    post<EmploymentDetail>(`/employer/employments/${employmentId}/questions/${questionId}/answer`, body),
  replyToRecord: (employmentId: string, kind: 'transactions' | 'advances', recordId: string, reply: string) =>
    post<unknown>(`/employer/employments/${employmentId}/records/${kind}/${recordId}/reply`, { reply }),
  correctPayment: (employmentId: string, transactionId: string, body: { amount: string; client_reference: string }) =>
    post<SalaryTransaction>(`/employer/employments/${employmentId}/transactions/${transactionId}/correct`, body),

  // ---------------------------------------------------------------- new working times
  suggestTimes: (employmentId: string, body: ScheduleProposal) => post<EmploymentDetail>(`/employments/${employmentId}/schedule-changes`, body),
  answerTimes: (employmentId: string, changeId: string, accept: boolean, note: string | null) =>
    post<EmploymentDetail>(`/employments/${employmentId}/schedule-changes/${changeId}/answer`, { accept, note }),
  cancelTimes: (employmentId: string, changeId: string) => post<EmploymentDetail>(`/employments/${employmentId}/schedule-changes/${changeId}/cancel`),
  /** Do these times overlap with work in another home? Only for the worker. */
  timesThatClash: (employmentId: string, slots: WorkSlot[]) => post<Clash[]>(`/worker/employments/${employmentId}/schedule-clashes`, { slots }),

  // ---------------------------------------------------------------- letter and end of the work
  /** `preview`: how a new letter would look. Only the household gets that when a letter already exists. */
  employmentLetter: (employmentId: string, preview = false) => apiRequest<EmploymentLetter>(`/employments/${employmentId}/letter${preview ? '?preview=true' : ''}`),
  createLetter: (employmentId: string) => post<EmploymentLetter>(`/employer/employments/${employmentId}/letter`),
  askForLetter: (employmentId: string) => post<void>(`/worker/employments/${employmentId}/ask-letter`),
  previewEnding: (employmentId: string, lastDay: string) => apiRequest<EndingPreview>(`/employments/${employmentId}/ending?last_day=${lastDay}`),
  endEmployment: (employmentId: string, body: { end_date: string; reason: string | null; part_month_salary: string | null }) =>
    post<EmploymentDetail>(`/employments/${employmentId}/end`, body),
  confirmEnding: (employmentId: string) => post<EmploymentDetail>(`/employments/${employmentId}/end/confirm`),

  // ---------------------------------------------------------------- copies of papers
  files: () => apiRequest<FilesHome>('/worker/files'),
  addFile: (body: { path: string; kind: FileKind }) => post<FilesHome>('/worker/files', body),
  removeFile: (id: string) => apiRequest<void>(`/worker/files/${id}`, { method: 'DELETE' }),
  shareFile: (id: string, { match_id, recipient_id }: Pick<FileReader, 'match_id' | 'recipient_id'>) =>
    post<FilesHome>(`/worker/files/${id}/shares`, { match_id, recipient_id }),
  stopFileShare: (id: string, shareId: string) => post<FilesHome>(`/worker/files/${id}/shares/${shareId}/stop`),
  /** Checks the permission and writes down that the copy was opened. */
  openFile: (id: string) => post<{ path: string; mime_type: string }>(`/files/${id}/open`),

  // ---------------------------------------------------------------- the account
  acceptTerms: (version: string) => post<Profile>('/me/terms', { version }),
  numbers: () => apiRequest<Numbers>('/me/numbers'),
  accountClosing: () => apiRequest<AccountClosing>('/me/deletion'),
  closeAccount: () => post<AccountClosing>('/me/deletion', { understood: true }),
  keepAccount: () => post<AccountClosing>('/me/deletion/cancel'),
}
