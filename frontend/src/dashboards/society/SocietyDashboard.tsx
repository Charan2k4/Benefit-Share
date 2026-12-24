import { Section } from '@/components/ui/Card'
import { Figure } from '@/components/ui/Figure'
import { Spinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { AlertsSection } from '@/notifications/AlertsSection'
import { api } from '@/services/api'

/** Society home: what needs an answer, then four numbers. Nothing about money comes from the API. */
export function SocietyDashboard() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(api.societyDashboard)

  if (loading) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />

  const { society, stats, alerts, notifications } = data

  return (
    <div className="max-w-4xl space-y-8">
      <PageTitle title={society.society_name} subtitle={[society.address, society.city, society.state].filter(Boolean).join(', ')} />
      <AlertsSection alerts={alerts} notifications={notifications} allPath="/society/notifications" />

      <Section title={t('societyHome.numbers')}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Figure label={t('societyHome.homes')} value={stats.homes} />
          <Figure label={t('societyHome.inHomes')} value={stats.workers_in_homes} />
          <Figure label={t('societyHome.onList')} value={stats.workers + stats.staff} />
          <Figure label={t('societyWorkers.staff')} value={stats.staff} />
        </div>
        <TextLink to="/society/report">{t('societyHome.report')}</TextLink>
      </Section>

      <p className="text-sm text-muted">{t('societyHome.privacy')}</p>
    </div>
  )
}
