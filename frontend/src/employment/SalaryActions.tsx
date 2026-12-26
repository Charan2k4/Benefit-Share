/**
 * Employer forms for salary records (M5). The server re-checks every rule
 * (no overpayment, no future months, employment active); the checks here only
 * give quicker, friendlier feedback.
 */
import { useState, type FormEvent, type ReactNode } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Block, SectionHeader } from '@/components/ui/Section'
import { SelectField, TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import { Amount, MonthSelect } from '@/employment/ui'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { EmploymentDetail, EmploymentSalaryOverview, PaymentMethod } from '@/types/api'
import { newClientReference } from '@/utils/clientRef'
import { cn } from '@/utils/cn'
import { addMonths, currentMonth, employmentMonths, formatDate, formatMoney, formatMonth, parseAmount, parseHours, PAYMENT_METHODS, recentMonths, todayIso, toMonthParam } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

type Tab = 'salary' | 'payment' | 'advance' | 'overtime' | 'bonus' | 'adjustment'

interface FormProps {
  employment: EmploymentDetail
  overview: EmploymentSalaryOverview
  onSaved: () => void
}

/** Shared submit plumbing: one idempotency key per form, renewed after each success. */
function useRecordForm(onSaved: () => void) {
  const submit = useSubmit()
  const [reference, setReference] = useState(newClientReference)
  const [saved, setSaved] = useState(false)
  const save = async (action: (clientReference: string) => Promise<unknown>) => {
    setSaved(false)
    const result = await submit.run(() => action(reference))
    if (result === undefined) return false
    setReference(newClientReference())
    setSaved(true)
    onSaved()
    return true
  }
  return { ...submit, saved, save }
}

function FormFooter({ busy, error, saved, label }: { busy: boolean; error: string | null; saved: boolean; label: string }) {
  const { t } = useI18n()
  return (
    <>
      {error && <Alert tone="error">{error}</Alert>}
      {saved && <Alert tone="success">{t('salary.recorded')}</Alert>}
      <Button type="submit" loading={busy} className="w-full sm:w-auto">
        {label}
      </Button>
    </>
  )
}

/**
 * The person and the amount once more, before money is written down. A payment
 * to the wrong person or with a zero too many is hard to explain later.
 */
function Review({ kind, name, amount, details, busy, error, onSave, onChange }: {
  kind: 'payment' | 'advance' | 'bonus'
  name: string
  amount: string
  details: (string | null)[]
  busy: boolean
  error: string | null
  onSave: () => void
  onChange: () => void
}) {
  const { t } = useI18n()
  return (
    <div className="space-y-4 rounded-lg border border-brand-700 bg-white p-5">
      <h3 className="font-semibold">{t('review.title')}</h3>
      <div>
        <p className="text-lg">{t(`review.${kind}`, { name })}</p>
        <Amount value={amount} className="block text-4xl font-semibold text-brand-700" />
        <p className="mt-1">{details.filter(Boolean).join(' · ')}</p>
      </div>
      <p className="text-sm text-muted">{t('review.askWorker')}</p>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={onSave} loading={busy}>
          {t('review.save')}
        </Button>
        <Button variant="secondary" onClick={onChange} disabled={busy}>
          {t('review.change')}
        </Button>
      </div>
    </div>
  )
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="text-muted">{children}</p>
}

function SalaryForm({ employment, onSaved }: FormProps) {
  const { t } = useI18n()
  const form = useRecordForm(onSaved)
  const start = toMonthParam(employment.start_date)
  // Up to three months ahead, back to the start of the employment.
  const ahead = recentMonths(4, addMonths(currentMonth(), 3))
  const months = [...new Set([...ahead, ...employmentMonths(employment.start_date, null)])].filter((m) => m >= start)
  const [month, setMonth] = useState(months.includes(currentMonth()) ? currentMonth() : months[months.length - 1])
  const [amount, setAmount] = useState(employment.current_salary ? String(Number(employment.current_salary)) : '')
  const [notes, setNotes] = useState('')
  const [amountError, setAmountError] = useState<string | null>(null)

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    setAmountError(value ? null : t('salary.invalidAmount'))
    if (!value) return
    await form.save(() => api.setSalary(employment.id, { monthly_amount: value, effective_month: month, notes: blankToNull(notes) }))
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <Hint>{t('salary.setSalaryHint')}</Hint>
      <TextField label={t('salary.monthlyAmount')} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={amountError ?? undefined} />
      <MonthSelect label={t('salary.effectiveMonth')} value={month} months={months} onChange={setMonth} />
      <TextField label={t('common.notes')} optional maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <FormFooter busy={form.busy} error={form.error} saved={form.saved} label={t('salary.save')} />
    </form>
  )
}

