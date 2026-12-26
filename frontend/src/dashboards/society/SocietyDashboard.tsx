import { RowList, Section } from '@/components/ui/Section'
import { Figure } from '@/components/ui/Figure'
import { RowLink } from '@/components/ui/RowLink'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { AlertsSection, RecentMessages } from '@/notifications/AlertsSection'
import { api } from '@/services/api'
import { formatDate } from '@/utils/money'

/** Society home: what needs an answer, checks that end soon, then four numbers. Nothing about money comes from the API. */
export function SocietyDashboard() {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(api.societyDashboard)

  if (loading) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />

  const { society, stats, alerts, ending_checks: endingChecks, notifications } = data

  return (
    <div className="max-w-4xl space-y-8">
      <PageTitle title={society.society_name} subtitle={[society.address, society.city, society.state].filter(Boolean).join(', ')} />
      <AlertsSection title={t('home.nextActions')} alerts={alerts} />

      {endingChecks.length > 0 && (
        <Section title={t('societyHome.endingChecks')} description={t('societyHome.endingChecksHint')}>
          <RowList>
            {endingChecks.map((check) => (
              <li key={check.worker_id}>
                <RowLink to={`/society/workers/${check.worker_id}`} title={check.worker}>
                  <StatusText tone={check.expired ? 'error' : 'warning'}>
                    {t(check.expired ? 'checks.over' : 'checks.until', { date: formatDate(check.valid_until, language) })}
                  </StatusText>
                </RowLink>
              </li>
            ))}
          </RowList>
        </Section>
      )}

      <Section title={t('societyHome.numbers')}>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Figure label={t('societyHome.homes')} value={stats.homes} />
          <Figure label={t('societyHome.inHomes')} value={stats.workers_in_homes} />
          <Figure label={t('societyHome.onList')} value={stats.workers + stats.staff} />
          <Figure label={t('societyWorkers.staff')} value={stats.staff} />
        </div>
        <TextLink to="/society/report">{t('societyHome.report')}</TextLink>
      </Section>

      <RecentMessages notifications={notifications} allPath="/society/notifications" />
      <p className="text-sm text-muted">{t('societyHome.privacy')}</p>
    </div>
  )
}
