import { ButtonLink } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Section'
import { EmptyState } from '@/components/ui/EmptyState'
import { Figure } from '@/components/ui/Figure'
import { Spinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { AlertsSection, RecentMessages } from '@/notifications/AlertsSection'
import { PlacementStatusText } from '@/organisations/PlacementCard'
import { api } from '@/services/api'
import { householdName } from '@/utils/format'
import { formatDate } from '@/utils/money'

/** Agency home: what needs an answer, the numbers, then who works where. */
export function AgencyDashboard() {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(api.agencyDashboard)
  if (loading) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const { agency, stats, households, alerts, notifications } = data

  return (
    <div className="max-w-4xl space-y-8">
      <PageTitle title={agency.company_name} subtitle={agency.city} />
      <AlertsSection title={t('home.nextActions')} alerts={alerts} />

      <Section title={t('agency.today')}>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Figure label={t('agency.onList')} value={stats.workers_on_list} />
          <Figure label={t('agency.placed')} value={stats.placed} />
          <Figure label={t('agency.workingToday')} value={stats.working_today} hint={t('agency.planHint')} />
          <Figure label={t('agency.onLeave')} value={stats.on_leave} />
          <Figure label={t('agency.replacements')} value={stats.open_replacements} />
          <Figure label={t('agency.waitingForWorker')} value={stats.waiting_for_worker} />
          <Figure label={t('agency.waitingForHousehold')} value={stats.waiting_for_household} />
          <Figure label={t('agency.placedThisMonth')} value={stats.placed_this_month} />
        </div>
        <div className="flex flex-wrap gap-x-6">
          <TextLink to="/agency/working-today">{t('nav.workingToday')}</TextLink>
          <TextLink to="/agency/reports">{t('nav.reports')}</TextLink>
        </div>
      </Section>

      <Section title={t('agency.byHousehold')}>
        {households.length === 0 ? (
          <EmptyState title={t('agency.noPlacements')} description={t('agency.noPlacementsHint')} />
        ) : (
          <RowList>
            {households.map(({ household, placements }) => (
              <li key={placements[0].id} className="py-4">
                <p className="text-lg font-semibold">{householdName(household)}</p>
                {(household.society_name || household.city) && (
                  <p className="text-sm text-muted">{[household.society_name, household.city].filter(Boolean).join(', ')}</p>
                )}
                <ul className="mt-2 space-y-2">
                  {placements.map((placement) => (
                    <li key={placement.id} className="border-l-4 border-sand-300 pl-3">
                      <p className="font-medium">{placement.worker_name}</p>
                      <PlacementStatusText placement={placement} viewer="agency" />
                      <p className="text-sm text-muted">
                        {[placement.work_description, placement.activated_at && t('work.startedOn', { date: formatDate(placement.activated_at, language) })]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </RowList>
        )}
      </Section>

      <ButtonLink to={stats.workers_on_list > 0 ? '/agency/placements' : '/agency/workers'} size="lg" className="w-full sm:w-auto">
        {t(stats.workers_on_list > 0 ? 'agency.newPlacement' : 'agency.addWorker')}
      </ButtonLink>
      <RecentMessages notifications={notifications} allPath="/agency/notifications" />
    </div>
  )
}
