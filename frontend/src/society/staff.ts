import type { StaffInput } from '@/services/societyApi'
import type { SocietyWorker } from '@/types/api'
import { blankToNull } from '@/utils/validation'

/** What is typed into the form about somebody who works for the society. */
export interface StaffDraft {
  job: string
  times: string
  start: string
}

export const staffDraft = (worker?: SocietyWorker): StaffDraft => ({
  job: worker?.job_title ?? '',
  times: worker?.work_schedule ?? '',
  start: worker?.start_date ?? '',
})

/** Null: the job is missing. */
export function readStaff(draft: StaffDraft): StaffInput | null {
  if (draft.job.trim().length < 2) return null
  return { job_title: draft.job.trim(), work_schedule: blankToNull(draft.times), start_date: draft.start || null }
}
