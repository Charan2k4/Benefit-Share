import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { RowList, Section } from '@/components/ui/Section'
import { Disclosure } from '@/components/ui/Disclosure'
import { SelectField, TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { EmploymentSummary, Holiday } from '@/types/api'
import { formatDays, todayIso } from '@/utils/money'
import { DAYS_BACK, daysAgo } from '@/workdays/text'

const EVERYBODY = ''

function AddHoliday({ workers, onSaved }: { workers: EmploymentSummary[]; onSaved: () => void }) {
  const { t } = useI18n()
  const [title, setTitle] = useState('')
  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')
  const [who, setWho] = useState(EVERYBODY)
  const [errors, setErrors] = useState<{ title?: string; dates?: string }>({})
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useSubmit()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSaved(false)
    const end = last || first
    const next = { title: title.trim() ? undefined : t('validation.required'), dates: first && end >= first ? undefined : t('leave.datesWrong') }
    setErrors(next)
    if (next.title || next.dates) return
    if (await run(() => api.addHoliday({ title: title.trim(), start_date: first, end_date: end, employment_id: who || null }))) {
      setTitle('')
      setFirst('')
      setLast('')
      setSaved(true)
      onSaved()
    }
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <TextField label={t('holiday.name')} hint={t('holiday.nameHint')} maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} error={errors.title} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t('leave.first')} type="date" min={daysAgo(todayIso(), DAYS_BACK)} value={first} onChange={(event) => setFirst(event.target.value)} error={errors.dates} />
        <TextField label={t('leave.last')} type="date" optional min={first} value={last} onChange={(event) => setLast(event.target.value)} />
      </div>
      {workers.length > 1 && (
        <SelectField
          label={t('holiday.who')}
          value={who}
          onChange={(event) => setWho(event.target.value)}
          options={[{ value: EVERYBODY, label: t('holiday.everybody') }, ...workers.map((job) => ({ value: job.id, label: job.worker?.full_name ?? '' }))]}
        />
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {saved && <Alert tone="success">{t('holiday.saved')}</Alert>}
      <Button type="submit" loading={busy}>
        {t('common.save')}
      </Button>
    </form>
  )
}

function HolidayRow({ holiday, onChanged }: { holiday: Holiday; onChanged: () => void }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const cancel = async () => {
    if (await run(async () => (await api.cancelHoliday(holiday.id), true))) onChanged()
  }
  return (
    <li className="space-y-2 py-4">
      <div>
        <p className="font-semibold">{holiday.title}</p>
        <p>{formatDays(holiday.start_date, holiday.end_date, language)}</p>
        <p className="text-sm text-muted">{holiday.worker_name ?? t('holiday.everybody')}</p>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {holiday.end_date >= todayIso() && (
        <Button variant="secondary" onClick={() => void cancel()} loading={busy}>
          {t('holiday.cancel')}
        </Button>
      )}
    </li>
  )
}

const load = () => Promise.all([api.holidays(), api.employerEmployments()])

/** Employer: days on which the workers do not need to come. */
export function Holidays({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(load)
  const changed = () => {
    reload()
    onChanged()
  }
  return (
    <Section title={t('holiday.title')} description={t('holiday.hint')}>
      {loading && !data ? (
        <Spinner />
      ) : error || !data ? (
        <LoadError error={error!} onRetry={reload} />
      ) : (
        <div className="space-y-4">
          {data[0].length === 0 ? (
            <p className="text-muted">{t('holiday.none')}</p>
          ) : (
            <RowList>
              {data[0].map((holiday) => (
                <HolidayRow key={holiday.id} holiday={holiday} onChanged={changed} />
              ))}
            </RowList>
          )}
          <Disclosure title={t('holiday.add')}>
            <AddHoliday workers={data[1].filter((job) => job.status === 'active')} onSaved={changed} />
          </Disclosure>
        </div>
      )}
    </Section>
  )
}
