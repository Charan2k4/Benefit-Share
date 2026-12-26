/** Small helpers about one work relationship, shared by several pages. */
import type { EmploymentDetail, MonthSummary, MonthTotals } from '@/types/api'

/** Who is reading: the same record is described differently to each side. */
export type Viewer = 'worker' | 'employer'

export function counterpartName(employment: EmploymentDetail) {
  if (employment.viewer_role === 'worker') return employment.employer?.household_name ?? employment.employer?.full_name ?? ''
  return employment.worker?.full_name ?? ''
}

/** Address of this employment for the person who reads it. */
export const jobPath = (employment: Pick<EmploymentDetail, 'id' | 'viewer_role'>) =>
  `${employment.viewer_role === 'employer' ? '/employer/workers' : '/worker/work'}/${employment.id}`

/**
 * What is still open in a month. For the worker a payment counts only after
 * the worker said that the money arrived; the household sees what it recorded.
 */
export const stillOpen = (figures: MonthSummary | MonthTotals, viewer: Viewer) => (viewer === 'worker' ? figures.to_receive : figures.outstanding)
