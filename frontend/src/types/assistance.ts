/** Help with money from households, help with papers from volunteers (backend/app/schemas/help.py). */
import type { PaymentMethod, WorkerResponse } from './api'

export type AidPurpose = 'health' | 'school' | 'rent' | 'family' | 'insurance' | 'pension' | 'other'

/** Money a household says it gave. Never part of the salary. */
export interface Contribution {
  id: string
  amount: string
  given_on: string
  payment_method: PaymentMethod
  note: string | null
  worker_status: WorkerResponse
  worker_note: string | null
  voided_at: string | null
  void_reason: string | null
  created_at: string
}

interface HouseholdPart {
  id: string
  declined: boolean
  /** Promised, but not given yet. */
  promised: string
  promise_note: string | null
  given: string
  contributions: Contribution[]
}

export interface AskedHousehold extends HouseholdPart {
  employer_id: string
  name: string
  /** The household does not see the request any more. */
  removed: boolean
}

/** The worker's own request. */
export interface AidRequest {
  id: string
  purpose: AidPurpose
  amount: string
  message: string | null
  needed_by: string | null
  open: boolean
  created_at: string
  closed_at: string | null
  given: string
  promised: string
  still_needed: string
  households: AskedHousehold[]
}

/** What a household sees. `id` is its own part of the request. */
export interface SharedAid extends HouseholdPart {
  worker_name: string
  purpose: AidPurpose
  amount: string
  message: string | null
  needed_by: string | null
  open: boolean
  created_at: string
  still_needed: string
}

export type HelpKind = 'identity_papers' | 'bank' | 'ration_card' | 'scheme' | 'health_papers' | 'school_papers' | 'letters' | 'other'
export type HelpTime = 'weekday_morning' | 'weekday_afternoon' | 'weekday_evening' | 'weekend_morning' | 'weekend_afternoon' | 'weekend_evening'
export type MatchStatus = 'offered' | 'accepted' | 'declined' | 'withdrawn' | 'ended' | 'done'

interface PaperHelp {
  id: string
  kind: HelpKind
  details: string | null
  city: string
  area: string | null
  /** Empty: any time. */
  times: HelpTime[]
  created_at: string
}

/** A volunteer, as the worker sees them. */
export interface VolunteerOffer {
  id: string
  status: MatchStatus
  name: string
  about: string | null
  city: string
  areas: string[]
  times: HelpTime[]
  message: string | null
  /** Only while the worker has said yes. */
  phone: string | null
}

export interface PaperHelpRequest extends PaperHelp {
  status: 'open' | 'matched' | 'done' | 'cancelled'
  closed_at: string | null
  offers: VolunteerOffer[]
}

export interface PaperHelpHome {
  requests: PaperHelpRequest[]
  suggested_city: string | null
  suggested_area: string | null
}

/** A request as volunteers see it: without a name or a number. */
export interface OpenPaperHelp extends PaperHelp {
  near: boolean
}

/** An offer of this volunteer. `id` is the offer. */
export interface VolunteerMatch extends PaperHelp {
  status: MatchStatus
  message: string | null
  worker: { name: string; phone: string | null } | null
}

export interface VolunteerDetails {
  contact_phone: string
  city: string
  areas: string[]
  skills: HelpKind[]
  times: HelpTime[]
  about: string | null
}

export interface Volunteer extends VolunteerDetails {
  status: 'pending' | 'active' | 'paused' | 'rejected' | 'stopped'
  decision_reason: string | null
}

export interface VolunteerHome {
  /** Null: not a volunteer yet. */
  profile: Volunteer | null
  open_requests: OpenPaperHelp[]
  matches: VolunteerMatch[]
}
