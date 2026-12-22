import { Building2, ClipboardCheck, HandCoins, HeartHandshake, Home, PencilLine, UserPlus, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertList } from '@/components/AlertList'
import { ButtonLink } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { EmploymentLink } from '@/employment/EmploymentLink'
import { RecentRecords } from '@/employment/RecentRecords'
import { MonthTiles, NotificationsCard } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { api } from '@/services/api'
import { firstName } from '@/utils/format'
import { formatMonth } from '@/utils/money'

function QuickAction({ to, icon, label, badge }: { to: string; icon: ReactNode; label: string; badge?: number }) {
  return (
    <Link
      to={to}
      className="relative flex min-h-24 flex-col items-start justify-between gap-2 rounded-2xl border border-sand-200 bg-white p-4 text-left font-semibold shadow-sm hover:border-brand-500 hover:bg-brand-50"
    >
      <span className="text-brand-700">{icon}</span>
      {label}
      {badge ? (
        <span className="absolute right-3 top-3 rounded-full bg-marigold-100 px-2 py-0.5 text-xs font-bold text-marigold-800">{badge}</span>
      ) : null}
    </Link>
  )
}

/** Employer home: quick actions first, then what needs attention. */
export function EmployerDashboard() {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(api.employerDashboard)

  if (loading) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />

  const { profile, employer, alerts, connected_workers: workers, this_month: thisMonth, recent_records: recent, pending_requests: pending, open_disputes: disputes, notifications } = data
  const active = workers.filter((w) => w.status === 'active')

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('employer.welcome', { name: firstName(profile.full_name) })}</h1>
        <p className="mt-1 inline-flex items-center gap-1.5 text-muted">
          <Building2 className="size-4" aria-hidden />
          {employer.society ? `${employer.society.society_name}, ${employer.society.city}` : t('employer.noSociety')}
        </p>
      </div>

      <section aria-label={t('employer.quickActions')} className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <QuickAction to="/employer/workers" icon={<HandCoins className="size-6" aria-hidden />} label={t('employer.recordPayment')} />
        <QuickAction to="/employer/requests" icon={<ClipboardCheck className="size-6" aria-hidden />} label={t('employer.approvals')} badge={pending} />
        <QuickAction to="/employer/requests" icon={<UserPlus className="size-6" aria-hidden />} label={t('employer.addWorker')} />
        <QuickAction to="/employer/profile" icon={<PencilLine className="size-6" aria-hidden />} label={t('employer.editHousehold')} />
      </section>

      {alerts.length > 0 && (
        <section aria-labelledby="alerts-heading" className="space-y-3">
          <h2 id="alerts-heading" className="text-lg font-bold">
            {t('employer.alerts')}
          </h2>
          <AlertList alerts={alerts} />
        </section>
      )}

      {active.length > 0 && (
        <section aria-labelledby="salary-heading" className="space-y-3">
          <h2 id="salary-heading" className="text-lg font-bold">
            {t('employer.thisMonthSalary')} · {formatMonth(thisMonth.month, language)}
          </h2>
          <MonthTiles figures={thisMonth.totals} />
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <SectionHeader
            title={t('employer.workers')}
            description={t('employer.workersHint')}
            icon={<Users className="size-5" aria-hidden />}
            action={
              workers.length > 0 ? (
                <ButtonLink to="/employer/workers" variant="ghost">
                  {t('employer.viewAll')}
                </ButtonLink>
              ) : undefined
            }
          />
          {active.length === 0 ? (
            <EmptyState
              icon={<Users className="size-6" aria-hidden />}
              title={t('employer.noWorkers')}
              description={t('employer.noWorkersHint')}
              action={<ButtonLink to="/employer/requests">{t('employer.addWorker')}</ButtonLink>}
            />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {active.map((employment) => (
                <li key={employment.id}>
                  <EmploymentLink employment={employment} to={`/employer/workers/${employment.id}`} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <SectionHeader title={t('employer.pendingApprovals')} icon={<ClipboardCheck className="size-5" aria-hidden />} />
          {pending === 0 && disputes === 0 ? (
            <EmptyState icon={<ClipboardCheck className="size-6" aria-hidden />} title={t('employer.noApprovals')} description={t('employer.noApprovalsHint')} />
          ) : (
            <div className="space-y-3">
              {pending > 0 && (
                <Link to="/employer/requests" className="block rounded-xl bg-marigold-50 p-4 font-semibold text-marigold-800 hover:underline">
                  {t('employer.requestsWaiting', { count: pending })}
                </Link>
              )}
              {disputes > 0 && <p className="rounded-xl bg-marigold-50 p-4 font-semibold text-marigold-800">{t('employer.disputesOpen', { count: disputes })}</p>}
            </div>
          )}
        </Card>
        <NotificationsCard initial={notifications} />
        <RecentRecords records={recent} linkFor={(id) => `/employer/workers/${id}`} />
        <Card>
          <SectionHeader title={t('employer.volunteerRequests')} icon={<HeartHandshake className="size-5" aria-hidden />} />
          <EmptyState icon={<HeartHandshake className="size-6" aria-hidden />} title={t('employer.noVolunteer')} description={t('employer.noVolunteerHint')} comingSoon />
        </Card>
      </div>

      {!employer.household_address && (
        <p className="inline-flex items-center gap-1.5 text-sm text-muted">
          <Home className="size-4" aria-hidden />
          {t('employer.addAddressNote')}
        </p>
      )}
    </div>
  )
}
