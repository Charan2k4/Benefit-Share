/** Shared by the pages for workers who need help with papers and for volunteers. */
import { HELP_TIMES } from '@/assistance/options'
import { Alert } from '@/components/ui/Alert'
import type { TranslationKey } from '@/i18n'
import { useI18n } from '@/contexts/I18nContext'
import type { HelpTime } from '@/types/api'

/** "Bank account · Madhapur, Hyderabad" and the times below it. */
export function WhereAndWhen({ city, areas, times }: { city: string; areas: string[]; times: HelpTime[] }) {
  const { t } = useI18n()
  return (
    <div className="text-sm text-muted">
      <p>{[...areas, city].join(', ')}</p>
      <p>{times.length === 0 ? t('helpTime.any') : HELP_TIMES.filter((time) => times.includes(time)).map((time) => t(`helpTime.${time}`)).join(' · ')}</p>
    </div>
  )
}

/** Three short rules that protect workers and volunteers. */
export function Rules({ title, rules }: { title: string; rules: TranslationKey[] }) {
  const { t } = useI18n()
  return (
    <Alert tone="warning" title={title}>
      <ul className="list-disc space-y-1 pl-5">
        {rules.map((rule) => (
          <li key={rule}>{t(rule)}</li>
        ))}
      </ul>
    </Alert>
  )
}

/** Words of another person. */
export function Quote({ children }: { children: string }) {
  return <p className="whitespace-pre-line break-words rounded-lg bg-sand-50 p-3">{children}</p>
}
