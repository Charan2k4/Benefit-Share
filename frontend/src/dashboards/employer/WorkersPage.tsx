import { Users } from 'lucide-react'
import { ButtonLink } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { ConsolidatedMonthView } from '@/employment/ConsolidatedMonthView'
import { EmploymentLink } from '@/employment/EmploymentLink'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'

/** Employer: everyone who works (or worked) in the household, and this month's salary. */
export function WorkersPage() {
  const { t } = useI18n()
  const { data: employments, error, loading, reload } = useAsync(api.employerEmployments)
  if (loading) return <Spinner />
  if (error || !employments) return <LoadError error={error!} onRetry={reload} />
  const current = employments.filter((e) => e.status === 'active')
  const earlier = employments.filter((e) => e.status !== 'active')

  return (
    <div className="space-y-6">
      <PageTitle title={t('workers.title')} subtitle={t('workers.subtitle')} />

      <Card>
        <SectionHeader title={t('workers.current')} icon={<Users className="size-5" aria-hidden />} />
        {current.length === 0 ? (
          <EmptyState
            icon={<Users className="size-6" aria-hidden />}
            title={t('workers.none')}
            description={t('workers.noneHint')}
            action={<ButtonLink to="/employer/requests">{t('nav.requests')}</ButtonLink>}
          />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {current.map((employment) => (
              <li key={employment.id}>
                <EmploymentLink employment={employment} to={`/employer/workers/${employment.id}`} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {employments.length > 0 && (
        <section aria-labelledby="month-totals" className="space-y-3">
          <h2 id="month-totals" className="text-xl font-bold">
            {t('workers.monthTotals')}
          </h2>
          <ConsolidatedMonthView
            load={api.employerSalaryOverview}
            linkFor={(id) => `/employer/workers/${id}`}
            rowsTitle={t('nav.workers')}
            emptyTitle={t('salary.noRecords')}
            emptyHint={t('salary.noRecordsHint')}
          />
        </section>
      )}

      {earlier.length > 0 && (
        <Card>
          <SectionHeader title={t('workers.ended')} />
          <ul className="grid gap-3 md:grid-cols-2">
            {earlier.map((employment) => (
              <li key={employment.id}>
                <EmploymentLink employment={employment} to={`/employer/workers/${employment.id}`} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
