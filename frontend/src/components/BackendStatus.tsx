import { useEffect, useState } from 'react'
import { useI18n } from '@/contexts/I18nContext'
import { api } from '@/services/api'
import { cn } from '@/utils/cn'

/** Small indicator proving the frontend can reach the backend (GET /health). */
export function BackendStatus() {
  const { t } = useI18n()
  const [state, setState] = useState<'checking' | 'online' | 'offline'>('checking')

  useEffect(() => {
    let active = true
    api
      .health()
      .then(() => active && setState('online'))
      .catch(() => active && setState('offline'))
    return () => {
      active = false
    }
  }, [])

  return (
    <p className="inline-flex items-center gap-2 text-xs text-muted" role="status">
      <span
        className={cn(
          'size-2 rounded-full',
          state === 'online' && 'bg-emerald-500',
          state === 'offline' && 'bg-red-500',
          state === 'checking' && 'bg-sand-300',
        )}
        aria-hidden
      />
      {t(`status.${state}`)}
    </p>
  )
}
