import { EmptyState } from '@/components/ui/EmptyState'
import { Figure } from '@/components/ui/Figure'
import { Spinner } from '@/components/ui/Spinner'
import { useAuth } from '@/contexts/AuthContext'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'
import { formatDate } from '@/utils/money'
import { profilePath } from '@/utils/roles'

/** What this person has done so far. The server counts real records; nothing is estimated. */
export function NumbersPage() {
  const { t, tMaybe, language } = useI18n()
  const { role } = useAuth()
  const { data, error, reload } = useAsync(api.numbers)
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Spinner />
  const counted = data.items.filter((item) => item.count > 0)
  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('numbers.title')} subtitle={t('numbers.subtitle', { date: formatDate(data.since, language) })} backTo={role ? profilePath(role) : undefined} />
      {counted.length === 0 ? (
        <EmptyState title={t('numbers.none')} description={t('numbers.noneHint')} />
      ) : (
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {counted.map((item) => (
            <Figure key={item.code} label={tMaybe(`numbers.${item.code}`)} value={item.count.toLocaleString(language === 'hi' ? 'hi-IN' : 'en-IN')} />
          ))}
        </div>
      )}
    </div>
  )
}
