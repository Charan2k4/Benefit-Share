import { useOutletContext } from 'react-router-dom'
import type { OfficeHome } from '@/types/api'

export interface Office {
  home: OfficeHome
  reload: () => void
}

/** What the office helper may do, for the pages below OfficeLayout. */
export const useOffice = () => useOutletContext<Office>()
