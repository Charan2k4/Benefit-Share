/** What both sides said about one payment or advance, and what each of them can do now. */
import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Choices } from '@/components/ui/Choices'
import { TextField } from '@/components/ui/Field'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { useI18n } from '@/contexts/I18nContext'
import type { Viewer } from '@/employment/job'
import { ResponseStatusText } from '@/employment/ui'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { RecordAnswers as Answers, RecordStep, SalaryTransaction } from '@/types/api'
import { newClientReference } from '@/utils/clientRef'
import { formatDateTime, formatMoney, parseAmount } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

/** Transactions and advances work the same way here. */
export interface AnswerableRecord extends Answers {
  id: string
  employment_id: string
  amount: string
}

interface Props {
  kind: 'transactions' | 'advances'
  record: AnswerableRecord
  viewer: Viewer
  onChanged: () => void
}

function stepText(step: RecordStep, t: ReturnType<typeof useI18n>['t'], language: string) {
  const amount = step.amount && formatMoney(step.amount, language)
  if (step.action === 'recorded') return t('step.recorded', { amount: amount ?? '' })
  if (step.action === 'disputed' && amount) return t('step.disputedAmount', { amount })
  return t(`step.${step.action}`)
}

function RecordHistory({ steps }: { steps: RecordStep[] }) {
  const { t, language } = useI18n()
  // One entry only says what the record itself already shows.
  if (steps.length < 2) return null
  return (
    <details>
      <summary className="flex min-h-12 cursor-pointer items-center text-sm font-semibold text-brand-700 underline underline-offset-4">{t('step.title')}</summary>
      <ol className="space-y-2 border-l-2 border-sand-300 pl-4 text-sm">
        {steps.map((step) => (
          <li key={`${step.action}-${step.created_at}`}>
            <p>{stepText(step, t, language)}</p>
            {step.note && <p>“{step.note}”</p>}
            <p className="text-muted">{formatDateTime(step.created_at, language)}</p>
          </li>
        ))}
      </ol>
    </details>
  )
}

type Problem = 'amount' | 'nothing' | 'other'

export interface WorkerReply {
  response: 'acknowledged' | 'disputed'
  note: string | null
  /** "0": nothing arrived. Null: the amount is not the problem. */
  received_amount: string | null
}

/** Worker: confirm a record, or say what is wrong with it. A wrong tap can be changed later. */
export function WorkerAnswer({ status, reply, onChanged }: { status: Answers['worker_status']; reply: (answer: WorkerReply) => Promise<unknown>; onChanged: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [mode, setMode] = useState<null | 'ask' | 'wrong'>(status === 'pending' ? 'ask' : null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [amountError, setAmountError] = useState<string>()

  const send = async (response: 'acknowledged' | 'disputed', received: string | null) => {
    if (await run(() => reply({ response, note: response === 'disputed' ? blankToNull(note) : null, received_amount: received }))) onChanged()
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!problem) return
    const received = problem === 'amount' ? parseAmount(amount) : null
    setAmountError(problem === 'amount' && !received ? t('salary.invalidAmount') : undefined)
    if (problem === 'amount' && !received) return
    void send('disputed', problem === 'nothing' ? '0' : received)
  }

  if (mode === null) {
    return (
      <button type="button" onClick={() => setMode('ask')} className="min-h-12 text-sm font-semibold text-brand-700 underline underline-offset-4">
        {t('respond.changeMind')}
      </button>
    )
  }
  if (mode === 'wrong') {
    return (
      <form onSubmit={submit} noValidate className="space-y-4 border-l-2 border-brand-700 pl-4">
        <Choices
          label={t('respond.why')}
          options={[
            { value: 'amount', label: t('respond.otherAmount') },
            { value: 'nothing', label: t('respond.notReceived') },
            { value: 'other', label: t('respond.otherReason') },
          ]}
          value={problem}
          onChange={setProblem}
        />
        {problem === 'amount' && (
          <TextField label={t('respond.received')} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} error={amountError} />
        )}
        {problem && <TextField label={t('salary.disputeNote')} optional={problem !== 'other'} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />}
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={busy} disabled={!problem}>
            {t('salary.sendDispute')}
          </Button>
          <Button variant="secondary" onClick={() => setMode('ask')} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </div>
      </form>
    )
  }
  return (
    <div className="space-y-3">
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => void send('acknowledged', null)} loading={busy}>
          {t('salary.confirmRecord')}
        </Button>
        <Button variant="secondary" onClick={() => setMode('wrong')} disabled={busy}>
          {t('salary.dispute')}
        </Button>
      </div>
    </div>
  )
}

