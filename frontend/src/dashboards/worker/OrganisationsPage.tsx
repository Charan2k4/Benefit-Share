import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Section'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { EmptyState } from '@/components/ui/EmptyState'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { PlacementRow } from '@/organisations/PlacementCard'
import { api } from '@/services/api'
import { CheckLines } from '@/society/CheckLines'
import { HomeLines } from '@/society/HomeLines'
import type { Placement, WorkerHome, WorkerOrganisation } from '@/types/api'
import { householdName } from '@/utils/format'
import { formatDate } from '@/utils/money'
import { formatPhone } from '@/utils/phone'

/** An agency or society wants the worker on its list. Only the worker can say yes. */
function Invitation({ item, onDone }: { item: WorkerOrganisation; onDone: () => void }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const answer = async (accept: boolean) => {
    if (await run(() => api.answerOrganisation(item.id, accept))) onDone()
  }
  const staff = item.relationship === 'housekeeping_staff'
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{item.organisation_name}</p>
        <p className="text-sm text-muted">{item.city}</p>
      </div>
      <p>{t(staff ? 'organisations.askStaff' : `organisations.ask.${item.kind}`, { organisation: item.organisation_name })}</p>
      {staff && (
        <p className="text-sm text-muted">
          {[item.job_title, item.work_schedule, item.start_date && formatDate(item.start_date, language)].filter(Boolean).join(' · ')}
        </p>
      )}
      <p className="text-sm text-muted">{t(`organisations.sees.${item.kind}`)}</p>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => void answer(true)} loading={busy}>
          {t('organisations.accept')}
        </Button>
        <Button variant="secondary" onClick={() => void answer(false)} disabled={busy}>
          {t('organisations.decline')}
        </Button>
      </div>
    </li>
  )
}

/** A home the agency suggests. Nothing starts before the worker and the household agree. */
function Offer({ placement, onDone }: { placement: Placement; onDone: () => void }) {
  const { t } = useI18n()
  const [declining, setDeclining] = useState(false)
  const { busy, error, run } = useSubmit()
  const accept = async () => {
    if (await run(() => api.acceptPlacement(placement.id))) onDone()
  }
  const decline = async (reason: string | null) => {
    if (await run(() => api.declinePlacement(placement.id, reason))) onDone()
  }
  return (
    <PlacementRow placement={placement} viewer="worker" title={householdName(placement.household)}>
      <p className="text-sm text-muted">{t('organisations.offeredBy', { agency: placement.agency_name, phone: formatPhone(placement.agency_phone) })}</p>
      {declining ? (
        <ReasonForm label={t('common.reason')} button={t('organisations.declineOffer')} busy={busy} error={error} onSubmit={(r) => void decline(r)} onCancel={() => setDeclining(false)} />
      ) : (
        <>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void accept()} loading={busy}>
              {t('organisations.acceptOffer')}
            </Button>
            <Button variant="secondary" onClick={() => setDeclining(true)} disabled={busy}>
              {t('organisations.declineOffer')}
            </Button>
          </div>
        </>
      )}
    </PlacementRow>
  )
}

/** A society says that the worker works in a home there. */
function WorkQuestion({ society, home, onDone }: { society: string; home: WorkerHome; onDone: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const answer = async (accept: boolean) => {
    if (await run(async () => (await api.answerWorkHome(home.id, accept), true))) onDone()
  }
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{t('workHome.askWorker', { household: home.household })}</p>
        <p className="text-sm text-muted">{t('workHome.askWorkerHint', { society })}</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => void answer(true)} loading={busy}>
          {t('organisations.accept')}
        </Button>
        <Button variant="secondary" onClick={() => void answer(false)} disabled={busy}>
          {t('organisations.decline')}
        </Button>
      </div>
    </li>
  )
}

