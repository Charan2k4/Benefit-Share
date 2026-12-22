import { Alert } from '@/components/ui/Alert'
import { useI18n } from '@/contexts/I18nContext'
import type { DashboardAlert } from '@/types/api'

/** Dashboard alerts arrive as codes from the API and are translated here. */
export function AlertList({ alerts }: { alerts: DashboardAlert[] }) {
  const { tMaybe } = useI18n()
  if (alerts.length === 0) return null
  return (
    <ul className="space-y-3">
      {alerts.map((alert) => (
        <li key={alert.code}>
          <Alert tone={alert.level} title={tMaybe(`alerts.${alert.code}.title`, alert.code)}>
            {tMaybe(`alerts.${alert.code}.body`, '')}
          </Alert>
        </li>
      ))}
    </ul>
  )
}
