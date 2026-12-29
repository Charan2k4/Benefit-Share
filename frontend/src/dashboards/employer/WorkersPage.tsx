import { ButtonLink } from '@/components/ui/Button'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { RowList, Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { AgencyPlacements } from '@/dashboards/employer/AgencyPlacements'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { ConsolidatedMonthView } from '@/employment/ConsolidatedMonthView'
import { EmploymentLink } from '@/employment/EmploymentLink'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'
import type { HouseholdMonthRow } from '@/types/api'
import { currentMonth, formatMoney, isPositive } from '@/utils/money'

const loadWorkers = () => Promise.all([api.employerEmployments(), api.employerPlacements(), api.employerSalaryOverview(currentMonth())])

/** What the household owes this worker, from all months together. */
function Owed({ row }: { row: HouseholdMonthRow | undefined }) {
  const { t, language } = useI18n()
  if (!row) return null
  if (isPositive(row.total_outstanding)) {
    return <StatusText tone="warning">{t('workers.owed', { amount: formatMoney(row.total_outstanding, language) })}</StatusText>
  }
  if (!row.summary.salary_set) return <StatusText tone="warning">{t('money.salaryNotSet')}</StatusText>
  return <StatusText tone="success">{t('workers.nothingOwed')}</StatusText>
}

/** Employer: everyone who works (or worked) in the household, and what is owed to each. */
export function WorkersPage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(loadWorkers)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [employments, placements, month] = data
  const moneyOf = (id: string) => month.rows.find((row) => row.employment_id === id)
  const current = employments.filter((e) => e.status === 'active')
  const earlier = employments.filter((e) => e.status !== 'active')

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('workers.title')} subtitle={t('workers.hint')} />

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
              <EmploymentLink employment={employment} to={`/employer/workers/${employment.id}`}>
                <Owed row={moneyOf(employment.id)} />
              </EmploymentLink>
            </li>
          ))}
        </RowList>
      )}

      <AgencyPlacements placements={placements} onChange={reload} />

      {employments.length > 0 && (
        <Disclosure title={t('workers.monthTotals')}>
          <ConsolidatedMonthView
            load={api.employerSalaryOverview}
            linkFor={(id) => `/employer/workers/${id}`}
            viewer="employer"
            rowsTitle={t('workers.byWorker')}
            emptyTitle={t('salary.noRecords')}
            emptyHint={t('salary.noRecordsHint')}
          />
        </Disclosure>
      )}

      {earlier.length > 0 && (
        <Section title={t('workers.ended')}>
          <RowList>
            {earlier.map((employment) => (
              <li key={employment.id}>
                <EmploymentLink employment={employment} to={`/employer/workers/${employment.id}`}>
                  {isPositive(moneyOf(employment.id)?.total_outstanding) && <Owed row={moneyOf(employment.id)} />}
                </EmploymentLink>
              </li>
            ))}
          </RowList>
        </Section>
      )}
    </div>
  )
}
