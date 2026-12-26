/** Agreed working times. The first ones are entered by the household; later ones need a yes from both sides. */
import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { SelectField, TextField } from '@/components/ui/Field'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { newSlot, readSlots, slotText, toDrafts, weekdayName } from '@/employment/schedule'
import { ScheduleEditor } from '@/employment/ScheduleEditor'
import { ScheduleText } from '@/employment/ScheduleText'
import type { JobProps } from '@/employment/WorkDetails'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { Clash, ScheduleChange } from '@/types/api'
import { formatDate, formatTime, todayIso } from '@/utils/money'
import { blankToNull } from '@/utils/validation'

const GRACE_MINUTES = [0, 5, 10, 15, 20, 30, 45, 60]

/** Only the worker ever sees this: it names another home. */
export function ClashWarning({ clashes, future }: { clashes: Clash[]; future?: boolean }) {
  const { t, language } = useI18n()
  if (clashes.length === 0) return null
  return (
    <Alert tone="warning" title={t(future ? 'clash.title' : 'clash.now')}>
      <ul>
        {clashes.map((clash) => (
          <li key={`${clash.household}-${clash.weekday}-${clash.start_time}`}>
            {t('clash.row', {
              day: weekdayName(clash.weekday, language, 'long'),
              from: formatTime(clash.start_time, language),
              until: formatTime(clash.end_time, language),
              household: clash.household,
            })}
          </li>
        ))}
      </ul>
      <p>{t('clash.hint')}</p>
    </Alert>
  )
}

export function WorkTimesForm({ employment, onChanged }: JobProps) {
  const { t } = useI18n()
  const isWorker = employment.viewer_role === 'worker'
  const first = employment.schedule === null
  const earliest = employment.start_date > todayIso() ? employment.start_date : todayIso()
  const [open, setOpen] = useState(false)
  const [times, setTimes] = useState(() => (employment.schedule ? toDrafts(employment.schedule.slots) : [newSlot()]))
  // The first times may describe the whole work so far; a change starts today or later.
  const [from, setFrom] = useState(first && !isWorker ? employment.start_date : earliest)
  const [grace, setGrace] = useState(employment.schedule?.grace_minutes ?? 15)
  const [note, setNote] = useState('')
  const [problem, setProblem] = useState<string>()
  const [clashes, setClashes] = useState<Clash[] | null>(null)
  const { busy, error, run } = useSubmit()

  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t(first && !isWorker ? 'schedule.add' : 'times.suggest')}
      </Button>
    )
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const reading = readSlots(times)
    if (!reading || 'error' in reading || !from) {
      setProblem(t(reading && 'error' in reading ? reading.error : 'schedule.missing'))
      return
    }
    setProblem(undefined)
    const { slots } = reading
    const saved = await run(async () => {
      // The worker is told about two homes at the same time, once, and can still continue.
      if (isWorker && clashes === null) {
        const found = await api.timesThatClash(employment.id, slots)
        if (found.length > 0) {
          setClashes(found)
          return null
        }
      }
      if (first && !isWorker) return api.setSchedule(employment.id, { effective_from: from, slots, grace_minutes: grace })
      return api.suggestTimes(employment.id, { effective_from: from, slots, note: blankToNull(note), ...(isWorker ? {} : { grace_minutes: grace }) })
    })
    if (saved) {
      setOpen(false)
      onChanged()
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4 border-t border-sand-300 pt-5">
      <h3 className="font-semibold">{t(first && !isWorker ? 'schedule.add' : 'times.suggest')}</h3>
      <p className="text-muted">{t(first && !isWorker ? 'times.firstHint' : 'times.suggestHint')}</p>
      <ScheduleEditor
        value={times}
        onChange={(next) => {
          setTimes(next)
          setClashes(null)
        }}
        error={problem}
      />
      <TextField label={t('schedule.effectiveFrom')} type="date" min={first && !isWorker ? employment.start_date : earliest} value={from} onChange={(e) => setFrom(e.target.value)} />
      {!isWorker && (
        <SelectField
          label={t('schedule.late')}
          value={String(grace)}
          onChange={(e) => setGrace(Number(e.target.value))}
          options={[...new Set([...GRACE_MINUTES, grace])]
            .sort((a, b) => a - b)
            .map((minutes) => ({ value: String(minutes), label: minutes === 0 ? t('schedule.lateAtOnce') : t('schedule.lateAfter', { minutes }) }))}
        />
      )}
      {!(first && !isWorker) && <TextField label={t('times.note')} optional maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
      {clashes && <ClashWarning clashes={clashes} future />}
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {t(first && !isWorker ? 'common.save' : 'times.send')}
        </Button>
        <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

/** New times that wait for a yes: the old and the new ones next to each other. */
export function SuggestedTimes({ employment, change, onChanged }: JobProps & { change: ScheduleChange }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const [declining, setDeclining] = useState(false)
  const mine = change.proposed_by === employment.viewer_role

  const act = async (action: () => Promise<unknown>) => {
    if (await run(async () => (await action(), true))) onChanged()
  }

  return (
    <div className="space-y-4 rounded-lg border border-terracotta-500 bg-white p-4">
      <h2 className="text-lg font-semibold">{t(mine ? 'times.mine' : `times.theirs.${employment.viewer_role}`)}</h2>
      <dl className="grid gap-4 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-muted">{t('times.now')}</dt>
          <dd>
            <ScheduleText schedule={employment.schedule} text={employment.work_schedule} />
          </dd>
        </div>
        <div>
          <dt className="text-sm text-muted">
            {t('times.new')} · {t('times.from', { date: formatDate(change.effective_from, language) })}
          </dt>
          <dd className="font-semibold">
            {change.slots.map((slot) => {
              const line = slotText(slot, language, t('schedule.everyDay'))
              return (
                <span key={line} className="block">
                  {line}
                </span>
              )
            })}
          </dd>
        </div>
      </dl>
      {change.note && <p>“{change.note}”</p>}
      <ClashWarning clashes={change.clashes} future />
      {error && !declining && <Alert tone="error">{error}</Alert>}
      {mine ? (
        <>
          <StatusText>{t('times.waiting')}</StatusText>
          <Button variant="secondary" onClick={() => void act(() => api.cancelTimes(employment.id, change.id))} loading={busy}>
            {t('times.cancel')}
          </Button>
        </>
      ) : declining ? (
        <ReasonForm
          label={t('common.reason')}
          button={t('times.decline')}
          busy={busy}
          error={error}
          onSubmit={(note) => void act(() => api.answerTimes(employment.id, change.id, false, note))}
          onCancel={() => setDeclining(false)}
        />
      ) : (
        <>
          <p>{t('times.question')}</p>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => void act(() => api.answerTimes(employment.id, change.id, true, null))} loading={busy}>
              {t('times.accept')}
            </Button>
            <Button variant="secondary" onClick={() => setDeclining(true)} disabled={busy}>
              {t('times.decline')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
