import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, RowList, Section, SectionHeader } from '@/components/ui/Section'
import { EmptyState } from '@/components/ui/EmptyState'
import { Choices } from '@/components/ui/Choices'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText, type StatusTone } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { EmploymentSummary, Leave, LeaveReason, LeaveStatus } from '@/types/api'
import { formatDays, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'
import { DAYS_BACK, daysAgo } from '@/workdays/text'

const REASONS: readonly LeaveReason[] = ['sick', 'family', 'personal', 'other']

const homeName = (job: EmploymentSummary) => job.employer?.household_name ?? job.employer?.full_name ?? ''

/** One form for all homes. Every family gets its own request and answers for itself. */
function AskForm({ jobs, onSent }: { jobs: EmploymentSummary[]; onSent: () => void }) {
  const { t } = useI18n()
  const [homes, setHomes] = useState<string[]>(jobs.length === 1 ? [jobs[0].id] : [])
  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')
  const [kind, setKind] = useState<LeaveReason | null>(null)
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<{ homes?: string; dates?: string }>({})
  const [sent, setSent] = useState(false)
  const { busy, error, run } = useSubmit()
  const toggle = (id: string) => setHomes(homes.includes(id) ? homes.filter((home) => home !== id) : [...homes, id])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSent(false)
    const end = last || first
    const next = { homes: homes.length > 0 ? undefined : t('leave.homeMissing'), dates: first && end >= first ? undefined : t('leave.datesWrong') }
    setErrors(next)
    if (next.homes || next.dates) return
    if (await run(() => api.askForLeave({ employment_ids: homes, start_date: first, end_date: end, reason_kind: kind, reason: blankToNull(reason) }))) {
      setFirst('')
      setLast('')
      setKind(null)
      setReason('')
      setSent(true)
      onSent()
    }
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {jobs.length > 1 && (
        <fieldset>
          <legend className="font-semibold">{t('leave.homes')}</legend>
          {jobs.map((job) => (
            <label key={job.id} className="flex min-h-12 items-center gap-3 font-medium">
              <input type="checkbox" checked={homes.includes(job.id)} onChange={() => toggle(job.id)} className="size-6 shrink-0 accent-brand-700" />
              {homeName(job)}
            </label>
          ))}
          {errors.homes && (
            <p role="alert" className="text-sm font-medium text-danger-700">
              {errors.homes}
            </p>
          )}
        </fieldset>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t('leave.first')} type="date" min={daysAgo(todayIso(), DAYS_BACK)} value={first} onChange={(event) => setFirst(event.target.value)} error={errors.dates} />
        <TextField label={t('leave.last')} type="date" optional min={first} value={last} onChange={(event) => setLast(event.target.value)} />
      </div>
      <Choices label={t('leave.reasonKind')} optional twoColumns options={REASONS.map((value) => ({ value, label: t(`leave.kind.${value}`) }))} value={kind} onChange={setKind} />
      <TextField label={t('leave.reason')} optional maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      {sent && <Alert tone="success">{t('leave.sent')}</Alert>}
      <Button type="submit" size="lg" loading={busy} className="w-full sm:w-auto">
        {t('leave.send')}
      </Button>
    </form>
  )
}

const TONE: Record<LeaveStatus, StatusTone> = { pending: 'warning', approved: 'success', rejected: 'error', cancelled: 'neutral' }

function LeaveRow({ leave, onChanged }: { leave: Leave; onChanged: () => void }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const cancel = async () => {
    if (await run(() => api.cancelLeave(leave.id))) onChanged()
  }
  return (
    <li className="space-y-2 py-4">
      <div>
        <p className="font-semibold">{formatDays(leave.start_date, leave.end_date, language)}</p>
        <p>{leave.name}</p>
        <StatusText tone={TONE[leave.status]}>{t(`leave.worker.${leave.status}`)}</StatusText>
        {leave.response_note && <p className="text-sm">{t('record.theirNote', { note: leave.response_note })}</p>}
        {leave.reason_kind && <p className="text-sm text-muted">{t(`leave.kind.${leave.reason_kind}`)}</p>}
        {leave.reason && <p className="text-sm text-muted">{t('record.yourNote', { note: leave.reason })}</p>}
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {leave.can_cancel && (
        <Button variant="secondary" onClick={() => void cancel()} loading={busy}>
          {t('leave.cancel')}
        </Button>
      )}
    </li>
  )
}

const load = () => Promise.all([api.workerLeave(), api.workerEmployments()])

/** Worker: ask for leave, and see what each family answered. */
export function LeavePage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(load)
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [leaves, employments] = data
  const jobs = employments.filter((job) => job.status === 'active')
  return (
    <div className="max-w-3xl space-y-8">
      <PageTitle title={t('leave.title')} subtitle={t('leave.hint')} backTo="/worker/work" />
      {jobs.length === 0 ? (
        <EmptyState title={t('leave.noHome')} />
      ) : (
        <Block>
          <SectionHeader title={t('leave.ask')} />
          <AskForm jobs={jobs} onSent={reload} />
        </Block>
      )}
      <Section title={t('leave.mine')}>
        {leaves.length === 0 ? (
          <p className="text-muted">{t('leave.none')}</p>
        ) : (
          <RowList>
            {leaves.map((leave) => (
              <LeaveRow key={leave.id} leave={leave} onChanged={reload} />
            ))}
          </RowList>
        )}
      </Section>
    </div>
  )
}
