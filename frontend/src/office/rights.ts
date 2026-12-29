import type { HelperRight, HelperRights } from '@/types/api'

/** What an office helper may do. Wages, other helpers and the society's details are never on this list. */
export const HELPER_RIGHTS: readonly HelperRight[] = ['homes', 'workers', 'report']
export const NO_RIGHTS: HelperRights = { homes: false, workers: false, report: false }
