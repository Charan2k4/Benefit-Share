import { RowList, Section } from '@/components/ui/Card'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { plainNumber } from '@/employment/schedule'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'
import type { EmploymentSummary } from '@/types/api'
import { formatMoney } from '@/utils/money'

/** Which home pays more for one hour? Only a comparison: it changes nothing. */
export function HourlyPay() {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(api.workerEmployments)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const rows = data.filter((e) => e.status === 'active').sort((a, b) => Number(b.hourly_pay ?? -1) - Number(a.hourly_pay ?? -1))
  if (rows.length === 0) return null

  const sum = (e: EmploymentSummary) => {
    if (!e.current_salary) return t('hourly.noSalary')
    if (!e.schedule) return t('hourly.noTimes')
    return t('hourly.sum', { salary: formatMoney(e.current_salary, language), hours: plainNumber(e.schedule.hours_per_month) })
  }

  return (
    <Section title={t('hourly.title')} description={t('hourly.hint')}>
      <RowList>
        {rows.map((employment) => (
          <li key={employment.id} className="py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="font-semibold">{employment.employer?.household_name ?? employment.employer?.full_name}</p>
              {employment.hourly_pay && <p className="font-bold">{t('hourly.value', { amount: formatMoney(employment.hourly_pay, language) })}</p>}
            </div>
            <p className="text-sm text-muted">{sum(employment)}</p>
          </li>
        ))}
      </RowList>
    </Section>
  )
}
