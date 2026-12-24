/**
 * One employment, seen by either party (the API decides who may open it and
 * reports `viewer_role`). Work terms, acknowledgement, salary month by month,
 * records, documents and ending the work.
 */
import { FileText, Phone } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Card, RowList } from '@/components/ui/Card'
import { Disclosure } from '@/components/ui/Disclosure'
import { SelectField, TextField } from '@/components/ui/Field'
import { RowLink } from '@/components/ui/RowLink'
import { Spinner } from '@/components/ui/Spinner'
import { StatusText } from '@/components/ui/Status'
import { Switch } from '@/components/ui/Switch'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError, PageTitle } from '@/dashboards/PageStates'
import { newSlot, readSlots, toDrafts } from '@/employment/schedule'
import { ScheduleEditor } from '@/employment/ScheduleEditor'
import { ScheduleText } from '@/employment/ScheduleText'
import { SalaryActions } from '@/employment/SalaryActions'
import { SalaryRecords } from '@/employment/SalaryRecords'
import { Amount, ConfirmCheckbox, Detail, EmploymentStatusText, MoneyBreakdown, MoneyMessage, MonthSelect } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { EmploymentDetail, EmploymentSalaryOverview } from '@/types/api'
import { currentMonth, employmentMonths, formatDate, formatMoney, formatMonth, isPositive, todayIso, toMonthParam } from '@/utils/money'
import { firstName } from '@/utils/format'
import { blankToNull } from '@/utils/validation'

function counterpartName(employment: EmploymentDetail) {
  if (employment.viewer_role === 'worker') return employment.employer?.household_name ?? employment.employer?.full_name ?? ''
  return employment.worker?.full_name ?? ''
}

function Terms({ employment }: { employment: EmploymentDetail }) {
  const { t, language } = useI18n()
  const party = employment.viewer_role === 'worker' ? employment.employer : employment.worker
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      <Detail label={t('employment.work')}>{employment.work_description}</Detail>
      <Detail label={t('employment.salary')}>{employment.current_salary ? <Amount value={employment.current_salary} /> : t('employment.notSet')}</Detail>
      <Detail label={t('employment.startDate')}>{formatDate(employment.start_date, language)}</Detail>
      {employment.end_date && <Detail label={t('employment.endDate')}>{formatDate(employment.end_date, language)}</Detail>}
      <Detail label={t('employment.schedule')}>
        <ScheduleText schedule={employment.schedule} text={employment.work_schedule} />
      </Detail>
      {employment.hourly_pay && <Detail label={t('hourly.title')}>{t('hourly.about', { amount: formatMoney(employment.hourly_pay, language) })}</Detail>}
      <Detail label={t('employment.paymentDay')}>
        {employment.payment_day ? t('employment.paymentDayValue', { day: employment.payment_day }) : '—'}
      </Detail>
      {party?.phone && (
        <Detail label={t('employment.phone')}>
          <a href={`tel:${party.phone}`} className="inline-flex items-center gap-1.5 text-brand-700 hover:underline">
            <Phone className="size-4" aria-hidden />
            {party.phone}
          </a>
        </Detail>
      )}
      {employment.viewer_role === 'worker' && employment.employer?.household_address && (
        <Detail label={t('fields.householdAddress')}>{employment.employer.household_address}</Detail>
      )}
    </dl>
  )
}

