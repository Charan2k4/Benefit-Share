import { useEffect } from 'react'
import { ConnectionBanner } from '@/components/StatusBanners'
import { api } from '@/services/api'

/** Pages without a login: wakes the server up, and says so when it cannot be reached. Silent when all is well. */
export function BackendStatus() {
  useEffect(() => {
    // A failed request already tells the connection store.
    api.health().catch(() => undefined)
  }, [])
  return <ConnectionBanner />
}
