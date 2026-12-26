import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ListSearch } from '@/components/ListSearch'
import { Alert } from '@/components/ui/Alert'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Block, RowList, Section, SectionHeader } from '@/components/ui/Section'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { SelectField, TextAreaField, TextField } from '@/components/ui/Field'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { Spinner } from '@/components/ui/Spinner'
import { Switch } from '@/components/ui/Switch'
import { TextLink } from '@/components/ui/TextLink'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { DayChoices } from '@/organisations/DayChoices'
import { PlacementRow } from '@/organisations/PlacementCard'
import { api } from '@/services/api'
import type { HouseholdPreview, Placement, ReplacementRequest, RosterWorker } from '@/types/api'
import { cleanHouseholdCode } from '@/utils/householdCode'
import { householdName } from '@/utils/format'
import { todayIso } from '@/utils/money'
import { matches } from '@/utils/search'
import { blankToNull } from '@/utils/validation'

interface NewPlacementProps {
  workers: RosterWorker[]
  startWorker: string
  /** The request this placement answers, if any. Then the household is known already. */
  replaces: ReplacementRequest | null
  onSent: (placement: Placement) => void
}

/** Suggest a worker for a home. The worker answers first, then the household. */
function NewPlacementForm({ workers, startWorker, replaces, onSent }: NewPlacementProps) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [rosterId, setRosterId] = useState(workers.some((w) => w.id === startWorker) ? startWorker : '')
  const [code, setCode] = useState('')
  const [household, setHousehold] = useState<HouseholdPreview | null>(replaces?.household ?? null)
  const [work, setWork] = useState(replaces?.work_description ?? '')
  const [days, setDays] = useState<number[]>([])
  const [schedule, setSchedule] = useState('')
  const [start, setStart] = useState(replaces?.needed_from ?? '')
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
        household_code: replaces ? null : cleanHouseholdCode(code),
        work_description: work.trim(),
        work_schedule: blankToNull(schedule),
        work_days: days.length > 0 ? days : null,
        start_date: start || null,
        message: blankToNull(message),
        replacement_request_id: replaces?.id ?? null,
      }),
    )
    if (placement) onSent(placement)
  }

  return (
    <Block>
      <SectionHeader title={t('agency.newPlacement')} description={replaces ? undefined : t('agency.newPlacementHint')} />
      <form onSubmit={submit} noValidate className="space-y-4">
        {household ? (
          <div className="border-l-4 border-brand-600 pl-4">
            <p className="text-xl font-semibold">{householdName(household)}</p>
            <p className="text-muted">{[household.employer_name, household.society_name, household.city].filter(Boolean).join(', ')}</p>
            {replaces ? (
              <>
                <p>{t(replaces.stand_in ? 'agency.standInFor' : 'agency.replacing', { worker: replaces.worker_name })}</p>
                <TextLink to="/agency/placements">{t('agency.notReplacing')}</TextLink>
              </>
            ) : (
              <button type="button" className="min-h-12 font-semibold text-brand-700 underline underline-offset-4" onClick={() => setHousehold(null)}>
                {t('work.differentCode')}
              </button>
            )}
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
            <DayChoices value={days} onChange={setDays} optional />
            <TextField label={t('agency.times')} hint={t('agency.timesHint')} optional maxLength={300} value={schedule} onChange={(e) => setSchedule(e.target.value)} />
            <TextField label={t('employment.startDate')} type="date" optional value={start} onChange={(e) => setStart(e.target.value)} />
            <TextAreaField label={t('agency.messageToWorker')} optional rows={2} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />
          </>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" loading={busy}>
          {t(household ? 'agency.sendPlacement' : 'work.check')}
        </Button>
      </form>
    </Block>
  )
}

interface PartFormProps {
  placement: Placement
  onDone: () => void
  onCancel: () => void
}

function FormButtons({ busy, disabled, onCancel }: { busy: boolean; disabled: boolean; onCancel: () => void }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap gap-3">
      <Button type="submit" loading={busy} disabled={disabled}>
        {t('common.save')}
      </Button>
      <Button variant="secondary" onClick={onCancel} disabled={busy}>
        {t('common.cancel')}
      </Button>
    </div>
  )
}

/** The leave, and in the same step the question whether somebody should come instead. */
function LeaveForm({ placement, onDone, onCancel }: PartFormProps) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [from, setFrom] = useState(placement.leave_from ?? todayIso())
  const [until, setUntil] = useState(placement.leave_until ?? '')
  const [standIn, setStandIn] = useState(false)
  const [note, setNote] = useState('')
  const datesWrong = until !== '' && until < from
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (datesWrong) return
    const body = { leave_from: from, leave_until: until || null, find_stand_in: standIn, note: standIn ? blankToNull(note) : null }
    if (await run(() => api.placementLeave(placement.id, body))) onDone()
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4 border-l-2 border-brand-700 pl-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('agency.leaveFrom')} type="date" value={from} required onChange={(e) => setFrom(e.target.value)} />
        <TextField
          label={t('agency.leaveUntil')}
          type="date"
          optional
          min={from}
          value={until}
          onChange={(e) => setUntil(e.target.value)}
          error={datesWrong ? t('leave.datesWrong') : undefined}
        />
      </div>
      {!placement.open_replacement && <Switch label={t('agency.findStandIn')} hint={t('agency.findStandInHint')} checked={standIn} onChange={setStandIn} />}
      {standIn && <TextField label={t('agency.standInNote')} hint={t('agency.standInNoteHint')} optional maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
      {error && <Alert tone="error">{error}</Alert>}
      <FormButtons busy={busy} disabled={!from} onCancel={onCancel} />
    </form>
  )
}

