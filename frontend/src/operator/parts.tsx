/** Pieces that several pages of the BenefitShare team share. */
import { useState, type ReactNode } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import type { Decision, LogEntry } from '@/types/api'
import { formatDateTime } from '@/utils/money'

/** Label and value, for the details of a request. Nothing is shown for an empty value. */
export function Facts({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[10rem_1fr]">
      {rows
        .filter(([, value]) => value !== null && value !== undefined && value !== '')
        .map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="mb-1 min-w-0 break-words">{value}</dd>
          </div>
        ))}
    </dl>
  )
}

interface DecideProps {
  /** Whose request it is, for the question before the answer is sent. */
  name: string
  /** What approving does, in one sentence. */
  approveExplain: string
  rejectExplain: string
  /** Words for "I spoke to this person": then the answer needs this tick. */
  identity?: string
  canApprove?: boolean
  send: (decision: Decision) => Promise<unknown>
}

/** Approve or reject. Both ask once more; rejecting needs a reason, which the person reads. */
export function Decide({ name, approveExplain, rejectExplain, identity, canApprove = true, send }: DecideProps) {
  const { t } = useI18n()
  const { busy, error, setError, run } = useSubmit()
  const [step, setStep] = useState<'approve' | 'reject' | null>(null)
  const [checked, setChecked] = useState(false)
  const show = (next: typeof step) => {
    setError(null)
    setStep(next)
  }
  // The page shows the new list afterwards, without this request.
  const answer = (decision: Decision) => void run(() => send(decision))

  if (step === 'reject') {
    return (
      <ReasonForm
        label={t('operator.reason')}
        explain={rejectExplain}
        button={t('operator.reject')}
        required
        minLength={3}
        danger
        busy={busy}
        error={error}
        onSubmit={(reason) => answer({ decision: 'reject', reason })}
        onCancel={() => show(null)}
      />
    )
  }
  if (step === 'approve') {
    return (
      <div role="group" aria-label={t('operator.approveName', { name })} className="space-y-4 border-l-2 border-brand-700 pl-4">
        <p className="font-semibold">{t('operator.approveName', { name })}</p>
        <p>{approveExplain}</p>
        {identity && (
          <label className="flex min-h-12 cursor-pointer items-center gap-3 font-medium">
            <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} className="size-6 shrink-0 accent-brand-700" />
            {identity}
          </label>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => answer({ decision: 'approve', identity_checked: checked })} loading={busy} disabled={Boolean(identity) && !checked}>
            {t('operator.approveYes')}
          </Button>
          <Button variant="secondary" onClick={() => show(null)} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-wrap gap-3">
      {canApprove && <Button onClick={() => show('approve')}>{t('operator.approve')}</Button>}
      <Button variant="secondary" onClick={() => show('reject')}>
        {t('operator.reject')}
      </Button>
    </div>
  )
}

/** One button that asks for a reason before it changes an account. */
export function WithReason({ label, explain, danger, send }: { label: string; explain: string; danger?: boolean; send: (reason: string) => Promise<unknown> }) {
  const { t } = useI18n()
  const { busy, error, setError, run } = useSubmit()
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {label}
      </Button>
    )
  }
  const submit = async (reason: string | null) => {
    if (await run(async () => (await send(reason ?? ''), true))) setOpen(false)
  }
  return (
    <ReasonForm
      label={t('operator.reason')}
      explain={explain}
      button={label}
      required
      minLength={3}
      danger={danger}
      busy={busy}
      error={error}
      onSubmit={(reason) => void submit(reason)}
      onCancel={() => {
        setError(null)
        setOpen(false)
      }}
    />
  )
}

/** Steps of the history. The names of roles come as codes. */
export function Log({ entries }: { entries: LogEntry[] }) {
  const { t, tMaybe, language } = useI18n()
  if (entries.length === 0) return <p className="text-muted">{t('operator.noHistory')}</p>
  return (
    <ul className="divide-y divide-sand-300 border-y border-sand-300">
      {entries.map((entry) => (
        <li key={entry.id} className="py-3">
          <p>
            {tMaybe(`operatorLog.${entry.action}`, entry.action.replaceAll('_', ' '), Object.fromEntries(Object.entries(entry.details).map(([key, value]) => [key, value ?? ''])))}
          </p>
          <p className="text-sm text-muted">{t('operator.doneBy', { who: tMaybe(`roles.${entry.by}`, entry.by), date: formatDateTime(entry.created_at, language) })}</p>
        </li>
      ))}
    </ul>
  )
}
