import type { Role } from '@/types/api'
import { invitedTo, wantsToVolunteer } from '@/utils/remember'

export const DASHBOARD_PATH: Record<Role, string> = {
  worker: '/worker/dashboard',
  employer: '/employer/dashboard',
  society_admin: '/society/dashboard',
  staffing_agency: '/agency/dashboard',
}

const pageOf = (page: string) => (role: Role) => DASHBOARD_PATH[role].replace(/dashboard$/, page)

export const volunteerPath = pageOf('volunteer')
export const profilePath = pageOf('profile')
export const numbersPath = pageOf('numbers')
export const closeAccountPath = pageOf('close-account')

/**
 * Where to go right after logging in: the invitation a worker opened, the page
 * for volunteers, the page that asked for the login (for example from a
 * message), or Home.
 */
export function startPath(role: Role, from?: unknown): string {
  const invitation = role === 'worker' ? invitedTo.read() : null
  if (invitation) return `/worker/work?code=${invitation}`
  if (wantsToVolunteer.read()) return volunteerPath(role)
  const area = pageOf('')(role)
  if (typeof from === 'string' && (from.startsWith(area) || from.startsWith('/documents/'))) return from
  return DASHBOARD_PATH[role]
}