function AcknowledgementBanner({ employment, onChanged }: { employment: EmploymentDetail; onChanged: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  if (employment.worker_acknowledged_at || employment.status !== 'active') return null
  if (employment.viewer_role === 'employer') return <Alert tone="info">{t('employment.waitingAck')}</Alert>
  const acknowledge = async () => {
    if (await run(() => api.acknowledgeEmployment(employment.id))) onChanged()
  }
  return (
    <div className="space-y-3 rounded-2xl border-2 border-marigold-500/50 bg-marigold-50 p-5">
      <p className="text-lg font-bold text-ink">{t('employment.ackTitle')}</p>
      <Terms employment={employment} />
      <p>{t('employment.ackBody')}</p>
      {error && <Alert tone="error">{error}</Alert>}
      <Button onClick={() => void acknowledge()} loading={busy} size="lg" className="w-full sm:w-auto">
        {t('employment.ackButton')}
      </Button>
    </div>
  )
}

function EditTermsForm({ employment, onChanged }: { employment: EmploymentDetail; onChanged: () => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [work, setWork] = useState(employment.work_description)
  const [start, setStart] = useState(employment.start_date)
  const [payDay, setPayDay] = useState(employment.payment_day ? String(employment.payment_day) : '')
  const [confirmed, setConfirmed] = useState(false)
  const [errors, setErrors] = useState<{ work?: string; payDay?: string; confirm?: string }>({})
  const { busy, error, run } = useSubmit()

  if (!open) {
    return (
      <Button variant="secondary" className="mt-5" onClick={() => setOpen(true)}>
        {t('employment.editTerms')}
      </Button>
    )
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const day = payDay.trim() === '' ? null : Number(payDay)
    const next = {
      work: work.trim().length >= 2 ? undefined : t('validation.required'),
      payDay: day === null || (Number.isInteger(day) && day >= 1 && day <= 31) ? undefined : t('employment.paymentDayInvalid'),
      confirm: confirmed ? undefined : t('employment.confirmRequired'),
    }
    setErrors(next)
    if (next.work || next.payDay || next.confirm) return
    const body = {
      work_description: work.trim(),
      payment_day: day,
      confirm_details: true as const,
      ...(start !== employment.start_date ? { start_date: start } : {}),
    }
    if (await run(() => api.updateEmployment(employment.id, body))) {
      setOpen(false)
      setConfirmed(false)
      onChanged()
    }
  }

  return (
    <div className="mt-6 border-t border-sand-200 pt-5">
      <h3 className="font-bold">{t('employment.editTerms')}</h3>
      <p className="mb-4 text-muted">{t('employment.editHint')}</p>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextField label={t('employment.work')} maxLength={300} value={work} onChange={(e) => setWork(e.target.value)} error={errors.work} />
        <TextField label={t('employment.startDate')} type="date" hint={t('employment.startLocked')} value={start} onChange={(e) => setStart(e.target.value)} />
        <TextField label={t('employment.paymentDay')} optional inputMode="numeric" value={payDay} onChange={(e) => setPayDay(e.target.value)} error={errors.payDay} />
        <ConfirmCheckbox checked={confirmed} onChange={setConfirmed} label={t('employment.confirmDetails')} error={errors.confirm} />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={busy}>
            {t('common.save')}
          </Button>
          <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    </div>
  )
}

const GRACE_MINUTES = [0, 5, 10, 15, 20, 30, 45, 60]

/** New times count from a date. Earlier days keep the times that were agreed then. */
function ScheduleForm({ employment, onChanged }: { employment: EmploymentDetail; onChanged: () => void }) {
  const { t } = useI18n()
  const earliest = employment.start_date > todayIso() ? employment.start_date : todayIso()
  const [open, setOpen] = useState(false)
  const [times, setTimes] = useState(() => (employment.schedule ? toDrafts(employment.schedule.slots) : [newSlot()]))
  // The first schedule may describe the whole work so far; a change normally starts today.
  const [from, setFrom] = useState(employment.schedule ? earliest : employment.start_date)
  const [grace, setGrace] = useState(employment.schedule?.grace_minutes ?? 15)
  const [problem, setProblem] = useState<string>()
  const { busy, error, run } = useSubmit()

  if (!open) {
    return (
      <Button variant="secondary" className="mt-5" onClick={() => setOpen(true)}>
        {t(employment.schedule ? 'schedule.change' : 'schedule.add')}
      </Button>
    )
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const reading = readSlots(times)
    if (!reading || 'error' in reading || !from) {
      setProblem(t(reading && 'error' in reading ? reading.error : 'schedule.missing'))
      return
    }
    setProblem(undefined)
    if (await run(() => api.setSchedule(employment.id, { effective_from: from, slots: reading.slots, grace_minutes: grace }))) {
      setOpen(false)
      onChanged()
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-6 space-y-4 border-t border-sand-200 pt-5">
      <h3 className="font-bold">{t(employment.schedule ? 'schedule.change' : 'schedule.add')}</h3>
      <p className="text-muted">{t('schedule.hint')}</p>
      <ScheduleEditor value={times} onChange={setTimes} error={problem} />
      <TextField label={t('schedule.effectiveFrom')} type="date" min={employment.start_date} value={from} onChange={(e) => setFrom(e.target.value)} />
      <SelectField
        label={t('schedule.late')}
        value={String(grace)}
        onChange={(e) => setGrace(Number(e.target.value))}
        options={[...new Set([...GRACE_MINUTES, grace])]
          .sort((a, b) => a - b)
          .map((minutes) => ({ value: String(minutes), label: minutes === 0 ? t('schedule.lateAtOnce') : t('schedule.lateAfter', { minutes }) }))}
      />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {t('common.save')}
        </Button>
        <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

/** The employer can switch off messages about late arrivals, one worker at a time. */
function ArrivalAlerts({ employment, onChanged }: { employment: EmploymentDetail; onChanged: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const save = async (on: boolean) => {
    if (await run(() => api.setArrivalAlerts(employment.id, on))) onChanged()
  }
  return (
    <div className="mt-5">
      <Switch
        label={t('arrival.switch', { name: firstName(employment.worker?.full_name ?? '') })}
        hint={t(employment.schedule ? 'arrival.hint' : 'arrival.needTimes')}
        checked={Boolean(employment.arrival_alerts && employment.schedule)}
        disabled={busy || !employment.schedule}
        onChange={(on) => void save(on)}
      />
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  )
}

function EndEmployment({ employment, onChanged }: { employment: EmploymentDetail; onChanged: () => void }) {
  const { t } = useI18n()
  const [date, setDate] = useState(todayIso())
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const { busy, error, run } = useSubmit()
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setConfirmError(confirmed ? null : t('employment.confirmRequired'))
    if (!confirmed) return
    if (await run(() => api.endEmployment(employment.id, { end_date: date, reason: blankToNull(reason) }))) onChanged()
  }
  return (
    <Disclosure title={t('employment.end')}>
      <p className="mb-4 text-muted">{t('employment.endHint')}</p>
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextField label={t('employment.endDate')} type="date" min={employment.start_date} value={date} onChange={(e) => setDate(e.target.value)} />
        <TextField label={t('common.reason')} optional maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        <ConfirmCheckbox checked={confirmed} onChange={setConfirmed} label={t('employment.endConfirm')} error={confirmError} />
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" variant="danger" loading={busy}>
          {t('employment.endButton')}
        </Button>
      </form>
    </Disclosure>
  )
}

/** Month by month: the sum behind the sentence at the top of the page. */
function SalaryMonths({ overview }: { overview: EmploymentSalaryOverview }) {
  const { t } = useI18n()
  const [selected, setSelected] = useState(overview.months[0]?.month ?? '')
  const summary = overview.months.find((m) => m.month === selected)
  if (!summary) return <p className="text-muted">{t('salary.noMonths')}</p>
  return (
    <div className="space-y-4">
      <MonthSelect value={selected} months={overview.months.map((m) => m.month)} onChange={setSelected} />
      {!summary.active ? (
        <p className="text-muted">{t('money.notActive')}</p>
      ) : (
        <>
          {!summary.salary_set && <Alert tone="warning">{t('money.salaryNotSet')}</Alert>}
          <MoneyBreakdown figures={summary} />
        </>
      )}
      <p className="text-sm text-muted">{t('money.formula')}</p>
    </div>
  )
}

function Documents({ employment }: { employment: EmploymentDetail }) {
  const { t } = useI18n()
  const months = employmentMonths(employment.start_date, employment.end_date)
  const [month, setMonth] = useState(months[0] ?? toMonthParam(employment.start_date))
  return (
    <div className="space-y-5">
      <p className="text-muted">{t('employment.documentsHint')}</p>
      <ButtonLink to={`/documents/employment/${employment.id}/letter`} variant="secondary" icon={<FileText className="size-5" aria-hidden />}>
        {t('employment.letter')}
      </ButtonLink>
      <div className="flex flex-wrap items-end gap-3">
        <MonthSelect label={t('employment.statement')} value={month} months={months} onChange={setMonth} />
        <ButtonLink to={`/documents/employment/${employment.id}/statement/${month}`} variant="secondary">
          {t('employment.openStatement')}
        </ButtonLink>
      </div>
    </div>
  )
}

function SalaryHistory({ employment }: { employment: EmploymentDetail }) {
  const { language, t } = useI18n()
  if (employment.salary_history.length === 0) return null
  return (
    <div className="mt-6 border-t border-sand-200 pt-4">
      <h3 className="font-bold">{t('employment.salaryHistory')}</h3>
      <ul className="divide-y divide-sand-200">
        {employment.salary_history.map((arrangement) => (
          <li key={arrangement.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <span>{t('employment.fromMonth', { month: formatMonth(arrangement.effective_from, language) })}</span>
            <Amount value={arrangement.monthly_amount} className="font-semibold" />
            {arrangement.notes && <span className="w-full text-sm text-muted">{arrangement.notes}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Keyed by id so moving between two employments loads fresh data. */
export function EmploymentDetailPage() {
  const { id = '' } = useParams()
  return <EmploymentView key={id} id={id} />
}

function EmploymentView({ id }: { id: string }) {
  const { t, language } = useI18n()
  const { data, error, loading, reload } = useAsync(() => Promise.all([api.employment(id), api.employmentSalary(id)]))
  if (loading && !data) return <Spinner />
  if (error || !data) return <LoadError error={error!} onRetry={reload} />
  const [employment, overview] = data
  const viewer = employment.viewer_role
  const isEmployer = viewer === 'employer'
  const active = employment.status === 'active'
  // The month the money message is about: this month, or the last month worked.
  const latest = overview.months.find((m) => m.month.slice(0, 7) === currentMonth()) ?? overview.months[0]

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <PageTitle
          title={counterpartName(employment)}
          subtitle={!isEmployer && employment.employer?.household_name ? employment.employer.full_name : undefined}
          backTo={isEmployer ? '/employer/workers' : '/worker/work'}
        />
        <EmploymentStatusText status={employment.status} viewer={viewer} />
      </div>

      <AcknowledgementBanner employment={employment} onChanged={reload} />
      {!active && (
        <Alert tone="info" title={t('employment.ended', { date: formatDate(employment.end_date, language) })}>
          {employment.ended_reason ? t('employment.endedReason', { reason: employment.ended_reason }) : null}
        </Alert>
      )}

      {latest && (
        <Card>
          <MoneyMessage figures={latest} month={latest.month} viewer={viewer} as="h2" />
          {Number(overview.total_outstanding) > Number(latest.outstanding) && (
            <p className="mt-2 font-medium text-marigold-800">{t(`money.${viewer}.total`, { amount: formatMoney(overview.total_outstanding, language) })}</p>
          )}
          {isPositive(overview.advance_balance) && (
            <p className="mt-2 text-muted">{t('money.advanceLeft', { amount: formatMoney(overview.advance_balance, language) })}</p>
          )}
        </Card>
      )}

      {isEmployer && <SalaryActions employment={employment} overview={overview} onSaved={reload} />}

      <SalaryRecords employment={employment} transactions={overview.transactions} advances={overview.advances} onChanged={reload} />

      <RowList>
        <li>
          <RowLink to={`${isEmployer ? '/employer/workers' : '/worker/work'}/${employment.id}/days`} title={t('days.title')}>
            {t('days.linkHint')}
          </RowLink>
        </li>
      </RowList>

      <Disclosure title={t('employment.details')} summary={employment.work_description}>
        <Terms employment={employment} />
        {employment.worker_acknowledged_at && (
          <StatusText tone="success" className="mt-4">
            {t(isEmployer ? 'employment.workerAcknowledged' : 'employment.acknowledged', { date: formatDate(employment.worker_acknowledged_at, language) })}
          </StatusText>
        )}
        {isEmployer && active && <ArrivalAlerts employment={employment} onChanged={reload} />}
        {isEmployer && active && (
          // The key gives the forms fresh values after each change.
          <div key={employment.employer_confirmed_at} className="space-y-3">
            <ScheduleForm employment={employment} onChanged={reload} />
            <EditTermsForm employment={employment} onChanged={reload} />
          </div>
        )}
      </Disclosure>
      <Disclosure title={t('salary.months')}>
        <SalaryMonths key={overview.months.length} overview={overview} />
        <SalaryHistory employment={employment} />
      </Disclosure>
      <Disclosure title={t('employment.documents')}>
        <Documents employment={employment} />
      </Disclosure>
      {active && <EndEmployment employment={employment} onChanged={reload} />}
    </div>
  )
}
