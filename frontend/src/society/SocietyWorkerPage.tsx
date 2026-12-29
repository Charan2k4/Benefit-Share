import { useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, Section } from '@/components/ui/Section'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { EmptyState } from '@/components/ui/EmptyState'
import { SelectField, TextField } from '@/components/ui/Field'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useArea } from '@/hooks/useArea'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { RemoveWorker, RosterFacts } from '@/organisations/RosterParts'
import { api } from '@/services/api'
import { CheckLines } from '@/society/CheckLines'
import { HomeLines } from '@/society/HomeLines'
import { readStaff, staffDraft } from '@/society/staff'
import { StaffFields } from '@/society/StaffFields'
import type { CheckKind, SocietyHome, SocietyWorker, WorkerCheck } from '@/types/api'
import { formatDate, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

interface PartProps {
  worker: SocietyWorker
  onChanged: () => void
}

/** What somebody does for the society, since when and at which times. */
function Job({ worker, onChanged }: PartProps) {
  const { t, language } = useI18n()
  const [draft, setDraft] = useState<ReturnType<typeof staffDraft> | null>(null)
  const [missing, setMissing] = useState(false)
  const { busy, error, run } = useSubmit()
  const save = async (event: FormEvent) => {
    event.preventDefault()
    const job = draft && readStaff(draft)
    setMissing(!job)
    if (!job || !(await run(() => api.updateSocietyStaff(worker.id, job)))) return
    setDraft(null)
    onChanged()
  }
  return (
    <Section title={t('staff.title')}>
      <Block>
        {draft ? (
          <form onSubmit={save} noValidate className="space-y-4">
            <StaffFields value={draft} onChange={setDraft} missing={missing} />
            {error && <Alert tone="error">{error}</Alert>}
            <div className="flex flex-wrap gap-3">
              <Button type="submit" loading={busy}>
                {t('common.save')}
              </Button>
              <Button variant="secondary" onClick={() => setDraft(null)} disabled={busy}>
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-1">
            <p className="font-semibold">{worker.job_title}</p>
            {worker.work_schedule && <p className="text-muted">{worker.work_schedule}</p>}
            {worker.start_date && <p className="text-muted">{t('work.startedOn', { date: formatDate(worker.start_date, language) })}</p>}
            {worker.status === 'active' && (
              <Button variant="ghost" className="-ml-5" onClick={() => setDraft(staffDraft(worker))}>
                {t('common.change')}
              </Button>
            )}
          </div>
        )}
      </Block>
    </Section>
  )
}

/** The society says where somebody works. It becomes a fact when the worker and the household agree. */
function Homes({ worker, homes, onChanged }: PartProps & { homes: SocietyHome[] }) {
  const { t } = useI18n()
  const [homeId, setHomeId] = useState('')
  const { busy, error, run } = useSubmit()
  const free = homes.filter((home) => home.status === 'confirmed')
  const options = [
    { value: '', label: t('workHome.choose') },
    ...free.map((home) => ({ value: home.id, label: [home.name, home.building, home.unit].filter(Boolean).join(', ') })),
  ]
  const add = async (event: FormEvent) => {
    event.preventDefault()
    if (!homeId || !(await run(() => api.proposeWorkerHome(worker.id, homeId)))) return
    setHomeId('')
    onChanged()
  }
  return (
    <Section title={t('workHome.title')} description={t('workHome.hint')}>
      <Block className="space-y-5">
        <HomeLines
          homes={worker.homes}
          action={(home) => (
            <ConfirmAction
              flush
              label={t(home.status === 'confirmed' ? 'workHome.end' : 'roster.cancelInvitation')}
              action={() => api.endWorkerHome(home.id)}
              onDone={onChanged}
            />
          )}
        />
        {free.length === 0 ? (
          <p className="text-muted">{t('workHome.noHomes')}</p>
        ) : (
          <form onSubmit={add} noValidate className="space-y-4">
            <SelectField label={t('workHome.home')} options={options} value={homeId} onChange={(e) => setHomeId(e.target.value)} />
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="submit" variant="secondary" loading={busy} disabled={!homeId}>
              {t('workHome.ask')}
            </Button>
          </form>
        )}
      </Block>
    </Section>
  )
}

function CancelCheck({ check, onChanged }: { check: WorkerCheck; onChanged: () => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const { busy, error, run } = useSubmit()
  const cancel = async (reason: string | null) => {
    if (await run(() => api.cancelCheck(check.id, reason ?? ''))) onChanged()
  }
  if (!open) {
    return (
      <Button variant="ghost" className="-ml-5 text-left" onClick={() => setOpen(true)}>
        {t('checks.wrong')}
      </Button>
    )
  }
  return (
    <ReasonForm label={t('checks.wrongWhy')} button={t('checks.cancel')} required danger busy={busy} error={error} onSubmit={(r) => void cancel(r)} onCancel={() => setOpen(false)} />
  )
}

const KINDS: CheckKind[] = ['identity', 'address', 'police', 'reference']

function NewCheck({ worker, onDone, onCancel }: { worker: SocietyWorker; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [kind, setKind] = useState<CheckKind>('identity')
  const [day, setDay] = useState(todayIso())
  const [until, setUntil] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<{ day?: string; until?: string }>({})
  const { busy, error, run } = useSubmit()
  const lasts = kind === 'police'
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const next = {
      day: !day ? t('salary.dateRequired') : day > todayIso() ? t('checks.future') : undefined,
      until: lasts && until && until < day ? t('checks.untilTooEarly') : undefined,
    }
    setErrors(next)
    if (next.day || next.until) return
    const saved = await run(() => api.recordCheck(worker.id, { kind, checked_on: day, valid_until: lasts && until ? until : null, note: blankToNull(note) }))
    if (saved) onDone()
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <SelectField label={t('checks.what')} options={KINDS.map((value) => ({ value, label: t(`checks.kind.${value}`) }))} value={kind} onChange={(e) => setKind(e.target.value as CheckKind)} />
      <TextField label={t('checks.day')} type="date" max={todayIso()} value={day} onChange={(e) => setDay(e.target.value)} error={errors.day} />
      {lasts && <TextField label={t('checks.validUntil')} type="date" optional value={until} onChange={(e) => setUntil(e.target.value)} error={errors.until} />}
      <TextField label={t('common.notes')} hint={t('checks.noteHint')} optional maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {t('checks.save')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

function Checks({ worker, onChanged }: PartProps) {
  const { t } = useI18n()
  const [adding, setAdding] = useState(false)
  const active = worker.status === 'active'
  return (
    <Section title={t('checks.title')} description={t('checks.hint')}>
      <Block className="space-y-5">
        {worker.checks.length === 0 && !adding && <p className="text-muted">{t('checks.none')}</p>}
        <CheckLines checks={worker.checks} action={(check) => <CancelCheck check={check} onChanged={onChanged} />} />
        {adding ? (
          <NewCheck
            worker={worker}
            onDone={() => {
              setAdding(false)
              onChanged()
            }}
            onCancel={() => setAdding(false)}
          />
        ) : (
          active && (
            <Button variant="secondary" onClick={() => setAdding(true)}>
              {t('checks.add')}
            </Button>
          )
        )}
      </Block>
    </Section>
  )
}

const load = () => Promise.all([api.societyWorkers(), api.societyHomes()])

/** One worker of the society: the job, the homes and the checks. */
export function SocietyWorkerPage() {
  const { t } = useI18n()
  const { id } = useParams()
  const list = `${useArea()}/workers`
  const { data, error, loading, reload } = useAsync(load)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [workers, homes] = data
  const worker = workers.find((item) => item.id === id)
  if (!worker) {
    return (
      <div className="max-w-3xl space-y-8">
        <PageTitle title={t('nav.agencyWorkers')} backTo={list} />
        <EmptyState title={t('societyWorkers.notFound')} />
      </div>
    )
  }
  const active = worker.status === 'active'

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <PageTitle title={worker.name} backTo={list} />
        <RosterFacts worker={worker} />
      </div>
      {worker.relationship === 'housekeeping_staff' && <Job worker={worker} onChanged={reload} />}
      {active && <Homes worker={worker} homes={homes} onChanged={reload} />}
      {(active || worker.checks.length > 0) && <Checks worker={worker} onChanged={reload} />}
      {(active || worker.status === 'invited') && <RemoveWorker worker={worker} explain={t('societyWorkers.removeHint')} remove={api.removeSocietyWorker} onDone={reload} />}
    </div>
  )
}
