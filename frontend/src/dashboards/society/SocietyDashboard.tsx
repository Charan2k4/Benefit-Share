import { Briefcase, Building2, HandHeart, Home, Lock, MapPin, PencilLine, UserCheck, Users } from 'lucide-react'
import { AlertList } from '@/components/AlertList'
import { ButtonLink } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { Spinner } from '@/components/ui/Spinner'
import { StatCard } from '@/components/ui/StatCard'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'

/**
 * Society admin overview. The API only returns counts and display names for
 * this admin's own society: no salaries, welfare claims, financial amounts or
 * private contact details.
 */
export function SocietyDashboard() {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(api.societyDashboard)

  if (loading) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />

  const { society, stats, affiliated_households: households, alerts } = data
  const dateFormat = new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'en-IN', { dateStyle: 'medium' })

  return (
    <div className="space-y-6">
      <PageTitle title={society.society_name} subtitle={t('societyDash.subtitle')} />

      <Card>
        <SectionHeader
          title={t('societyDash.info')}
          icon={<Building2 className="size-5" aria-hidden />}
          action={
            <ButtonLink to="/society/profile" variant="ghost" icon={<PencilLine className="size-4" aria-hidden />}>
              {t('common.edit')}
            </ButtonLink>
          }
        />
        <p className="inline-flex items-start gap-2 text-muted">
          <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
          {society.address}, {society.city}, {society.state}
        </p>
      </Card>

      <section aria-label={t('societyDash.summary')} className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label={t('societyDash.registeredWorkers')} value={stats.registered_workers} icon={<Users className="size-5" aria-hidden />} hint={t('societyDash.activePending', { active: stats.active_workers, pending: stats.pending_workers })} />
        <StatCard label={t('societyDash.staff')} value={stats.housekeeping_staff} icon={<UserCheck className="size-5" aria-hidden />} />
        <StatCard label={t('societyDash.households')} value={stats.affiliated_households} icon={<Home className="size-5" aria-hidden />} />
        <StatCard label={t('societyDash.workersInHouseholds')} value={stats.workers_in_households} icon={<Briefcase className="size-5" aria-hidden />} hint={t('societyDash.activeEmployments') + ': ' + stats.active_employments} />
        <StatCard label={t('societyDash.volunteers')} value={0} icon={<HandHeart className="size-5" aria-hidden />} comingSoon />
      </section>

      <AlertList alerts={alerts} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <SectionHeader title={t('societyDash.workerRegistration')} icon={<Users className="size-5" aria-hidden />} />
          {stats.registered_workers === 0 ? (
            <EmptyState icon={<Users className="size-6" aria-hidden />} title={t('societyDash.noWorkers')} description={t('societyDash.noWorkersHint')} comingSoon />
          ) : (
            <dl className="grid grid-cols-2 gap-4">
              <div className="rounded-xl bg-emerald-50 p-4">
                <dt className="text-sm text-emerald-900">{t('societyDash.active')}</dt>
                <dd className="text-2xl font-bold text-emerald-900">{stats.active_workers}</dd>
              </div>
              <div className="rounded-xl bg-marigold-50 p-4">
                <dt className="text-sm text-marigold-800">{t('societyDash.pending')}</dt>
                <dd className="text-2xl font-bold text-marigold-800">{stats.pending_workers}</dd>
              </div>
            </dl>
          )}
        </Card>

        <Card>
          <SectionHeader title={t('societyDash.staffSection')} icon={<UserCheck className="size-5" aria-hidden />} />
          <EmptyState icon={<UserCheck className="size-6" aria-hidden />} title={t('societyDash.noStaff')} description={t('societyDash.noStaffHint')} comingSoon />
        </Card>

        <Card className="lg:col-span-2">
          <SectionHeader title={t('societyDash.householdSection')} description={t('societyDash.householdSectionHint')} icon={<Home className="size-5" aria-hidden />} />
          {households.length === 0 ? (
            <EmptyState icon={<Home className="size-6" aria-hidden />} title={t('societyDash.noHouseholds')} description={t('societyDash.noHouseholdsHint')} />
          ) : (
            <ul className="divide-y divide-sand-200">
              {households.map((household, index) => (
                <li key={`${household.full_name}-${index}`} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-medium">{household.full_name}</p>
                    <p className="text-sm text-muted">{t('societyDash.activeWorkersCount', { count: household.active_workers })}</p>
                  </div>
                  <span className="text-sm text-muted">{dateFormat.format(new Date(household.affiliated_since))}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <p className="inline-flex items-start gap-2 text-sm text-muted">
        <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
        {t('societyDash.privacy')}
      </p>
    </div>
  )
}
