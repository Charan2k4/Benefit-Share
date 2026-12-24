import type { ReactNode } from 'react'
import { ButtonLink } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Card'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { InviteWorkerForm } from '@/organisations/InviteWorkerForm'
import { PlacementStatusText } from '@/organisations/PlacementCard'
import { RemoveWorker, RosterFacts } from '@/organisations/RosterParts'
import { api } from '@/services/api'
import type { Placement, RosterWorker } from '@/types/api'
import { householdName } from '@/utils/format'

function WorkerRow({ worker, placements, children }: { worker: RosterWorker; placements: Placement[]; children?: ReactNode }) {
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{worker.name}</p>
        <RosterFacts worker={worker} />
      </div>
      {placements.map((placement) => (
        <div key={placement.id} className="border-l-4 border-sand-300 pl-3">
          <p className="font-medium">{householdName(placement.household)}</p>
          <PlacementStatusText placement={placement} viewer="agency" />
        </div>
      ))}
      {children}
    </li>
  )
}

const load = () => Promise.all([api.agencyWorkers(), api.agencyPlacements()])
const OPEN: Placement['status'][] = ['proposed', 'accepted', 'active', 'on_leave']

/** Agency: the list of workers. A worker is on it only after saying yes. */
export function AgencyWorkersPage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(load)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [workers, placements] = data
  const active = workers.filter((w) => w.status === 'active')
  const invited = workers.filter((w) => w.status === 'invited')
  const earlier = workers.filter((w) => w.status === 'declined' || w.status === 'ended')
  const openFor = (worker: RosterWorker) => placements.filter((p) => OPEN.includes(p.status) && p.roster_id === worker.id)

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('agency.workersTitle')} />
      <Section title={t('roster.addTitle')} description={t('roster.addHint')}>
        <div className="rounded-2xl border border-sand-200 bg-white p-5 shadow-sm">
          <InviteWorkerForm invite={api.inviteAgencyWorker} onInvited={reload} />
        </div>
      </Section>

      <Section title={t('roster.onList')}>
        {active.length === 0 ? (
          <EmptyState title={t('roster.empty')} description={t('roster.emptyHint')} />
        ) : (
          <RowList>
            {active.map((worker) => (
              <WorkerRow key={worker.id} worker={worker} placements={openFor(worker)}>
                <div className="flex flex-wrap gap-3">
                  <ButtonLink to={`/agency/placements?worker=${worker.id}`}>{t('agency.placeWorker')}</ButtonLink>
                  <RemoveWorker worker={worker} explain={t('roster.removeHint')} remove={api.removeAgencyWorker} onDone={reload} />
                </div>
              </WorkerRow>
            ))}
          </RowList>
        )}
      </Section>

      {invited.length > 0 && (
        <Section title={t('roster.waiting')}>
          <RowList>
            {invited.map((worker) => (
              <WorkerRow key={worker.id} worker={worker} placements={[]}>
                <RemoveWorker worker={worker} explain={t('roster.removeHint')} remove={api.removeAgencyWorker} onDone={reload} />
              </WorkerRow>
            ))}
          </RowList>
        </Section>
      )}

      {earlier.length > 0 && (
        <Disclosure title={t('roster.earlier')}>
          <ul className="-my-4 divide-y divide-sand-200">
            {earlier.map((worker) => (
              <WorkerRow key={worker.id} worker={worker} placements={[]} />
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  )
}
