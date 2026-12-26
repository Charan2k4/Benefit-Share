/** Employment Passport (backend/app/schemas/passport.py). */
import type { Agreement, Side } from './records'

/** What a worker can add to a link. The name, the member date and the chosen jobs are always there. */
export type PassportSection = 'location' | 'about' | 'attendance'

export interface PassportJob {
  id: string
  /** The same number as on the employment letter. Null: the job is not from the app. */
  reference: string | null
  entered_by: Side
  /** "own": only the worker says so. */
  state: Agreement['state'] | 'own'
  household: string
  city: string | null
  work_description: string
  start_date: string
  end_date: string | null
  confirmed_on: string | null
  worker_agreed: boolean
  /** Null: not part of this link. */
  days_confirmed: number | null
  /** Only if the worker chose to show it. */
  monthly_salary: string | null
}

export interface Passport {
  worker_name: string
  location: string | null
  about: string | null
  phone_verified: boolean
  member_since: string
  /** Without the jobs only the worker wrote down. */
  months_of_work: number
  includes_salary: boolean
  jobs: PassportJob[]
  /** Null: the worker looks at their own passport. */
  expires_at: string | null
}

/** Exactly what a link shows. */
export interface PassportChoice {
  job_ids: string[]
  sections: PassportSection[]
  include_salary: boolean
}

export type ShareDays = 1 | 7 | 30

export interface PassportShare {
  id: string
  /** The worker's own note. */
  shared_with: string | null
  includes_salary: boolean
  sections: PassportSection[]
  /** How many jobs it shows. */
  jobs: number
  created_at: string
  expires_at: string
  revoked_at: string | null
  /** False: stopped by the worker, or its time is over. */
  works: boolean
  views: number
  last_viewed_at: string | null
}

/** The token is sent only once, when the link is made. */
export interface NewPassportShare extends PassportShare {
  token: string
}
