import { Download, Printer } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Section } from '@/components/ui/Card'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { printPage } from '@/phone/phoneApp'
import { api } from '@/services/api'
import type { SocietyReport } from '@/types/api'
import { addMonths, currentMonth } from '@/utils/money'
import { MonthNav } from '@/workdays/MonthParts'

type Line = [label: string, value: number]

function Lines({ rows }: { rows: Line[] }) {
  return (
    <dl className="divide-y divide-sand-200 rounded-2xl border border-sand-200 bg-white px-4 shadow-sm sm:px-5 print:border-0 print:px-0 print:shadow-none">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-4 py-3">
          <dt>{label}</dt>
          <dd className="text-lg font-bold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Numbers({ report }: { report: SocietyReport }) {
  const { t } = useI18n()
  const { homes, workers, buildings, staff } = report
  const section = (title: string, rows: Line[], extra?: ReactNode) => (
    <Section title={title}>
      <Lines rows={rows} />
      {extra}
    </Section>
  )
  const police: Line[] = [
    [t('report.policeValid'), workers.police_valid],
    [t('report.policeEndsSoon'), workers.police_ends_soon],
    [t('report.policeExpired'), workers.police_expired],
    [t('report.policeMissing'), workers.police_missing],
  ]
  return (
    <>
      {section(t('report.thisMonth'), [
        [t('report.homesJoined'), homes.joined],
        [t('report.homesLeft'), homes.left],
        [t('report.workersJoined'), workers.joined],
        [t('report.workersLeft'), workers.left],
      ])}
      {section(t('report.today'), [
        [t('societyHome.homes'), homes.confirmed],
        [t('societyWorkers.homeWorkers'), workers.on_list - workers.staff],
        [t('societyWorkers.staff'), workers.staff],
      ])}
      {staff.length > 0 && section(t('report.staff'), staff.map((job): Line => [job.job_title, job.people]))}
      {buildings.length > 0 && (
        <Section title={t('buildings.title')}>
          <ul className="divide-y divide-sand-200 rounded-2xl border border-sand-200 bg-white px-4 shadow-sm sm:px-5 print:border-0 print:px-0 print:shadow-none">
            {buildings.map((building) => (
              <li key={building.name ?? ''} className="py-3">
                <p className="font-semibold">{building.name ?? t('homes.noBuilding')}</p>
                <p className="text-sm text-muted">
                  {t('buildings.homes', { count: building.homes })} · {t('homes.workers', { count: building.workers })}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {section(t('checks.title'), [[t('report.identityChecked'), workers.identity_checked], [t('report.identityMissing'), workers.identity_missing], ...police])}
    </>
  )
}

/** Numbers for a meeting of the society, and its lists for a spreadsheet. Nothing about money. */
export function SocietyReportPage() {
  const { t } = useI18n()
  const [month, setMonth] = useState(currentMonth())
  const { data, error, loading, reload } = useAsync(() => api.societyReport(month))
  const download = useSubmit()
  const save = (list: 'workers' | 'households') => void download.run(async () => (await api.downloadSocietyList(list), true))
  const change = (next: string) => {
    if (next > currentMonth() || next < addMonths(currentMonth(), -24)) return
    setMonth(next)
    reload()
  }
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('report.title')} backTo="/society/dashboard" />
      <MonthNav month={month} onChange={change} />
      <div className={loading ? 'space-y-8 opacity-50' : 'space-y-8'} aria-busy={loading}>
        <Numbers report={data} />
      </div>
      <p className="text-sm text-muted">{t('societyHome.privacy')}</p>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap print:hidden">
        <Button onClick={() => void printPage()} icon={<Printer className="size-5" aria-hidden />}>
          {t('common.print')}
        </Button>
        <Button variant="secondary" onClick={() => save('workers')} disabled={download.busy} icon={<Download className="size-5" aria-hidden />}>
          {t('report.workersFile')}
        </Button>
        <Button variant="secondary" onClick={() => save('households')} disabled={download.busy} icon={<Download className="size-5" aria-hidden />}>
          {t('report.homesFile')}
        </Button>
      </div>
      {download.error && <Alert tone="error">{download.error}</Alert>}
    </div>
  )
}