export function PaymentForm({ employment, overview, onSaved }: FormProps) {
  const { t, language } = useI18n()
  const form = useRecordForm(onSaved)
  const months = employmentMonths(employment.start_date, employment.end_date)
  // Default to the oldest month that still has money due, else the newest month.
  const oldestDue = [...overview.months].reverse().find((m) => m.salary_set && Number(m.outstanding) > 0)
  const [month, setMonth] = useState(oldestDue?.month.slice(0, 7) ?? months[0])
  const summary = overview.months.find((m) => toMonthParam(m.month) === month)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayIso())
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [notes, setNotes] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [checked, setChecked] = useState<string | null>(null)

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    setFieldError(value ? null : t('salary.invalidAmount'))
    if (value && date) setChecked(value)
  }
  const save = async (value: string) => {
    const ok = await form.save((ref) =>
      api.recordPayment(employment.id, { amount: value, payment_date: date, period_month: month, payment_method: method, notes: blankToNull(notes), client_reference: ref }),
    )
    if (!ok) return
    setAmount('')
    setNotes('')
    setChecked(null)
  }

  if (checked) {
    return (
      <Review
        kind="payment"
        name={employment.worker?.full_name ?? ''}
        amount={checked}
        details={[t('txn.forMonth', { month: formatMonth(month, language) }), formatDate(date, language), t(`method.${method}`)]}
        busy={form.busy}
        error={form.error}
        onSave={() => void save(checked)}
        onChange={() => {
          form.setError(null)
          setChecked(null)
        }}
      />
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <MonthSelect label={t('salary.forMonth')} value={month} months={months} onChange={setMonth} />
      {summary && !summary.salary_set ? (
        <Alert tone="warning">{t('salary.needSalaryFirst')}</Alert>
      ) : (
        summary && <Hint>{t('salary.paymentHint', { month: formatMonth(month, language), amount: formatMoney(summary.outstanding, language) })}</Hint>
      )}
      <TextField label={t('salary.amount')} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={fieldError ?? undefined} />
      <TextField label={t('salary.paymentDate')} type="date" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
      <SelectField
        label={t('salary.method')}
        value={method}
        onChange={(e) => setMethod(e.target.value as PaymentMethod)}
        options={PAYMENT_METHODS.map((m) => ({ value: m, label: t(`method.${m}`) }))}
      />
      <TextField label={t('common.notes')} optional maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <FormFooter busy={form.busy} error={form.error} saved={form.saved} label={t('salary.save')} />
    </form>
  )
}

function AdvanceForm({ employment, onSaved }: FormProps) {
  const { t, language } = useI18n()
  const [checked, setChecked] = useState<string | null>(null)
  const form = useRecordForm(onSaved)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayIso())
  const [reason, setReason] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    setFieldError(value ? null : t('salary.invalidAmount'))
    if (value && date) setChecked(value)
  }
  const save = async (value: string) => {
    const ok = await form.save((ref) => api.recordAdvance(employment.id, { amount: value, given_on: date, reason: blankToNull(reason), client_reference: ref }))
    if (!ok) return
    setAmount('')
    setReason('')
    setChecked(null)
  }

  if (checked) {
    return (
      <Review
        kind="advance"
        name={employment.worker?.full_name ?? ''}
        amount={checked}
        details={[formatDate(date, language), blankToNull(reason)]}
        busy={form.busy}
        error={form.error}
        onSave={() => void save(checked)}
        onChange={() => {
          form.setError(null)
          setChecked(null)
        }}
      />
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <Hint>{t('salary.advanceHint')}</Hint>
      <TextField label={t('salary.amount')} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={fieldError ?? undefined} />
      <TextField label={t('salary.givenOn')} type="date" min={employment.start_date} max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
      <TextField label={t('common.reason')} optional maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      <FormFooter busy={form.busy} error={form.error} saved={form.saved} label={t('salary.save')} />
    </form>
  )
}

