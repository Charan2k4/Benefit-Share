/** What was agreed about the work, and the forms of the household to change it. */
import { Phone } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { Switch } from '@/components/ui/Switch'
import { useI18n } from '@/contexts/I18nContext'
import { ScheduleText } from '@/employment/ScheduleText'
import { Amount, ConfirmCheckbox, Detail } from '@/employment/ui'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { EmploymentDetail } from '@/types/api'
import { firstName } from '@/utils/format'
import { formatDate, formatMoney, formatMonth } from '@/utils/money'

export interface JobProps {
  employment: EmploymentDetail
  onChanged: () => void
}

export function Terms({ employment }: { employment: EmploymentDetail }) {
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
      <Detail label={t('employment.salaryDay')}>
        {employment.payment_day ? t('employment.paymentDayValue', { day: employment.payment_day }) : t('employment.notSet')}
      </Detail>
      {employment.hourly_pay && <Detail label={t('hourly.title')}>{t('hourly.about', { amount: formatMoney(employment.hourly_pay, language) })}</Detail>}
      {party?.phone && (
        <Detail label={t('employment.phone')}>
          <a href={`tel:${party.phone}`} className="inline-flex min-h-12 items-center gap-1.5 text-brand-700 underline underline-offset-4">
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

export function SalaryHistory({ employment }: { employment: EmploymentDetail }) {
  const { language, t } = useI18n()
  if (employment.salary_history.length === 0) return null
  return (
    <div className="mt-6">
      <h3 className="font-semibold">{t('employment.salaryHistory')}</h3>
      <ul className="divide-y divide-sand-300">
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

export function EditTermsForm({ employment, onChanged }: JobProps) {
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
      <Button variant="secondary" onClick={() => setOpen(true)}>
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
    <form onSubmit={submit} noValidate className="space-y-4 border-t border-sand-300 pt-5">
      <h3 className="font-semibold">{t('employment.editTerms')}</h3>
      <p className="text-muted">{t('employment.editHint')}</p>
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
  )
}

/** The employer can switch off messages about late arrivals, one worker at a time. */
export function ArrivalAlerts({ employment, onChanged }: JobProps) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const save = async (on: boolean) => {
    if (await run(() => api.setArrivalAlerts(employment.id, on))) onChanged()
  }
  return (
    <div>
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