function Membership({ item, onDone }: { item: WorkerOrganisation; onDone: () => void }) {
  const { t, language } = useI18n()
  const [leaving, setLeaving] = useState(false)
  const { busy, error, run } = useSubmit()
  const leave = async (reason: string | null) => {
    if (await run(() => api.leaveOrganisation(item.id, reason))) onDone()
  }
  const homes = item.homes.filter((home) => home.status !== 'waiting_worker')
  const job = [item.job_title, item.work_schedule, item.start_date && t('work.startedOn', { date: formatDate(item.start_date, language) })]
  const contact = [item.contact_person, formatPhone(item.contact_phone)].filter(Boolean).join(', ')
  return (
    <li className="space-y-3 py-4">
      <p className="text-lg font-semibold">{item.organisation_name}</p>
      <StatusText tone="success">{t(item.relationship === 'housekeeping_staff' ? 'organisations.isStaff' : `organisations.member.${item.kind}`)}</StatusText>
      {job.some(Boolean) && <p>{job.filter(Boolean).join(' · ')}</p>}
      {contact && <p className="text-sm text-muted">{contact}</p>}
      {homes.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold">{t('workHome.known')}</h3>
          <HomeLines
            homes={homes}
            action={(home) => <ConfirmAction flush label={t('workHome.endMine')} action={() => api.endWorkHome(home.id)} onDone={onDone} />}
          />
        </div>
      )}
      {item.checks.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold">{t('checks.aboutYou')}</h3>
          <CheckLines checks={item.checks} />
        </div>
      )}
      <p className="text-sm text-muted">{t(`organisations.sees.${item.kind}`)}</p>
      {leaving ? (
        <ReasonForm
          label={t('common.reason')}
          explain={t('organisations.leaveHint', { organisation: item.organisation_name })}
          button={t('organisations.leave')}
          danger
          busy={busy}
          error={error}
          onSubmit={(r) => void leave(r)}
          onCancel={() => setLeaving(false)}
        />
      ) : (
        <Button variant="secondary" onClick={() => setLeaving(true)}>
          {t('organisations.leave')}
        </Button>
      )}
    </li>
  )
}

const load = () => Promise.all([api.workerOrganisations(), api.workerPlacements()])

/** Worker: agencies and societies that ask for you, homes they offer, and how to leave. */
export function OrganisationsPage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(load)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [organisations, placements] = data
  const invitations = organisations.filter((o) => o.status === 'invited')
  const members = organisations.filter((o) => o.status === 'active')
  const questions = members.flatMap((o) => o.homes.filter((home) => home.status === 'waiting_worker').map((home) => ({ society: o.organisation_name, home })))
  const offers = placements.filter((p) => p.status === 'proposed')
  const others = placements.filter((p) => p.status !== 'proposed')

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('organisations.title')} subtitle={t('organisations.subtitle')} backTo="/worker/work" />
      {organisations.length === 0 && placements.length === 0 && <EmptyState title={t('organisations.none')} description={t('organisations.noneHint')} />}

      {invitations.length + questions.length > 0 && (
        <Section title={t('organisations.invitations')}>
          <RowList>
            {invitations.map((item) => (
              <Invitation key={item.id} item={item} onDone={reload} />
            ))}
            {questions.map(({ society, home }) => (
              <WorkQuestion key={home.id} society={society} home={home} onDone={reload} />
            ))}
          </RowList>
        </Section>
      )}

      {offers.length > 0 && (
        <Section title={t('organisations.offers')}>
          <RowList>
            {offers.map((placement) => (
              <Offer key={placement.id} placement={placement} onDone={reload} />
            ))}
          </RowList>
        </Section>
      )}

      {members.length > 0 && (
        <Section title={t('organisations.members')}>
          <RowList>
            {members.map((item) => (
              <Membership key={item.id} item={item} onDone={reload} />
            ))}
          </RowList>
        </Section>
      )}

      {others.length > 0 && (
        <Section title={t('organisations.placements')}>
          <RowList>
            {others.map((placement) => (
              <PlacementRow key={placement.id} placement={placement} viewer="worker" title={householdName(placement.household)}>
                {placement.employment_id && (
                  <TextLink to={`/worker/work/${placement.employment_id}`}>
                    {t('work.openHousehold')}
                  </TextLink>
                )}
              </PlacementRow>
            ))}
          </RowList>
        </Section>
      )}
    </div>
  )
}
