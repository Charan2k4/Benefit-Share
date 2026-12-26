import { useState, type FormEvent } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Disclosure } from '@/components/ui/Disclosure'
import { TextField } from '@/components/ui/Field'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { AskForm } from '@/employment/Questions'
import { Amount } from '@/employment/ui'
import type { JobProps } from '@/employment/WorkDetails'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { ClosingSummary } from '@/types/api'
import { formatDate, isPositive, todayIso } from '@/utils/money'

/** The figures of the last day. They stay as they were, whatever is recorded later. */
function LastDay({ summary }: { summary: ClosingSummary }) {
  const { t } = useI18n()
  const row = (label: string, value: string, strong = false) => (
    <div className={`flex items-center justify-between gap-3 py-2 ${strong ? 'font-semibold' : ''}`}>
      <dt>{label}</dt>
      <dd>
        <Amount value={value} />
      </dd>
    </div>
  )
  return (
    <dl className="divide-y divide-sand-300">
      {row(t('ending.summary.due'), summary.total_due)}
      {row(t('ending.summary.paid'), summary.total_paid)}
      {isPositive(summary.total_deducted) && row(t('ending.summary.deducted'), summary.total_deducted)}
      {row(t('ending.summary.open'), summary.outstanding, true)}
      {isPositive(summary.advance_balance) && row(t('ending.summary.advances'), summary.advance_balance)}
    </dl>
  )
}

/** The household enters another last day. The worker is asked again, and the old day stays in the history. */
function ChangeLastDay({ employment, onChanged, onClose }: JobProps & { onClose: () => void }) {
  const { t } = useI18n()
  const { busy, error, run } = useSubmit()
  const [day, setDay] = useState(employment.end_date ?? '')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!day) return
    if (await run(() => api.updateEmployment(employment.id, { end_date: day, confirm_details: true }))) onChanged()
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <TextField label={t('question.correct.date')} type="date" min={employment.start_date} max={todayIso()} value={day} onChange={(event) => setDay(event.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy}>
          {t('common.save')}
        </Button>
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  )
}

/** Work that has ended: the last day, the answer of the other side, and the figures of that day. */
export function Ended({ employment, onChanged }: JobProps) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const [asking, setAsking] = useState(false)
  const close = () => setAsking(false)
  const date = formatDate(employment.end_date, language)
  const viewer = employment.viewer_role
  const mustAnswer = employment.ended_by !== null && employment.ended_by !== viewer && employment.end_confirmed_at === null
  const disputed = employment.questions.some((question) => question.status === 'open' && question.topic === 'end_date')

  const confirm = async () => {
    if (await run(() => api.confirmEnding(employment.id))) onChanged()
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-lg font-semibold">{t('employment.ended', { date })}</p>
        {employment.ended_reason && <p>{t('employment.endedReason', { reason: employment.ended_reason })}</p>}
        {employment.end_confirmed_at ? (
          <StatusText tone="success">{t('ending.confirmed')}</StatusText>
        ) : (
          !mustAnswer && employment.ended_by && <StatusText tone="warning">{t('ending.waiting')}</StatusText>
        )}
      </div>
      {mustAnswer && !disputed && (
        <div className="space-y-3 rounded-lg border border-terracotta-500 bg-white p-4">
          <p className="text-lg font-semibold">{t('ending.confirm.title', { date })}</p>
          {error && <Alert tone="error">{error}</Alert>}
          {asking && viewer === 'worker' && <AskForm employment={employment} topic="end_date" onChanged={onChanged} onClose={close} />}
          {asking && viewer === 'employer' && <ChangeLastDay employment={employment} onChanged={onChanged} onClose={close} />}
          {!asking && (
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void confirm()} loading={busy}>
                {t('ending.confirm.yes')}
              </Button>
              <Button variant="secondary" onClick={() => setAsking(true)} disabled={busy}>
                {t(viewer === 'worker' ? 'question.ask' : 'ending.changeDay')}
              </Button>
            </div>
          )}
        </div>
      )}
      {employment.closing_summary && (
        <Disclosure title={t('ending.summary')}>
          <LastDay summary={employment.closing_summary} />
        </Disclosure>
      )}
    </div>
  )
}
