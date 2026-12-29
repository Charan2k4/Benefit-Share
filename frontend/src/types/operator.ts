/** The BenefitShare team's pages. Nothing here holds wages, requests for help or papers. */
import type { MessageParams, OrganisationApplication, OrganisationKind, Role } from './api'

export interface OperatorOverview {
  users: number
  workers: number
  employers: number
  societies: number
  society_admins: number
  society_helpers: number
  agencies: number
  volunteers: number
  suspended: number
  agency_applications: number
  society_applications: number
  volunteer_applications: number
  recoveries: number
  delayed_deletions: number
  open_invitations: number
  /** Everything the team has to answer. */
  waiting: number
}

export interface Decision {
  decision: 'approve' | 'reject'
  reason?: string | null
  /** The operator spoke to the person and knows who they are. */
  identity_checked?: boolean
}

export interface ApplicationToCheck {
  id: string
  kind: OrganisationKind
  status: OrganisationApplication['status']
  applicant_name: string
  applicant_email: string | null
  contact_phone: string
  organisation_name: string
  address: string | null
  city: string
  state: string | null
  service_areas: string | null
  gst_number: string | null
  message: string | null
  created_at: string
  decided_at: string | null
  decision_note: string | null
}

export interface VolunteerToCheck {
  id: string
  status: 'pending' | 'active' | 'paused' | 'rejected' | 'stopped'
  name: string
  role: Role
  email: string | null
  contact_phone: string
  city: string
  areas: string[]
  skills: string[]
  about: string | null
  created_at: string
  decided_at: string | null
  decision_reason: string | null
  /** Why workers stopped working with them. */
  ended_by_workers: string[]
}

export interface RecoveryToCheck {
  id: string
  full_name: string
  old_phone: string
  new_phone: string
  details: string | null
  created_at: string
  /** Null: no account uses the old number. */
  account_name: string | null
  account_since: string | null
  /** Households that know the worker. */
  ask: { name: string; contact: string | null }[]
}

export interface DeletionToWatch {
  user_id: string
  asked_at: string
  scheduled_for: string
  problem: string | null
}

export interface SocietyInput {
  society_name: string
  address: string
  city: string
  state: string
}

export interface SocietyForOperator extends SocietyInput {
  id: string
  administrators: number
  homes: number
  created_at: string
}

export interface InvitationForOperator {
  id: string
  society: string
  email: string
  status: 'active' | 'used' | 'expired' | 'revoked'
  /** By another administrator of the society, not by the team. */
  invited_by_society: boolean
  created_at: string
  expires_at: string
  used_at: string | null
}

export interface InvitationLink {
  society: string
  email: string
  expires_at: string
  /** Appears once, only here. */
  url: string
}

export interface LogEntry {
  id: string
  action: string
  /** The name of the operator, or the role of somebody else. */
  by: string
  details: MessageParams
  created_at: string
}

export type ApprovalStatus = 'pending' | 'active' | 'paused' | 'rejected' | 'stopped' | 'revoked'

export interface PersonRow {
  id: string
  full_name: string
  role: Role
  account_status: string
  /** Null: this role needs no approval. */
  approval: ApprovalStatus | null
  created_at: string
}

export interface PersonDetails extends PersonRow {
  email: string | null
  phone: string | null
  phone_verified: boolean
  organisation: string | null
  closed: boolean
  closes_on: string | null
  can_suspend: boolean
  can_reactivate: boolean
  /** Why the setup cannot be started again. Null: it can. */
  reset_problem: 'role' | 'closed' | 'records' | null
  history: LogEntry[]
}