function OvertimeForm({ employment, onSaved }: FormProps) {
  const { t, language } = useI18n()
  const form = useRecordForm(onSaved)
  const months = employmentMonths(employment.start_date, employment.end_date)
  const [month, setMonth] = useState(months[0])
  const [hours, setHours] = useState('')
  const [rate, setRate] = useState('')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<{ hours?: string; rate?: string }>({})
  const cleanHours = parseHours(hours)
  const cleanRate = parseAmount(rate)

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setErrors({ hours: cleanHours ? undefined : t('salary.invalidHours'), rate: cleanRate ? undefined : t('salary.invalidAmount') })
    if (!cleanHours || !cleanRate) return
    const ok = await form.save((ref) =>
      api.recordOvertime(employment.id, { hours: cleanHours, hourly_rate: cleanRate, period_month: month, reason: blankToNull(reason), notes: null, client_reference: ref }),
    )
    if (ok) {
      setHours('')
      setReason('')
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <Hint>{t('salary.overtimeHint')}</Hint>
      <MonthSelect label={t('salary.forMonth')} value={month} months={months} onChange={setMonth} />
      <TextField label={t('salary.hours')} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} error={errors.hours} />
      <TextField
        label={t('salary.hourlyRate')}
        hint={employment.hourly_pay ? t('salary.normalRate', { amount: formatMoney(employment.hourly_pay, language) }) : undefined}
        inputMode="decimal"
        value={rate}
        onChange={(e) => setRate(e.target.value)}
        error={errors.rate}
      />
      {cleanHours && cleanRate && (
        <p className="font-semibold" aria-live="polite">
          {t('salary.overtimeSum', { hours: Number(cleanHours), rate: formatMoney(cleanRate, language), amount: formatMoney(Number(cleanHours) * Number(cleanRate), language) })}
        </p>
      )}
      <TextField label={t('common.reason')} optional maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      <FormFooter busy={form.busy} error={form.error} saved={form.saved} label={t('salary.save')} />
    </form>
  )
}

function BonusForm({ employment, onSaved }: FormProps) {
  const { t, language } = useI18n()
  const [checked, setChecked] = useState<string | null>(null)
  const form = useRecordForm(onSaved)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayIso())
  const [reason, setReason] = useState('')
  const [method, setMethod] = useState<PaymentMethod | ''>('cash')
  const [errors, setErrors] = useState<{ amount?: string; reason?: string }>({})

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    const next = { amount: value ? undefined : t('salary.invalidAmount'), reason: reason.trim().length >= 2 ? undefined : t('salary.reasonRequired') }
    setErrors(next)
    if (value && !next.reason && date) setChecked(value)
  }
  const save = async (value: string) => {
    const ok = await form.save((ref) =>
      api.recordBonus(employment.id, { amount: value, bonus_date: date, reason: reason.trim(), payment_method: method || null, notes: null, client_reference: ref }),
    )
    if (!ok) return
    setAmount('')
    setReason('')
    setChecked(null)
  }

  if (checked) {
    return (
      <Review
        kind="bonus"
        name={employment.worker?.full_name ?? ''}
        amount={checked}
        details={[formatDate(date, language), method ? t(`method.${method}`) : null, reason.trim()]}
        busy={form.busy}
        error={form.error}
        onSave={() => void save(checked)}
        onChange={() => {
          form.setError(null)
          setChecked(null)
        }}
      />
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <Hint>{t('salary.bonusHint')}</Hint>
      <TextField label={t('salary.amount')} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={errors.amount} />
      <TextField label={t('salary.givenOn')} type="date" min={employment.start_date} max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
      <TextField label={t('common.reason')} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} error={errors.reason} />
      <SelectField
        label={t('salary.method')}
        optional
        value={method}
        onChange={(e) => setMethod(e.target.value as PaymentMethod | '')}
        options={[...PAYMENT_METHODS.map((m) => ({ value: m, label: t(`method.${m}`) })), { value: '', label: t('method.none') }]}
      />
      <FormFooter busy={form.busy} error={form.error} saved={form.saved} label={t('salary.save')} />
    </form>
  )
}

