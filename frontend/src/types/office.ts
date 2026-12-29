/** Office helpers of a society: invited, approved and limited by its administrator. */
import type { DashboardAlert, NotificationList, Profile } from './api'

export type HelperRight = 'homes' | 'workers' | 'report'
export type HelperRights = Record<HelperRight, boolean>

export interface OfficeHelper {
  id: string
  name: string
  email: string
  status: 'invited' | 'expired' | 'pending' | 'active' | 'rejected' | 'revoked'
  rights: HelperRights
  invited_at: string
  expires_at: string
  joined_at: string | null
  decided_at: string | null
  note: string | null
}

export interface HelperInvited {
  helper: OfficeHelper
  /** Appears once, only here. */
  invitation_url: string
}

/** The first page of an office helper. Null: no right to see this number. */
export interface OfficeHome {
  profile: Profile
  society: string | null
  city: string | null
  status: 'pending' | 'active' | 'rejected' | 'revoked'
  note: string | null
  rights: HelperRight[]
  homes: number | null
  workers: number | null
  staff: number | null
  alerts: DashboardAlert[]
  notifications: NotificationList
}
