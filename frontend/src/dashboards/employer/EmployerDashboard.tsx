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
import { StaffToday } from '@/workdays/WorkToday'

/** Employer home: what needs an answer, who comes today, salary for the month, then the workers. */
export function EmployerDashboard() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(api.employerDashboard)

  if (loading) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />

  const { profile, alerts, connected_workers: workers, today, this_month: thisMonth, notifications } = data

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('home.greeting', { name: firstName(profile.full_name) })} />

      <AlertsSection alerts={alerts} notifications={notifications} allPath="/employer/notifications" />

      {workers.length > 0 ? (
        <>
          <StaffToday jobs={today} />
          <Section title={t('home.salary')}>
            <Card>
              <MoneyMessage figures={thisMonth.totals} month={thisMonth.month} viewer="employer" />
              <ButtonLink to="/employer/workers" size="lg" className="mt-4 w-full sm:w-auto">
                {t('employer.recordPayment')}
              </ButtonLink>
            </Card>
          </Section>
          <Section title={t('home.workers')}>
            <Card>
              <p className="font-medium">{t('home.workerCount', { count: workers.length })}</p>
              <TextLink to="/employer/workers" className="mt-1">
                {t('home.seeWorkers')}
              </TextLink>
            </Card>
          </Section>
        </>
      ) : (
        <Section title={t('home.workers')}>
          <Card>
            <p className="text-lg font-semibold">{t('workers.none')}</p>
            <p className="mt-1 text-muted">{t('workers.noneHint')}</p>
            <ButtonLink to="/employer/requests" size="lg" className="mt-4 w-full sm:w-auto">
              {t('employer.addWorker')}
            </ButtonLink>
          </Card>
        </Section>
      )}
    </div>
  )
}
