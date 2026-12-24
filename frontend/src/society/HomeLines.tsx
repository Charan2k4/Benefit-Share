import type { ReactNode } from 'react'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import type { WorkerHome } from '@/types/api'
import { formatDate } from '@/utils/money'

/** The homes a society knows for a worker. The worker sees the same as the society. */
export function HomeLines({ homes, action }: { homes: WorkerHome[]; action: (home: WorkerHome) => ReactNode }) {
  const { t, language } = useI18n()
  return (
    <ul className="space-y-4">
      {homes.map((home) => (
        <li key={home.id} className="border-l-4 border-sand-300 pl-3">
          <p className="font-medium">{home.household}</p>
          {home.place && <p className="text-sm text-muted">{home.place}</p>}
          <StatusText tone={home.status === 'confirmed' ? 'success' : 'warning'}>
            {t(`workHome.${home.status}`, { date: formatDate(home.confirmed_at, language) })}
          </StatusText>
          {action(home)}
        </li>
      ))}
    </ul>
  )
}
