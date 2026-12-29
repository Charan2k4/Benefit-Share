import { Figure } from '@/components/ui/Figure'
import { RowLink } from '@/components/ui/RowLink'
import { RowList, Section } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'

/** Home of the BenefitShare team: what waits for an answer first, then how many accounts there are. */
export function OperatorDashboard() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(api.operatorOverview)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const tasks = [
    { to: '/operator/agencies', label: t('operator.agencies'), count: data.agency_applications },
    { to: '/operator/volunteers', label: t('operator.volunteers'), count: data.volunteer_applications },
    { to: '/operator/agencies', label: t('operator.earlierSocieties'), count: data.society_applications },
    { to: '/operator/lost-numbers', label: t('operator.lostNumbers'), count: data.recoveries },
    { to: '/operator/lost-numbers', label: t('operator.delayedClosing'), count: data.delayed_deletions },
  ]
  const open = tasks.filter((task) => task.count > 0)
  return (
    <div className="max-w-4xl space-y-8">
      <PageTitle title={t('operator.title')} subtitle={t('operator.hint')} />
      <Section title={t('operator.waiting', { count: data.waiting })}>
        {open.length === 0 ? (
          <p className="text-muted">{t('operator.nothing')}</p>
        ) : (
          <RowList>
            {open.map((task) => (
              <li key={task.label}>
                <RowLink to={task.to} title={`${task.label} (${task.count})`} />
              </li>
            ))}
          </RowList>
        )}
      </Section>
      <Section title={t('operator.numbers')}>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Figure label={t('operator.users')} value={data.users} />
          <Figure label={t('operator.workers')} value={data.workers} />
          <Figure label={t('operator.employers')} value={data.employers} />
          <Figure label={t('operator.societies')} value={data.societies} />
          <Figure label={t('operator.agenciesOpen')} value={data.agencies} />
          <Figure label={t('operator.volunteersOpen')} value={data.volunteers} />
          <Figure label={t('operator.helpersOpen')} value={data.society_helpers} />
          <Figure label={t('operator.paused')} value={data.suspended} />
        </div>
      </Section>
      <Section title={t('operator.more')}>
        <RowList>
          <li>
            <RowLink to="/operator/societies" title={t('operator.societiesTitle')}>
              {t('operator.openInvitations', { count: data.open_invitations })}
            </RowLink>
          </li>
          <li>
            <RowLink to="/operator/lost-numbers" title={t('operator.lostNumbersTitle')} />
          </li>
          <li>
            <RowLink to="/operator/history" title={t('operator.history')} />
          </li>
        </RowList>
      </Section>
      <p className="text-sm text-muted">{t('operator.privacy')}</p>
    </div>
  )
}
