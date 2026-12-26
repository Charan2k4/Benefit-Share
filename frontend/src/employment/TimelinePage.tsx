import { useLocation, useParams } from 'react-router-dom'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import type { TranslationKey } from '@/i18n'
import { api } from '@/services/api'
import type { TimelineEntry } from '@/types/api'
import { formatDate, formatDateTime, formatMoney, formatMonth } from '@/utils/money'

/** The sentence for one step. Values are dates, amounts or words, depending on the kind of step. */
function useStepText() {
  const { t, tMaybe, language } = useI18n()
  return (entry: TimelineEntry) => {
    const vars: Record<string, string> = {}
    for (const [key, raw] of Object.entries(entry.params)) {
      const value = raw === null ? null : String(raw)
      const isDate = key.endsWith('_date') || (key.endsWith('_value') && entry.kind.endsWith('_date'))
      if (value === null) vars[key] = t('timeline.none')
      else if (key === 'amount') vars[key] = formatMoney(value, language)
      else if (key === 'month') vars[key] = formatMonth(value, language)
      else if (key === 'topic') vars[key] = t(`question.topic.${value}` as TranslationKey)
      else vars[key] = isDate ? formatDate(value, language) : value
    }
    return tMaybe(`timeline.${entry.kind}`, t('timeline.other'), vars)
  }
}

/** Everything that happened with one job, newest first. Both sides see the same page. */
export function TimelinePage() {
  const { id = '' } = useParams()
  const { t, language } = useI18n()
  const { pathname } = useLocation()
  const text = useStepText()
  const { data, error, reload } = useAsync(() => api.timeline(id))
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Spinner />
  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('timeline.title')} subtitle={t('timeline.hint')} backTo={pathname.replace(/\/history$/, '')} />
      <ol className="space-y-5 border-l-2 border-sand-300 pl-5">
        {data.map((entry, index) => (
          <li key={`${entry.kind}-${entry.at}-${index}`} className="relative">
            <span aria-hidden className="absolute -left-[1.7rem] top-1.5 size-3 rounded-full bg-brand-700" />
            <p className="font-medium">{text(entry)}</p>
            {entry.params.note && <p>“{entry.params.note}”</p>}
            <p className="text-sm text-muted">
              {formatDateTime(entry.at, language)}
              {entry.by && ` · ${t(`timeline.by.${entry.by}`)}`}
            </p>
          </li>
        ))}
      </ol>
    </div>
  )
}
