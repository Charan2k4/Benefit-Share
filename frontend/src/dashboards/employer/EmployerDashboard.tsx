import { ButtonLink } from '@/components/ui/Button'
import { Figure } from '@/components/ui/Figure'
import { Panel, Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { MoneyMessage } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { AlertsSection, RecentMessages } from '@/notifications/AlertsSection'
import { api } from '@/services/api'
import { firstName } from '@/utils/format'
import { formatMoney, isPositive } from '@/utils/money'
import { StaffToday } from '@/workdays/WorkToday'

/**
 * Employer home. First "Needs you today": the money still to pay this month and
 * everything that waits for an answer. All of it is counted from real records.
 */
export function EmployerDashboard() {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(api.employerDashboard)

  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />

  const { profile, alerts, connected_workers: workers, today, this_month: month, notifications } = data
  const { totals } = month
  const toPay = month.rows.filter((row) => isPositive(row.total_outstanding)).length
  const older = Number(totals.total_outstanding_all_months) - Number(totals.outstanding)
  const hasMoney = month.rows.some((row) => row.summary.active) || older > 0

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('home.greeting', { name: firstName(profile.full_name) })} />

      {workers.length === 0 && !hasMoney && (
        <Panel>
          <p className="text-lg font-semibold">{t('workers.none')}</p>
          <p className="mt-1 text-muted">{t('workers.noneHint')}</p>
          <ButtonLink to="/employer/requests" size="lg" className="mt-4 w-full sm:w-auto">
            {t('employer.addWorker')}
          </ButtonLink>
        </Panel>
      )}

      <AlertsSection title={t('home.needsYou')} alerts={alerts}>
        {hasMoney && (
          <li>
            <Panel>
              <MoneyMessage figures={totals} month={month.month} viewer="employer" />
              {older > 0 && <p className="mt-1">{t('money.employer.olderMonths', { amount: formatMoney(older, language) })}</p>}
              <ButtonLink to="/employer/workers" variant={toPay > 0 ? 'primary' : 'secondary'} size="lg" className="mt-4 w-full sm:w-auto">
                {t(toPay > 0 ? 'employer.recordPayment' : 'home.seeWorkers')}
              </ButtonLink>
            </Panel>
          </li>
        )}
      </AlertsSection>

      {workers.length > 0 && (
        <>
          <StaffToday jobs={today} />
          <Section title={t('home.numbers')}>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <Figure label={t('home.count.workers')} value={workers.length} />
              <Figure label={t('home.count.toPay')} value={toPay} />
              <Figure label={t('home.count.days')} value={data.days_confirmed} hint={t('home.count.daysHint')} />
              <Figure label={t('home.count.requests')} value={data.pending_requests} />
              <Figure label={t('home.count.leave')} value={data.leave_requests} />
              <Figure label={t('home.count.letters')} value={data.letters_to_create} />
            </div>
            <TextLink to="/employer/numbers">{t('numbers.title')}</TextLink>
          </Section>
        </>
      )}
      <RecentMessages notifications={notifications} allPath="/employer/notifications" />
    </div>
  )
}
