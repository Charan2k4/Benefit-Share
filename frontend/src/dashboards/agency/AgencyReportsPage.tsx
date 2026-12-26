import { Download, Printer } from 'lucide-react'
import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/EmptyState'
import { Figure } from '@/components/ui/Figure'
import { RowList, Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { printPage } from '@/phone/phoneApp'
import { api } from '@/services/api'
import type { MonthlyPlacements } from '@/types/api'
import { addMonths, currentMonth, formatDate } from '@/utils/money'
import { MonthNav } from '@/workdays/MonthParts'

/** Rows instead of a table: they fit on a phone and look the same on paper. The spreadsheet has the columns. */
function PlacedRows({ report }: { report: MonthlyPlacements }) {
  const { t, language } = useI18n()
  return (
    <RowList>
      {report.placements.map((row) => {
        const start = formatDate(row.first_day, language)
        return (
          <li key={row.placement_id} className="flex items-start justify-between gap-4 py-3">
            <div className="min-w-0">
              <p className="font-semibold">{row.worker_name}</p>
              <p>{row.household}</p>
              <p className="text-sm text-muted">
                {row.last_day ? t('passport.fromTo', { start, end: formatDate(row.last_day, language) }) : t('passport.since', { date: start })}
                {row.stand_in && ` · ${t('agencyReport.standIn')}`}
              </p>
            </div>
            <p className="whitespace-nowrap font-semibold tabular-nums">{t('agencyReport.days', { count: row.days })}</p>
          </li>
        )
      })}
    </RowList>
  )
}

/** For the agency's own monthly bill: who was placed where, and for how many days. No wages. */
export function AgencyReportsPage() {
  const { t } = useI18n()
  const [month, setMonth] = useState(currentMonth())
  const { data, error, loading, reload } = useAsync(() => api.agencyMonth(month))
  const download = useSubmit()
  const change = (next: string) => {
    setMonth(next)
    reload()
  }
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('nav.reports')} subtitle={t('agencyReport.hint')} />
      <MonthNav month={month} first={addMonths(currentMonth(), -24)} last={currentMonth()} onChange={change} />
      <div className={loading ? 'space-y-8 opacity-50' : 'space-y-8'} aria-busy={loading}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Figure label={t('agencyReport.workers')} value={data.workers} />
          <Figure label={t('agencyReport.households')} value={data.households} />
          <Figure label={t('agencyReport.started')} value={data.started} />
          <Figure label={t('agencyReport.ended')} value={data.ended} />
        </div>
        <Section title={t('agencyReport.list')}>
          {data.placements.length === 0 ? <EmptyState title={t('agencyReport.none')} /> : <PlacedRows report={data} />}
        </Section>
      </div>
      <p className="font-medium">{t('agencyReport.noWages')}</p>
      <p className="text-sm text-muted">{t('agencyReport.daysHint')}</p>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap print:hidden">
        <Button onClick={() => void printPage()} icon={<Printer className="size-5" aria-hidden />}>
          {t('common.print')}
        </Button>
        <Button
          variant="secondary"
          loading={download.busy}
          onClick={() => void download.run(async () => (await api.downloadAgencyMonth(month), true))}
          icon={<Download className="size-5" aria-hidden />}
        >
          {t('common.downloadCsv')}
        </Button>
      </div>
      {download.error && <Alert tone="error">{download.error}</Alert>}
    </div>
  )
}
