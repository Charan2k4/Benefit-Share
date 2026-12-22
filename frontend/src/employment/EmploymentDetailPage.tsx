/**
 * One employment, seen by either party (the API decides who may open it and
 * reports `viewer_role`). Work terms, acknowledgement, salary month by month,
 * records, documents and ending the work.
 */
import { ArrowLeft, CalendarRange, FileText, History, PencilLine, Phone, Wallet, XCircle } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert } from '@/components/ui/Alert'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { TextField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Spinner'
import { useI18n } from '@/contexts/I18nContext'
import { LoadError } from '@/dashboards/PageStates'
import { SalaryActions } from '@/employment/SalaryActions'
import { SalaryRecords } from '@/employment/SalaryRecords'
import { Amount, ConfirmCheckbox, Detail, EmploymentBadge, MoneyBreakdown, MonthSelect } from '@/employment/ui'
import { useAsync } from '@/hooks/useAsync'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { EmploymentDetail, EmploymentSalaryOverview } from '@/types/api'
import { cn } from '@/utils/cn'
import { employmentMonths, formatDate, formatMonth, todayIso, toMonthParam } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

function counterpartName(employment: EmploymentDetail) {
  if (employment.viewer_role === 'worker') return employment.employer?.household_name ?? employment.employer?.full_name ?? ''
  return employment.worker?.full_name ?? ''
}

function TermsCard({ employment }: { employment: EmploymentDetail }) {
  const { t, language } = useI18n()
  const party = employment.viewer_role === 'worker' ? employment.employer : employment.worker
  return (
    <Card>
      <SectionHeader title={t('employment.details')} icon={<CalendarRange className="size-5" aria-hidden />} />
      <dl className="grid gap-4 sm:grid-cols-2">
        <Detail label={t('employment.work')}>{employment.work_description}</Detail>
        <Detail label={t('employment.salary')}>{employment.current_salary ? <Amount value={employment.current_salary} /> : t('employment.notSet')}</Detail>
        <Detail label={t('employment.startDate')}>{formatDate(employment.start_date, language)}</Detail>
        {employment.end_date && <Detail label={t('employment.endDate')}>{formatDate(employment.end_date, language)}</Detail>}
        <Detail label={t('employment.schedule')}>{employment.work_schedule ?? '—'}</Detail>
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
    </Card>
  )
}

function AcknowledgementBanner({ employment, onChanged }: { employment: EmploymentDetail; onChanged: () => void }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit(t('errors.generic'))
  if (employment.worker_acknowledged_at) {
    const date = formatDate(employment.worker_acknowledged_at, language)
    return <Alert tone="success">{employment.viewer_role === 'worker' ? t('employment.acknowledged', { date }) : t('employment.workerAcknowledged', { date })}</Alert>
  }
  if (employment.status !== 'active') return null
  if (employment.viewer_role === 'employer') return <Alert tone="info">{t('employment.waitingAck')}</Alert>
  const acknowledge = async () => {
    if (await run(() => api.acknowledgeEmployment(employment.id))) onChanged()
  }
  return (
    <div className="space-y-3 rounded-2xl border-2 border-marigold-100 bg-marigold-50 p-5">
      <p className="text-lg font-bold text-marigold-800">{t('employment.ackTitle')}</p>
      <p className="text-marigold-800">{t('employment.ackBody')}</p>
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
  const [schedule, setSchedule] = useState(employment.work_schedule ?? '')
  const [payDay, setPayDay] = useState(employment.payment_day ? String(employment.payment_day) : '')
  const [confirmed, setConfirmed] = useState(false)
  const [errors, setErrors] = useState<{ work?: string; payDay?: string; confirm?: string }>({})
  const { busy, error, run } = useSubmit(t('errors.generic'))

  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)} icon={<PencilLine className="size-5" aria-hidden />}>
        {t('employment.editTerms')}
      </Button>
    )
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const day = payDay.trim() === '' ? null : Number(payDay)
    const next = {
      work: work.trim().length >= 2 ? undefined : t('validation.required'),
      payDay: day === null || (Number.isInteger(day) && day >= 1 && day <= 31) ? undefined : t('employment.paymentDay'),
      confirm: confirmed ? undefined : t('employment.confirmRequired'),
    }
    setErrors(next)
    if (next.work || next.payDay || next.confirm) return
    const body = {
      work_description: work.trim(),
      work_schedule: blankToNull(schedule),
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
    <Card>
      <SectionHeader title={t('employment.editTerms')} description={t('employment.editHint')} icon={<PencilLine className="size-5" aria-hidden />} />
      <form onSubmit={submit} noValidate className="space-y-4">
        <TextField label={t('employment.work')} maxLength={300} value={work} onChange={(e) => setWork(e.target.value)} error={errors.work} />
        <TextField label={t('employment.startDate')} type="date" hint={t('employment.startLocked')} value={start} onChange={(e) => setStart(e.target.value)} />
        <TextField label={t('employment.schedule')} optional maxLength={300} value={schedule} onChange={(e) => setSchedule(e.target.value)} />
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
    </Card>
  )
}

