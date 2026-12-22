import { CalendarClock, ChevronRight, Home, KeyRound, MapPin, PencilLine, ReceiptIndianRupee, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AlertList } from '@/components/AlertList'
import { Badge } from '@/components/ui/Badge'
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

/**
 * Worker home. Kept deliberately simple: big text, one column on phones,
 * plain words. This month's salary across all households comes first;
 * expenses and attendance arrive with later milestones (M6, M7).
 */
export function WorkerDashboard() {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(api.workerDashboard)

  if (loading) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />

  const { profile, worker, alerts, households, this_month: thisMonth, recent_records: recent, notifications } = data
  const verified = worker.verification_status === 'verified'
  const active = households.filter((h) => h.status === 'active')

  const futureTiles = [
    { icon: <ReceiptIndianRupee className="size-6" aria-hidden />, title: t('worker.expenses'), body: t('worker.expensesHint') },
    { icon: <CalendarClock className="size-6" aria-hidden />, title: t('worker.hours'), body: t('worker.hoursHint') },
  ]

  return (
    <div className="space-y-6">
      <Card className="bg-brand-700 text-white">
        <p className="text-base text-brand-100">{t('worker.greeting')}</p>
        <h1 className="mt-1 text-3xl font-bold">{firstName(profile.full_name)}</h1>
        <div className="mt-4 flex flex-wrap items-center gap-3 text-base">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="size-5" aria-hidden />
            {worker.general_location ?? t('worker.noLocation')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="size-5" aria-hidden />
            {t(`verification.${worker.verification_status}`)}
          </span>
        </div>
        <ButtonLink to="/worker/profile" variant="secondary" className="mt-5 w-full sm:w-auto" icon={<PencilLine className="size-5" aria-hidden />}>
          {t('worker.editProfile')}
        </ButtonLink>
      </Card>

      {alerts.length > 0 && (
        <section aria-labelledby="updates-heading" className="space-y-3">
          <h2 id="updates-heading" className="text-xl font-bold">
            {t('worker.updates')}
          </h2>
          <AlertList alerts={alerts} />
        </section>
      )}

      <section aria-labelledby="month-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="month-heading" className="text-xl font-bold">
            {t('worker.earnings')} · {formatMonth(thisMonth.month, language)}
          </h2>
          <Link to="/worker/earnings" className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline">
            {t('worker.viewEarnings')}
            <ChevronRight className="size-4" aria-hidden />
          </Link>
        </div>
        <p className="text-sm text-muted">{t('worker.earningsHint')}</p>
        <MonthTiles figures={thisMonth.totals} />
      </section>

      <Card>
        <SectionHeader
          title={t('worker.households')}
          icon={<Home className="size-5" aria-hidden />}
          action={
            <ButtonLink to="/worker/work" variant="ghost" icon={<KeyRound className="size-4" aria-hidden />}>
              {t('worker.connect')}
            </ButtonLink>
          }
        />
        {active.length === 0 ? (
          <EmptyState
            icon={<Home className="size-6" aria-hidden />}
            title={t('worker.noHouseholds')}
            description={t('worker.noHouseholdsHint')}
            action={<ButtonLink to="/worker/work">{t('worker.connect')}</ButtonLink>}
          />
        ) : (
          <ul className="space-y-3">
            {active.map((employment) => (
              <li key={employment.id}>
                <EmploymentLink employment={employment} to={`/worker/work/${employment.id}`} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <RecentRecords records={recent} linkFor={(id) => `/worker/work/${id}`} />
        <NotificationsCard initial={notifications} />
      </div>

      <section className="grid gap-4 sm:grid-cols-2">
        {futureTiles.map((tile) => (
          <Card key={tile.title} className="p-5">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-sand-100 p-2.5 text-brand-700">{tile.icon}</span>
              <p className="font-bold">{tile.title}</p>
            </div>
            <p className="mt-2 text-sm text-muted">{tile.body}</p>
            <div className="mt-3">
              <Badge tone="warning">{t('common.comingSoon')}</Badge>
            </div>
          </Card>
        ))}
      </section>

      {!verified && <p className="text-center text-sm text-muted">{t('worker.verificationNote')}</p>}
    </div>
  )
}