function AdjustmentForm({ employment, onSaved }: FormProps) {
  const { t } = useI18n()
  const form = useRecordForm(onSaved)
  const months = employmentMonths(employment.start_date, employment.end_date)
  const [month, setMonth] = useState(months[0])
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<{ amount?: string; reason?: string }>({})

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount, { allowNegative: true })
    const next = { amount: value ? undefined : t('salary.invalidSignedAmount'), reason: reason.trim().length >= 2 ? undefined : t('salary.reasonRequired') }
    setErrors(next)
    if (!value || next.reason) return
    const ok = await form.save((ref) =>
      api.recordAdjustment(employment.id, { amount: value, period_month: month, reason: reason.trim(), notes: null, client_reference: ref }),
    )
    if (ok) {
      setAmount('')
      setReason('')
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <Hint>{t('salary.adjustmentHint')}</Hint>
      <MonthSelect label={t('salary.forMonth')} value={month} months={months} onChange={setMonth} />
      <TextField label={t('salary.adjustmentAmount')} inputMode="text" value={amount} onChange={(e) => setAmount(e.target.value)} error={errors.amount} />
      <TextField label={t('common.reason')} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} error={errors.reason} />
      <FormFooter busy={form.busy} error={form.error} saved={form.saved} label={t('salary.save')} />
    </form>
  )
}

export function SalaryActions(props: FormProps) {
  const { t } = useI18n()
  const hasSalary = props.overview.current_salary !== null || props.employment.salary_history.length > 0
  const active = props.employment.status === 'active'
  const [tab, setTab] = useState<Tab>(active && !hasSalary ? 'salary' : 'payment')
  const tabs: { id: Tab; label: string }[] = [
    { id: 'payment', label: t('salary.payment') },
    { id: 'advance', label: t('salary.advance') },
    { id: 'overtime', label: t('salary.overtime') },
    { id: 'bonus', label: t('salary.bonus') },
    { id: 'adjustment', label: t('salary.adjustment') },
    { id: 'salary', label: t('salary.setSalary') },
  ]
  // After the work has ended, the final salary can still be settled, but no
  // new salary or advance can be agreed.
  const available = active ? tabs : tabs.filter((item) => item.id !== 'advance' && item.id !== 'salary')
  const Form = { salary: SalaryForm, payment: PaymentForm, advance: AdvanceForm, overtime: OvertimeForm, bonus: BonusForm, adjustment: AdjustmentForm }[tab]

  return (
    <Block>
      <SectionHeader title={t('salary.addRecord')} description={active ? undefined : t('salary.endedSettle')} />
      <div role="group" aria-label={t('salary.addRecord')} className="mb-5 flex flex-wrap gap-2">
        {available.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
            className={cn(
              'min-h-12 rounded-lg border px-4 text-sm font-semibold',
              tab === item.id ? 'border-brand-700 bg-brand-700 text-white' : 'border-edge bg-white text-brand-700 hover:bg-brand-50',
            )}
          >
            {item.label}
          </button>
        ))}
      </div>
      {/* key: a fresh form (and a fresh idempotency key) for each tab */}
      <Form key={tab} {...props} />
    </Block>
  )
}
