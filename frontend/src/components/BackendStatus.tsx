import { useEffect, useState } from 'react'
import { useI18n } from '@/contexts/I18nContext'
import { api } from '@/services/api'

/** Says so when the server cannot be reached. Silent when all is well. */
export function BackendStatus() {
  const { t } = useI18n()
  const [offline, setOffline] = useState(false)

  useEffect(() => {
    let active = true
    api
      .health()
      .then(() => active && setOffline(false))
      .catch(() => active && setOffline(true))
    return () => {
      active = false
    }
  }, [])

  return (
    <p role="status" className="px-4 text-center text-sm font-medium text-red-800">
      {offline ? t('status.offline') : null}
    </p>
  )
}
