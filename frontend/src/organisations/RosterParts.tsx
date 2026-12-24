/** Parts of a worker list that agencies and societies share. */
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { useSubmit } from '@/hooks/useSubmit'
import type { RosterWorker } from '@/types/api'
import { formatDate } from '@/utils/money'
import { formatPhone } from '@/utils/phone'

/** Since when the worker is on the list, or what they answered. */
export function RosterStatus({ worker }: { worker: RosterWorker }) {
  const { t, language } = useI18n()
  const date = worker.ended_at ?? worker.responded_at ?? worker.invited_at
  return (
    <StatusText tone={worker.status === 'active' ? 'success' : worker.status === 'invited' ? 'warning' : 'neutral'}>
      {t(`roster.status.${worker.status}`, { date: formatDate(date, language) })}
    </StatusText>
  )
}

export function RosterFacts({ worker }: { worker: RosterWorker }) {
  const { t } = useI18n()
  return (
    <>
      <p className="text-sm text-muted">{[formatPhone(worker.phone), worker.general_location].filter(Boolean).join(' · ')}</p>
      <RosterStatus worker={worker} />
      {worker.verification_status && <p className="text-sm text-muted">{t(`verificationOther.${worker.verification_status}`)}</p>}
      {worker.note && <p className="text-sm text-muted">{t('roster.noteIs', { note: worker.note })}</p>}
      {worker.end_reason && <p className="text-sm text-muted">{t('employment.endedReason', { reason: worker.end_reason })}</p>}
    </>
  )
}

interface RemoveWorkerProps {
  worker: RosterWorker
  /** What happens when a worker who said yes is removed, in one sentence. */
  explain: string
  remove: (id: string, reason: string | null) => Promise<unknown>
  onDone: () => void
}

/** Take a worker off the list. Nothing is deleted: the entry moves to "earlier". */
export function RemoveWorker({ worker, explain, remove, onDone }: RemoveWorkerProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const { busy, error, run } = useSubmit()
  const asked = worker.status === 'invited'
  const button = t(asked ? 'roster.cancelInvitation' : 'roster.remove')
  const submit = async (reason: string | null) => {
    if (await run(() => remove(worker.id, reason))) onDone()
  }
  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {button}
      </Button>
    )
  }
  return (
    <ReasonForm
      label={t('common.reason')}
      explain={asked ? t('roster.cancelHint') : explain}
      button={button}
      danger
      busy={busy}
      error={error}
      onSubmit={(reason) => void submit(reason)}
      onCancel={() => setOpen(false)}
    />
  )
}