/** The amount was wrong: the old record is cancelled and a new one is made, both or neither. */
function CorrectForm({ transaction, onChanged, onCancel }: { transaction: AnswerableRecord; onChanged: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [reference] = useState(newClientReference)
  const [amount, setAmount] = useState(Number(transaction.worker_amount) > 0 ? String(Number(transaction.worker_amount)) : '')
  const [amountError, setAmountError] = useState<string>()
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const value = parseAmount(amount)
    setAmountError(value ? undefined : t('salary.invalidAmount'))
    if (!value) return
    if (await run(() => api.correctPayment(transaction.employment_id, transaction.id, { amount: value, client_reference: reference }))) onChanged()
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4 border-l-2 border-brand-700 pl-4">
      <p className="text-sm text-muted">{t('respond.correctHint')}</p>
      <TextField label={t('respond.correctLabel')} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} error={amountError} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {t('respond.correctSave')}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

/** Household: the worker does not agree. Correct the amount, or explain it. */
function EmployerAnswer({ kind, record, onChanged }: Props) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [mode, setMode] = useState<null | 'reply' | 'correct'>(null)
  const type = kind === 'transactions' ? (record as unknown as SalaryTransaction).transaction_type : null
  const canCorrect = type === 'salary_payment' || type === 'bonus'
  if (mode === 'correct') return <CorrectForm transaction={record} onChanged={onChanged} onCancel={() => setMode(null)} />
  if (mode === 'reply') {
    return (
      <ReasonForm
        label={t('respond.replyLabel')}
        button={t('salary.sendDispute')}
        required
        busy={busy}
        error={error}
        onSubmit={(reply) => void run(() => api.replyToRecord(record.employment_id, kind, record.id, reply ?? '')).then((saved) => saved && onChanged())}
        onCancel={() => setMode(null)}
      />
    )
  }
  return (
    <div className="flex flex-wrap gap-3">
      {canCorrect && <Button onClick={() => setMode('correct')}>{t('respond.correct')}</Button>}
      <Button variant="secondary" onClick={() => setMode('reply')}>
        {t('respond.replyButton')}
      </Button>
    </div>
  )
}

export function RecordAnswers(props: Props) {
  const { t, language } = useI18n()
  const { kind, record, viewer, onChanged } = props
  const disputed = record.worker_status === 'disputed'
  return (
    <div className="space-y-2">
      <ResponseStatusText status={record.worker_status} viewer={viewer} />
      {record.worker_amount !== null && <p className="text-sm font-medium">{t(`respond.theirAmount.${viewer}`, { amount: formatMoney(record.worker_amount, language) })}</p>}
      {record.worker_note && <p className="text-sm">{t('salary.workerNote', { note: record.worker_note })}</p>}
      {record.employer_reply && <p className="text-sm">{t(`respond.reply.${viewer}`, { reply: record.employer_reply })}</p>}
      {/* The key starts the form again when the answer changed. */}
      {viewer === 'worker' && (
        <WorkerAnswer
          key={`${record.worker_status}-${record.worker_responded_at}`}
          status={record.worker_status}
          reply={(answer) => api.respondToRecord(kind, record.id, answer)}
          onChanged={onChanged}
        />
      )}
      {viewer === 'employer' && disputed && <EmployerAnswer key={record.employer_replied_at} {...props} />}
      <RecordHistory steps={record.history} />
    </div>
  )
}
