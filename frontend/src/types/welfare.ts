/** Government schemes, the short questions and the worker's papers (backend/app/schemas/welfare.py). */

/** A hint worked out from the answers. The government decides, not this app. */
export type SchemeMatch = 'suits' | 'maybe' | 'not_now' | 'have'
export type ApplicationStatus = 'planned' | 'applied' | 'papers_needed' | 'approved' | 'rejected'
export type SchemeGroup = 'health' | 'pension' | 'financial' | 'education' | 'housing' | 'other'

export type PaperKind =
  | 'aadhaar'
  | 'aadhaar_phone'
  | 'pan'
  | 'voter_id'
  | 'address_proof'
  | 'photo'
  | 'bank_passbook'
  | 'ration_card'
  | 'income_certificate'
  | 'birth_certificate'
  | 'mother_child_card'
  | 'eshram_card'

/** Null: the worker skipped the question or is not sure. */
export interface Answers {
  age: number | null
  gender: 'woman' | 'man' | 'other' | null
  monthly_income: number | null
  family_income: 'up_to_3_lakh' | 'up_to_8_lakh' | 'over_8_lakh' | null
  high_earner: boolean | null
  pays_income_tax: boolean | null
  has_pf_esi: boolean | null
  has_bank_account: boolean | null
  has_eshram: boolean | null
  has_ayushman: boolean | null
  has_ration_card: boolean | null
  has_gas: boolean | null
  lives_in_city: boolean | null
  owns_house: boolean | null
  expecting: 'first_child' | 'second_child' | 'no' | null
  young_daughter: boolean | null
  elder_70: boolean | null
}

export interface Eligibility {
  answers: Answers
  /** Null: no question is answered yet. */
  answered_at: string | null
  /** The agreed salaries added up, a starting point for the question about income. */
  income_in_app: number | null
}

/** What the worker wrote down about an application. */
export interface ApplicationNote {
  status: ApplicationStatus
  applied_on: string | null
  note: string | null
  /** The day on which the app reminds the worker. */
  follow_up_on: string | null
  updated_at: string
}

export interface SchemeSummary {
  slug: string
  group: SchemeGroup
  category: string
  name: string
  /** To ask for at an office. */
  official_name: string
  purpose: string
  /** Null: the worker has not answered the questions. */
  match: SchemeMatch | null
  /** The first condition that does not fit. */
  reason: string | null
  application: ApplicationNote | null
  last_verified_on: string
  needs_check: boolean
}

export interface SchemeDetail extends SchemeSummary {
  id: string
  language: string
  benefits: string[]
  /** `fits` is null when the answers do not say. */
  conditions: { text: string; fits: boolean | null }[]
  documents: { text: string; kind: PaperKind | null; have: boolean }[]
  steps: string[]
  notes: string[]
  check_note: string | null
  phones: string[]
  official_url: string
  apply_url: string | null
  /** Null: ask at the office. */
  apply_at: 'online' | 'office' | 'both' | null
  sources: string[]
}

export interface Paper {
  kind: PaperKind
  valid_until: string | null
}
