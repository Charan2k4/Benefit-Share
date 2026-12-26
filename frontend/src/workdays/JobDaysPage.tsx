import { useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, RowList } from '@/components/ui/Section'
import { Disclosure } from '@/components/ui/Disclosure'
import { EmptyState } from '@/components/ui/EmptyState'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import type { Viewer } from '@/employment/job'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { CalendarData, DayEntry } from '@/types/api'
import { currentMonth, formatWeekday, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'
import { ConfirmAll } from '@/workdays/ConfirmAll'
import { FinishTimeForm } from '@/workdays/FinishTimeForm'
import { MonthFacts, MonthNav } from '@/workdays/MonthParts'
import { RecordRow } from '@/workdays/RecordRow'
import { DAYS_BACK, daysAgo, isWaiting, useWorkText } from '@/workdays/text'

/** A day the worker forgot to write down. The family has to confirm it. */
function AddDayForm({ employmentId, onSaved }: { employmentId: string; onSaved: () => void }) {
  const { t } = useI18n()
  const [day, setDay] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<{ day?: string; times?: string }>({})
  const { busy, error, run } = useSubmit()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const next = { day: day ? undefined : t('days.dayMissing'), times: start && end ? undefined : t('record.timesMissing') }
    setErrors(next)
    if (next.day || next.times) return
    const body = { employment_id: employmentId, work_date: day, start_time: start, end_time: end, note: blankToNull(note) }
    if (await run(() => api.addWorkDay(body))) {
      setDay('')
      setNote('')
      onSaved()
    }
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <p className="text-muted">{t('days.addHint')}</p>
      <TextField label={t('days.day')} type="date" min={daysAgo(todayIso(), DAYS_BACK)} max={todayIso()} value={day} onChange={(event) => setDay(event.target.value)} error={errors.day} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t('record.start')} type="time" value={start} onChange={(event) => setStart(event.target.value)} />
        <TextField label={t('record.end')} type="time" value={end} onChange={(event) => setEnd(event.target.value)} error={errors.times} />
      </div>
      <TextField label={t('record.note')} optional maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" loading={busy}>
        {t('common.save')}
      </Button>
    </form>
  )
}

/** An agreed day in the past on which nobody wrote anything down. */
const isEmptyWorkDay = (day: string, today: string, entry: DayEntry) =>
  day < today && entry.visits.length > 0 && entry.records.length === 0 && !entry.holiday && entry.leave !== 'approved'

function DayRow({ day, today, entry, viewer, onChanged }: { day: string; today: string; entry: DayEntry; viewer: Viewer; onChanged: () => void }) {
  const { t, language } = useI18n()
  const text = useWorkText()
  return (
    <li className="space-y-3 py-4">
      <h3 className="font-semibold">{formatWeekday(day, language)}</h3>
      {entry.holiday && <p>{t('calendar.holidayNamed', { title: entry.holiday })}</p>}
      {entry.leave && <p>{t(entry.leave === 'approved' ? 'calendar.leaveApproved' : 'calendar.leavePending')}</p>}
      {isEmptyWorkDay(day, today, entry) && (
        <StatusText>
          {t('calendar.noRecord')} ({text.visits(entry.visits)})
        </StatusText>
      )}
      {entry.records.map((record) => (
        <RecordRow key={record.id} record={record} viewer={viewer} onChanged={onChanged} />
      ))}
    </li>
  )
}

function MonthView({ data, viewer, onChanged }: { data: CalendarData; viewer: Viewer; onChanged: () => void }) {
  const { t } = useI18n()
  const job = data.jobs[0]
  if (!job) return <EmptyState title={t('days.none')} />
  // What has happened so far, newest first. Days to come are in the calendar.
  const days = data.days
    .filter(({ day, entries: [entry] }) => day <= data.today && (day < data.today || entry.records.length > 0 || entry.holiday || entry.leave))
    .reverse()
  const waiting = days.flatMap(({ entries: [entry] }) => entry.records).filter(isWaiting)
  const forgotten = viewer === 'worker' && job.open_record?.end_time_needed ? job.open_record : null
  return (
    <div className="space-y-6">
      {forgotten && (
        <div className="rounded-lg border border-terracotta-500 bg-white p-4">
          <FinishTimeForm record={forgotten} onSaved={onChanged} />
        </div>
      )}
      <Block>
        <MonthFacts summary={job.summary} />
        <p className="mt-3 text-sm text-muted">{t('days.noSalaryChange')}</p>
      </Block>
      {viewer === 'employer' && <ConfirmAll records={waiting} onConfirmed={onChanged} />}
      {days.length === 0 ? (
        <EmptyState title={t('days.none')} />
      ) : (
        <RowList>
          {days.map(({ day, entries: [entry] }) => (
            <DayRow key={day} day={day} today={data.today} entry={entry} viewer={viewer} onChanged={onChanged} />
          ))}
        </RowList>
      )}
      {viewer === 'worker' && job.active && (
        <Disclosure title={t('days.add')}>
          <AddDayForm employmentId={job.employment_id} onSaved={onChanged} />
        </Disclosure>
      )}
    </div>
  )
}

function JobMonth({ id, month, viewer }: { id: string; month: string; viewer: Viewer }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { data, error, loading, reload } = useAsync(() => api.employmentCalendar(id, month))
  const job = viewer === 'worker' ? `/worker/work/${id}` : `/employer/workers/${id}`
  return (
    <div className="max-w-3xl space-y-6">
      <PageTitle title={t('days.title')} subtitle={data?.jobs[0]?.name} backTo={job} />
      <MonthNav month={month} onChange={(next) => navigate(`${job}/days/${next}`, { replace: true })} />
      {loading && !data ? <Spinner /> : error || !data ? <LoadError error={error!} onRetry={reload} /> : <MonthView data={data} viewer={viewer} onChanged={reload} />}
    </div>
  )
}

/** All work days of one job, month by month, for the worker and for the household. */
export function JobDaysPage({ viewer }: { viewer: Viewer }) {
  const { id = '', month = '' } = useParams()
  const shown = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : currentMonth()
  return <JobMonth key={`${id}-${shown}`} id={id} month={shown} viewer={viewer} />
}