function DaysForm({ placement, onDone, onCancel }: PartFormProps) {
  const { busy, error, run } = useSubmit()
  const [days, setDays] = useState(placement.work_days ?? [])
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (await run(() => api.setPlacementDays(placement.id, days))) onDone()
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4 border-l-2 border-brand-700 pl-4">
      <DayChoices value={days} onChange={setDays} />
      {error && <Alert tone="error">{error}</Alert>}
      <FormButtons busy={busy} disabled={days.length === 0} onCancel={onCancel} />
    </form>
  )
}

function OpenPlacement({ placement, onDone }: { placement: Placement; onDone: () => void }) {
  const { t } = useI18n()
  const [mode, setMode] = useState<null | 'leave' | 'days' | 'end'>(null)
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
      {placement.open_replacement && <TextLink to="/agency/replacements">{t('agency.replacementOpen')}</TextLink>}
      {mode === 'leave' && <LeaveForm placement={placement} onDone={onDone} onCancel={() => setMode(null)} />}
      {mode === 'days' && <DaysForm placement={placement} onDone={onDone} onCancel={() => setMode(null)} />}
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
              <>
                <Button onClick={() => void back()} loading={busy}>
                  {t('agency.markBack')}
                </Button>
                <Button variant="secondary" onClick={() => setMode('leave')} disabled={busy}>
                  {t('agency.changeLeave')}
                </Button>
              </>
            )}
            <Button variant="secondary" onClick={() => setMode('days')} disabled={busy}>
              {t('agency.changeDays')}
            </Button>
            <Button variant="secondary" onClick={() => setMode('end')} disabled={busy}>
              {t(started ? 'agency.end' : 'agency.withdraw')}
            </Button>
          </div>
        </>
      )}
    </PlacementRow>
  )
}

const load = () => Promise.all([api.agencyPlacements(), api.agencyWorkers(), api.agencyReplacements()])
const OPEN: Placement['status'][] = ['proposed', 'accepted', 'active', 'on_leave']

/**
 * Who works where, and suggesting somebody for a home. `?worker=` chooses the
 * worker, `?replaces=` answers a request from the page of replacements.
 */
export function AgencyPlacementsPage() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const { data, error, loading, reload } = useAsync(load)
  const [sent, setSent] = useState<Placement | null>(null)
  const [formNumber, setFormNumber] = useState(0)
  const [search, setSearch] = useState('')
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [everything, workers, replacements] = data
  const placements = everything.filter((p) => matches(search, [p.worker_name, householdName(p.household), p.work_description]))
  const active = workers.filter((w) => w.status === 'active')
  const open = placements.filter((p) => OPEN.includes(p.status))
  const closed = placements.filter((p) => !OPEN.includes(p.status))
  const replaces = replacements.find((request) => request.id === params.get('replaces')) ?? null

  const placementSent = (placement: Placement) => {
    setSent(placement)
    setParams({}, { replace: true })
    setFormNumber((n) => n + 1) // an empty form for the next placement
    reload()
  }

  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('agency.placementsTitle')} subtitle={t('agency.placementsHint')} />
      {sent && <Alert tone="success">{t('agency.placementSent', { worker: sent.worker_name, household: householdName(sent.household) })}</Alert>}

      {active.length === 0 ? (
        <EmptyState title={t('roster.empty')} description={t('agency.needWorkerFirst')} action={<ButtonLink to="/agency/workers">{t('agency.addWorker')}</ButtonLink>} />
      ) : (
        <NewPlacementForm
          key={`${formNumber}-${replaces?.id ?? ''}`}
          workers={active}
          startWorker={params.get('worker') ?? ''}
          replaces={replaces}
          onSent={placementSent}
        />
      )}

      <ListSearch label={t('agency.searchPlacements')} value={search} onChange={setSearch} total={everything.length} found={placements.length} />

      <Section title={t('agency.openPlacements')}>
        {open.length === 0 ? (
          !search && <EmptyState title={t('agency.noPlacements')} description={t('agency.noPlacementsHint')} />
        ) : (
          <RowList>
            {open.map((placement) => (
              <OpenPlacement key={`${placement.id}-${placement.status}-${placement.leave_until}-${placement.work_days}`} placement={placement} onDone={reload} />
            ))}
          </RowList>
        )}
      </Section>

      {closed.length > 0 && (
        <Disclosure title={t('agency.earlierPlacements')} open={search.trim() ? true : undefined}>
          <ul className="-my-4 divide-y divide-sand-300">
            {closed.map((placement) => (
              <PlacementRow key={placement.id} placement={placement} viewer="agency" title={`${placement.worker_name} → ${householdName(placement.household)}`} />
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  )
}
