/** Help with money from households, help with papers from volunteers (backend/app/schemas/help.py). */
import type { SharedFile } from './account'
import type { PaymentMethod, WorkerResponse } from './api'

/** `gift`: nothing to pay back, `loan`: money to pay back, `other`: help that is not money. */
export type AidKind = 'gift' | 'loan' | 'other'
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
  /** What the worker says they got. */
  worker_amount: string | null
  employer_reply: string | null
  voided_at: string | null
  void_reason: string | null
  created_at: string
}

interface HouseholdPart {
  id: string
  declined: boolean
  /** There is an open promise, with or without an amount. */
  offered: boolean
  /** Promised, but not given yet. */
  promised: string
  promise_note: string | null
  /** Written down by the household. */
  given: string
  /** Confirmed by the worker. */
  received: string
  contributions: Contribution[]
  /** Copies of papers the worker shared with this household. */
  files: SharedFile[]
}

export type AidState = 'draft' | 'shared' | 'offered' | 'partly' | 'received' | 'closed'

export interface AskedHousehold extends HouseholdPart {
  employer_id: string
  name: string
  /** The household does not see the request any more. */
  removed: boolean
}

/** The worker's own request. */
export interface AidRequest {
  id: string
  state: AidState
  kind: AidKind
  purpose: AidPurpose
  amount: string | null
  repay_plan: string | null
  message: string | null
  needed_by: string | null
  open: boolean
  created_at: string
  shared_at: string | null
  closed_at: string | null
  given: string
  received: string
  promised: string
  /** Null: no amount was asked for. */
  still_needed: string | null
  households: AskedHousehold[]
  /** The jobs a draft is meant for. Those households cannot see it. */
  draft_homes: string[]
}

/** What a household sees. `id` is its own part of the request. */
export interface SharedAid extends HouseholdPart {
  worker_name: string
  kind: AidKind
  purpose: AidPurpose
  amount: string | null
  repay_plan: string | null
  message: string | null
  needed_by: string | null
  open: boolean
  created_at: string
  still_needed: string | null
}

export type HelpKind = 'identity_papers' | 'bank' | 'ration_card' | 'scheme' | 'health_papers' | 'school_papers' | 'letters' | 'other'
export type HelpTime = 'weekday_morning' | 'weekday_afternoon' | 'weekday_evening' | 'weekend_morning' | 'weekend_afternoon' | 'weekend_evening'
export type MatchStatus = 'offered' | 'accepted' | 'declined' | 'withdrawn' | 'ended' | 'done'

interface PaperHelp {
  id: string
  kind: HelpKind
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
  details: string | null
  status: 'open' | 'matched' | 'done' | 'cancelled'
  closed_at: string | null
  offers: VolunteerOffer[]
}

export interface PaperHelpHome {
  requests: PaperHelpRequest[]
  suggested_city: string | null
  suggested_area: string | null
}

/** A request as volunteers see it: without a name, a number or the worker's own words. */
export interface OpenPaperHelp extends PaperHelp {
  near: boolean
}

/** An offer of this volunteer. `id` is the offer. */
export interface VolunteerMatch extends PaperHelp {
  status: MatchStatus
  message: string | null
  /** Only while the worker has said yes, like the two below. */
  worker: { name: string; phone: string | null } | null
  details: string | null
  files: SharedFile[]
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
