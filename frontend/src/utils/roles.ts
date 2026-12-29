import type { Role } from '@/types/api'
import { invitedTo, wantsToVolunteer, type AccountChoice } from '@/utils/remember'

/** Where the pages of each role start. */
export const ROLE_AREA: Record<Role, string> = {
  worker: '/worker',
  employer: '/employer',
  society_admin: '/society',
  society_helper: '/office',
  staffing_agency: '/agency',
  volunteer: '/volunteering',
  operator: '/operator',
}

const pageOf = (page: string) => (role: Role) => `${ROLE_AREA[role]}/${page}`

export const dashboardPath = pageOf('dashboard')
export const profilePath = pageOf('profile')
export const numbersPath = pageOf('numbers')
export const closeAccountPath = pageOf('close-account')

/** Null: this account cannot volunteer. It belongs to a society's office or to the BenefitShare team. */
export function volunteerPath(role: Role): string | null {
  if (role === 'society_helper' || role === 'operator') return null
  return role === 'volunteer' ? dashboardPath(role) : `${ROLE_AREA[role]}/volunteer`
}

/** Which roles belong to an answer on the first page. Volunteering is open to several roles. */
const ROLES_OF: Record<AccountChoice, readonly Role[]> = {
  worker: ['worker'],
  employer: ['employer'],
  organisation: ['society_admin', 'society_helper', 'staffing_agency'],
  society: ['society_admin', 'society_helper'],
  staffing_agency: ['staffing_agency'],
  volunteer: ['volunteer', 'worker', 'employer', 'society_admin', 'staffing_agency'],
  operator: ['operator'],
}

/** False: somebody chose "I work in homes", but this login is for example an employer account. */
export const fitsChoice = (choice: AccountChoice, role: Role) => ROLES_OF[choice].includes(role)

/** The login page that belongs to an address such as /employer/workers. */
export function loginFor(path: unknown): AccountChoice | null {
  if (typeof path !== 'string') return null
  const role = (Object.keys(ROLE_AREA) as Role[]).find((candidate) => path.startsWith(`${ROLE_AREA[candidate]}/`) || path === ROLE_AREA[candidate])
  if (!role) return null
  return role === 'worker' || role === 'employer' || role === 'volunteer' || role === 'operator' ? role : 'organisation'
}

/**
 * Where to go right after logging in: the invitation a worker opened, the page
 * for volunteers, the page that asked for the login (for example from a
 * message), or Home.
 */
export function startPath(role: Role, from?: unknown): string {
  const invitation = role === 'worker' ? invitedTo.read() : null
  if (invitation) return `/worker/work?code=${invitation}`
  const volunteering = wantsToVolunteer.read() ? volunteerPath(role) : null
  if (volunteering) return volunteering
  // From /delete-account, where one link serves societies and agencies.
  if (typeof from === 'string' && from.endsWith('/close-account') && role !== 'operator') return closeAccountPath(role)
  if (typeof from === 'string' && (from.startsWith(`${ROLE_AREA[role]}/`) || from.startsWith('/documents/'))) return from
  return dashboardPath(role)
}
