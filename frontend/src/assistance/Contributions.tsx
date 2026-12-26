import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { ReasonForm } from '@/components/ui/ReasonForm'
import { StatusText } from '@/components/ui/Status'
import { useI18n } from '@/contexts/I18nContext'
import { Button } from '@/components/ui/Button'
import { WorkerAnswer } from '@/employment/RecordAnswers'
import type { Viewer } from '@/employment/job'
import { Amount, ResponseStatusText } from '@/employment/ui'
import { useSubmit } from '@/hooks/useSubmit'
import { api } from '@/services/api'
import type { Contribution } from '@/types/api'
import { cn } from '@/utils/cn'
import { formatDate, formatMoney } from '@/utils/money'

function Row({ item, viewer, onChanged }: { item: Contribution; viewer: Viewer; onChanged: () => void }) {
  const { t, language } = useI18n()
  const { busy, error, run } = useSubmit()
  const [mode, setMode] = useState<null | 'cancel' | 'reply'>(null)
  const voided = item.voided_at !== null

  const cancel = async (reason: string | null) => {
    if (await run(() => api.voidContribution(item.id, reason ?? ''))) onChanged()
  }
  const answer = async (reply: string | null) => {
    if (await run(() => api.replyToContribution(item.id, reply ?? ''))) onChanged()
  }
  return (
    <li className="space-y-2 py-3">
      <div className={cn(voided && 'opacity-60')}>
        <p className={cn('font-semibold', voided && 'line-through')}>
          <Amount value={item.amount} />
        </p>
        <p className="text-sm text-muted">
          {formatDate(item.given_on, language)} · {t(`method.${item.payment_method}`)}
        </p>
        {item.note && <p className="text-sm text-muted">{item.note}</p>}
      </div>
      {voided ? <StatusText>{t('txn.voidedReason', { reason: item.void_reason ?? '' })}</StatusText> : <ResponseStatusText status={item.worker_status} viewer={viewer} />}
      {item.worker_amount !== null && <p className="text-sm font-medium">{t(`respond.theirAmount.${viewer}`, { amount: formatMoney(item.worker_amount, language) })}</p>}
      {item.worker_note && <p className="text-sm">{t('salary.workerNote', { note: item.worker_note })}</p>}
      {item.employer_reply && <p className="text-sm">{t(`respond.reply.${viewer}`, { reply: item.employer_reply })}</p>}
      {error && mode === null && <Alert tone="error">{error}</Alert>}
      {!voided && viewer === 'worker' && (
        <WorkerAnswer key={item.worker_status} status={item.worker_status} reply={(reply) => api.checkContribution(item.id, reply)} onChanged={onChanged} />
      )}
      {!voided && viewer === 'employer' && mode === null && (
        <div className="flex flex-wrap items-center gap-x-5">
          {item.worker_status === 'disputed' && (
            <Button variant="secondary" onClick={() => setMode('reply')}>
              {t('respond.replyButton')}
            </Button>
          )}
          <button type="button" onClick={() => setMode('cancel')} className="min-h-12 font-semibold text-danger-700 underline-offset-4 hover:underline">
            {t('salary.void')}
          </button>
        </div>
      )}
      {mode === 'reply' && (
        <ReasonForm
          label={t('respond.replyLabel')}
          button={t('salary.sendDispute')}
          required
          busy={busy}
          error={error}
          onSubmit={(reply) => void answer(reply)}
          onCancel={() => setMode(null)}
        />
      )}
      {mode === 'cancel' && (
        <ReasonForm
          label={t('salary.voidReason')}
          explain={t('salary.voidHint')}
          button={t('salary.void')}
          required
          danger
          busy={busy}
          error={error}
          onSubmit={(reason) => void cancel(reason)}
          onCancel={() => setMode(null)}
        />
      )}
    </li>
  )
}

/** Money that was given as help. The worker says whether it arrived; the household can cancel a wrong record. */
export function Contributions({ items, viewer, onChanged }: { items: Contribution[]; viewer: Viewer; onChanged: () => void }) {
  if (items.length === 0) return null
  return (
    <ul className="divide-y divide-sand-200 border-t border-sand-200">
      {items.map((item) => (
        <Row key={item.id} item={item} viewer={viewer} onChanged={onChanged} />
      ))}
    </ul>
  )
}
