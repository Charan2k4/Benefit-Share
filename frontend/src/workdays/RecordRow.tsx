import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { TextField } from '@/components/ui/Field'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { StatusText, type StatusTone } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import type { Viewer } from '@/employment/job'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { Attendance } from '@/types/api'
import { formatDateTime } from '@/utils/money'
import { blankToNull } from '@/utils/validation'
import { clockOf, isWaiting, useWorkText } from '@/workdays/text'

/** The status as a sentence, for the person who is reading it. */
export function RecordStatus({ record, viewer }: { record: Attendance; viewer: Viewer }) {
  const { t } = useI18n()
  if (record.end_time_needed) return <StatusText tone="warning">{t(`record.${viewer}.endNeeded`)}</StatusText>
  if (!record.check_out_at) return <StatusText>{t(`record.${viewer}.open`)}</StatusText>
  if (record.status === 'cancelled') return null
  const tone: Record<typeof record.status, StatusTone> = { pending: viewer === 'employer' ? 'warning' : 'neutral', confirmed: 'success', disputed: 'warning' }
  return <StatusText tone={tone[record.status]}>{t(`record.${viewer}.${record.status}`)}</StatusText>
}

/** The worker changes the times, or takes the record back. The household is asked again. */
function CorrectForm({ record, onSaved, onClose }: { record: Attendance; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n()
  const [start, setStart] = useState(clockOf(record.check_in_at))
  const [end, setEnd] = useState(record.check_out_at ? clockOf(record.check_out_at) : '')
  const [note, setNote] = useState('')
  const [missing, setMissing] = useState(false)
  const { busy, error, run } = useSubmit()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const incomplete = !start || !end
    setMissing(incomplete)
    if (incomplete) return
    if (await run(() => api.correctWorkDay(record.id, { start_time: start, end_time: end, note: blankToNull(note) }))) onSaved()
  }
  const remove = async () => {
    if (await run(async () => (await api.cancelWorkDay(record.id), true))) onSaved()
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4 rounded-lg border border-sand-200 bg-sand-50 p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t('record.start')} type="time" value={start} onChange={(event) => setStart(event.target.value)} />
        <TextField label={t('record.end')} type="time" value={end} onChange={(event) => setEnd(event.target.value)} error={missing ? t('record.timesMissing') : undefined} />
      </div>
      <TextField label={t('record.note')} optional maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {t('common.save')}
        </Button>
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button variant="ghost" onClick={() => void remove()} disabled={busy}>
          {t('record.remove')}
        </Button>
      </div>
    </form>
  )
}

function History({ record }: { record: Attendance }) {
  const { t, language } = useI18n()
  const text = useWorkText()
  if (record.changes.length < 2) return null
  return (
    <details className="text-sm">
      <summary className="inline-flex min-h-12 cursor-pointer items-center font-semibold text-brand-700 underline underline-offset-4">{t('record.history')}</summary>
      <ol className="space-y-2 border-l-2 border-sand-200 pl-3">
        {record.changes.map((change) => (
          <li key={`${change.created_at}-${change.action}`}>
            <span className="block">{t(`record.change.${change.action}`, { times: text.times(change) })}</span>
            {change.note && <span className="block">{change.note}</span>}
            <span className="block text-muted">{formatDateTime(change.created_at, language)}</span>
          </li>
        ))}
      </ol>
    </details>
  )
}

/**
 * One stretch of work: the times, what the household says about them, and what
 * the reader can do. A confirmed record can no longer be changed by the worker.
 */
export function RecordRow({ record, viewer, onChanged }: { record: Attendance; viewer: Viewer; onChanged: () => void }) {
  const { t } = useI18n()
  const text = useWorkText()
  const [open, setOpen] = useState(false)
  const { busy, error, setError, run } = useSubmit()
  const mine = viewer === 'worker' ? record.worker_note : record.employer_note
  const theirs = viewer === 'worker' ? record.employer_note : record.worker_note
  const canCorrect = viewer === 'worker' && record.check_out_at !== null && (record.status === 'pending' || record.status === 'disputed')

  const close = () => {
    setOpen(false)
    setError(null)
  }
  const saved = () => {
    close()
    onChanged()
  }
  const confirm = async () => {
    if (await run(() => api.confirmWorkDays([record]))) onChanged()
  }
  const reopen = async () => {
    if (await run(() => api.reopenWorkDay(record.id))) onChanged()
  }
  const dispute = async (reason: string | null) => {
    if (await run(() => api.disputeWorkDay(record.id, reason ?? ''))) saved()
  }

  return (
    <div className="space-y-2">
      <p className="font-semibold tabular-nums">
        {text.times(record)}
        {record.minutes !== null && <span className="font-normal text-muted"> · {text.duration(record.minutes)}</span>}
      </p>
      <RecordStatus record={record} viewer={viewer} />
      {record.late_minutes > 0 && <p className="text-sm text-muted">{t('record.late', { duration: text.duration(record.late_minutes) })}</p>}
      {record.source === 'added_later' && <p className="text-sm text-muted">{t('record.addedLater')}</p>}
      {theirs && <p className="text-sm">{t('record.theirNote', { note: theirs })}</p>}
      {mine && <p className="text-sm text-muted">{t('record.yourNote', { note: mine })}</p>}
      {error && !open && <Alert tone="error">{error}</Alert>}

      {canCorrect && !open && (
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {t('record.correct')}
        </Button>
      )}
      {canCorrect && open && <CorrectForm record={record} onSaved={saved} onClose={close} />}

      {viewer === 'employer' && isWaiting(record) && !open && (
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => void confirm()} loading={busy}>
            {t('record.confirm')}
          </Button>
          <Button variant="secondary" onClick={() => setOpen(true)} disabled={busy}>
            {t('record.dispute')}
          </Button>
        </div>
      )}
      {/* Answered by mistake: the answer can be changed, and the worker sees both steps. */}
      {viewer === 'employer' && record.status === 'confirmed' && (
        <Button variant="ghost" className="-ml-5" onClick={() => void reopen()} loading={busy}>
          {t('record.undo')}
        </Button>
      )}
      {viewer === 'employer' && record.status === 'disputed' && (
        <Button variant="ghost" className="-ml-5" onClick={() => void confirm()} loading={busy}>
          {t('record.rightAfterAll')}
        </Button>
      )}
      {viewer === 'employer' && open && (
        <ReasonForm
          label={t('record.disputeReason')}
          explain={t('record.disputeHint')}
          button={t('leave.send')}
          required
          busy={busy}
          error={error}
          onSubmit={(reason) => void dispute(reason)}
          onCancel={close}
        />
      )}
      <History record={record} />
    </div>
  )
}
