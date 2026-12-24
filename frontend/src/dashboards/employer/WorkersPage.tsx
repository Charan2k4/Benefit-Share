import { ButtonLink } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { AgencyPlacements } from '@/dashboards/employer/AgencyPlacements'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { ConsolidatedMonthView } from '@/employment/ConsolidatedMonthView'
import { EmploymentLink } from '@/employment/EmploymentLink'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'

const loadWorkers = () => Promise.all([api.employerEmployments(), api.employerPlacements()])

/** Employer: everyone who works (or worked) in the household, and the month's salary. */
export function WorkersPage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(loadWorkers)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [employments, placements] = data
  const current = employments.filter((e) => e.status === 'active')
  const earlier = employments.filter((e) => e.status !== 'active')

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('workers.title')} />

      {current.length === 0 ? (
        <EmptyState
          title={t('workers.none')}
          description={t('workers.noneHint')}
          action={<ButtonLink to="/employer/requests">{t('employer.addWorker')}</ButtonLink>}
        />
      ) : (
        <RowList>
          {current.map((employment) => (
            <li key={employment.id}>
              <EmploymentLink employment={employment} to={`/employer/workers/${employment.id}`} />
            </li>
          ))}
        </RowList>
      )}

      <AgencyPlacements placements={placements} onChange={reload} />

      {employments.length > 0 && (
        <Section title={t('workers.monthTotals')}>
          <ConsolidatedMonthView
            load={api.employerSalaryOverview}
            linkFor={(id) => `/employer/workers/${id}`}
            viewer="employer"
            rowsTitle={t('workers.byWorker')}
            emptyTitle={t('salary.noRecords')}
            emptyHint={t('salary.noRecordsHint')}
          />
        </Section>
      )}

      {earlier.length > 0 && (
        <Section title={t('workers.ended')}>
          <RowList>
            {earlier.map((employment) => (
              <li key={employment.id}>
                <EmploymentLink employment={employment} to={`/employer/workers/${employment.id}`} />
              </li>
            ))}
          </RowList>
        </Section>
      )}
    </div>
  )
}
