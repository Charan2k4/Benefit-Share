/** One month across every employment of the viewer: totals first, then per household or worker. */
import { ChevronRight, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Card, SectionHeader } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { Amount, EmploymentBadge, MoneyBreakdown, MonthSelect, MonthTiles } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import type { ConsolidatedMonth } from '@/types/api'
import { currentMonth, formatMonth, recentMonths } from '@/utils/money'

interface Props {
  load: (month: string) => Promise<ConsolidatedMonth>
  /** Where each row links to, e.g. id => `/worker/work/${id}`. */
  linkFor: (employmentId: string) => string
  rowsTitle: string
  emptyTitle: string
  emptyHint: string
}

function MonthBody({ month, load, linkFor, rowsTitle, emptyTitle, emptyHint }: Props & { month: string }) {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(() => load(month))
  if (loading) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const rows = data.rows.filter((row) => row.summary.active)

  return (
    <div className="space-y-6">
      <MonthTiles figures={data.totals} />
      {Number(data.totals.total_outstanding_all_months) > Number(data.totals.outstanding) && (
        <Alert tone="warning">
          {t('money.totalOutstanding')}: <Amount value={data.totals.total_outstanding_all_months} className="font-bold" />
        </Alert>
      )}
      {rows.length === 0 ? (
        <EmptyState icon={<Wallet className="size-6" aria-hidden />} title={emptyTitle} description={emptyHint} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[2fr_3fr]">
          <Card>
            <SectionHeader title={formatMonth(data.month, language)} icon={<Wallet className="size-5" aria-hidden />} />
            <MoneyBreakdown figures={data.totals} />
            <p className="mt-3 text-xs text-muted">{t('money.formula')}</p>
          </Card>
          <section aria-labelledby="rows-heading" className="space-y-3">
            <h2 id="rows-heading" className="text-lg font-bold">
              {rowsTitle}
            </h2>
            <ul className="space-y-3">
              {rows.map((row) => (
                <li key={row.employment_id}>
                  <Link to={linkFor(row.employment_id)} className="block rounded-2xl border border-sand-200 bg-white p-4 shadow-sm hover:border-brand-500">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold">{row.household_name ?? row.counterpart_name}</p>
                        <p className="text-sm text-muted">{row.work_description}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {row.status === 'ended' && <EmploymentBadge status={row.status} />}
                        <ChevronRight className="size-5 text-muted" aria-hidden />
                      </div>
                    </div>
                    {row.summary.salary_set ? (
                      <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                        <div>
                          <dt className="text-muted">{t('money.due')}</dt>
                          <dd className="font-semibold">
                            <Amount value={row.summary.due} />
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted">{t('money.paid')}</dt>
                          <dd className="font-semibold">
                            <Amount value={(Number(row.summary.payments) + Number(row.summary.advance_deductions)).toFixed(2)} />
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted">{t('money.outstanding')}</dt>
                          <dd className={Number(row.summary.outstanding) > 0 ? 'font-bold text-marigold-800' : 'font-semibold'}>
                            <Amount value={row.summary.outstanding} />
                          </dd>
                        </div>
                      </dl>
                    ) : (
                      <p className="mt-3 text-sm font-medium text-marigold-800">{t('money.salaryNotSet')}</p>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  )
}

export function ConsolidatedMonthView(props: Props) {
  const [month, setMonth] = useState(currentMonth())
  return (
    <div className="space-y-5">
      <MonthSelect value={month} months={recentMonths(24)} onChange={setMonth} />
      {/* key: reload when the month changes */}
      <MonthBody key={month} month={month} {...props} />
    </div>
  )
}
