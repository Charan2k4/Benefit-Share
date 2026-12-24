import type { ReactNode } from 'react'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import type { WorkerCheck } from '@/types/api'
import { formatDate, todayIso } from '@/utils/money'

/** What a society checked and when. A cancelled check stays visible with its reason. */
export function CheckLines({ checks, action }: { checks: WorkerCheck[]; action?: (check: WorkerCheck) => ReactNode }) {
  const { t, language } = useI18n()
  return (
    <ul className="space-y-4">
      {checks.map((check) => {
        const over = check.valid_until !== null && check.valid_until < todayIso()
        return (
          <li key={check.id} className="border-l-4 border-sand-300 pl-3">
            <p className="font-medium">{t(`checks.kind.${check.kind}`)}</p>
            <p className="text-sm text-muted">{t('checks.on', { date: formatDate(check.checked_on, language) })}</p>
            {check.note && <p className="text-sm text-muted">{check.note}</p>}
            {check.voided_at ? (
              <StatusText>{t('checks.cancelled', { reason: check.void_reason ?? '' })}</StatusText>
            ) : (
              check.valid_until && (
                <StatusText tone={over ? 'error' : 'success'}>{t(over ? 'checks.over' : 'checks.until', { date: formatDate(check.valid_until, language) })}</StatusText>
              )
            )}
            {!check.voided_at && action?.(check)}
          </li>
        )
      })}
    </ul>
  )
}
