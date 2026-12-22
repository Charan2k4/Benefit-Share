import type { Role } from '@/types/api'

export const DASHBOARD_PATH: Record<Role, string> = {
  worker: '/worker/dashboard',
  employer: '/employer/dashboard',
  society_admin: '/society/dashboard',
}

export const PROFILE_PATH: Record<Role, string> = {
  worker: '/worker/profile',
  employer: '/employer/profile',
  society_admin: '/society/profile',
}
