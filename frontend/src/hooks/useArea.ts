import { useAuth } from '@/contexts/AuthContext'
import { ROLE_AREA } from '@/utils/roles'

/** Where the pages of this person start. Administrators and office helpers share pages: /society/workers and /office/workers. */
export function useArea(): string {
  const { role } = useAuth()
  return role ? ROLE_AREA[role] : ''
}
