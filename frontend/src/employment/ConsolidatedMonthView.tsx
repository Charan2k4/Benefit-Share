/** One month across every employment of the viewer: the answer first, then per household or worker. */
import { useState } from 'react'
import { StatusText } from '@/components/ui/Status'
import { Block, RowList, Section } from '@/components/ui/Section'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { RowLink } from '@/components/ui/RowLink'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { stillOpen, type Viewer } from '@/employment/job'
import { MoneyBreakdown, MoneyMessage, MonthSelect } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import type { ConsolidatedMonth, HouseholdMonthRow } from '@/types/api'
import { currentMonth, formatMoney, isPositive, recentMonths } from '@/utils/money'

interface Props {
  load: (month: string) => Promise<ConsolidatedMonth>
  /** Where each row links to, e.g. id => `/worker/work/${id}`. */
  linkFor: (employmentId: string) => string
  viewer: Viewer
  rowsTitle: string
  emptyTitle: string
  emptyHint: string
}

/** "Still to be paid: ₹4,000 of ₹12,000", or that the month is complete. */
export function RowStatus({ row, viewer }: { row: HouseholdMonthRow; viewer: Viewer }) {
  const { t, language } = useI18n()
  const { summary } = row
  if (!summary.salary_set) return <StatusText tone="warning">{t('money.salaryNotSet')}</StatusText>
  const open = stillOpen(summary, viewer)
  if (isPositive(open)) {
    return <StatusText tone="warning">{t(`money.${viewer}.rowLeft`, { amount: formatMoney(open, language), total: formatMoney(summary.due, language) })}</StatusText>
  }
  return <StatusText tone="success">{t(`money.${viewer}.rowDone`, { total: formatMoney(summary.due, language) })}</StatusText>
}

function MonthBody({ month, load, linkFor, viewer, rowsTitle, emptyTitle, emptyHint }: Props & { month: string }) {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(() => load(month))
  if (loading) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const rows = data.rows.filter((row) => row.summary.active)
  if (rows.length === 0) return <EmptyState title={emptyTitle} description={emptyHint} />
  const { totals } = data
  const allMonths = viewer === 'worker' ? totals.total_to_receive_all_months : totals.total_outstanding_all_months
  const olderMonths = Number(allMonths) - Number(stillOpen(totals, viewer))

  return (
    <div className="space-y-6">
      <Block>
        <MoneyMessage figures={data.totals} month={data.month} viewer={viewer} as="h2" />
        {olderMonths > 0 && <StatusText tone="warning" className="mt-2">{t(`money.${viewer}.olderMonths`, { amount: formatMoney(olderMonths, language) })}</StatusText>}
      </Block>
      <Section title={rowsTitle}>
        <RowList>
          {rows.map((row) => (
            <li key={row.employment_id}>
              <RowLink to={linkFor(row.employment_id)} title={row.household_name ?? row.counterpart_name}>
                <span className="block">{row.work_description}</span>
                <RowStatus row={row} viewer={viewer} />
              </RowLink>
            </li>
          ))}
        </RowList>
      </Section>
      <Disclosure title={t('money.howCounted')}>
        <MoneyBreakdown figures={data.totals} />
        <p className="mt-3 text-sm text-muted">{t('money.formula')}</p>
      </Disclosure>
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
