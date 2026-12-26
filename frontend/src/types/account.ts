/** Closing an account, "Your Numbers", copies of papers and the demo (backend/app/schemas/account.py, files.py, demo.py). */
import type { MessageParams, Role } from './api'
import type { PaperKind } from './welfare'

export interface AccountClosing {
  status: 'none' | 'pending'
  requested_at: string | null
  /** Until then the person can keep the account. */
  scheduled_for: string | null
  /** The BenefitShare team still has to do something. */
  delayed: boolean
  /** Why this account cannot be closed now. */
  blocked: string | null
  active_jobs: number
  running_placements: number
  money_open: string
}

/** Counted from the person's own records. Nothing is estimated. */
export interface Numbers {
  since: string
  items: { code: string; count: number }[]
}

export type FileKind = PaperKind | 'other'

/** A copy of a paper, for the person it was shared with. */
export interface SharedFile {
  id: string
  kind: FileKind
  shared_at: string
}

interface FileShare {
  id: string
  name: string
  reason: 'volunteer' | 'household'
  created_at: string
  revoked_at: string | null
  last_opened_at: string | null
}

export interface WorkerFile {
  id: string
  kind: FileKind
  mime_type: string
  size_bytes: number
  created_at: string
  shares: FileShare[]
}

/** Somebody the worker can share a copy with right now. */
export interface FileReader {
  name: string
  reason: 'volunteer' | 'household'
  match_id: string | null
  recipient_id: string | null
}

export interface FilesHome {
  files: WorkerFile[]
  readers: FileReader[]
}

export interface DemoPerson {
  role: Role
  name: string
}

/** One message outside the app. The status is what the provider reported, never a guess. */
export interface Delivery {
  id: string
  code: string
  params: MessageParams
  channel: 'whatsapp' | 'sms'
  status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'skipped' | 'simulated'
  created_at: string
}
