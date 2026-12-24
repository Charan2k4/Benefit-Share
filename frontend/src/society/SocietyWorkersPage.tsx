import { useState } from 'react'
import { Card, RowList, Section } from '@/components/ui/Card'
import { Choices } from '@/components/ui/Choices'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { RowLink } from '@/components/ui/RowLink'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { InviteWorkerForm } from '@/organisations/InviteWorkerForm'
import { RosterStatus } from '@/organisations/RosterParts'
import { api } from '@/services/api'
import { readStaff, staffDraft } from '@/society/staff'
import { StaffFields } from '@/society/StaffFields'
import type { SocietyWorker } from '@/types/api'

/** Works in homes here, or for the society itself. Both must say yes in the app. */
function AddWorker({ onAdded }: { onAdded: () => void }) {
  const { t } = useI18n()
  const [place, setPlace] = useState<'homes' | 'society'>('homes')
  const [staff, setStaff] = useState(staffDraft())
  const [missing, setMissing] = useState(false)
  const job = readStaff(staff)
  const isStaff = place === 'society'
  const added = () => {
    setStaff(staffDraft())
    setMissing(false)
    onAdded()
  }
  return (
    <Card>
      <InviteWorkerForm
        invite={(body) => (isStaff && job ? api.inviteSocietyStaff({ ...body, ...job }) : api.inviteSocietyWorker(body))}
        ready={() => {
          setMissing(isStaff && !job)
          return !isStaff || job !== null
        }}
        onInvited={added}
      >
        <Choices
          label={t('societyWorkers.where')}
          options={[
            { value: 'homes', label: t('societyWorkers.inHomes') },
            { value: 'society', label: t('societyWorkers.forSociety') },
          ]}
          value={place}
          onChange={setPlace}
        />
        {isStaff && <StaffFields value={staff} onChange={setStaff} missing={missing} />}
      </InviteWorkerForm>
    </Card>
  )
}

function WorkerRow({ worker }: { worker: SocietyWorker }) {
  const { t } = useI18n()
  const homes = worker.homes.filter((home) => home.status === 'confirmed').map((home) => home.household)
  return (
    <li className="py-1">
      <RowLink to={`/society/workers/${worker.id}`} title={worker.name}>
        {[worker.job_title, ...homes].filter(Boolean).join(' · ')}
        {worker.status !== 'active' ? (
          <RosterStatus worker={worker} />
        ) : (
          !worker.checks.some((check) => check.kind === 'identity' && !check.voided_at) && <StatusText tone="warning">{t('societyWorkers.identityMissing')}</StatusText>
        )}
      </RowLink>
    </li>
  )
}

/** Everybody on the society's list. Details, homes and checks are one tap away. */
export function SocietyWorkersPage() {
  const { t } = useI18n()
  const { data: workers, error, loading, reload } = useAsync(api.societyWorkers)
  if (loading && !workers) return <Spinner />
  if (error || !workers) return <LoadError error={error!} onRetry={reload} />
  const active = workers.filter((worker) => worker.status === 'active')
  const groups = [
    { title: t('societyWorkers.staff'), people: active.filter((worker) => worker.relationship === 'housekeeping_staff') },
    { title: t('societyWorkers.homeWorkers'), people: active.filter((worker) => worker.relationship === 'worker') },
    { title: t('roster.waiting'), people: workers.filter((worker) => worker.status === 'invited') },
  ]
  const earlier = workers.filter((worker) => worker.status === 'declined' || worker.status === 'ended')

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('nav.agencyWorkers')} />
      {active.length === 0 && <EmptyState title={t('roster.empty')} description={t('roster.emptyHint')} />}
      {groups
        .filter(({ people }) => people.length > 0)
        .map(({ title, people }) => (
          <Section key={title} title={title}>
            <RowList>
              {people.map((worker) => (
                <WorkerRow key={worker.id} worker={worker} />
              ))}
            </RowList>
          </Section>
        ))}

      <Section title={t('roster.addTitle')} description={t('roster.addHint')}>
        <AddWorker onAdded={reload} />
      </Section>

      {earlier.length > 0 && (
        <Disclosure title={t('roster.earlier')}>
          <ul className="-my-4 divide-y divide-sand-200">
            {earlier.map((worker) => (
              <WorkerRow key={worker.id} worker={worker} />
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  )
}
