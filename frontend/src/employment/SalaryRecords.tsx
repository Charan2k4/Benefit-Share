/**
 * Payments and advances of one employment. Employers can correct or cancel a
 * record and take back or waive an advance; workers confirm each record or say
 * what is wrong. Nothing is ever edited or deleted.
 */
import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { RowList, Section } from '@/components/ui/Section'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { RecordAnswers } from '@/employment/RecordAnswers'
import { plainNumber } from '@/employment/schedule'
import { AdvanceStatusText, Amount, MonthSelect } from '@/employment/ui'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { EmploymentDetail, SalaryAdvance, SalaryTransaction } from '@/types/api'
import { newClientReference } from '@/utils/clientRef'
import { cn } from '@/utils/cn'
import { employmentMonths, formatDate, formatMoney, formatMonth, parseAmount, todayIso } from '@/utils/money'

interface RecordProps {
  employment: EmploymentDetail
  onChanged: () => void
}

/** "Cancel this record", then a reason. */
function CancelRecord({ action, onChanged }: { action: (reason: string) => Promise<unknown>; onChanged: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className="min-h-12 text-sm font-semibold text-danger-700 underline underline-offset-4">
        {t('salary.void')}
      </button>
    )
  }
  return (
    <ReasonForm
      label={t('salary.voidReason')}
      explain={t('salary.voidHint')}
      button={t('salary.void')}
      required
      danger
      busy={busy}
      error={error}
      onSubmit={(reason) => void run(() => action(reason ?? '')).then((saved) => saved && onChanged())}
      onCancel={() => setAsking(false)}
    />
  )
}

function TransactionItem({ transaction, employment, onChanged }: RecordProps & { transaction: SalaryTransaction }) {
  const { t, language } = useI18n()
  const viewer = employment.viewer_role
  const voided = transaction.voided_at !== null
  const details = [
    formatDate(transaction.transaction_date, language),
    transaction.transaction_type !== 'bonus' && t('txn.forMonth', { month: formatMonth(transaction.period_month, language) }),
    transaction.payment_method && t(`method.${transaction.payment_method}`),
  ].filter(Boolean)

  return (
    <li className="space-y-2 py-4">
      <div className={cn(voided && 'opacity-60')}>
        <p className={cn('flex flex-wrap justify-between gap-x-4 text-lg font-semibold', voided && 'line-through')}>
          <span>{t(`txn.${transaction.transaction_type}`)}</span>
          <Amount value={transaction.amount} className={Number(transaction.amount) < 0 ? 'text-danger-700' : undefined} />
        </p>
        <p className="text-sm text-muted">{details.join(' · ')}</p>
        {transaction.hours && (
          <p className="text-sm text-muted">{t('txn.hoursTimesRate', { hours: plainNumber(transaction.hours), rate: formatMoney(transaction.hourly_rate, language) })}</p>
        )}
        {transaction.reason && <p className="text-sm text-muted">{transaction.reason}</p>}
        {transaction.notes && <p className="text-sm text-muted">{transaction.notes}</p>}
        <p className="text-sm text-muted">{t('agreement.entered.employer')}</p>
      </div>
      {voided ? (
        <StatusText>{t('txn.voidedReason', { reason: transaction.void_reason ?? '' })}</StatusText>
      ) : (
        <>
          <RecordAnswers kind="transactions" record={transaction} viewer={viewer} onChanged={onChanged} />
          {viewer === 'employer' && <CancelRecord action={(reason) => api.voidTransaction(employment.id, transaction.id, reason)} onChanged={onChanged} />}
        </>
      )}
    </li>
  )
}

