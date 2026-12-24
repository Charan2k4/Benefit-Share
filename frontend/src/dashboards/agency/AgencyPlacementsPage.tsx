import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Card, RowList, Section, SectionHeader } from '@/components/ui/Card'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { SelectField, TextAreaField, TextField } from '@/components/ui/Field'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { PlacementRow } from '@/organisations/PlacementCard'
import { api } from '@/services/api'
import type { HouseholdPreview, Placement, ReplacementRequest, RosterWorker } from '@/types/api'
import { cleanHouseholdCode } from '@/utils/householdCode'
import { householdName } from '@/utils/format'
import { formatDate, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

interface NewPlacementProps {
  workers: RosterWorker[]
  startWorker: string
  /** The household's request this placement answers, if any. */
  replaces: ReplacementRequest | null
  onCancelReplacement: () => void
  onSent: (placement: Placement) => void
}

/** Suggest a worker for a home. The worker answers first, then the household. */
function NewPlacementForm({ workers, startWorker, replaces, onCancelReplacement, onSent }: NewPlacementProps) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [rosterId, setRosterId] = useState(workers.some((w) => w.id === startWorker) ? startWorker : '')
  const [code, setCode] = useState('')
  const [household, setHousehold] = useState<HouseholdPreview | null>(null)
  const [work, setWork] = useState('')
  const [schedule, setSchedule] = useState('')
  const [start, setStart] = useState('')
  const [message, setMessage] = useState('')
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})

  const checkCode = async () => {
    const cleaned = cleanHouseholdCode(code)
    if (cleaned.length !== 8) return setErrors({ code: t('work.codeInvalid') })
    setErrors({})
    const found = await run(() => api.agencyPreviewHousehold(cleaned))
    if (found) setHousehold(found)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!household) return void checkCode()
    const next = {
      worker: rosterId ? undefined : t('validation.required'),
      work: work.trim().length >= 2 ? undefined : t('validation.required'),
    }
    setErrors(next)
    if (next.worker || next.work) return
    const placement = await run(() =>
      api.proposePlacement({
        roster_id: rosterId,
        household_code: cleanHouseholdCode(code),
        work_description: work.trim(),
        work_schedule: blankToNull(schedule),
        start_date: start || null,
        message: blankToNull(message),
        replacement_request_id: replaces?.id ?? null,
      }),
    )
    if (placement) onSent(placement)
  }

  return (
    <Card>
      <SectionHeader title={t('agency.newPlacement')} description={t('agency.newPlacementHint')} />
      <form onSubmit={submit} noValidate className="space-y-4">
        {replaces && (
          <Alert title={t('agency.replacing', { worker: replaces.worker_name, household: householdName(replaces.household) })}>
            <button type="button" className="min-h-12 font-semibold underline" onClick={onCancelReplacement}>
              {t('agency.notReplacing')}
            </button>
          </Alert>
        )}
        {household ? (
          <div className="rounded-xl border border-brand-200 bg-brand-50 p-4">
            <p className="text-xl font-bold">{householdName(household)}</p>
            <p className="text-muted">{[household.employer_name, household.society_name, household.city].filter(Boolean).join(', ')}</p>
            <button type="button" className="min-h-12 font-semibold text-brand-700 underline underline-offset-4" onClick={() => setHousehold(null)}>
              {t('work.differentCode')}
            </button>
          </div>
        ) : (
          <TextField
            label={t('work.code')}
            hint={t('agency.codeHint')}
            value={code}
            maxLength={12}
            autoCapitalize="characters"
            autoComplete="off"
            className="font-mono text-xl uppercase tracking-widest"
            onChange={(e) => setCode(e.target.value)}
            error={errors.code}
          />
        )}
        {household && (
          <>
            <SelectField
              label={t('roster.name')}
              value={rosterId}
              onChange={(e) => setRosterId(e.target.value)}
              error={errors.worker}
              options={[{ value: '', label: t('agency.chooseWorker') }, ...workers.map((w) => ({ value: w.id, label: w.name }))]}
            />
            <TextField label={t('employment.work')} hint={t('fields.aboutWorkHint')} maxLength={300} value={work} onChange={(e) => setWork(e.target.value)} error={errors.work} />
            <TextField label={t('employment.schedule')} optional maxLength={300} value={schedule} onChange={(e) => setSchedule(e.target.value)} />
            <TextField label={t('employment.startDate')} type="date" optional value={start} onChange={(e) => setStart(e.target.value)} />
            <TextAreaField label={t('agency.messageToWorker')} optional rows={2} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />
          </>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" loading={busy}>
          {t(household ? 'agency.sendPlacement' : 'work.check')}
        </Button>
      </form>
    </Card>
  )
}

function LeaveForm({ placement, onDone, onCancel }: { placement: Placement; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [from, setFrom] = useState(todayIso())
  const [until, setUntil] = useState('')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (await run(() => api.placementLeave(placement.id, { leave_from: from, leave_until: until || null }))) onDone()
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-xl border border-sand-200 bg-sand-50 p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('agency.leaveFrom')} type="date" value={from} required onChange={(e) => setFrom(e.target.value)} />
        <TextField label={t('agency.leaveUntil')} type="date" optional min={from} value={until} onChange={(e) => setUntil(e.target.value)} />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy} disabled={!from}>
          {t('common.save')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

function OpenPlacement({ placement, onDone }: { placement: Placement; onDone: () => void }) {
  const { t } = useI18n()
  const [mode, setMode] = useState<null | 'leave' | 'end'>(null)
  const { busy, error, run } = useSubmit()
  const started = placement.status === 'active' || placement.status === 'on_leave'
  const back = async () => {
    if (await run(() => api.placementBack(placement.id))) onDone()
  }
  const end = async (reason: string | null) => {
    if (await run(() => api.endPlacement(placement.id, reason))) onDone()
  }
  return (
    <PlacementRow placement={placement} viewer="agency" title={`${placement.worker_name} → ${householdName(placement.household)}`}>
      {placement.open_replacement && <p className="font-medium text-marigold-800">{t('agency.replacementAsked')}</p>}
      {mode === 'leave' && <LeaveForm placement={placement} onDone={onDone} onCancel={() => setMode(null)} />}
      {mode === 'end' && (
        <ReasonForm
          label={t('common.reason')}
          explain={t(started ? 'agency.endHint' : 'agency.withdrawHint')}
          button={t(started ? 'agency.end' : 'agency.withdraw')}
          danger
          busy={busy}
          error={error}
          onSubmit={(r) => void end(r)}
          onCancel={() => setMode(null)}
        />
      )}
      {mode === null && (
        <>
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap gap-3">
            {placement.status === 'active' && (
              <Button variant="secondary" onClick={() => setMode('leave')}>
                {t('agency.markLeave')}
              </Button>
            )}
            {placement.status === 'on_leave' && (
              <Button onClick={() => void back()} loading={busy}>
                {t('agency.markBack')}
              </Button>
            )}
            <Button variant="secondary" onClick={() => setMode('end')} disabled={busy}>
              {t(started ? 'agency.end' : 'agency.withdraw')}
            </Button>
          </div>
        </>
      )}
    </PlacementRow>
  )
}

/** A household asks for someone else. The agency offers another worker or says it cannot. */
function ReplacementRow({ request, onOffer, onDone }: { request: ReplacementRequest; onOffer: () => void; onDone: () => void }) {
  const { t, language } = useI18n()
  const [refusing, setRefusing] = useState(false)
  const { busy, error, run } = useSubmit()
  const refuse = async (reason: string | null) => {
    if (await run(() => api.refuseReplacement(request.id, reason))) onDone()
  }
  return (
    <li className="space-y-3 py-4">
      <div>
        <p className="text-lg font-semibold">{t('agency.replacementFor', { household: householdName(request.household), worker: request.worker_name })}</p>
        <p>{t('employment.endedReason', { reason: request.reason })}</p>
        {request.needed_from && <p className="text-sm text-muted">{t('agency.neededFrom', { date: formatDate(request.needed_from, language) })}</p>}
      </div>
      {refusing ? (
        <ReasonForm label={t('common.reason')} button={t('agency.refuse')} busy={busy} error={error} onSubmit={(r) => void refuse(r)} onCancel={() => setRefusing(false)} />
      ) : (
        <div className="flex flex-wrap gap-3">
          <Button onClick={onOffer}>{t('agency.offerWorker')}</Button>
          <Button variant="secondary" onClick={() => setRefusing(true)}>
            {t('agency.refuse')}
          </Button>
        </div>
      )}
    </li>
  )
}

const load = () => Promise.all([api.agencyPlacements(), api.agencyWorkers(), api.agencyReplacements()])
const OPEN: Placement['status'][] = ['proposed', 'accepted', 'active', 'on_leave']

export function AgencyPlacementsPage() {
  const { t } = useI18n()
  const [params] = useSearchParams()
  const { data, error, loading, reload } = useAsync(load)
  const [replaces, setReplaces] = useState<ReplacementRequest | null>(null)
  const [sent, setSent] = useState<Placement | null>(null)
  const [formKey, setFormKey] = useState(0)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [placements, workers, replacements] = data
  const active = workers.filter((w) => w.status === 'active')
  const open = placements.filter((p) => OPEN.includes(p.status))
  const closed = placements.filter((p) => !OPEN.includes(p.status))

  const placementSent = (placement: Placement) => {
    setSent(placement)
    setReplaces(null)
    setFormKey((n) => n + 1) // an empty form for the next placement
    reload()
  }

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('agency.placementsTitle')} />
      {sent && <Alert tone="success">{t('agency.placementSent', { worker: sent.worker_name, household: householdName(sent.household) })}</Alert>}

      {replacements.length > 0 && (
        <Section title={t('agency.replacementTitle')}>
          <RowList>
            {replacements.map((request) => (
              <ReplacementRow
                key={request.id}
                request={request}
                onDone={reload}
                onOffer={() => {
                  setReplaces(request)
                  setSent(null)
                  document.getElementById('new-placement')?.scrollIntoView({ behavior: 'smooth' })
                }}
              />
            ))}
          </RowList>
        </Section>
      )}

      <div id="new-placement" className="scroll-mt-24">
        {active.length === 0 ? (
          <EmptyState title={t('roster.empty')} description={t('agency.needWorkerFirst')} action={<ButtonLink to="/agency/workers">{t('agency.addWorker')}</ButtonLink>} />
        ) : (
          <NewPlacementForm
            key={formKey}
            workers={active}
            startWorker={params.get('worker') ?? ''}
            replaces={replaces}
            onCancelReplacement={() => setReplaces(null)}
            onSent={placementSent}
          />
        )}
      </div>

      <Section title={t('agency.openPlacements')}>
        {open.length === 0 ? (
          <EmptyState title={t('agency.noPlacements')} description={t('agency.noPlacementsHint')} />
        ) : (
          <RowList>
            {open.map((placement) => (
              <OpenPlacement key={`${placement.id}-${placement.status}`} placement={placement} onDone={reload} />
            ))}
          </RowList>
        )}
      </Section>

      {closed.length > 0 && (
        <Disclosure title={t('agency.earlierPlacements')}>
          <ul className="-my-4 divide-y divide-sand-200">
            {closed.map((placement) => (
              <PlacementRow key={placement.id} placement={placement} viewer="agency" title={`${placement.worker_name} → ${householdName(placement.household)}`} />
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  )
}
