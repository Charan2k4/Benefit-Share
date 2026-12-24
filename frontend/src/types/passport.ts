/** Employment Passport (backend/app/schemas/passport.py). */

export interface PassportJob {
  /** The same number as on the employment letter. */
  reference: string
  household: string
  city: string | null
  work_description: string
  start_date: string
  end_date: string | null
  confirmed_on: string
  worker_agreed: boolean
  days_confirmed: number
  /** Only if the worker chose to show it. */
  monthly_salary: string | null
}

export interface Passport {
  worker_name: string
  location: string | null
  about: string | null
  phone_verified: boolean
  member_since: string
  months_of_work: number
  includes_salary: boolean
  jobs: PassportJob[]
  /** Null: the worker looks at their own passport. */
  expires_at: string | null
}

export type ShareDays = 1 | 7 | 30

export interface PassportShare {
  id: string
  /** The worker's own note. */
  shared_with: string | null
  includes_salary: boolean
  created_at: string
  expires_at: string
  /** False: stopped by the worker, or its time is over. */
  works: boolean
  views: number
  last_viewed_at: string | null
}

/** The token is sent only once, when the link is made. */
export interface NewPassportShare extends PassportShare {
  token: string
}
