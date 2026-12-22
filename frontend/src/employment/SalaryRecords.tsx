/**
 * Salary records and advances for one employment. Employers can cancel
 * (void) a record or deduct/waive an advance; workers confirm or question
 * each record. Nothing is ever edited or deleted.
 */
import { HandCoins, ListChecks } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Card, SectionHeader } from '@/components/ui/Card'
import { TextField } from '@/components/ui/Field'
import { useI18n } from '@/contexts/I18nContext'
import { AdvanceBadge, Amount, MonthSelect, ResponseBadge } from '@/employment/ui'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { EmploymentDetail, SalaryAdvance, SalaryTransaction, WorkerResponse } from '@/types/api'
import { newClientReference } from '@/utils/clientRef'
import { cn } from '@/utils/cn'
import { employmentMonths, formatDate, formatMoney, formatMonth, parseAmount, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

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

/** Worker: confirm a record, or say what is wrong with it. */
function WorkerResponseControls({
  status,
  onRespond,
}: {
  status: WorkerResponse
  onRespond: (response: 'acknowledged' | 'disputed', note: string | null) => Promise<boolean>
}) {
  const { t } = useI18n()
  const [disputing, setDisputing] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<null | 'ack' | 'dispute'>(null)
  if (status !== 'pending' && !disputing) return null
  const respond = async (response: 'acknowledged' | 'disputed') => {
    setBusy(response === 'acknowledged' ? 'ack' : 'dispute')
    const ok = await onRespond(response, blankToNull(note))
    setBusy(null)
    if (ok) setDisputing(false)
  }
  if (disputing) {
    return (
      <div className="space-y-3 rounded-xl bg-sand-50 p-3">
        <TextField label={t('salary.disputeNote')} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void respond('disputed')} loading={busy === 'dispute'}>
            {t('salary.sendDispute')}
          </Button>
          <Button variant="secondary" onClick={() => setDisputing(false)} disabled={busy !== null}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => void respond('acknowledged')} loading={busy === 'ack'}>
        {t('salary.confirmRecord')}
      </Button>
      <Button variant="secondary" onClick={() => setDisputing(true)} disabled={busy !== null}>
        {t('salary.dispute')}
      </Button>
    </div>
  )
}

function TransactionItem({ transaction, employment, onChanged }: RecordProps & { transaction: SalaryTransaction }) {
  const { t, language } = useI18n()
  const { error, run } = useSubmit(t('errors.generic'))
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
          {transaction.reason && <p className="text-sm text-muted">{transaction.reason}</p>}
          {transaction.notes && <p className="text-sm text-muted">{transaction.notes}</p>}
        </div>
        {voided ? <span className="text-sm font-semibold text-muted">{t('txn.voided')}</span> : <ResponseBadge status={transaction.worker_status} />}
      </div>
      {voided && transaction.void_reason && <p className="text-sm text-muted">{t('txn.voidedReason', { reason: transaction.void_reason })}</p>}
      {transaction.worker_note && <p className="text-sm text-marigold-800">{t('salary.workerNote', { note: transaction.worker_note })}</p>}
      {error && <Alert tone="error">{error}</Alert>}
      {!voided && isEmployer && employment.status === 'active' && (
        panel === 'void' ? (
          <VoidForm onVoid={voidRecord} onCancel={() => setPanel(null)} />
        ) : (
          <button type="button" onClick={() => setPanel('void')} className="text-sm font-semibold text-red-700 hover:underline">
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
  const { busy, error, run } = useSubmit(t('errors.generic'))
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

function AdvanceItem({ advance, employment, onChanged }: RecordProps & { advance: SalaryAdvance }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit(t('errors.generic'))
  const [panel, setPanel] = useState<Panel>(null)
  const isEmployer = employment.viewer_role === 'employer'
  const voided = advance.voided_at !== null
  const open = !voided && (advance.status === 'outstanding' || advance.status === 'partially_recovered')
  const canAct = isEmployer && employment.status === 'active'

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
        <div className="flex flex-wrap gap-2">
          {voided ? <span className="text-sm font-semibold text-muted">{t('txn.voided')}</span> : <AdvanceBadge status={advance.status} />}
          {!voided && <ResponseBadge status={advance.worker_status} />}
        </div>
      </div>
      {voided && advance.void_reason && <p className="text-sm text-muted">{t('txn.voidedReason', { reason: advance.void_reason })}</p>}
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
          <button type="button" onClick={() => setPanel('void')} className="text-sm font-semibold text-red-700 hover:underline">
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
              {t('salary.waive')}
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
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <SectionHeader title={t('salary.records')} icon={<ListChecks className="size-5" aria-hidden />} />
        {transactions.length === 0 ? (
          <div>
            <p className="font-semibold">{t('salary.noRecords')}</p>
            <p className="text-sm text-muted">{t('salary.noRecordsHint')}</p>
          </div>
        ) : (
          <ul className="divide-y divide-sand-200">
            {transactions.map((transaction) => (
              <TransactionItem key={transaction.id} transaction={transaction} employment={employment} onChanged={onChanged} />
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <SectionHeader title={t('salary.advances')} icon={<HandCoins className="size-5" aria-hidden />} />
        {advances.length === 0 ? (
          <p className="text-muted">{t('salary.noAdvances')}</p>
        ) : (
          <ul className="divide-y divide-sand-200">
            {advances.map((advance) => (
              <AdvanceItem key={advance.id} advance={advance} employment={employment} onChanged={onChanged} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
