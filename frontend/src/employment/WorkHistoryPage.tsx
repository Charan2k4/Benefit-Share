import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ConfirmAction } from '@/components/ui/ConfirmAction'
import { TextField } from '@/components/ui/Field'
import { RowLink } from '@/components/ui/RowLink'
import { RowList } from '@/components/ui/Section'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { AgreementText } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { WorkHistoryEntry } from '@/types/api'
import { currentMonth, formatMonth } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

function PastJobForm({ onSaved, onCancel }: { onSaved: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [form, setForm] = useState({ household: '', city: '', work: '', from: '', until: '' })
  const [errors, setErrors] = useState<{ household?: string; work?: string; months?: string }>({})
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value })

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const next = {
      household: form.household.trim().length >= 2 ? undefined : t('validation.required'),
      work: form.work.trim().length >= 2 ? undefined : t('validation.required'),
      months: form.from && form.until && form.from <= form.until ? undefined : t('jobs.monthsMissing'),
    }
    setErrors(next)
    if (next.household || next.work || next.months) return
    const body = { household: form.household.trim(), city: blankToNull(form.city), work_description: form.work.trim(), start_month: form.from, end_month: form.until }
    if (await run(() => api.addPastJob(body))) onSaved()
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <p className="text-muted">{t('jobs.addHint')}</p>
      <TextField label={t('jobs.home')} hint={t('jobs.homeHint')} maxLength={120} value={form.household} onChange={set('household')} error={errors.household} />
      <TextField label={t('fields.city')} optional maxLength={80} value={form.city} onChange={set('city')} />
      <TextField label={t('jobs.work')} hint={t('fields.aboutWorkHint')} maxLength={300} value={form.work} onChange={set('work')} error={errors.work} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('jobs.from')} type="month" max={currentMonth()} placeholder="2024-01" value={form.from} onChange={set('from')} />
        <TextField label={t('jobs.until')} type="month" max={currentMonth()} placeholder="2025-06" value={form.until} onChange={set('until')} />
      </div>
      {errors.months && <Alert tone="error">{errors.months}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {t('common.save')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

function JobEntry({ job, onChanged }: { job: WorkHistoryEntry; onChanged: () => void }) {
  const { t, language } = useI18n()
  const time = `${formatMonth(job.start_date, language)} – ${job.end_date ? formatMonth(job.end_date, language) : t('jobs.now')}`
  const body = (
    <>
      <span className="block">{[job.work_description, job.city].filter(Boolean).join(' · ')}</span>
      <span className="block">{time}</span>
      <AgreementText record={job} viewer="worker" />
    </>
  )
  if (job.source === 'employment') {
    return (
      <li>
        <RowLink to={`/worker/work/${job.id}`} title={job.household}>
          {body}
        </RowLink>
      </li>
    )
  }
  return (
    <li className="py-3">
      <p className="font-semibold">{job.household}</p>
      <div className="text-sm text-muted">{body}</div>
      <ConfirmAction label={t('jobs.remove')} explain={t('jobs.removeExplain')} action={() => api.removePastJob(job.id)} onDone={onChanged} flush />
    </li>
  )
}

/** Worker: every home, from the app and from before. Each entry says who entered it and whether both sides agree. */
export function WorkHistoryPage() {
  const { t } = useI18n()
  const { data, error, reload } = useAsync(api.workHistory)
  const [adding, setAdding] = useState(false)
  if (error) return <LoadError error={error} onRetry={reload} />
  if (!data) return <Spinner />
  return (
    <div className="max-w-2xl space-y-6">
      <PageTitle title={t('jobs.title')} subtitle={t('jobs.hint')} backTo="/worker/work" />
      {data.length > 0 && (
        <RowList>
          {data.map((job) => (
            <JobEntry key={job.id} job={job} onChanged={reload} />
          ))}
        </RowList>
      )}
      {adding ? (
        <PastJobForm
          onSaved={() => {
            setAdding(false)
            reload()
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <Button variant={data.length === 0 ? 'primary' : 'secondary'} onClick={() => setAdding(true)}>
          {t('jobs.add')}
        </Button>
      )}
    </div>
  )
}
