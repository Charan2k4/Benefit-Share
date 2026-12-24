/**
 * Salary records and advances for one employment. Employers can cancel
 * (void) a record or deduct/waive an advance; workers confirm or question
 * each record. Nothing is ever edited or deleted.
 */
import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Section, RowList } from '@/components/ui/Card'
import { TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import { StatusText } from '@/components/ui/Status'
import { plainNumber } from '@/employment/schedule'
import { AdvanceStatusText, Amount, MonthSelect, ResponseStatusText } from '@/employment/ui'
import { WorkerResponseControls } from '@/employment/WorkerResponseControls'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { EmploymentDetail, SalaryAdvance, SalaryTransaction } from '@/types/api'
import { newClientReference } from '@/utils/clientRef'
import { cn } from '@/utils/cn'
import { employmentMonths, formatDate, formatMoney, formatMonth, parseAmount, todayIso } from '@/utils/money'

type Panel = null | 'void' | 'dispute' | 'deduct' | 'waive'

interface RecordProps {
  employment: EmploymentDetail
  onChanged: () => void
}

/** Employer: give a reason, then cancel the record. */
function VoidForm({ onVoid, onCancel }: { onVoid: (reason: string) => Promise<boolean>; onCancel: () => void }) {
  const { t } = useI18n()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (reason.trim().length < 2) {
      setError(t('salary.reasonRequired'))
      return
    }
    setBusy(true)
    await onVoid(reason.trim())
    setBusy(false)
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-xl bg-sand-50 p-3">
      <p className="text-sm text-muted">{t('salary.voidHint')}</p>
      <TextField label={t('salary.voidReason')} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} error={error ?? undefined} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="danger" loading={busy}>
          {t('salary.void')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

function TransactionItem({ transaction, employment, onChanged }: RecordProps & { transaction: SalaryTransaction }) {
  const { t, language } = useI18n()
  const { error, run } = useSubmit()
  const [panel, setPanel] = useState<Panel>(null)
  const isEmployer = employment.viewer_role === 'employer'
  const voided = transaction.voided_at !== null
  const amount = Number(transaction.amount)
  const showsMonth = transaction.transaction_type !== 'bonus'

  const voidRecord = async (reason: string) => {
    const ok = (await run(() => api.voidTransaction(employment.id, transaction.id, reason))) !== undefined
    if (ok) {
      setPanel(null)
      onChanged()
    }
    return ok
  }
  const respond = async (response: 'acknowledged' | 'disputed', note: string | null) => {
    const ok = (await run(() => api.respondToRecord('transactions', transaction.id, { response, note }))) !== undefined
    if (ok) onChanged()
    return ok
  }

  return (
    <li className="space-y-2 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className={cn(voided && 'opacity-60')}>
          <p className={cn('font-semibold', voided && 'line-through')}>
            {t(`txn.${transaction.transaction_type}`)} ·{' '}
            <Amount value={transaction.amount} className={amount < 0 ? 'text-red-700' : undefined} />
          </p>
          <p className="text-sm text-muted">
            {formatDate(transaction.transaction_date, language)}
            {showsMonth && ` · ${t('txn.forMonth', { month: formatMonth(transaction.period_month, language) })}`}
            {transaction.payment_method && ` · ${t(`method.${transaction.payment_method}`)}`}
          </p>
          {transaction.hours && (
            <p className="text-sm text-muted">
              {t('txn.hoursTimesRate', { hours: plainNumber(transaction.hours), rate: formatMoney(transaction.hourly_rate, language) })}
            </p>
          )}
          {transaction.reason && <p className="text-sm text-muted">{transaction.reason}</p>}
          {transaction.notes && <p className="text-sm text-muted">{transaction.notes}</p>}
        </div>
      </div>
      {voided ? (
        <StatusText>{t('txn.voidedReason', { reason: transaction.void_reason ?? '' })}</StatusText>
      ) : (
        <ResponseStatusText status={transaction.worker_status} viewer={employment.viewer_role} />
      )}
      {transaction.worker_note && <p className="text-sm text-marigold-800">{t('salary.workerNote', { note: transaction.worker_note })}</p>}
      {error && <Alert tone="error">{error}</Alert>}
      {!voided && isEmployer && (
        panel === 'void' ? (
          <VoidForm onVoid={voidRecord} onCancel={() => setPanel(null)} />
        ) : (
          <button type="button" onClick={() => setPanel('void')} className="min-h-12 font-semibold text-red-700 underline-offset-4 hover:underline">
            {t('salary.void')}
          </button>
        )
      )}
      {!voided && !isEmployer && <WorkerResponseControls status={transaction.worker_status} onRespond={respond} />}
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
  const [amountError, setAmountError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    setAmountError(value ? null : t('salary.invalidAmount'))
    if (!value) return
    const result = await run(() =>
      api.deductAdvance(employment.id, advance.id, { amount: value, period_month: month, deduction_date: date, notes: null, client_reference: reference }),
    )
    if (result) onDone()
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3 rounded-xl bg-sand-50 p-3">
      <p className="text-sm text-muted">{t('salary.deductHint', { amount: formatMoney(advance.remaining, language) })}</p>
      <TextField label={t('salary.amount')} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={amountError ?? undefined} />
      <MonthSelect label={t('salary.forMonth')} value={month} months={months} onChange={setMonth} />
      <TextField label={t('salary.deductDate')} type="date" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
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

function AdvanceItem({ advance, deductions, employment, onChanged }: RecordProps & { advance: SalaryAdvance; deductions: SalaryTransaction[] }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const [panel, setPanel] = useState<Panel>(null)
  const isEmployer = employment.viewer_role === 'employer'
  const voided = advance.voided_at !== null
  const open = !voided && (advance.status === 'outstanding' || advance.status === 'partially_recovered')
  // Open advances can still be settled after the work has ended.
  const canAct = isEmployer

  const done = () => {
    setPanel(null)
    onChanged()
  }
  const waive = async () => {
    if ((await run(() => api.waiveAdvance(employment.id, advance.id))) !== undefined) done()
  }
  const voidAdvance = async (reason: string) => {
    const ok = (await run(() => api.voidAdvance(employment.id, advance.id, reason))) !== undefined
    if (ok) done()
    return ok
  }
  const respond = async (response: 'acknowledged' | 'disputed', note: string | null) => {
    const ok = (await run(() => api.respondToRecord('advances', advance.id, { response, note }))) !== undefined
    if (ok) onChanged()
    return ok
  }

  return (
    <li className="space-y-2 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className={cn(voided && 'opacity-60')}>
          <p className={cn('font-semibold', voided && 'line-through')}>
            {t('txn.advance')} · <Amount value={advance.amount} />
          </p>
          <p className="text-sm text-muted">{t('advance.givenOn', { date: formatDate(advance.given_on, language) })}</p>
          {advance.reason && <p className="text-sm text-muted">{advance.reason}</p>}
          {open && <p className="text-sm font-medium text-brand-800">{t('advance.remaining', { amount: formatMoney(advance.remaining, language) })}</p>}
        </div>
      </div>
      {voided ? (
        <StatusText>{t('txn.voidedReason', { reason: advance.void_reason ?? '' })}</StatusText>
      ) : (
        <>
          <TakenBack deductions={deductions} />
          <AdvanceStatusText status={advance.status} />
          <ResponseStatusText status={advance.worker_status} viewer={employment.viewer_role} />
        </>
      )}
      {advance.worker_note && <p className="text-sm text-marigold-800">{t('salary.workerNote', { note: advance.worker_note })}</p>}
      {error && <Alert tone="error">{error}</Alert>}

      {canAct && !voided && panel === null && (
        <div className="flex flex-wrap gap-3">
          {open && (
            <>
              <Button variant="secondary" onClick={() => setPanel('deduct')}>
                {t('salary.deduct')}
              </Button>
              <Button variant="ghost" onClick={() => setPanel('waive')}>
                {t('salary.waive')}
              </Button>
            </>
          )}
          <button type="button" onClick={() => setPanel('void')} className="min-h-12 font-semibold text-red-700 underline-offset-4 hover:underline">
            {t('salary.void')}
          </button>
        </div>
      )}
      {panel === 'deduct' && <DeductForm advance={advance} employment={employment} onDone={done} onCancel={() => setPanel(null)} />}
      {panel === 'waive' && (
        <div className="space-y-3 rounded-xl bg-sand-50 p-3">
          <p className="text-sm">{t('salary.waiveConfirm', { amount: formatMoney(advance.remaining, language) })}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void waive()} loading={busy}>
              {t('salary.waiveButton')}
            </Button>
            <Button variant="secondary" onClick={() => setPanel(null)} disabled={busy}>
              {t('common.cancel')}
            </Button>
          </div>
        </div>
      )}
      {panel === 'void' && <VoidForm onVoid={voidAdvance} onCancel={() => setPanel(null)} />}
      {!voided && !isEmployer && <WorkerResponseControls status={advance.worker_status} onRespond={respond} />}
    </li>
  )
}

export function SalaryRecords({ employment, transactions, advances, onChanged }: RecordProps & { transactions: SalaryTransaction[]; advances: SalaryAdvance[] }) {
  const { t } = useI18n()
  return (
    <>
      <Section title={t('salary.records')}>
        {transactions.length === 0 ? (
          <p className="text-muted">{t('salary.noRecords')}</p>
        ) : (
          <RowList>
            {transactions.map((transaction) => (
              <TransactionItem key={transaction.id} transaction={transaction} employment={employment} onChanged={onChanged} />
            ))}
          </RowList>
        )}
      </Section>
      {advances.length > 0 && (
        <Section title={t('salary.advances')}>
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
