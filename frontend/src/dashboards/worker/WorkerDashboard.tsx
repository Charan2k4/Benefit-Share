import { ButtonLink } from '@/components/ui/Button'
import { Card, Section } from '@/components/ui/Card'
import { Spinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { MoneyMessage } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { AlertsSection } from '@/notifications/AlertsSection'
import { api } from '@/services/api'
import { firstName } from '@/utils/format'
import { WorkToday } from '@/workdays/WorkToday'

/**
 * Worker home, in the order that matters to a worker: what needs an answer,
 * how much money is coming, today's work, then the households. Details live on
 * their own pages (My Households, Earnings) and are not repeated here.
 */
export function WorkerDashboard() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(api.workerDashboard)

  // Only the first time: after starting or finishing work the page stays in place while it reloads.
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />

  const { profile, alerts, households, today, this_month: thisMonth, notifications, pending_requests: pendingRequests } = data

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('home.greeting', { name: firstName(profile.full_name) })} />

      <AlertsSection alerts={alerts} notifications={notifications} allPath="/worker/notifications" />

      {households.length > 0 && (
        <Section title={t('home.money')}>
          <Card>
            <MoneyMessage figures={thisMonth.totals} month={thisMonth.month} viewer="worker" />
            <TextLink to="/worker/earnings" className="mt-3">
              {t('home.seeEarnings')}
            </TextLink>
          </Card>
        </Section>
      )}

      {today.length > 0 && (
        <Section title={t('today.title')}>
          <WorkToday jobs={today} onChanged={reload} />
          <div className="flex flex-wrap gap-x-6">
            <TextLink to="/worker/leave">
              {t('leave.ask')}
            </TextLink>
            <TextLink to="/worker/calendar">
              {t('calendar.open')}
            </TextLink>
          </div>
        </Section>
      )}

      <Section title={t('home.households')}>
        {households.length > 0 ? (
          <Card>
            <p className="font-medium">{t('home.householdCount', { count: households.length })}</p>
            <TextLink to="/worker/work" className="mt-1">
              {t('home.seeHouseholds')}
            </TextLink>
          </Card>
        ) : (
          <Card>
            <p className="text-lg font-semibold">{pendingRequests > 0 ? t('home.waitingForHousehold') : t('worker.noHouseholds')}</p>
            <p className="mt-1 text-muted">{pendingRequests > 0 ? t('home.waitingForHouseholdHint') : t('worker.noHouseholdsHint')}</p>
            <ButtonLink to="/worker/work" size="lg" className="mt-4 w-full sm:w-auto">
              {pendingRequests > 0 ? t('home.seeHouseholds') : t('worker.connect')}
            </ButtonLink>
          </Card>
        )}
      </Section>
    </div>
  )
}