function DeductForm({ advance, employment, onDone, onCancel }: { advance: SalaryAdvance; employment: EmploymentDetail; onDone: () => void; onCancel: () => void }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const [reference] = useState(newClientReference)
  const advanceMonth = advance.given_on.slice(0, 7)
  const months = employmentMonths(employment.start_date, employment.end_date).filter((m) => m >= advanceMonth)
  const [month, setMonth] = useState(months[0] ?? advanceMonth)
  const [amount, setAmount] = useState(String(Number(advance.remaining)))
  const [date, setDate] = useState(todayIso())
  const [amountError, setAmountError] = useState<string>()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    setAmountError(value ? undefined : t('salary.invalidAmount'))
    if (!value) return
    const body = { amount: value, period_month: month, deduction_date: date, notes: null, client_reference: reference }
    if (await run(() => api.deductAdvance(employment.id, advance.id, body))) onDone()
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4 border-l-2 border-brand-700 pl-4">
      <p className="text-muted">{t('salary.deductHint', { amount: formatMoney(advance.remaining, language) })}</p>
      <TextField label={t('salary.amount')} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={amountError} />
      <MonthSelect label={t('salary.forMonth')} value={month} months={months} onChange={setMonth} />
      <TextField label={t('salary.deductDate')} type="date" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {t('salary.deduct')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

/** Which salaries the advance was taken back from. */
function TakenBack({ deductions }: { deductions: SalaryTransaction[] }) {
  const { t, language } = useI18n()
  if (deductions.length === 0) return null
  return (
    <div className="text-sm text-muted">
      <p className="font-medium text-ink">{t('advance.takenBack')}</p>
      <ul>
        {deductions.map((deduction) => (
          <li key={deduction.id}>{t('advance.takenBackFrom', { amount: formatMoney(deduction.amount, language), month: formatMonth(deduction.period_month, language) })}</li>
        ))}
      </ul>
    </div>
  )
}

/** Household: take an open advance back from a salary, or let the worker keep it. */
function SettleAdvance({ advance, employment, onChanged }: RecordProps & { advance: SalaryAdvance }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const [panel, setPanel] = useState<null | 'deduct' | 'waive'>(null)
  if (panel === 'deduct') return <DeductForm advance={advance} employment={employment} onDone={onChanged} onCancel={() => setPanel(null)} />
  if (panel === 'waive') {
    return (
      <div className="space-y-4 border-l-2 border-brand-700 pl-4">
        <p>{t('salary.waiveConfirm', { amount: formatMoney(advance.remaining, language) })}</p>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => void run(() => api.waiveAdvance(employment.id, advance.id)).then((saved) => saved && onChanged())} loading={busy}>
            {t('salary.waiveButton')}
          </Button>
          <Button variant="secondary" onClick={() => setPanel(null)} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap gap-3">
      <Button variant="secondary" onClick={() => setPanel('deduct')}>
        {t('salary.deduct')}
      </Button>
      <Button variant="ghost" onClick={() => setPanel('waive')}>
        {t('salary.waive')}
      </Button>
    </div>
  )
}

function AdvanceItem({ advance, deductions, employment, onChanged }: RecordProps & { advance: SalaryAdvance; deductions: SalaryTransaction[] }) {
  const { t, language } = useI18n()
  const viewer = employment.viewer_role
  const voided = advance.voided_at !== null
  // Open advances can still be settled after the work has ended.
  const open = !voided && (advance.status === 'outstanding' || advance.status === 'partially_recovered')

  return (
    <li className="space-y-2 py-4">
      <div className={cn(voided && 'opacity-60')}>
        <p className={cn('flex flex-wrap justify-between gap-x-4 text-lg font-semibold', voided && 'line-through')}>
          <span>{t('txn.advance')}</span>
          <Amount value={advance.amount} />
        </p>
        <p className="text-sm text-muted">{t('advance.givenOn', { date: formatDate(advance.given_on, language) })}</p>
        {advance.reason && <p className="text-sm text-muted">{advance.reason}</p>}
        <p className="text-sm text-muted">{t('agreement.entered.employer')}</p>
      </div>
      {voided ? (
        <StatusText>{t('txn.voidedReason', { reason: advance.void_reason ?? '' })}</StatusText>
      ) : (
        <>
          {open && <p className="font-medium">{t('advance.remaining', { amount: formatMoney(advance.remaining, language) })}</p>}
          <TakenBack deductions={deductions} />
          <AdvanceStatusText status={advance.status} />
          <RecordAnswers kind="advances" record={advance} viewer={viewer} onChanged={onChanged} />
          {viewer === 'employer' && open && <SettleAdvance advance={advance} employment={employment} onChanged={onChanged} />}
          {viewer === 'employer' && <CancelRecord action={(reason) => api.voidAdvance(employment.id, advance.id, reason)} onChanged={onChanged} />}
        </>
      )}
    </li>
  )
}

/** Long lists start short; the rest is one tap away. */
const FIRST = 6

export function SalaryRecords({ employment, transactions, advances, onChanged }: RecordProps & { transactions: SalaryTransaction[]; advances: SalaryAdvance[] }) {
  const { t } = useI18n()
  const [all, setAll] = useState(false)
  const shown = all ? transactions : transactions.filter((txn, index) => index < FIRST || txn.worker_status === 'disputed')
  return (
    <>
      <Section title={t('salary.records')}>
        {transactions.length === 0 ? (
          <p className="text-muted">{t('salary.noRecords')}</p>
        ) : (
          <RowList>
            {shown.map((transaction) => (
              <TransactionItem key={transaction.id} transaction={transaction} employment={employment} onChanged={onChanged} />
            ))}
          </RowList>
        )}
        {shown.length < transactions.length && (
          <Button variant="secondary" onClick={() => setAll(true)}>
            {t('salary.showAll', { count: transactions.length })}
          </Button>
        )}
      </Section>
      {advances.length > 0 && (
        <Section title={t('salary.advances')} id="advances">
          <RowList>
            {advances.map((advance) => (
              <AdvanceItem
                key={advance.id}
                advance={advance}
                deductions={transactions.filter((txn) => txn.advance_id === advance.id && !txn.voided_at)}
                employment={employment}
                onChanged={onChanged}
              />
            ))}
          </RowList>
        </Section>
      )}
    </>
  )
}
