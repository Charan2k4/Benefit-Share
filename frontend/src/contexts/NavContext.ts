import { createContext, useContext } from 'react'
import { useLocation } from 'react-router-dom'

interface Navigation {
  /** Home of this role. */
  home: string
  /** The pages in the bottom bar. They need no Back button. */
  main: readonly string[]
}

export const NavContext = createContext<Navigation | null>(null)

/** Every page outside the main menu has a way back. A page that does not name its own goes back to Home. */
export function useWayBack(own?: string): string | undefined {
  const navigation = useContext(NavContext)
  const { pathname } = useLocation()
  if (own) return own
  return navigation && !navigation.main.includes(pathname) ? navigation.home : undefined
}
