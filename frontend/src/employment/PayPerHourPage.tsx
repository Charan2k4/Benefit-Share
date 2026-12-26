import { EmptyState } from '@/components/ui/EmptyState'
import { Block, RowList } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { plainNumber } from '@/employment/schedule'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'
import type { EmploymentSummary } from '@/types/api'
import { formatMoney } from '@/utils/money'

/** Which home pays more for one hour? Only a comparison: nothing can be changed here. */
export function PayPerHourPage() {
  const { t, language } = useI18n()
  const { data, error, reload } = useAsync(api.workerEmployments)
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Spinner />
  const rows = data.filter((e) => e.status === 'active').sort((a, b) => Number(b.hourly_pay ?? -1) - Number(a.hourly_pay ?? -1))

  const sum = (e: EmploymentSummary) => {
    if (!e.current_salary) return t('hourly.noSalary')
    if (!e.schedule) return t('hourly.noTimes')
    return t('hourly.sum', { salary: formatMoney(e.current_salary, language), hours: plainNumber(e.schedule.hours_per_month) })
  }

  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('hourly.title')} subtitle={t('hourly.hint')} backTo="/worker/earnings" />
      {rows.length === 0 ? (
        <EmptyState title={t('worker.noHouseholds')} description={t('worker.noHouseholdsHint')} />
      ) : (
        <RowList>
          {rows.map((employment) => (
            <li key={employment.id} className="py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className="font-semibold">{employment.employer?.household_name ?? employment.employer?.full_name}</p>
                {employment.hourly_pay && <p className="text-lg font-semibold">{t('hourly.value', { amount: formatMoney(employment.hourly_pay, language) })}</p>}
              </div>
              <p className="text-sm text-muted">{sum(employment)}</p>
            </li>
          ))}
        </RowList>
      )}
      <Block>
        <h2 className="text-lg font-semibold">{t('hourly.howTitle')}</h2>
        <p className="mt-1">{t('hourly.how')}</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-muted">
          <li>{t('hourly.limit1')}</li>
          <li>{t('hourly.limit2')}</li>
          <li>{t('hourly.limit3')}</li>
        </ul>
      </Block>
    </div>
  )
}