function EndEmploymentCard({ employment, onChanged }: { employment: EmploymentDetail; onChanged: () => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState(todayIso())
  const [reason, setReason] = useState('')
  const { busy, error, run } = useSubmit(t('errors.generic'))
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (await run(() => api.endEmployment(employment.id, { end_date: date, reason: blankToNull(reason) }))) onChanged()
  }
  return (
    <Card>
      <SectionHeader title={t('employment.end')} description={t('employment.endHint')} icon={<XCircle className="size-5" aria-hidden />} />
      {!open ? (
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {t('employment.end')}
        </Button>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <TextField label={t('employment.endDate')} type="date" min={employment.start_date} value={date} onChange={(e) => setDate(e.target.value)} />
          <TextField label={t('common.reason')} optional maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          {error && <Alert tone="error">{error}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="danger" loading={busy}>
              {t('employment.endButton')}
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  )
}

function SalaryMonths({ overview }: { overview: EmploymentSalaryOverview }) {
  const { t, language } = useI18n()
  const [selected, setSelected] = useState(overview.months[0]?.month ?? '')
  const summary = overview.months.find((m) => m.month === selected)
  return (
    <Card>
      <SectionHeader title={t('salary.title')} icon={<Wallet className="size-5" aria-hidden />} />
      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        <div className={cn('rounded-2xl border p-4', Number(overview.total_outstanding) > 0 ? 'border-marigold-100 bg-marigold-50' : 'border-sand-200 bg-sand-50')}>
          <p className="text-sm text-muted">{t('money.totalOutstanding')}</p>
          <p className="text-2xl font-bold">
            <Amount value={overview.total_outstanding} />
          </p>
        </div>
        <div className="rounded-2xl border border-sand-200 bg-sand-50 p-4">
          <p className="text-sm text-muted">{t('money.advanceBalance')}</p>
          <p className="text-2xl font-bold">
            <Amount value={overview.advance_balance} />
          </p>
        </div>
      </div>
      {overview.months.length === 0 || !summary ? (
        <p className="text-muted">{t('salary.noMonths')}</p>
      ) : (
        <div className="space-y-4">
          <MonthSelect value={selected} months={overview.months.map((m) => m.month)} onChange={setSelected} />
          <div>
            <h3 className="mb-1 font-bold">{formatMonth(summary.month, language)}</h3>
            {!summary.active ? (
              <p className="text-muted">{t('money.notActive')}</p>
            ) : (
              <>
                {!summary.salary_set && <Alert tone="warning" className="mb-3">{t('money.salaryNotSet')}</Alert>}
                <MoneyBreakdown figures={summary} />
              </>
            )}
          </div>
          <p className="text-xs text-muted">{t('money.formula')}</p>
        </div>
      )}
    </Card>
  )
}

function DocumentsCard({ employment }: { employment: EmploymentDetail }) {
  const { t } = useI18n()
  const months = employmentMonths(employment.start_date, employment.end_date)
  const [month, setMonth] = useState(months[0] ?? toMonthParam(employment.start_date))
  return (
    <Card>
      <SectionHeader title={t('employment.documents')} description={t('employment.documentsHint')} icon={<FileText className="size-5" aria-hidden />} />
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end">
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
    </Card>
  )
}

function SalaryHistory({ employment }: { employment: EmploymentDetail }) {
  const { t, language } = useI18n()
  if (employment.salary_history.length === 0) return null
  return (
    <Card>
      <SectionHeader title={t('employment.salaryHistory')} icon={<History className="size-5" aria-hidden />} />
      <ul className="divide-y divide-sand-200">
        {employment.salary_history.map((arrangement) => (
          <li key={arrangement.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <span>{t('employment.fromMonth', { month: formatMonth(arrangement.effective_from, language) })}</span>
            <span className="font-semibold">
              <Amount value={arrangement.monthly_amount} />
            </span>
            {arrangement.notes && <span className="w-full text-sm text-muted">{arrangement.notes}</span>}
          </li>
        ))}
      </ul>
    </Card>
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
  const isEmployer = employment.viewer_role === 'employer'
  const active = employment.status === 'active'
  const backTo = isEmployer ? '/employer/workers' : '/worker/work'

  return (
    <div className="space-y-6">
      <div>
        <Link to={backTo} className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline">
          <ArrowLeft className="size-4" aria-hidden />
          {t('common.back')}
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{counterpartName(employment)}</h1>
          <EmploymentBadge status={employment.status} />
        </div>
        {!isEmployer && employment.employer?.household_name && <p className="text-muted">{employment.employer.full_name}</p>}
      </div>

      <AcknowledgementBanner employment={employment} onChanged={reload} />
      {!active && (
        <Alert tone="info" title={t('employment.ended', { date: formatDate(employment.end_date, language) })}>
          {employment.ended_reason ? t('employment.endedReason', { reason: employment.ended_reason }) : null}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <TermsCard employment={employment} />
        <SalaryMonths key={overview.months.length} overview={overview} />
      </div>

      {isEmployer && active && <SalaryActions employment={employment} overview={overview} onSaved={reload} />}
      {isEmployer && !active && <Alert tone="info">{t('salary.endedNoRecords')}</Alert>}

      <SalaryRecords employment={employment} transactions={overview.transactions} advances={overview.advances} onChanged={reload} />

      <div className="grid gap-6 lg:grid-cols-2">
        <DocumentsCard employment={employment} />
        <SalaryHistory employment={employment} />
      </div>

      {isEmployer && active && <EditTermsForm key={employment.employer_confirmed_at} employment={employment} onChanged={reload} />}
      {active && <EndEmploymentCard employment={employment} onChanged={reload} />}
    </div>
  )
}
