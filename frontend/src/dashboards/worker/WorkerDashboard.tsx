import { ButtonLink } from '@/components/ui/Button'
import { RowLink } from '@/components/ui/RowLink'
import { Panel, RowList, Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { RowStatus } from '@/employment/ConsolidatedMonthView'
import { useAsync } from '@/hooks/useAsync'
import { AlertsSection, RecentMessages } from '@/notifications/AlertsSection'
import { api } from '@/services/api'
import type { ConsolidatedMonth, NextWorkday, WorkerDashboardData } from '@/types/api'
import { firstName } from '@/utils/format'
import { formatMoney, formatMonth, formatTime, formatWeekday, isPositive, todayIso } from '@/utils/money'
import { WorkToday } from '@/workdays/WorkToday'

function FigureRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? 'flex items-baseline justify-between gap-3 border-t border-sand-300 pt-3' : 'flex items-baseline justify-between gap-3'}>
      <dt className={strong ? 'font-semibold' : 'text-muted'}>{label}</dt>
      <dd className={strong ? 'whitespace-nowrap text-3xl font-semibold tabular-nums text-brand-700' : 'whitespace-nowrap font-semibold tabular-nums'}>{value}</dd>
    </div>
  )
}

/** "Mon, 28 Dec, 8:00 am" and the home, or that it is today. */
function NextDay({ next }: { next: NextWorkday }) {
  const { t, language } = useI18n()
  const [first] = next.visits
  const day = next.day === todayIso() ? t('home.today') : formatWeekday(next.day, language)
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-sand-300 pt-3">
      <p className="text-muted">{t('home.next')}</p>
      <p className="text-right">
        <span className="block font-semibold">
          {day}, {formatTime(first.start_time, language)}
        </span>
        {first.name}
      </p>
    </div>
  )
}

/**
 * The first questions of every worker: how much was agreed, how much arrived,
 * how much is still to come. The lines always add up. A payment counts as
 * received only after the worker confirmed it.
 */
function MoneyFigures({ month }: { month: ConsolidatedMonth }) {
  const { t, language } = useI18n()
  const { totals } = month
  const money = (value: string | number) => formatMoney(value, language)
  const changes = Number(totals.due) - Number(totals.agreed_salary)
  const older = Number(totals.total_to_receive_all_months) - Number(totals.to_receive)
  return (
    <>
      <dl className="space-y-2">
        <FigureRow label={t('home.agreed', { month: formatMonth(month.month, language) })} value={money(totals.agreed_salary)} />
        {changes !== 0 && <FigureRow label={t('home.changes')} value={`${changes > 0 ? '+ ' : '− '}${money(Math.abs(changes))}`} />}
        {isPositive(totals.advance_deductions) && <FigureRow label={t('money.deducted')} value={`− ${money(totals.advance_deductions)}`} />}
        <FigureRow label={t('home.received')} value={money(totals.confirmed)} />
        <FigureRow strong label={t('home.toCome')} value={money(totals.to_receive)} />
      </dl>
      {isPositive(totals.waiting) && <p className="font-medium text-terracotta-800">{t('money.worker.waiting', { amount: money(totals.waiting) })}</p>}
      {older > 0 && <p>{t('money.worker.olderMonths', { amount: money(older) })}</p>}
    </>
  )
}

function Households({ data }: { data: WorkerDashboardData }) {
  const { t } = useI18n()
  const { households, this_month: month } = data
  return (
    <Section title={t('home.households')}>
      <RowList>
        {households.map((job) => {
          const money = month.rows.find((row) => row.employment_id === job.id)
          return (
            <li key={job.id}>
              <RowLink to={`/worker/work/${job.id}`} title={job.employer?.household_name ?? job.employer?.full_name}>
                <span className="block">{job.work_description}</span>
                {/* With one home the amounts are the ones at the top of the page. */}
                {money && households.length > 1 && <RowStatus row={money} viewer="worker" />}
              </RowLink>
            </li>
          )
        })}
      </RowList>
    </Section>
  )
}

/** Nothing here yet: one sentence and one button. */
function FirstStep({ waiting }: { waiting: boolean }) {
  const { t } = useI18n()
  return (
    <Panel>
      <p className="text-lg font-semibold">{t(waiting ? 'home.waitingForHousehold' : 'worker.noHouseholds')}</p>
      <p className="mt-1 text-muted">{t(waiting ? 'home.waitingForHouseholdHint' : 'worker.noHouseholdsHint')}</p>
      <ButtonLink to="/worker/work" size="lg" className="mt-4 w-full sm:w-auto">
        {t(waiting ? 'home.seeHouseholds' : 'worker.connect')}
      </ButtonLink>
    </Panel>
  )
}

/**
 * Worker home, in the order that matters to a worker: the money, what to do,
 * today's work, the next work day, the homes, and what happened lately.
 */
export function WorkerDashboard() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(api.workerDashboard)

  // Only the first time: after starting or finishing work the page stays in place while it reloads.
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />

  const { profile, alerts, households, today, next_workday: next, this_month: thisMonth, notifications, pending_requests: pendingRequests } = data
  const hasMoney = thisMonth.rows.some((row) => row.summary.active) || isPositive(thisMonth.totals.total_to_receive_all_months)

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('home.greeting', { name: firstName(profile.full_name) })} subtitle={t('home.workerHint')} />

      {households.length === 0 && <FirstStep waiting={pendingRequests > 0} />}
      {(hasMoney || next) && (
        <Panel className="space-y-3">
          {hasMoney && <MoneyFigures month={thisMonth} />}
          {next && <NextDay next={next} />}
          {hasMoney && (
            <div>
              <p className="text-sm text-muted">{t('home.moneyNote')}</p>
              <TextLink to="/worker/earnings">{t('home.seeEarnings')}</TextLink>
            </div>
          )}
        </Panel>
      )}

      <AlertsSection title={t('home.todo')} alerts={alerts} />

      {today.length > 0 && (
        <Section title={t('today.title')}>
          <WorkToday jobs={today} onChanged={reload} />
        </Section>
      )}

      {households.length > 0 && (
        <div className="flex flex-wrap gap-x-6">
          <TextLink to="/worker/leave">{t('leave.ask')}</TextLink>
          <TextLink to="/worker/calendar">{t('calendar.open')}</TextLink>
        </div>
      )}

      {households.length > 0 && <Households data={data} />}
      <RecentMessages notifications={notifications} allPath="/worker/notifications" />
    </div>
  )
}
