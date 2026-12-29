import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Figure } from '@/components/ui/Figure'
import { RowLink } from '@/components/ui/RowLink'
import { RowList, Section } from '@/components/ui/Section'
import { useI18n } from '@/contexts/I18nContext'
import { PageTitle } from '@/dashboards/PageStates'
import { AlertsSection, RecentMessages } from '@/notifications/AlertsSection'
import { useOffice } from '@/office/useOffice'
import type { OfficeHome } from '@/types/api'

const PAGE = { homes: '/office/households', workers: '/office/workers', report: '/office/report' } as const

/** Joined, but without access: waiting, not approved, or the work has ended. */
function NoAccess({ home, onCheck }: { home: OfficeHome; onCheck: () => void }) {
  const { t } = useI18n()
  const status = home.status as Exclude<OfficeHome['status'], 'active'>
  return (
    <div className="space-y-5">
      <Alert tone={status === 'pending' ? 'info' : 'warning'} title={t(`office.${status}.title`)}>
        <p>{t(`office.${status}.hint`, { society: home.society ?? '' })}</p>
        {home.note && <p>{t('volunteer.reason', { reason: home.note })}</p>}
      </Alert>
      {status === 'pending' && (
        <Button size="lg" className="w-full sm:w-auto" onClick={onCheck}>
          {t('waiting.checkAgain')}
        </Button>
      )}
    </div>
  )
}

/** Office helper: the society's name, what waits, and a way into each allowed part. */
export function OfficeDashboard() {
  const { t } = useI18n()
  const { home, reload } = useOffice()
  const { rights, alerts, notifications } = home
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={home.society ?? t('office.title')} subtitle={t('office.hint')} />
      {home.status !== 'active' ? (
        <NoAccess home={home} onCheck={reload} />
      ) : (
        <>
          <AlertsSection title={t('home.nextActions')} alerts={alerts} />
          <Section title={t('office.may')}>
            {rights.length === 0 ? (
              <p>{t('office.noRight')}</p>
            ) : (
              <RowList>
                {rights.map((right) => (
                  <li key={right}>
                    <RowLink to={PAGE[right]} title={t(`helpers.right.${right}`)} />
                  </li>
                ))}
              </RowList>
            )}
          </Section>
          {(home.homes !== null || home.workers !== null) && (
            <Section title={t('societyHome.numbers')}>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                {home.homes !== null && <Figure label={t('societyHome.homes')} value={home.homes} />}
                {home.workers !== null && <Figure label={t('societyWorkers.homeWorkers')} value={home.workers} />}
                {home.staff !== null && <Figure label={t('societyWorkers.staff')} value={home.staff} />}
              </div>
            </Section>
          )}
          <p className="text-sm text-muted">{t('office.privacy')}</p>
        </>
      )}
      <RecentMessages notifications={notifications} allPath="/office/notifications" />
    </div>
  )
}
