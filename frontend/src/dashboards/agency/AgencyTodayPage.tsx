import { EmptyState } from '@/components/ui/EmptyState'
import { RowList, Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'
import type { PlannedPlacement } from '@/types/api'
import { householdName } from '@/utils/format'
import { formatWeekday, formatDate, todayIso } from '@/utils/money'

const STATES: PlannedPlacement['state'][] = ['planned', 'on_leave', 'days_unknown', 'day_off', 'not_started']

/** Who should be at work today. It is a plan: nobody checks whether somebody arrived. */
export function AgencyTodayPage() {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(api.agencyWorkingToday)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const today = todayIso()
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('nav.workingToday')} subtitle={`${formatWeekday(today, language)}, ${formatDate(today, language)}`} />
      <p className="border-l-4 border-sand-300 pl-3">{t('agency.planOnly')}</p>
      {data.length === 0 && <EmptyState title={t('agency.noPlacements')} description={t('agency.noPlacementsHint')} />}
      {STATES.map((state) => {
        const here = data.filter((item) => item.state === state)
        if (here.length === 0) return null
        return (
          <Section key={state} title={`${t(`agency.plan.${state}`)} (${here.length})`} description={state === 'days_unknown' ? t('agency.plan.unknownHint') : undefined}>
            <RowList>
              {here.map(({ placement }) => (
                <li key={placement.id} className="py-3">
                  <p className="font-semibold">{placement.worker_name}</p>
                  <p>{[householdName(placement.household), placement.household.society_name].filter(Boolean).join(', ')}</p>
                  <p className="text-sm text-muted">{[placement.work_description, placement.work_schedule].filter(Boolean).join(' · ')}</p>
                  {placement.stand_in && placement.stands_in_for && <p className="text-sm">{t('placement.standIn', { worker: placement.stands_in_for })}</p>}
                  {state === 'on_leave' && placement.leave_until && (
                    <p className="text-sm">{t('placement.leaveUntil', { date: formatDate(placement.leave_until, language) })}</p>
                  )}
                  {state === 'not_started' && <p className="text-sm">{t('placement.startsOn', { date: formatDate(placement.start_date, language) })}</p>}
                </li>
              ))}
            </RowList>
            {(state === 'days_unknown' || state === 'on_leave') && <TextLink to="/agency/placements">{t('agency.toPlacements')}</TextLink>}
          </Section>
        )
      })}
    </div>
  )
}
